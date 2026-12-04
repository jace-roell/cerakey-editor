// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ViaEditor } from "../src/via/editor";
import { parseDefinition } from "../src/via/definition";
import { installDialogs } from "./ui-helpers";
import { ViaDevice } from "../src/via/device";

const board = parseDefinition({ name: "Board", vendorId: 1, productId: 2, matrix: { rows: 2, cols: 2 },
  layouts: { keymap: [["1,1", "0,0"]] }, customKeycodes: [{ name: "Wireless mode" }] });
const backup = { format: "cerakey-via-keymap-v1", vendorId: 1, productId: 2, rows: 2, cols: 2,
  protocol: 12, layers: [[4, 0, 0, 6], [0x7e00, 0, 0, 0xb123]] };
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
let editor: ViaEditor;
const download = vi.fn();
beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(resolve(__dirname, "../index.html"), "utf8");
  installDialogs();
  localStorage.clear();
  editor = new ViaEditor(board, download);
});
afterEach(async () => { await editor.close(); vi.restoreAllMocks(); download.mockClear(); });

it("previews the definition, switches layers in one click and exports an offline remap", () => {
  expect(document.querySelectorAll("#keyboard .key")).toHaveLength(2);
  expect(button("layerSeg").hidden).toBe(true);
  editor.import(backup);
  const layer = document.querySelector<HTMLButtonElement>('#layerSeg [aria-label="Layer 1"]')!;
  layer.click();
  expect(layer.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("#keyboard [data-index='3'] .lbl")?.textContent).toBe("0xB123");
  expect(document.querySelector("#keyboard [data-index='0'] .lbl")?.textContent).toBe("Wireless mode");
  button("selAll").click();
  input("viaCode").value = "0xabcd";
  button("viaAssign").click();
  expect(button("writeBtn").disabled).toBe(true);
  button("exportBtn").click();
  const saved = JSON.parse(download.mock.calls[0][0]);
  expect(saved.layers).toEqual([backup.layers[0], [0xabcd, 0, 0, 0xabcd]]);
  expect(() => editor.import({ ...backup, vendorId: 3 })).toThrow();
  expect(editor.map!.draft.layers).toEqual(saved.layers);
});

it("preserves edits after a failed write, rereads, retries, and exports the original backup once", async () => {
  let code = 6;
  let fail = true;
  const exchange = vi.fn(async (bytes: number[]) => {
    const reply = new Uint8Array(32);
    reply.set(bytes);
    switch (bytes[0]) {
      case 1: reply[2] = 12; break;
      case 0x11: reply[1] = 1; break;
      case 0x12: reply.set([0,4,0,0,0,0,0,code], 4); break;
      case 5: if (fail) throw Error("Timeout"); code = bytes[5]; break;
      case 4: reply[5] = code; break;
      default: throw Error("Unexpected command");
    }
    return reply;
  });
  vi.spyOn(ViaDevice, "choose").mockResolvedValue({ hid: {}, exchange, open: async () => {}, close: async () => {} } as unknown as ViaDevice);
  Object.defineProperty(navigator, "hid", { value: new EventTarget(), configurable: true });
  // The test environment exposes WebHID after the editor starts.
  editor.import({ ...backup, layers: [backup.layers[0]] });
  button("readBtn").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("Read 1 layer"));
  document.querySelector<HTMLButtonElement>("#keyboard [data-index='3']")!.click();
  input("viaCode").value = "10"; button("viaAssign").click();
  button("writeBtn").click();
  button("writeStart").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("Read again"));
  expect(button("writeBtn").disabled).toBe(true);
  expect(editor.map!.changes()).toHaveLength(1);
  fail = false;
  button("readBtn").click();
  await vi.waitFor(() => expect(button("writeBtn").disabled).toBe(false));
  button("writeBtn").click();
  button("writeStart").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("written and verified"));
  expect(code).toBe(10);
  expect(download).toHaveBeenCalledTimes(1);
  expect(JSON.parse(download.mock.calls[0][0]).layers).toEqual([backup.layers[0]]);
});

it("displays RGB Toggle on a key and stages a lighting binding on the selected layer", () => {
  editor.import({ ...backup, layers: [backup.layers[0], [0x7820, 0, 0, 0x7827]] });
  document.querySelector<HTMLButtonElement>('#layerSeg [data-layer="1"]')!.click();
  const key = () => document.querySelector<HTMLButtonElement>('#keyboard [data-index="0"]')!;
  expect(key().querySelector(".lbl")?.textContent).toBe("RGB Toggle");
  key().click();
  expect(document.querySelector("#viaGroups [aria-pressed=true]")?.textContent).toBe("Lighting");
  document.querySelector<HTMLButtonElement>('#viaChoices [data-code="30759"]')!.click();
  expect(key().querySelector(".lbl")?.textContent).toBe("Bright +");
  expect(editor.map!.draft.layers).toEqual([backup.layers[0], [0x7827,0,0,0x7827]]);
  expect(editor.map!.base.layers[1][0]).toBe(0x7820);
});

it("stages lighting until writing, includes it in backups, and hides controls for excluded effects", async () => {
  await editor.close();
  const lights = [
    { id: 2, label: "Effect", min: 0, max: 255, choices: [["Off", 0], ["Solid", 1]] as [string, number][], excludedEffects: [] },
    { id: 4, label: "Color", min: 0, max: 255, excludedEffects: [0] },
  ];
  const values: Record<number, number[]> = { 2: [1], 4: [85, 255] };
  const exchange = vi.fn(async (bytes: number[]) => {
    const reply = new Uint8Array(32);
    reply.set(bytes);
    switch (bytes[0]) {
      case 1: reply[2] = 12; break;
      case 17: reply[1] = 1; break;
      case 18: break;
      case 8: reply.set(values[bytes[2]], 3); break;
      case 7: values[bytes[2]] = bytes.slice(3); break;
      case 9: break;
      default: throw Error("Unexpected command");
    }
    return reply;
  });
  Object.defineProperty(navigator, "hid", { value: new EventTarget(), configurable: true });
  vi.spyOn(ViaDevice, "choose").mockResolvedValue({ hid: {}, exchange, open: async () => {}, close: async () => {} } as unknown as ViaDevice);
  editor = new ViaEditor({ ...board, lights }, download);
  button("readBtn").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("Read 1 layer"));
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="lighting"]')!.click();
  expect(input("viaLight4").value).toBe("#00ff00");
  input("viaLight4").value = "#ff0000";
  input("viaLight4").dispatchEvent(new Event("change"));
  expect(values[4]).toEqual([85, 255]);
  expect(editor.dirty).toBe(true);
  button("exportBtn").click();
  expect(JSON.parse(download.mock.calls.at(-1)![0]).lighting[4]).toEqual([0, 255]);
  button("writeBtn").click();
  button("writeStart").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("written and verified"));
  expect(values[4]).toEqual([0, 255]);
  button("writeCancel").click();
  document.querySelector<HTMLButtonElement>('[data-preview-effect="0"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-board-preview="apply"]')!.click();
  await vi.waitFor(() => expect(document.getElementById("viaLight4")).toBeNull());
  expect(values[2]).toEqual([1]);
  button("undoBtn").click();
  expect(document.querySelector('[data-preview-effect="1"]')?.getAttribute("aria-pressed")).toBe("true");
  expect(input("viaLight4").value).toBe("#ff0000");
  expect(editor.dirty).toBe(false);
});

it("restores lighting offline, preserves it on reread, and validates backups before changing the draft", async () => {
  const { DemoVia } = await import("../src/dev/keyboards");
  const litBoard = { ...board, lights: [{ id: 4, label: "Color", min: 0, max: 255, excludedEffects: [] }] };
  const port = new DemoVia(litBoard);
  await editor.close();
  editor = new ViaEditor(litBoard, download, async () => port, true);
  editor.import({ ...port.snapshot, lighting: { 4: [0, 255] } });
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="lighting"]')!.click();
  expect(input("viaLight4").value).toBe("#ff0000");
  await editor.readKeyboard();
  expect(input("viaLight4").value).toBe("#ff0000");
  expect(port.lights.get(4)).toEqual([145, 255]);
  expect(editor.dirty).toBe(true);
  const desired = structuredClone(editor.map!.draft);
  expect(() => editor.import({ ...desired, lighting: { 4: [999, 255] } })).toThrow("lighting");
  expect(editor.map!.draft).toEqual(desired);
  await editor.writeKeyboard();
  expect(port.lights.get(4)).toEqual([0, 255]);
  expect(editor.dirty).toBe(false);
});

it("supports writing the whole configuration even when nothing has changed", async () => {
  const { DemoVia } = await import("../src/dev/keyboards");
  const port = new DemoVia(board);
  const exchange = vi.spyOn(port, "exchange");
  await editor.close();
  editor = new ViaEditor(board, download, async () => port, true);
  await editor.readKeyboard();
  button("writeBtn").click();
  expect(button("writeStart").disabled).toBe(true);
  const scope = document.querySelector<HTMLInputElement>('input[name="scope"][value="all"]')!;
  scope.checked = true;
  scope.dispatchEvent(new Event("change", { bubbles: true }));
  expect(button("writeStart").disabled).toBe(false);
  button("writeStart").click();
  await vi.waitFor(() => expect(button("editorStatus").textContent).toContain("written and verified"));
  expect(exchange.mock.calls.filter(([bytes]) => bytes[0] === 5)).toHaveLength(8);
  expect(editor.dirty).toBe(false);
});

it("stages compatible presets with undo and keeps unsupported hardware settings out", async () => {
  const { DemoVia, zenDemoDefinition } = await import("../src/dev/keyboards");
  const port = new DemoVia(zenDemoDefinition());
  await editor.close();
  editor = new ViaEditor(port.board, download, async () => port, true);
  await editor.readKeyboard();
  const caps = port.board.keys.find(k => port.snapshot.layers[0][k.r * port.board.cols + k.c] === 57)!;
  const index = caps.r * port.board.cols + caps.c;
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="presets"]')!.click();
  expect(document.querySelector('#tabs [data-tab="performance"]')).toBeNull();
  document.querySelector<HTMLButtonElement>('[data-preset="caps-ctrl"]')!.click();
  expect(editor.map!.draft.layers[0][index]).toBe(224);
  expect(port.snapshot.layers[0][index]).toBe(57);
  button("undoBtn").click();
  expect(editor.map!.draft.layers[0][index]).toBe(57);
  expect(editor.dirty).toBe(false);
});

it("validates raw JSON atomically, writes its changes, and preserves hardware identity and matrix holes", async () => {
  const { DemoVia, zenDemoDefinition } = await import("../src/dev/keyboards");
  const port = new DemoVia(zenDemoDefinition());
  await editor.close();
  editor = new ViaEditor(port.board, download, async () => port, true);
  await editor.readKeyboard();
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="raw"]')!.click();
  const raw = input("viaRawJson");
  const original = JSON.parse(raw.value);
  raw.value = JSON.stringify({ ...original, vendorId: 12 });
  button("viaRawApply").click();
  expect(button("editorStatus").textContent).toContain("invalid or belongs");
  expect(editor.dirty).toBe(false);
  const invalid = structuredClone(original);
  invalid.layers[0][0] = 5;
  invalid.lighting[4] = [999,255];
  raw.value = JSON.stringify(invalid);
  button("viaRawApply").click();
  expect(button("editorStatus").textContent).toContain("lighting");
  expect(editor.map!.draft.layers[0][0]).toBe(41);
  const holes = structuredClone(original);
  const occupied = new Set(port.board.keys.map(k => k.r * port.board.cols + k.c));
  const hole = holes.layers[0].findIndex((_: number, i: number) => !occupied.has(i));
  holes.layers[0][hole] = 5;
  raw.value = JSON.stringify(holes);
  button("viaRawApply").click();
  expect(button("editorStatus").textContent).toContain("unused matrix");
  const desired = structuredClone(original);
  desired.layers[0][0] = 5;
  desired.lighting[4] = [0,255];
  raw.value = JSON.stringify(desired);
  button("viaRawApply").click();
  expect(editor.map!.draft.layers[0][0]).toBe(5);
  expect(port.snapshot.layers[0][0]).toBe(41);
  await editor.writeKeyboard();
  expect(port.snapshot.layers[0][0]).toBe(5);
  expect(port.lights.get(4)).toEqual([0,255]);
  button("undoBtn").click();
  expect(editor.map!.draft.layers[0][0]).toBe(41);
});

it("edits macros, assigns an unused slot, backs up original macros, and auto-writes undo", async () => {
  const { DemoVia, zenDemoDefinition } = await import("../src/dev/keyboards");
  const { decodeMacro, splitMacros, readMacros } = await import("../src/via/macros");
  const port = new DemoVia(zenDemoDefinition());
  await editor.close();
  editor = new ViaEditor(port.board, download, async () => port, true);
  await editor.readKeyboard();
  document.querySelector<HTMLButtonElement>('#keyboard [data-index="0"]')!.click();
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="macros"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-slot="2"]')!.click();
  input("viaMacroText").value = "Hello\n";
  document.querySelector<HTMLButtonElement>('[data-macro-action="text"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-macro-action="assign"]')!.click();
  expect(editor.map!.draft.layers[0][0]).toBe(0x7702);
  expect(port.macroData.every(n => n === 0)).toBe(true);
  await editor.writeKeyboard();
  const saved = (await readMacros(port, 12))!;
  expect(decodeMacro(splitMacros(saved)[2])).toEqual([{ type: "text", value: "Hello\n" }]);
  const before = JSON.parse(download.mock.calls[0][0]);
  expect(before.macros.data.every((n: number) => n === 0)).toBe(true);
  editor.setAutoWrite(true);
  input("viaMacroText").value = "!";
  document.querySelector<HTMLButtonElement>('[data-macro-action="text"]')!.click();
  await vi.waitFor(() => expect(editor.dirty).toBe(false));
  expect(decodeMacro(splitMacros((await readMacros(port, 12))!)[2])).toEqual([{ type: "text", value: "Hello\n!" }]);
  button("undoBtn").click();
  await vi.waitFor(() => expect(editor.dirty).toBe(false));
  expect(decodeMacro(splitMacros((await readMacros(port, 12))!)[2])).toEqual([{ type: "text", value: "Hello\n" }]);
});

it("preserves pending macros through a failed write and reread before retrying", async () => {
  const { DemoVia, zenDemoDefinition } = await import("../src/dev/keyboards");
  const { decodeMacro, splitMacros, readMacros } = await import("../src/via/macros");
  const port = new DemoVia(zenDemoDefinition());
  await editor.close();
  editor = new ViaEditor(port.board, download, async () => port, true);
  await editor.readKeyboard();
  document.querySelector<HTMLButtonElement>('#tabs [data-tab="macros"]')!.click();
  input("viaMacroText").value = "x".repeat(90);
  document.querySelector<HTMLButtonElement>('[data-macro-action="text"]')!.click();
  const exchange = port.exchange.bind(port);
  const spy = vi.spyOn(port, "exchange").mockImplementation(bytes => bytes[0] === 15 && bytes[2] === 28
    ? Promise.reject(Error("USB disconnected")) : exchange(bytes));
  await editor.writeKeyboard();
  expect(editor.dirty).toBe(true);
  expect(editor.map!.ready).toBe(false);
  expect(port.macroData.at(-1)).toBe(255);
  spy.mockRestore();
  await editor.readKeyboard();
  expect(editor.map!.ready).toBe(true);
  expect(editor.dirty).toBe(true);
  expect(button("viaMacros").textContent).toContain("paused macro playback");
  await editor.writeKeyboard();
  expect(editor.dirty).toBe(false);
  expect(decodeMacro(splitMacros((await readMacros(port, 12))!)[0])).toEqual([{ type: "text", value: "x".repeat(90) }]);
});

it("explains disabled macros while keeping presets and raw JSON available", async () => {
  const { DemoVia, zenDemoDefinition } = await import("../src/dev/keyboards");
  const port = new DemoVia(zenDemoDefinition());
  port.macroCount = 0;
  await editor.close();
  editor = new ViaEditor(port.board, download, async () => port, true);
  await editor.readKeyboard();
  expect(document.querySelector('#tabs [data-tab="macros"]')).toBeNull();
  expect(document.querySelector('#tabs [data-tab="raw"]')).not.toBeNull();
  expect(document.querySelector('#tabs [data-tab="presets"]')).not.toBeNull();
  expect(button("editorStatus").textContent).toContain("no VIA macro slots");
});
