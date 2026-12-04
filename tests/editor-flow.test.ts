// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { installDialogs } from "./ui-helpers";

const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
const setAuto = (on: boolean) => {
  el<HTMLInputElement>("autoWrite").checked = on;
  el("autoWrite").dispatchEvent(new Event("change"));
};
const stage = (code: number) => {
  click('#keyboard [data-index="0"]');
  el<HTMLInputElement>("viaCode").value = String(code);
  el("viaAssign").click();
};
const waitRead = () => vi.waitFor(() => expect(el("editorStatus").textContent).toContain("Read 4 layers"));
const waitWrite = () => vi.waitFor(() => {
  expect(el("editorStatus").textContent).toBe("Changes written and verified.");
  expect(el<HTMLButtonElement>("readBtn").disabled).toBe(false);
});

it("uses the shared editor for both simulated boards, supports auto-write and undo, and exits without USB access", async () => {
  document.documentElement.innerHTML = readFileSync(resolve(__dirname, "../index.html"), "utf8");
  installDialogs();
  localStorage.clear();
  // Developer mode must also work in browsers without WebHID.
  Reflect.deleteProperty(navigator, "hid");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  await import("../src/main");
  el<HTMLSelectElement>("demoBoard").value = "zen75";
  el("demoStart").click();
  await waitRead();
  expect(el("demoBanner").hidden).toBe(false);
  expect(el("editor").hidden).toBe(false);
  expect(el("osSeg").hidden).toBe(true);
  expect([...document.querySelectorAll<HTMLButtonElement>("#tabs button")].map(b => b.dataset.tab)).toEqual(["presets", "keymap", "lighting", "macros", "raw"]);
  expect(el("devStatus").textContent).toContain("simulated");
  expect(document.getElementById("viaEditor")).toBeNull();
  click('#tabs [data-tab="presets"]');
  click('[data-preview-preset="caps-ctrl"]');
  expect(el("boardPreview").textContent).toContain("Caps Lock to Ctrl");
  expect(document.querySelector('#keyboard [data-preview-key="3:0"]')?.classList.contains("changed")).toBe(true);
  el("writeBtn").click();
  expect(el<HTMLButtonElement>("writeStart").disabled).toBe(true);
  el("writeCancel").click();
  click('[data-board-preview="clear"]');
  click('#tabs [data-tab="lighting"]');
  click('[data-preview-effect="31"]');
  expect(el("boardPreview").textContent).toContain("Simulated key presses");
  expect(document.querySelectorAll('[data-preview-effect="31"] .effect-sample i')).toHaveLength(24);
  click('[data-board-preview="apply"]');
  expect(el("editorStatus").textContent).toContain("Lighting staged");
  el("undoBtn").click();
  expect(document.querySelector('[data-preview-effect="1"]')?.getAttribute("aria-pressed")).toBe("true");
  click('#tabs [data-tab="keymap"]');
  expect(el("boardPreview").hidden).toBe(true);
  stage(5);
  el("writeBtn").click();
  expect(el<HTMLDialogElement>("writeDlg").open).toBe(true);
  expect(el("planSummary").textContent).toContain("1 setting");
  el("writeStart").click();
  await waitWrite();
  el("writeCancel").click();
  setAuto(true);
  stage(6);
  await waitWrite();
  expect(document.querySelector('#keyboard [data-index="0"] .lbl')?.textContent).toBe("C");
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
  await waitWrite();
  expect(document.querySelector('#keyboard [data-index="0"] .lbl')?.textContent).toBe("B");
  expect(localStorage.getItem("cerakey.autoWrite")).toBeNull();
  setAuto(false);
  el("connectBtn").click();
  await vi.waitFor(() => expect(el("devStatus").textContent).toBe("No keyboard"));
  el("connectBtn").click();
  await vi.waitFor(() => expect(el("devStatus").textContent).toContain("connected"));
  el("readBtn").click();
  await waitRead();
  expect(document.querySelector('#keyboard [data-index="0"] .lbl')?.textContent).toBe("B");

  // An imported hardware layout remains simulated while developer mode is active.
  Object.defineProperty(el("fileInput"), "files", { configurable: true, value: [{ name: "custom.json", text: async () => JSON.stringify({
    name: "Custom VIA board", vendorId: 1, productId: 2, matrix: { rows: 1, cols: 2 }, layouts: { keymap: [["0,0", "0,1"]] },
  }) }] });
  el("fileInput").dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(el("info").textContent).toContain("Custom VIA board"));
  expect([...document.querySelectorAll<HTMLButtonElement>("#tabs button")].map(b => b.dataset.tab)).toEqual(["presets", "keymap", "raw"]);
  el("readBtn").click();
  await waitRead();
  expect(document.querySelectorAll("#keyboard .key")).toHaveLength(2);
  expect(el("devStatus").textContent).toContain("simulated");

  // Reusing the same shell must restore Peak60-only tools and remove VIA listeners.
  el<HTMLSelectElement>("demoBoard").value = "peak60";
  el("demoStart").click();
  await vi.waitFor(() => expect(el("info").textContent).toContain("Peak60"));
  expect(el("osSeg").hidden).toBe(false);
  expect(document.querySelectorAll("#keyboard .key")).toHaveLength(61);
  expect(document.querySelector('#tabs [data-tab="performance"]')).not.toBeNull();
  click('#tabs [data-tab="presets"]');
  click('[data-preview-preset="synthwave"]');
  expect(el("boardPreview").textContent).toContain("Synthwave");
  expect(document.querySelectorAll("#keyboard .swatch:not([hidden])")).toHaveLength(61);
  el("writeBtn").click();
  expect(el<HTMLButtonElement>("writeStart").disabled).toBe(true);
  el("writeCancel").click();
  click('#tabs [data-tab="lighting"]');
  click('[data-preview-effect="1"]');
  expect(el("boardPreview").textContent).toContain("Simulated key presses");
  click('[data-board-preview="apply"]');
  expect(el("panel").textContent).toContain("Current effect · Ripple");
  el("undoBtn").click();
  click('#tabs [data-tab="performance"]');
  document.querySelector<HTMLElement>('#keyboard [data-id="1-1"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup"));
  document.querySelector<HTMLInputElement>('[data-pf="normalPress"]')!.value = "1.25";
  click('[data-act="perfApply"]');
  el("writeBtn").click();
  expect(el("writeBody").textContent).toContain("Actuation / RT");
  el("writeStart").click();
  await vi.waitFor(() => expect(el("writeResult").textContent).toContain("acknowledged"));
  el("writeCancel").click();
  el("readBtn").click();
  await vi.waitFor(() => expect(el<HTMLDialogElement>("readDlg").open).toBe(false));
  document.querySelector<HTMLElement>('#keyboard [data-id="1-1"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup"));
  expect(document.querySelector<HTMLInputElement>('[data-pf="normalPress"]')!.value).toBe("1.25");
  el("selNone").click();
  expect(document.querySelectorAll("#keyboard .sel")).toHaveLength(0);
  el("demoExit").click();
  await vi.waitFor(() => expect(el("demoBanner").hidden).toBe(true));
  expect(el("dropZone").hidden).toBe(false);
  expect(el<HTMLButtonElement>("writeBtn").disabled).toBe(true);
  vi.restoreAllMocks();
});

it("connects a recognized wired ZEN75 through the shared picker without a layout file", async () => {
  vi.resetModules();
  document.documentElement.innerHTML = readFileSync(resolve(__dirname, "../index.html"), "utf8");
  installDialogs();
  localStorage.clear();
  const { DemoVia } = await import("../src/dev/keyboards");
  const { zen75 } = await import("../src/via/zen75");
  const port = new DemoVia(zen75);
  const reports = new EventTarget();
  const keyboard = Object.assign(reports, {
    vendorId: 0x36b0,
    productId: 0x3118,
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
    opened: false,
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    async sendReport(_reportId: number, bytes: Uint8Array) {
      const reply = await port.exchange([...bytes]);
      const report = Object.assign(new Event("inputreport"), { reportId: 0, data: new DataView(reply.buffer) });
      reports.dispatchEvent(report);
    },
  });
  const requestDevice = vi.fn(async () => [keyboard]);
  const hid = Object.assign(new EventTarget(), { getDevices: async () => [], requestDevice });
  Object.defineProperty(navigator, "hid", { configurable: true, value: hid });
  await import("../src/main");
  // Startup checks existing permissions before the first explicit connection.
  await new Promise(resolve => setTimeout(resolve, 0));
  el("connectBtn").click();
  await waitRead();
  expect(requestDevice).toHaveBeenCalledTimes(1);
  expect(requestDevice).toHaveBeenCalledWith({ filters: expect.arrayContaining([
    { vendorId: 0x36b0, productId: 0x3118, usagePage: 0xff60, usage: 0x61 },
    { vendorId: 7334, productId: 20481, usagePage: 0xffb0, usage: 1 },
  ]) });
  expect(document.querySelectorAll("#keyboard .key")).toHaveLength(84);
  expect(document.querySelector('#keyboard [data-index="85"] .lbl')).not.toBeNull();
  expect(el("demoBanner").hidden).toBe(true);
  click('#tabs [data-tab="presets"]');
  const ocean = document.querySelector('[data-preset="ocean"]')!.closest(".preset")!;
  expect(ocean.querySelectorAll(".mini-kb i")).toHaveLength(84);
  click('[data-preset="ocean"]');
  expect(port.lights.get(1)).toEqual([64]);
  click('#tabs [data-tab="lighting"]');
  expect(document.querySelectorAll("#keyboard .swatch")).toHaveLength(84);
  Reflect.deleteProperty(navigator, "hid");
});
