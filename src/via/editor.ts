import { bindings, groups, type Binding, type Group } from "./bindings";
import { colorHex, hueSaturation } from "./color";
import { boardStyle, keyStyle } from "../layout";
import type { Definition, LightControl } from "./definition";
import { ViaDevice } from "./device";
import { Keymap, readKeymap, readControl, validateSnapshot, writeLight, type Snapshot } from "./keymap";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(4, "0");

export class ViaEditor {
  map?: Keymap;
  device?: ViaDevice;
  private previous?: HIDDevice;
  private offlineBackup = false;
  private backedUp = false;
  private selection = new Set<number>();
  private lights = new Map<number, number[]>();
  private layer = 0;
  private group: Group = "Basic";
  private settings = false;
  private events = new AbortController();
  busy = false;
  constructor(readonly board: Definition, readonly download: (text: string, name: string) => void) {
    const bind = (id: string, type: string, fn: (e: Event) => void) =>
      element(id).addEventListener(type, fn, { signal: this.events.signal });
    bind("viaRead", "click", () => void this.run(() => this.read(), "Reading keyboard…"));
    bind("viaWrite", "click", () => void this.run(() => this.write(), "Writing changes…"));
    bind("viaDisconnect", "click", () => void this.run(async () => {
      await this.device?.hid.close();
      this.device = undefined;
      if (this.map) this.map.ready = false;
      this.lights.clear();
      this.status("Disconnected. Your keymap is available offline.");
    }, "Disconnecting…"));
    bind("viaExport", "click", () => this.export(this.map!.draft, "keymap"));
    bind("viaLayers", "click", event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-layer]");
      if (!button) return;
      this.layer = Number(button.dataset.layer);
      this.render();
    });
    bind("viaBoard", "click", event => {
      const key = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-index]");
      if (!key) return;
      const index = Number(key.dataset.index);
      const e = event as MouseEvent;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (this.selection.has(index)) this.selection.delete(index); else this.selection.add(index);
      } else this.selection = new Set([index]);
      const snapshot = this.map?.draft;
      if (snapshot && this.selection.size === 1) {
        this.group = bindings(board, snapshot).get(snapshot.layers[this.layer][index])?.group ?? "Basic";
      }
      this.render();
      element("viaBoard").querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
    });
    bind("viaAll", "click", () => { this.selection = new Set(board.keys.map(k => k.r * board.cols + k.c)); this.render(); });
    bind("viaClear", "click", () => { this.selection.clear(); this.render(); });
    bind("viaMappings", "click", () => { this.settings = false; this.render(); });
    bind("viaSettings", "click", () => { this.settings = true; this.render(); });
    bind("viaGroups", "click", e => {
      const group = (e.target as HTMLElement).closest<HTMLButtonElement>("button")?.dataset.group as Group;
      if (!groups.includes(group)) return;
      this.group = group;
      this.render();
      element("viaGroups").querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
    });
    bind("viaChoices", "click", e => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-code]");
      if (!button || button.disabled) return;
      this.stage(Number(button.dataset.code));
      element("viaChoices").querySelector<HTMLButtonElement>(`[data-code="${button.dataset.code}"]`)?.focus();
    });
    bind("viaAssign", "click", () => {
      const text = element<HTMLInputElement>("viaCode").value.trim();
      if (!/^(0x[\da-f]{1,4}|\d{1,5})$/i.test(text) || Number(text) > 65535) return this.status("Enter a keycode from 0 to 65535.");
      this.stage(Number(text));
    });
    navigator.hid?.addEventListener("disconnect", e => {
      if ((e as HIDConnectionEvent).device !== this.device?.hid) return;
      this.device = undefined;
      if (this.map) this.map.ready = false;
      this.lights.clear();
      this.render();
      this.status("Keyboard disconnected. Reconnect and read to continue.");
    }, { signal: this.events.signal });
    element("viaName").textContent = board.name;
    element("viaInfo").textContent = `${board.keys.length} keys · ${board.rows} × ${board.cols} matrix · ${hex(board.vendorId)} / ${hex(board.productId)}`;
    this.status("Previewing matrix addresses. Connect the keyboard or open a matching keymap backup to see bindings.");
    this.render();
  }

  get dirty(): boolean { return !!this.map?.changes().length; }

  async close(): Promise<void> {
    this.events.abort();
    if (this.device?.hid.opened) await this.device.hid.close();
  }

  import(value: unknown): void {
    const snapshot = validateSnapshot(this.board, value);
    if (this.map) this.map.check(snapshot);
    if (this.dirty && !confirm("Replace the staged bindings with this backup?")) return;
    if (this.map) this.map.restore(snapshot);
    else { this.map = new Keymap(this.board, snapshot); this.offlineBackup = true; }
    this.status("Backup loaded. Review the bindings before writing.");
    this.render();
  }

  private status(message: string) { element("viaStatus").textContent = message; }
  private export(snapshot: Snapshot, suffix: string) {
    this.download(JSON.stringify(snapshot, null, 2), this.board.name + "-" + suffix + ".json");
  }

  private async run(task: () => Promise<void>, message: string) {
    if (this.busy) return;
    this.busy = true;
    this.status(message);
    this.render();
    try { await task(); }
    catch (error) {
      this.status((error as Error).message);
    } finally { this.busy = false; this.render(); }
  }

  private async read() {
    let port = this.device;
    if (!port && this.previous && (await navigator.hid.getDevices()).includes(this.previous)) {
      await this.previous.open();
      port = new ViaDevice(this.previous);
    }
    port ??= await ViaDevice.choose(this.board);
    if (this.previous && this.previous !== port.hid && this.dirty) {
      await port.hid.close();
      throw Error("Staged edits belong to another device. Reconnect it or export and reopen the definition.");
    }
    if (this.previous !== port.hid) this.backedUp = false;
    this.device = port;
    this.previous = port.hid;
    if (this.map) this.map.ready = false;
    this.lights.clear();
    const snapshot = await readKeymap(port, this.board);
    if (this.device !== port) throw Error("Keyboard disconnected.");
    if (this.offlineBackup) {
      const desired = this.map!.draft;
      this.map!.check(snapshot);
      this.map = new Keymap(this.board, snapshot);
      this.map.restore(desired);
      this.offlineBackup = false;
    } else if (this.map) this.map.refresh(snapshot);
    else this.map = new Keymap(this.board, snapshot);
    this.map.ready = true;
    const missing: string[] = [];
    for (const control of this.board.lights) {
      try { this.lights.set(control.id, await readControl(port, control)); }
      catch { missing.push(control.label); }
    }
    if (this.device !== port) throw Error("Keyboard disconnected.");
    this.status(`Read ${snapshot.layers.length} layer${snapshot.layers.length === 1 ? "" : "s"} using VIA protocol ${snapshot.protocol}.` +
      (missing.length ? " Unavailable lighting controls: " + missing.join(", ") + "." : ""));
  }

  private async write() {
    const map = this.map!;
    if (!this.device || !map.ready) throw Error("Read the keyboard before writing.");
    if (!this.backedUp) {
      this.export(map.base, "before-write");
      this.backedUp = true;
    }
    try { await map.write(this.device); }
    catch (error) { throw Error((error as Error).message + " Read again to check pending changes."); }
    this.status("Changes written and verified.");
  }

  private stage(code: number) {
    if (!this.map || this.busy || !this.selection.size) return;
    for (const index of this.selection) this.map.draft.layers[this.layer][index] = code;
    this.render();
    this.status("Binding staged. Select Write changes to apply it.");
  }

  private render() {
    const map = this.map;
    const layers = element("viaLayers");
    const countLayers = map?.draft.layers.length ?? 0;
    if (layers.childElementCount !== countLayers) {
      layers.replaceChildren();
      for (let i = 0; i < countLayers; i++) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.layer = String(i);
        button.textContent = String(i);
        button.setAttribute("aria-label", "Layer " + i);
        layers.append(button);
      }
    }
    for (const button of layers.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.layer) === this.layer));
      button.disabled = this.busy;
    }
    element("viaLayerField").hidden = !map;
    const options = map ? bindings(this.board, map.draft) : new Map<number, Binding>();
    const grid = document.createElement("div");
    grid.className = "kb-inner";
    grid.style.cssText = boardStyle(this.board.keys);
    for (const key of this.board.keys) {
      const i = key.r * this.board.cols + key.c;
      const addr = key.r + "," + key.c;
      const code = map?.draft.layers[this.layer][i];
      const btn = document.createElement("button");
      btn.className = "key";
      btn.style.cssText = keyStyle(key);
      btn.dataset.index = String(i);
      btn.dataset.tone = key.color === "#aaaaaa" ? "modifier" : key.color === "#777777" ? "accent" : "";
      btn.setAttribute("aria-pressed", String(this.selection.has(i)));
      btn.classList.toggle("sel", this.selection.has(i));
      btn.classList.toggle("changed", code !== map?.base.layers[this.layer][i]);
      const label = document.createElement("span");
      label.className = "lbl";
      label.textContent = code === undefined ? addr : options.get(code)?.label ?? hex(code);
      btn.append(label);
      if (code !== undefined) {
        const sub = document.createElement("span");
        sub.className = "sub"; sub.textContent = addr; btn.append(sub);
      }
      btn.title = code === undefined ? addr : (options.get(code)?.description ?? "Keycode") + " · " + addr + " · " + hex(code);
      grid.append(btn);
    }
    element("viaBoard").replaceChildren(grid);
    const first = [...this.selection][0];
    element("viaSelection").textContent = this.selection.size === 1
      ? `Selected key ${Math.floor(first / this.board.cols)},${first % this.board.cols}`
      : this.selection.size + " selected";
    element<HTMLButtonElement>("viaClear").disabled = !this.selection.size;
    const read = element<HTMLButtonElement>("viaRead");
    read.textContent = this.device ? "Read keyboard again" : "Connect and read";
    read.disabled = this.busy || !navigator.hid;
    const disconnect = element<HTMLButtonElement>("viaDisconnect");
    disconnect.hidden = !this.device;
    disconnect.disabled = this.busy;
    element("viaExport").hidden = !map;
    element<HTMLButtonElement>("viaExport").disabled = this.busy || !map;
    const write = element<HTMLButtonElement>("viaWrite");
    const count = map?.changes().length ?? 0;
    write.textContent = count ? `Write ${count} change${count === 1 ? "" : "s"}` : "Write changes";
    write.hidden = !map;
    write.classList.toggle("primary", count > 0 && !!map?.ready);
    read.classList.toggle("primary", !map?.ready);
    write.disabled = this.busy || !map?.ready || !count || !this.device;
    element("viaTools").hidden = !map;
    if (!this.lights.size) this.settings = false;
    element("viaSettings").hidden = !this.lights.size;
    for (const [id, active] of [["viaMappings", !this.settings], ["viaSettings", this.settings]] as const) {
      element(id).setAttribute("aria-pressed", String(active));
      element(id).classList.toggle("on", active);
    }
    element("viaBinding").hidden = !map || this.settings;
    const disabled = this.busy || !this.selection.size;
    const selectedCodes = new Set(Array.from(this.selection, i => map?.draft.layers[this.layer][i]));
    const current = selectedCodes.size === 1 ? [...selectedCodes][0] : undefined;
    const available = new Set([...options.values()].filter(b => b.available).map(b => b.group));
    if (!available.has(this.group)) this.group = "Basic";
    const categories = element("viaGroups");
    categories.replaceChildren();
    for (const group of groups.filter(g => available.has(g))) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = group;
      button.dataset.group = group;
      button.setAttribute("aria-pressed", String(group === this.group));
      categories.append(button);
    }
    const choices = element("viaChoices");
    choices.replaceChildren();
    for (const [code, binding] of options) {
      if (!binding.available || binding.group !== this.group) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = binding.label;
      button.dataset.code = String(code);
      button.title = binding.description + " · " + hex(code);
      button.setAttribute("aria-pressed", String(code === current));
      button.disabled = disabled;
      choices.append(button);
    }
    element<HTMLInputElement>("viaCode").value = current === undefined ? "" : hex(current);
    element<HTMLInputElement>("viaCode").disabled = element<HTMLButtonElement>("viaAssign").disabled = disabled;
    this.renderLights();
  }

  private renderLights() {
    const area = element<HTMLFieldSetElement>("viaLighting");
    area.hidden = !this.settings;
    area.disabled = this.busy || !this.device || !this.map?.ready;
    const list = element("viaLights");
    list.replaceChildren();
    for (const control of this.board.lights) {
      const values = this.lights.get(control.id);
      const effect = this.lights.get(2)?.[0];
      if (!values || (control.excludedEffects.length && (effect === undefined || control.excludedEffects.includes(effect)))) continue;
      const row = document.createElement("label");
      row.textContent = control.label;
      const id = "viaLight" + control.id;
      let input: HTMLSelectElement | HTMLInputElement;
      if (control.choices) {
        input = document.createElement("select");
        for (const [name, value] of control.choices) input.add(new Option(name.replace(/_/g, " "), String(value)));
        if (!control.choices.some(([, v]) => v === values[0])) input.add(new Option("Device value " + values[0], String(values[0])));
        input.value = String(values[0]);
      } else {
        input = document.createElement("input");
        if (control.id === 4) {
          input.type = "color";
          input.title = "Hue and saturation";
          input.value = colorHex(values);
        } else {
          input.type = "range";
          input.min = String(control.min);
          input.max = String(control.max);
          input.value = String(values[0]);
          const output = document.createElement("output");
          output.htmlFor.add(id);
          output.textContent = input.value;
          input.oninput = () => { output.textContent = input.value; };
          row.append(output);
        }
      }
      input.id = id;
      input.setAttribute("aria-label", control.label);
      input.onchange = async () => {
        const next = control.id === 4 ? hueSaturation(input.value, values[0]) : [Number(input.value)];
        await this.run(() => this.applyLight(control, next), "Updating lighting…");
        document.getElementById(id)?.focus({ preventScroll: true });
      };
      row.append(input);
      list.append(row);
    }
  }

  private async applyLight(control: LightControl, values: number[]) {
    const port = this.device!;
    if (values.some(n => !Number.isInteger(n) || n < control.min || n > control.max)) {
      throw Error(`Enter a value from ${control.min} to ${control.max} for ${control.label}.`);
    }
    try {
      await writeLight(port, control, values);
      this.lights.set(control.id, values);
      this.status(control.label + " saved and verified.");
    } catch (error) {
      this.lights.delete(control.id);
      throw Error((error as Error).message + " Read the keyboard again to refresh lighting.");
    }
  }
}
