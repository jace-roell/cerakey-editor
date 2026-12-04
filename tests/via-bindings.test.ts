import { expect, it } from "vitest";
import { bindings } from "../src/via/bindings";
import { colorHex, hueSaturation } from "../src/via/color";
import { parseDefinition } from "../src/via/definition";
import type { Snapshot } from "../src/via/keymap";

const board = parseDefinition({ name: "Test", vendorId: 1, productId: 2, matrix: { rows: 1, cols: 1 },
  layouts: { keymap: [["0,0"]] }, keycodes: ["qmk_lighting"], customKeycodes: [{ name: "Mode" }] });
const snapshot: Snapshot = { format: "cerakey-via-keymap-v1", vendorId: 1, productId: 2,
  rows: 1, cols: 1, protocol: 12, layers: [[0x7702]] };

it("uses the negotiated VIA macro and custom ranges", () => {
  const v12 = bindings(board, snapshot);
  const v11 = bindings(board, { ...snapshot, protocol: 11 });
  expect(v12.get(0x7702)?.label).toBe("M2");
  expect(v11.get(0x7702)?.label).toBe("M0");
  expect(v12.get(0x7e00)?.label).toBe("Mode");
  expect(v11.get(0x7f00)?.label).toBe("Mode");
  expect(v11.get(0x7842)).toBeUndefined();
  expect(v12.get(0x7820)).toMatchObject({ label: "RGB Toggle", available: true });
  expect(v12.get(0x7842)?.available).toBe(false);
  expect(v12.get(0xffff)).toBeUndefined();
});

it("preserves hue for gray colors and keeps brightness separate", () => {
  expect(colorHex([0,255])).toBe("#ff0000");
  expect(colorHex([85,255])).toBe("#00ff00");
  expect(hueSaturation("#000080", 99)).toEqual([170,255]);
  expect(hueSaturation("#ffffff", 27)).toEqual([27,0]);
  expect(hueSaturation(colorHex([59,128]), 0)).toEqual([59,128]);
});
