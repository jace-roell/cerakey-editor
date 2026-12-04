// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ViaEditor } from "../src/via/editor";
import { parseDefinition } from "../src/via/definition";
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
  editor = new ViaEditor(board, download);
});
afterEach(async () => { await editor.close(); vi.restoreAllMocks(); download.mockClear(); });

it("previews the definition, switches layers in one click and exports an offline remap", () => {
  expect(document.querySelectorAll("#viaBoard .key")).toHaveLength(2);
  expect(button("viaLayerField").hidden).toBe(true);
  editor.import(backup);
  const layer = document.querySelector<HTMLButtonElement>('#viaLayers [aria-label="Layer 1"]')!;
  layer.click();
  expect(layer.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("#viaBoard [data-index='3'] .lbl")?.textContent).toBe("0xB123");
  expect(document.querySelector("#viaBoard [data-index='0'] .lbl")?.textContent).toBe("Wireless mode");
  button("viaAll").click();
  input("viaCode").value = "0xabcd";
  button("viaAssign").click();
  expect(button("viaWrite").disabled).toBe(true);
  button("viaExport").click();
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
  vi.spyOn(ViaDevice, "choose").mockResolvedValue({ hid: {}, exchange } as unknown as ViaDevice);
  Object.defineProperty(navigator, "hid", { value: new EventTarget(), configurable: true });
  // The test environment exposes WebHID after the editor starts.
  editor.import({ ...backup, layers: [backup.layers[0]] });
  button("viaRead").click();
  await vi.waitFor(() => expect(button("viaStatus").textContent).toContain("Read 1 layer"));
  document.querySelector<HTMLButtonElement>("#viaBoard [data-index='3']")!.click();
  input("viaCode").value = "10"; button("viaAssign").click();
  button("viaWrite").click();
  await vi.waitFor(() => expect(button("viaStatus").textContent).toContain("Read again"));
  expect(button("viaWrite").disabled).toBe(true);
  expect(editor.map!.changes()).toHaveLength(1);
  fail = false;
  button("viaRead").click();
  await vi.waitFor(() => expect(button("viaWrite").disabled).toBe(false));
  button("viaWrite").click();
  await vi.waitFor(() => expect(button("viaStatus").textContent).toContain("written and verified"));
  expect(code).toBe(10);
  expect(download).toHaveBeenCalledTimes(1);
  expect(JSON.parse(download.mock.calls[0][0]).layers).toEqual([backup.layers[0]]);
});

it("displays RGB Toggle on a key and stages a lighting binding on the selected layer", () => {
  editor.import({ ...backup, layers: [backup.layers[0], [0x7820, 0, 0, 0x7827]] });
  document.querySelector<HTMLButtonElement>('#viaLayers [data-layer="1"]')!.click();
  const key = () => document.querySelector<HTMLButtonElement>('#viaBoard [data-index="0"]')!;
  expect(key().querySelector(".lbl")?.textContent).toBe("RGB Toggle");
  key().click();
  expect(document.querySelector("#viaGroups [aria-pressed=true]")?.textContent).toBe("Lighting");
  document.querySelector<HTMLButtonElement>('#viaChoices [data-code="30759"]')!.click();
  expect(key().querySelector(".lbl")?.textContent).toBe("Bright +");
  expect(editor.map!.draft.layers).toEqual([backup.layers[0], [0x7827,0,0,0x7827]]);
  expect(editor.map!.base.layers[1][0]).toBe(0x7820);
});

it("writes a color swatch and hides it for an excluded effect", async () => {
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
  vi.spyOn(ViaDevice, "choose").mockResolvedValue({ hid: {}, exchange } as unknown as ViaDevice);
  editor = new ViaEditor({ ...board, lights }, download);
  button("viaRead").click();
  await vi.waitFor(() => expect(button("viaSettings").hidden).toBe(false));
  button("viaSettings").click();
  expect(input("viaLight4").value).toBe("#00ff00");
  input("viaLight4").value = "#ff0000";
  input("viaLight4").dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(button("viaStatus").textContent).toContain("Color saved"));
  expect(values[4]).toEqual([0, 255]);
  input("viaLight2").value = "0";
  input("viaLight2").dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(document.getElementById("viaLight4")).toBeNull());
  expect(values[2]).toEqual([0]);
});
