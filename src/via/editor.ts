import { bindings, groups, type Binding, type Group } from "./bindings";
import { colorHex, hueSaturation } from "./color";
import { effectGallery, KeyboardLightingPreview, previewBar } from "../lighting-preview";
import { viaScene } from "../lighting-scenes";
import { lightingPreview, viaPresets } from "./presets";
import { decodeMacro, macrosEqual, macroKeycode, readMacros, replaceMacro, splitMacros, writeMacros, type MacroAction, type MacroBuffer } from "./macros";
import { boardStyle, keyboardPreview, keyStyle } from "../layout";
import type { Definition, LightControl } from "./definition";
import { ViaDevice, type ViaConnection } from "./device";
import { Keymap, readKeymap, readControl, validateSnapshot, writeLight, type Snapshot } from "./keymap";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(4, "0");
const copyLights = (lights: Map<number, number[]>) => new Map([...lights].map(([id, values]) => [id, [...values]]));
const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const panel = `<section id="viaBinding" aria-label="Key mapping">
  <div class="binding-browser"><div id="viaGroups" role="group" aria-label="Binding categories"></div><div id="viaChoices" role="group" aria-label="Available bindings"></div></div>
  <details><summary>Enter a keycode</summary><label>16-bit keycode <input id="viaCode" type="text" size="8" placeholder="0x0004"></label> <button class="btn" id="viaAssign">Apply</button></details>
</section><section id="viaLightingPanel" hidden><fieldset id="viaLighting"><legend>Lighting</legend><div id="viaLights"></div>
<p class="muted">Lighting is staged with key mappings. Use Write to keyboard, or enable Auto-write.</p></fieldset><div id="viaEffects"></div></section>
<section id="viaPresets" aria-label="Presets" hidden></section>
<section id="viaMacros" aria-label="Macros" hidden></section>
<section id="viaRaw" aria-label="Raw JSON" hidden>
<p class="note">Edit the configuration for this keyboard. Keep its identity, dimensions, protocol, and macro storage size unchanged. Apply JSON to stage your edits, then write them to the keyboard.</p>
<textarea id="viaRawJson" spellcheck="false" aria-label="Configuration JSON"></textarea>
<div class="row"><button class="btn primary" id="viaRawApply">Apply JSON</button><button class="btn" id="viaRawReload">Reload JSON</button></div>
</section>`;

type History = { snapshot: Snapshot; lights: Map<number, number[]>; macros?: MacroBuffer };
export class ViaEditor {
  map?: Keymap;
  device?: ViaConnection;
  private previous?: ViaConnection;
  private offlineBackup = false;
  private backedUp = false;
  private selection = new Set<number>();
  private lights = new Map<number, number[]>();
  private baseLights = new Map<number, number[]>();
  private history: History[] = [];
  private layer = 0;
  private group: Group = "Basic";
  private tab = "keymap";
  private presetPreview?: string;
  private effectPreview?: number;
  private boardLights = new KeyboardLightingPreview();
  private macros?: MacroBuffer;
  private baseMacros?: MacroBuffer;
  private macroMessage = "Read from keyboard to check macro support.";
  private curMacro = 0;
  private rawDirty = false;
  private events = new AbortController();
  private timer = 0;
  private stopped?: AbortController;
  private disposed = false;
  private auto = false;
  private autoError = "";
  private originalTabs: string;
  private originalLayers: string;
  busy = false;
  constructor(readonly board: Definition, readonly download: (text: string, name: string) => void,
    private choose: () => Promise<ViaConnection> = () => ViaDevice.choose(board), readonly simulated = false) {
    this.originalTabs = element("tabs").innerHTML;
    this.originalLayers = element("layerSeg").innerHTML;
    element("panel").innerHTML = panel;
    element("osSeg").hidden = true;
    element("editor").hidden = false;
    element("dropZone").hidden = true;
    element("info").textContent = `${board.name} · ${board.keys.length} keys · VIA · ${hex(board.vendorId)} / ${hex(board.productId)}`;
    const bind = (id: string, type: string, fn: (e: Event) => void) =>
      element(id).addEventListener(type, fn, { signal: this.events.signal });
    bind("readBtn", "click", () => void this.readKeyboard());
    bind("connectBtn", "click", () => void this.toggleConnection());
    bind("writeBtn", "click", () => this.openWriteDialog());
    bind("writeStart", "click", () => void this.writeKeyboard());
    bind("writeCancel", "click", () => { if (this.busy) this.stopped?.abort(); else element<HTMLDialogElement>("writeDlg").close(); });
    bind("writeDlg", "cancel", e => { if (this.busy) e.preventDefault(); });
    bind("readDlg", "cancel", e => { if (this.busy) e.preventDefault(); });
    bind("undoBtn", "click", () => this.undo());
    bind("exportBtn", "click", () => this.exportCurrent());
    bind("autoWrite", "change", () => this.setAutoWrite(element<HTMLInputElement>("autoWrite").checked));
    bind("autoStatus", "click", () => { if (this.autoError) void this.writeKeyboard(true); });
    bind("layerSeg", "click", event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-layer]");
      if (!button) return;
      this.layer = Number(button.dataset.layer);
      this.presetPreview = undefined;
      this.render();
    });
    bind("tabs", "click", event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-tab]");
      if (!button) return;
      this.tab = button.dataset.tab!;
      this.clearPreview();
      this.render();
    });
    bind("keyboard", "click", event => {
      const key = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-index]");
      if (!key) return;
      const index = Number(key.dataset.index);
      const e = event as MouseEvent;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (this.selection.has(index)) this.selection.delete(index); else this.selection.add(index);
      } else this.selection = new Set([index]);
      const snapshot = this.map?.draft;
      if (snapshot && this.selection.size === 1) this.group = bindings(board, snapshot).get(snapshot.layers[this.layer][index])?.group ?? "Basic";
      this.render();
      element("keyboard").querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
    });
    bind("selAll", "click", () => { this.selection = new Set(board.keys.map(k => k.r * board.cols + k.c)); this.render(); });
    bind("selNone", "click", () => { this.selection.clear(); this.render(); });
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
    bind("viaPresets", "click", e => {
      const target = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!target || this.busy) return;
      if (target.dataset.previewPreset) {
        this.presetPreview = target.dataset.previewPreset;
        this.showCandidate();
      } else if (target.dataset.preset) this.applyPreset(target.dataset.preset);
    });
    bind("viaEffects", "click", e => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-preview-effect]");
      if (!button || this.busy) return;
      this.effectPreview = Number(button.dataset.previewEffect);
      this.showCandidate();
    });
    bind("boardPreview", "click", e => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!button || this.busy) return;
      switch (button.dataset.boardPreview) {
        case "motion":
          this.boardLights.toggle();
          button.textContent = this.boardLights.isPaused ? "Play" : "Pause";
          break;
        case "clear":
          this.clearPreview();
          this.render();
          break;
        case "apply":
          if (this.presetPreview) this.applyPreset(this.presetPreview);
          else if (this.effectPreview !== undefined) {
            const effect = this.effectPreview;
            this.clearPreview();
            this.stageLight(2, [effect]);
          }
          break;
      }
    });
    bind("viaRawJson", "input", () => { this.rawDirty = true; });
    bind("viaRawReload", "click", () => { this.rawDirty = false; this.renderRaw(); });
    bind("viaRawApply", "click", () => {
      if (this.busy || !this.map) return;
      try {
        const value: unknown = JSON.parse(element<HTMLTextAreaElement>("viaRawJson").value);
        const snapshot = validateSnapshot(this.board, value);
        if (Object.keys(value as object).some(key => !["format", "vendorId", "productId", "rows", "cols", "protocol", "layers", "lighting", "macros"].includes(key)))
          throw Error("JSON contains fields this keyboard editor does not support.");
        this.map.check(snapshot);
        const physical = new Set(this.board.keys.map(k => k.r * this.board.cols + k.c));
        if (snapshot.layers.some((codes, layer) => codes.some((code, i) => !physical.has(i) && code !== this.map!.draft.layers[layer][i])))
          throw Error("Only physical keys can be remapped; leave unused matrix slots unchanged.");
        this.import(value, false);
        this.rawDirty = false;
        this.renderRaw();
        this.status("JSON applied. Changes are staged.");
      } catch (error) { this.status((error as Error).message); }
    });
    bind("viaMacros", "click", e => this.onMacroClick(e));
    bind("viaMacros", "change", e => this.onMacroChange(e));
    navigator.hid?.addEventListener("disconnect", e => {
      if (!this.device?.hid || (e as HIDConnectionEvent).device !== this.device.hid) return;
      this.device = undefined;
      if (this.map) this.map.ready = false;
      this.render();
      this.status("Keyboard disconnected. Reconnect and read to continue.");
    }, { signal: this.events.signal });
    try { this.auto = localStorage.getItem(this.autoStorageKey) === "1"; } catch { /* storage blocked */ }
    this.status("Open a matching backup to edit offline, or read from the keyboard to begin.");
    this.render();
  }

  private get autoStorageKey() { return this.simulated ? "cerakey.demo.autoWrite" : "cerakey.autoWrite"; }
  get dirty(): boolean { return !!this.map?.changes().length || this.lightChanges().length > 0 || this.macrosDirty; }
  private get macrosDirty() { return !!this.macros && (!macrosEqual(this.macros, this.baseMacros) || this.macros.data.at(-1) !== 0); }
  private lightChanges(all = false) {
    return this.board.lights.filter(c => this.lights.has(c.id) && (all ||
      JSON.stringify(this.lights.get(c.id)) !== JSON.stringify(this.baseLights.get(c.id))));
  }
  private remember() {
    if (!this.map) return;
    this.history.push({ snapshot: structuredClone(this.map.draft), lights: copyLights(this.lights), macros: this.macros && structuredClone(this.macros) });
    if (this.history.length > 80) this.history.shift();
  }
  undo() {
    if (this.busy) return;
    const prev = this.history.pop();
    if (!prev || !this.map) return;
    this.map.draft = prev.snapshot;
    this.lights = prev.lights;
    this.macros = prev.macros;
    this.render();
    this.status("Undone");
    this.scheduleAutoWrite();
  }
  async close(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.boardLights.stop();
    element("boardPreview").hidden = true;
    clearTimeout(this.timer);
    this.events.abort();
    await this.device?.close();
    element("writeBody").onchange = null;
    element("tabs").innerHTML = this.originalTabs;
    element("layerSeg").innerHTML = this.originalLayers;
    element("layerSeg").hidden = element("osSeg").hidden = false;
    element("editorStatus").textContent = "";
    element("exportPlainBtn").hidden = false;
    element("exportBtn").textContent = "Export (encrypted)";
    element<HTMLButtonElement>("selNone").disabled = false;
    element("panel").replaceChildren();
    for (const id of ["writeDlg", "readDlg"]) {
      const dialog = element<HTMLDialogElement>(id);
      if (dialog.open) dialog.close();
    }
  }
  import(value: unknown, askToReplace = true): void {
    const snapshot = validateSnapshot(this.board, value);
    if (this.map) this.map.check(snapshot);
    const lights = new Map<number, number[]>();
    for (const [id, values] of Object.entries(snapshot.lighting ?? {})) {
      const control = this.board.lights.find(c => c.id === Number(id));
      if (!control || !this.validLight(control, values)) throw Error("Invalid lighting in backup.");
      lights.set(control.id, [...values]);
    }
    if (snapshot.macros && this.macros && (snapshot.macros.count !== this.macros.count || snapshot.macros.size !== this.macros.size))
      throw Error("Macro storage differs from the open configuration.");
    if (askToReplace && this.dirty && !confirm("Replace the staged settings with this backup?")) return;
    if (this.map) { this.remember(); this.map.restore(snapshot); }
    else { this.map = new Keymap(this.board, snapshot); this.offlineBackup = true; }
    for (const [id, values] of lights) this.lights.set(id, values);
    if (snapshot.macros) this.macros = structuredClone(snapshot.macros);
    this.status("Backup loaded. Review the settings before writing.");
    this.render();
    this.scheduleAutoWrite();
  }
  private clearPreview() {
    this.presetPreview = this.effectPreview = undefined;
  }

  private showCandidate() {
    this.render();
    const bar = element("boardPreview");
    bar.scrollIntoView?.({ block: "nearest" });
    bar.querySelector<HTMLButtonElement>("[data-board-preview=apply]")?.focus({ preventScroll: true });
  }

  private applyPreset(id: string) {
    if (!this.map || this.busy) return;
    const preset = viaPresets(this.board, this.map.draft, this.lights, this.layer).find(p => p.id === id);
    if (!preset) return;
    this.remember();
    this.clearPreview();
    preset.apply();
    this.render();
    this.status(`Applied ${preset.name}. Changes are staged.`);
    this.scheduleAutoWrite();
  }

  private stageLight(id: number, values: number[]) {
    const control = this.board.lights.find(c => c.id === id);
    if (!control || !this.validLight(control, values)) {
      this.render();
      this.status("Invalid lighting value.");
      return;
    }
    this.remember();
    this.lights.set(id, values);
    this.render();
    this.status("Lighting staged. Select Write to keyboard to apply it.");
    this.scheduleAutoWrite();
  }

  private status(message: string) { element("editorStatus").textContent = message; }
  private snapshot(snapshot = this.map!.draft, lights = this.lights, macros: MacroBuffer | null = this.macros ?? null): Snapshot {
    return { ...snapshot, lighting: Object.fromEntries(lights), macros: macros ? structuredClone(macros) : undefined };
  }
  private export(snapshot: Snapshot, suffix: string, lights = this.lights, macros: MacroBuffer | null = this.macros ?? null) {
    this.download(JSON.stringify(this.snapshot(snapshot, lights, macros), null, 2), this.board.name + "-" + suffix + ".json");
  }
  exportCurrent() { if (this.map) this.export(this.map.draft, "keymap"); }
  private async run(task: () => Promise<void>, message: string) {
    if (this.busy || this.disposed) return;
    this.busy = true;
    this.status(message);
    this.render();
    try { await task(); }
    catch (error) { this.status((error as Error).message); }
    finally { this.busy = false; if (!this.disposed) this.render(); }
  }
  async toggleConnection() {
    await this.run(async () => {
      if (this.device) {
        await this.device.close();
        this.device = undefined;
        if (this.map) this.map.ready = false;
        this.status("Disconnected. Your settings are available offline.");
      } else {
        if (this.previous && (this.simulated || (this.previous.hid && (await navigator.hid.getDevices()).includes(this.previous.hid)))) {
          await this.previous.open();
          this.device = this.previous;
        } else this.device = await this.choose();
        if (this.previous && this.previous !== this.device && this.previous.hid !== this.device.hid && this.dirty) {
          await this.device.close();
          this.device = undefined;
          throw Error("Staged edits belong to another device. Reconnect it or export and reopen the definition.");
        }
        this.status("Connected. Read from keyboard before writing.");
      }
    }, "Connecting…");
  }
  async readKeyboard(initialDevice?: ViaConnection) {
    await this.run(async () => {
      const dlg = element<HTMLDialogElement>("readDlg");
      element("readDescription").textContent = "Reading keymaps, macros, and supported lighting settings. Keep the keyboard connected.";
      element("readClose").hidden = true;
      element("readResult").textContent = "";
      element("readProgress").querySelector<HTMLElement>(".ptext")!.textContent = "Reading keymaps and lighting…";
      element("readProgress").querySelector<HTMLElement>(".bar")!.style.width = "0%";
      dlg.showModal();
      try { await this.read(initialDevice); } finally { dlg.close(); }
    }, "Reading keyboard…");
  }
  private async read(initialDevice?: ViaConnection) {
    let port = initialDevice ?? this.device;
    if (initialDevice) await initialDevice.open();
    if (!port && this.previous && (this.simulated || (this.previous.hid && (await navigator.hid.getDevices()).includes(this.previous.hid)))) {
      await this.previous.open();
      port = this.previous;
    }
    port ??= await this.choose();
    if (this.previous && this.previous !== port && this.previous.hid !== port.hid && this.dirty) {
      await port.close();
      throw Error("Staged edits belong to another device. Reconnect it or export and reopen the definition.");
    }
    if (this.previous !== port) this.backedUp = false;
    this.device = port;
    this.previous = port;
    if (this.map) this.map.ready = false;
    const pendingMacros = this.macrosDirty ? structuredClone(this.macros) : undefined;
    const pendingLights = new Map(this.lightChanges().map(c => [c.id, this.lights.get(c.id)!]));
    const snapshot = await readKeymap(port, this.board, (done, total) => {
      const progress = element("readProgress");
      progress.querySelector<HTMLElement>(".bar")!.style.width = `${90 * done / total}%`;
      progress.querySelector<HTMLElement>(".ptext")!.textContent = `Reading keymaps · ${Math.round(100 * done / total)}%`;
    });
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
    this.autoError = "";
    this.baseLights.clear();
    this.lights = copyLights(pendingLights);
    const missing: string[] = [];
    for (const control of this.board.lights) {
      try {
        element("readProgress").querySelector<HTMLElement>(".ptext")!.textContent = `Reading ${control.label}…`;
        const values = await readControl(port, control);
        this.baseLights.set(control.id, values);
        this.lights.set(control.id, pendingLights.get(control.id) ?? values);
      } catch { missing.push(control.label); }
    }
    this.baseMacros = undefined;
    try {
      const actual = await readMacros(port, snapshot.protocol);
      this.baseMacros = actual;
      this.macros = pendingMacros ?? (actual && structuredClone(actual));
      this.macroMessage = actual ? "" : "The keyboard reports no VIA macro slots.";
    } catch (error) {
      this.macros = pendingMacros;
      this.macroMessage = "Could not read VIA macros: " + (error as Error).message;
    }
    if (this.device !== port) throw Error("Keyboard disconnected.");
    this.status(`Read ${snapshot.layers.length} layer${snapshot.layers.length === 1 ? "" : "s"} using VIA protocol ${snapshot.protocol}.` +
      (missing.length ? " Unavailable lighting controls: " + missing.join(", ") + "." : "") + (this.macroMessage ? " " + this.macroMessage : ""));
  }
  setAutoWrite(on: boolean) {
    this.auto = on;
    this.autoError = "";
    try { localStorage.setItem(this.autoStorageKey, on ? "1" : "0"); } catch { /* storage blocked */ }
    clearTimeout(this.timer);
    this.render();
    if (on) this.scheduleAutoWrite();
  }
  private scheduleAutoWrite() {
    clearTimeout(this.timer);
    this.autoError = "";
    if (!this.auto || !this.device || !this.map?.ready || !this.dirty || this.busy) return;
    this.timer = window.setTimeout(() => void this.writeKeyboard(true), 350);
  }
  openWriteDialog() {
    if (this.busy || !this.device || !this.map?.ready) return;
    element("writeBody").innerHTML = `<p>Write the settings to the connected keyboard.</p>
    <label class="opt"><input type="radio" name="scope" value="changes" checked><span>Only my changes<small>Settings changed since the keyboard was read or last written.</small></span></label>
    <label class="opt"><input type="radio" name="scope" value="all"><span>The whole configuration<small>All key assignments, macros, and available lighting settings.</small></span></label><p id="planSummary"></p>`;
    element("writeBody").onchange = () => this.refreshPlan();
    element("writeResult").textContent = "";
    element("writeProgress").hidden = true;
    element("logBtn").hidden = true;
    element("writeCancel").textContent = "Close";
    this.refreshPlan();
    element<HTMLDialogElement>("writeDlg").showModal();
  }
  private refreshPlan() {
    const summary = document.getElementById("planSummary");
    if (!summary) return;
    const all = this.writeAll();
    const count = (all ? (this.map?.draft.layers.length ?? 0) * this.board.keys.length : this.map?.changes().length ?? 0) + this.lightChanges(all).length + (this.macros && (all || this.macrosDirty) ? 1 : 0);
    summary.textContent = `${count} setting${count === 1 ? "" : "s"} to write. Each change is read back to verify it.`;
    element<HTMLButtonElement>("writeStart").disabled = !count || !this.map?.ready || this.busy;
  }
  private writeAll() { return element("writeBody").querySelector<HTMLInputElement>('input[name="scope"]:checked')?.value === "all"; }
  async writeKeyboard(automatic = false) {
    if (this.busy || !this.device || !this.map?.ready) return;
    clearTimeout(this.timer);
    const all = !automatic && this.writeAll();
    const lights = this.lightChanges(all);
    const macros = this.macros && (all || this.macrosDirty) ? structuredClone(this.macros) : undefined;
    await this.run(async () => {
      this.stopped = new AbortController();
      const progress = element("writeProgress");
      if (!automatic) progress.hidden = false;
      element("writeCancel").textContent = "Stop";
      element("writeBody").querySelectorAll<HTMLInputElement>("input").forEach(i => i.disabled = true);
      try {
        if (!this.backedUp) { this.export(this.map!.base, "before-write", this.baseLights, this.baseMacros ?? null); this.backedUp = true; }
        if (macros) {
          if (!this.baseMacros || this.baseMacros.count !== macros.count || this.baseMacros.size !== macros.size)
            throw Error("Read matching macro storage from the keyboard before writing macros.");
          progress.querySelector<HTMLElement>(".ptext")!.textContent = "Writing and verifying macros…";
          await writeMacros(this.device!, macros, this.stopped.signal);
          this.baseMacros = structuredClone(macros);
          this.macros = structuredClone(macros);
        }
        await this.map!.write(this.device!, { all, signal: this.stopped.signal, progress: (done, total) => {
          progress.querySelector<HTMLElement>(".bar")!.style.width = `${100 * done / total}%`;
          progress.querySelector<HTMLElement>(".ptext")!.textContent = `${done}/${total} keys`;
        } });
        for (const control of lights) {
          if (this.stopped.signal.aborted) throw Error("Write stopped. Read again to check pending changes.");
          const values = this.lights.get(control.id)!;
          await writeLight(this.device!, control, values);
          this.baseLights.set(control.id, [...values]);
        }
        this.autoError = "";
        this.status("Changes written and verified.");
        element("writeResult").textContent = "Done: settings written and verified.";
        progress.querySelector<HTMLElement>(".bar")!.style.width = "100%";
        progress.querySelector<HTMLElement>(".ptext")!.textContent = "Done";
      } catch (error) {
        this.map!.ready = false;
        this.autoError = "Write failed. Read the keyboard again to check pending changes.";
        const message = (error as Error).message + " Read again to check pending changes.";
        element("writeResult").textContent = message;
        throw Error(message);
      } finally {
        this.stopped = undefined;
        element("writeCancel").textContent = "Close";
        element("writeBody").querySelectorAll<HTMLInputElement>("input").forEach(i => i.disabled = false);
      }
    }, "Writing changes…");
  }
  private stage(code: number) {
    if (!this.map || this.busy || !this.selection.size) return;
    this.remember();
    for (const index of this.selection) this.map.draft.layers[this.layer][index] = code;
    this.render();
    this.status("Binding staged. Select Write to keyboard to apply it.");
    this.scheduleAutoWrite();
  }
  private renderToolbar() {
    const connected = !!this.device;
    const available = this.simulated || !!navigator.hid;
    element("devStatus").textContent = connected ? `${this.board.name}${this.simulated ? " (simulated)" : ""} connected` : "No keyboard";
    element("devStatus").classList.toggle("on", connected);
    element("connectBtn").textContent = connected ? "Disconnect" : "Connect keyboard";
    element<HTMLButtonElement>("connectBtn").disabled = this.busy || !available;
    element<HTMLButtonElement>("readBtn").disabled = this.busy || !available;
    element<HTMLButtonElement>("writeBtn").disabled = this.busy || !this.map?.ready || !connected;
    element("exportBtn").textContent = "Export configuration";
    element<HTMLButtonElement>("exportBtn").disabled = this.busy || !this.map;
    element("exportPlainBtn").hidden = true;
    element<HTMLButtonElement>("undoBtn").disabled = this.busy || !this.history.length;
    element<HTMLInputElement>("autoWrite").checked = this.auto;
    element<HTMLInputElement>("autoWrite").disabled = this.busy;
    const status = element("autoStatus");
    status.hidden = !this.auto;
    status.className = "auto-status " + (this.autoError ? "err" : "");
    status.textContent = this.autoError || (this.busy ? "Keyboard busy…" : !connected ? "Waiting for keyboard" : !this.map?.ready ? "Read keyboard to continue" : this.dirty ? "Changes pending…" : "In sync");
    const tabs = [["presets", "Presets"], ["keymap", "Keymap"], ...(this.board.lights.length ? [["lighting", "Lighting"]] : []),
      ...(this.macros ? [["macros", "Macros"]] : []), ["raw", "Raw JSON"]];
    if (!tabs.some(([id]) => id === this.tab)) this.tab = "keymap";
    element("tabs").innerHTML = tabs.map(([id, name]) => `<button data-tab="${id}" class="${this.tab === id ? "on" : ""}">${name}</button>`).join("");
  }
  private validLight(control: LightControl, values: number[]) {
    return values.length === (control.id === 4 ? 2 : 1) && values.every(n => Number.isInteger(n) && n >= control.min && n <= control.max) &&
      (!control.choices || control.choices.some(([, n]) => n === values[0]));
  }
  private render() {
    const map = this.map;
    const layers = element("layerSeg");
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
      button.classList.toggle("on", Number(button.dataset.layer) === this.layer);
      button.disabled = this.busy;
    }
    element("layerSeg").hidden = !map;
    element("layerSeg").setAttribute("role", "group");
    element("layerSeg").setAttribute("aria-label", "Keymap layer");
    const previewSnapshot = map && this.presetPreview ? structuredClone(map.draft) : map?.draft;
    const previewLights = this.presetPreview ? copyLights(this.lights) : this.lights;
    const preset = previewSnapshot && this.presetPreview
      ? viaPresets(this.board, previewSnapshot, previewLights, this.layer).find(p => p.id === this.presetPreview)
      : undefined;
    preset?.apply();
    const options = previewSnapshot ? bindings(this.board, { ...previewSnapshot, macros: this.macros }) : new Map<number, Binding>();
    const grid = document.createElement("div");
    grid.className = "kb-inner";
    grid.style.cssText = boardStyle(this.board.keys);

    for (const key of this.board.keys) {
      const i = key.r * this.board.cols + key.c;
      const addr = key.r + "," + key.c;
      const code = previewSnapshot?.layers[this.layer][i];
      const btn = document.createElement("button");
      btn.className = "key";
      btn.type = "button";
      btn.style.cssText = keyStyle(key);
      btn.dataset.index = String(i);
      btn.dataset.previewKey = `${key.r}:${key.c}`;
      btn.dataset.tone = key.color === "#aaaaaa" ? "modifier" : key.color === "#777777" ? "accent" : "";
      btn.setAttribute("aria-pressed", String(this.selection.has(i)));
      btn.classList.toggle("sel", this.selection.has(i));
      btn.classList.toggle("changed", code !== (preset?.group === "Keymap" ? map?.draft : map?.base)?.layers[this.layer][i]);
      const label = document.createElement("span");
      label.className = "lbl";
      label.textContent = code === undefined ? addr : options.get(code)?.label ?? hex(code);
      btn.append(label);
      if (label.textContent.length > 7) label.classList.add("long");
      if (code !== undefined) {
        const sub = document.createElement("span");
        sub.className = "sub"; sub.textContent = addr; btn.append(sub);
      }
      btn.title = code === undefined ? addr : (options.get(code)?.description ?? "Keycode") + " · " + addr + " · " + hex(code);
      grid.append(btn);
    }
    const keyboard = element("keyboard");
    keyboard.replaceChildren(grid);
    const scene = this.tab === "lighting" || (this.tab === "presets" && preset?.group !== "Keymap")
      ? viaScene(this.board, previewLights, this.effectPreview) : undefined;
    this.boardLights.show(keyboard, this.board.keys, scene);
    const bar = element("boardPreview");
    bar.hidden = !scene && !preset;
    const effect = this.board.lights.find(c => c.id === 2)?.choices?.find(([, id]) => id === this.effectPreview);
    bar.innerHTML = previewBar(preset?.name ?? (this.effectPreview === undefined ? "Current lighting"
      : effect?.[0].replaceAll("_", " ") ?? `Device effect ${this.effectPreview}`),
    this.busy ? undefined : preset ? "Apply preset" : this.effectPreview !== undefined ? "Use effect" : undefined,
    scene, this.boardLights.isPaused, escape);
    const first = [...this.selection][0];
    element("selCount").textContent = this.selection.size === 1
      ? `Selected key ${Math.floor(first / this.board.cols)},${first % this.board.cols}`
      : this.selection.size ? this.selection.size + " selected" : "";
    element<HTMLButtonElement>("selNone").disabled = !this.selection.size;
    this.renderToolbar();
    element("viaBinding").hidden = !map || this.tab !== "keymap";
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
    this.renderPresets();
    this.renderMacros();
    this.renderRaw();
    if (element<HTMLDialogElement>("writeDlg").open && !this.busy) this.refreshPlan();
  }

  private renderLights() {
    const area = element<HTMLFieldSetElement>("viaLighting");
    const panel = element("viaLightingPanel");
    panel.hidden = this.tab !== "lighting";
    area.disabled = this.busy || !this.map;
    if (panel.hidden) return;
    const list = element("viaLights");
    list.replaceChildren();
    if (!this.lights.size) list.textContent = "Read from keyboard to load the supported lighting settings.";
    for (const control of this.board.lights) {
      const values = this.lights.get(control.id);
      const effect = this.lights.get(2)?.[0];
      if (!values || (control.excludedEffects.length && (effect === undefined || control.excludedEffects.includes(effect)))) continue;
      if (control.id === 2 && control.choices) continue;
      const row = document.createElement("label");
      const label = document.createElement("span");
      label.textContent = control.label;
      row.append(label);
      const field = document.createElement("span");
      field.className = "lighting-value";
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
          field.append(output);
        }
      }
      input.id = id;
      input.setAttribute("aria-label", control.label);
      input.onchange = () => {
        if (this.busy) return;
        const next = control.id === 4 ? hueSaturation(input.value, values[0]) : [Number(input.value)];
        this.stageLight(control.id, next);
        document.getElementById(id)?.focus({ preventScroll: true });
      };
      field.append(input);
      row.append(field);
      list.append(row);
    }
    const gallery = element("viaEffects");
    const mode = this.lights.get(2)?.[0];
    const choices = this.board.lights.find(c => c.id === 2)?.choices;
    if (mode === undefined || !choices) {
      gallery.replaceChildren();
      return;
    }
    const effects = choices.map(([name, id]) => ({ name: name.replaceAll("_", " "), id, scene: viaScene(this.board, this.lights, id)! }));
    if (!choices.some(([, id]) => id === mode)) effects.push({ name: `Device effect ${mode}`, id: mode, scene: viaScene(this.board, this.lights, mode)! });
    const activeName = effects.find(effect => effect.id === mode)?.name ?? `Device effect ${mode}`;
    gallery.innerHTML = `<h3 class="effects-heading">Effects <small>Current · ${escape(activeName)}</small></h3><p class="note">Choose an effect to preview it above. The animation is an approximation of the firmware effect.</p>
      ${effectGallery(effects, this.effectPreview ?? mode, escape)}`;
  }

  private renderPresets() {
    const area = element("viaPresets");
    area.hidden = this.tab !== "presets";
    if (area.hidden) return;
    area.replaceChildren();
    if (!this.map) { area.textContent = "Read from keyboard or open a backup to use presets."; return; }
    const presets = viaPresets(this.board, this.map.draft, this.lights, this.layer);
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = `Keymap presets affect layer ${this.layer}. Select a layer above to change where they apply.`;
    area.append(note);
    if (!presets.length) { area.append("No presets match the current bindings and available lighting controls."); return; }
    for (const group of ["Keymap", "Lighting"]) {
      const items = presets.filter(p => p.group === group);
      if (!items.length) continue;
      const section = document.createElement("div");
      section.className = "preset-group";
      const heading = document.createElement("h3");
      heading.textContent = group;
      const grid = document.createElement("div");
      grid.className = "preset-grid";
      for (const preset of items) {
        const card = document.createElement("div");
        card.className = "preset";
        const name = document.createElement("b"); name.textContent = preset.name;
        const description = document.createElement("p"); description.textContent = preset.description;
        const button = document.createElement("button");
        button.className = "btn small primary"; button.textContent = "Apply"; button.dataset.preset = preset.id; button.disabled = this.busy;
        if (preset.group === "Lighting") {
          const previewLights = copyLights(this.lights);
          viaPresets(this.board, this.map.draft, previewLights, this.layer).find(p => p.id === preset.id)?.apply();
          const color = lightingPreview(this.board, previewLights, true);
          card.innerHTML = keyboardPreview(this.board.keys, () => color);
        }
        const preview = document.createElement("button");
        preview.className = "btn small";
        preview.textContent = "Preview";
        preview.dataset.previewPreset = preset.id;
        preview.setAttribute("aria-pressed", String(this.presetPreview === preset.id));
        preview.disabled = this.busy;
        const actions = document.createElement("div");
        actions.className = "preset-actions";
        actions.append(preview, button);
        card.append(name, description, actions);
        grid.append(card);
      }
      section.append(heading, grid);
      area.append(section);
    }
  }
  private renderRaw() {
    element("viaRaw").hidden = this.tab !== "raw";
    const input = element<HTMLTextAreaElement>("viaRawJson");
    input.disabled = element<HTMLButtonElement>("viaRawApply").disabled = this.busy || !this.map;
    element<HTMLButtonElement>("viaRawReload").disabled = this.busy || !this.map;
    if (!this.rawDirty) input.value = this.map ? JSON.stringify(this.snapshot(), null, 2) : "";
  }
  private macroActions(): MacroAction[] { return decodeMacro(splitMacros(this.macros!)[this.curMacro]); }
  private changeMacro(actions: MacroAction[]) {
    if (!this.macros || this.busy) return;
    try {
      const next = replaceMacro(this.macros, this.curMacro, actions);
      this.remember();
      this.macros = next;
      this.render();
      this.status(`Macro M${this.curMacro} staged. Write to keyboard to apply it.`);
      this.scheduleAutoWrite();
    } catch (error) { this.status((error as Error).message); }
  }
  private onMacroChange(e: Event) {
    if (this.busy || !this.macros) return;
    const input = e.target as HTMLInputElement;
    if (input.dataset.actionIndex === undefined) return;
    try {
      const actions = this.macroActions();
      const action = actions[Number(input.dataset.actionIndex)];
      if (action.type === "text") action.value = input.value;
      else action.value = Number(input.value);
      this.changeMacro(actions);
    } catch (error) { this.status((error as Error).message); }
  }
  private onMacroClick(e: Event) {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button || this.busy || !this.macros) return;
    if (button.dataset.slot !== undefined) { this.curMacro = Number(button.dataset.slot); this.renderMacros(); return; }
    if (button.dataset.macroAction === "assign") { this.group = "Macro"; this.stage(macroKeycode(this.map!.draft.protocol, this.curMacro)); return; }
    if (button.dataset.macroAction === "clear") { this.changeMacro([]); return; }
    try {
      const actions = this.macroActions();
      if (button.dataset.remove !== undefined) actions.splice(Number(button.dataset.remove), 1);
      else if (button.dataset.move !== undefined) {
        const from = Number(button.dataset.move);
        const to = from + Number(button.dataset.direction);
        if (to < 0 || to >= actions.length) return;
        [actions[from], actions[to]] = [actions[to], actions[from]];
      } else {
        const action = button.dataset.macroAction;
        if (action === "text") actions.push({ type: "text", value: element<HTMLTextAreaElement>("viaMacroText").value });
        else if (action === "delay") actions.push({ type: "delay", value: Number(element<HTMLInputElement>("viaMacroDelay").value) });
        else if (action === "tap" || action === "down" || action === "up") actions.push({ type: action, value: Number(element<HTMLSelectElement>("viaMacroKey").value) });
        else return;
      }
      this.changeMacro(actions);
    } catch (error) { this.status((error as Error).message); }
  }
  private renderMacros() {
    const area = element("viaMacros");
    area.hidden = this.tab !== "macros";
    if (!this.macros || !this.map) { area.textContent = this.macroMessage; return; }
    this.curMacro = Math.min(this.curMacro, this.macros.count - 1);
    let actions: MacroAction[] = [];
    let error = "";
    try { actions = this.macroActions(); } catch (e) { error = (e as Error).message; }
    const catalog = bindings(this.board, { ...this.map.draft, macros: this.macros });
    const keys = [...catalog].filter(([code, binding]) => code >= 4 && code <= 255 && binding.available);
    const keyOptions = (selected: number) => (keys.some(([code]) => code === selected) ? keys : [...keys, [selected, { label: hex(selected) }] as const])
      .map(([code, binding]) => `<option value="${code}" ${code === selected ? "selected" : ""}>${escape(binding.label)}</option>`).join("");
    const rows = actions.map((action, i) => `<tr><td>${escape(action.type)}</td><td>${action.type === "text"
      ? `<textarea aria-label="Text action ${i + 1}" data-action-index="${i}">${escape(action.value)}</textarea>`
      : action.type === "delay" ? `<label><input aria-label="Delay action ${i + 1}" type="number" min="0" max="9999" value="${action.value}" data-action-index="${i}"> ms</label>`
      : `<select aria-label="Key action ${i + 1}" data-action-index="${i}">${keyOptions(action.value)}</select>`}</td><td><div class="table-actions">
      <button class="btn small" data-move="${i}" data-direction="-1" aria-label="Move action ${i + 1} up">Up</button>
      <button class="btn small" data-move="${i}" data-direction="1" aria-label="Move action ${i + 1} down">Down</button>
      <button class="btn small" data-remove="${i}" aria-label="Remove action ${i + 1}">Remove</button></div></td></tr>`).join("");
    let used = this.macros.size;
    try { used = Math.min(this.macros.size, splitMacros(this.macros).reduce((n, slot) => n + slot.length + 1, 1)); } catch { /* interrupted buffer remains available in Raw JSON */ }
    area.innerHTML = `<fieldset ${this.busy ? "disabled" : ""} class="via-macro-form"><legend>Macros</legend><div class="cols"><div class="card"><div class="macro-list">
      ${Array.from({ length: this.macros.count }, (_, i) => `<button data-slot="${i}" class="${i === this.curMacro ? "on" : ""}">M${i}</button>`).join("")}</div></div>
      <div class="card"><h3>M${this.curMacro}</h3><p class="note">${used} / ${this.macros.size} bytes shared across ${this.macros.count} macro slots. Plays once when its key is pressed.</p>
      ${this.macros.data.at(-1) || this.baseMacros?.data.at(-1) ? `<p class="warnbox">An interrupted write paused macro playback. Write macros successfully to resume.</p>` : ""}
      ${this.macroMessage ? `<p class="note">${escape(this.macroMessage)}</p>` : ""}
      ${error ? `<p class="warnbox">${escape(error)}</p>` : `<div class="table-scroll"><table class="grid"><tr><th>Action</th><th>Value</th><th>Order</th></tr>${rows || `<tr><td colspan="3">No actions yet.</td></tr>`}</table></div>
      <label class="macro-text-label">Text to append<textarea id="viaMacroText" aria-label="Text to append"></textarea></label>
      <button class="btn small" data-macro-action="text">Append text</button>
      <div class="row"><label>Key <select id="viaMacroKey">${keyOptions(4)}</select></label>
      <button class="btn small" data-macro-action="tap">Add tap</button><button class="btn small" data-macro-action="down">Add key down</button><button class="btn small" data-macro-action="up">Add key up</button></div>
      <div class="row"><label>Wait <input id="viaMacroDelay" type="number" min="0" max="9999" value="100"> ms</label><button class="btn small" data-macro-action="delay">Add delay</button></div>`}
      <div class="row"><button class="btn primary" data-macro-action="assign" ${!this.selection.size ? "disabled" : ""}>Assign M${this.curMacro} to selected keys</button>
      <button class="btn danger" data-macro-action="clear">Clear macro</button></div>
      <p class="note">Text follows the host keyboard layout and supports ASCII, tabs, and newlines. Pair key down actions with matching key up actions. Changes use Undo and the shared write controls.</p></div></div></fieldset>`;
  }

}
