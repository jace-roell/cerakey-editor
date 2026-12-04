import { LAYOUT, FN1 } from "../config";
import type { KeyboardConnection } from "../hid/device";
import { emptyKey } from "../hid/reader";
import type { KeyboardConfig } from "../types";
import type { Definition } from "../via/definition";
import type { ViaConnection } from "../via/device";
import type { Snapshot } from "../via/keymap";
import { SimKeyboard } from "./peak";

const ansi = [
  [41,30,31,32,33,34,35,36,37,38,39,45,46,42],
  [43,20,26,8,21,23,28,24,12,18,19,47,48,49],
  [57,4,22,7,9,10,11,13,14,15,51,52,40],
  [225,29,27,6,25,5,17,16,54,55,56,229],
  [224,227,226,44,230,231,FN1,228],
];

export function peakDemoConfig(): KeyboardConfig {
  const keyboards = Array.from({ length: 6 }, (_, r) => Array.from({ length: 21 }, (_, c) => emptyKey(r, c)));
  const columns = new Map<number, number>();
  for (const { r, c } of LAYOUT) {
    const index = columns.get(r) ?? 0;
    columns.set(r, index + 1);
    const key = keyboards[r][c];
    const code = ansi[r - 1][index];
    key.keyValue = code;
    key.performance.normalPress = 2;
    key.performance.rtFirstTouch = 0.2;
    key.performance.rtPress = key.performance.rtRelease = 0.2;
    for (const os of ["win", "mac"] as const) for (const l of ["fn0", "fn1", "fn2", "fn3"] as const) {
      key.customKeys[os][l] = { keyValue: code, bindKeyValue: l === "fn0" ? code : 1, defaultKeycode: l === "fn0" ? code : 1 };
    }
  }
  return {
    keyboards, version: "v2", firmwareVersion: "simulated", protocolVersion: { mainVersion: 1, subVersion: 3 },
    system: { keyboardName: "Peak60 (simulated)", vid: 7334, pid: 20481, currentKeyboardSystem: "WIN" },
    macro: { v2list: Array.from({ length: 16 }, (_, macroId) => ({ name: `M${macroId}`, macroId, mode: 0, valid: false, actNum: 0, repNum: 1, data: [] })) },
    v2light: { Keyboard: { light: { area: "Keyboard", open: "Open", mode: 0, luminance: 70, speed: 50, direction: "Forward", selectStaticColor: 0 },
      area: "Keyboard", lamp: "SingleLighting", customLight: keyboards.map(row => row.map(() => ({ R: 70, G: 140, B: 255, isCustom: false }))) } },
  };
}

export class DemoPeak implements KeyboardConnection {
  readonly simulated = true;
  readonly name = "Peak60 (simulated)";
  readonly vendorId = 7334;
  readonly productId = 20481;
  onTraffic: KeyboardConnection["onTraffic"] = null;
  readonly keyboard = SimKeyboard.from(peakDemoConfig());
  private connected = true;
  async open() { this.connected = true; }
  async close() { this.connected = false; }
  async info() { return { protocol: "1.3", appVersion: "simulated", sn: "DEMO" }; }
  async send(packet: Uint8Array) {
    if (!this.connected) throw Error("Simulated keyboard disconnected.");
    this.onTraffic?.("out", packet);
    const reply = await this.keyboard.send(packet);
    this.onTraffic?.("in", reply);
    return reply;
  }
}

/** An illustrative 75% layout, not a replacement for a vendor's hardware definition. */
export function zenDemoDefinition(): Definition {
  const widths = [Array(16).fill(1), [...Array(13).fill(1), 2, 1], [1.5, ...Array(12).fill(1), 1.5, 1],
    [1.75, ...Array(11).fill(1), 2.25, 1], [2.25, ...Array(10).fill(1), 1.75, 1, 1], [1.25,1.25,1.25,6.25,1,1,1,1,1,1]];
  const keys = widths.flatMap((row, r) => {
    let x = 0;
    return row.map((w, c) => { const key = { r, c, x, y: r === 0 ? 0 : r + 0.25, w, h: 1 }; x += w; return key; });
  });
  return { name: "ZEN75 sample", vendorId: 0xffff, productId: 0x75, rows: 6, cols: 16, keys,
    customCodes: [], keycodeModules: ["qmk_rgb_matrix_keycodes"], lights: [
      { id: 1, label: "Brightness", min: 0, max: 255, excludedEffects: [] },
      { id: 2, label: "Effect", min: 0, max: 255, choices: [["Off", 0], ["Solid", 1], ["Cycle", 2]], excludedEffects: [] },
      { id: 3, label: "Speed", min: 0, max: 255, excludedEffects: [0, 1] },
      { id: 4, label: "Color", min: 0, max: 255, excludedEffects: [0, 2] },
    ] };
}

export class DemoVia implements ViaConnection {
  readonly simulated = true;
  readonly snapshot: Snapshot;
  readonly lights = new Map<number, number[]>();
  macroCount = 16;
  macroData = new Array<number>(1024).fill(0);
  private connected = true;
  constructor(readonly board: Definition) {
    const layers = Array.from({ length: 4 }, () => Array(board.rows * board.cols).fill(1));
    for (const [i, key] of board.keys.entries()) layers[0][key.r * board.cols + key.c] = i === 0 ? 41 : 4 + (i - 1) % 26;
    if (board.vendorId === 0xffff && board.productId === 0x75) {
      const sample = [
        [41,58,59,60,61,62,63,64,65,66,67,68,69,76,74,75],
        [53,30,31,32,33,34,35,36,37,38,39,45,46,42,78],
        [43,20,26,8,21,23,28,24,12,18,19,47,48,49,76],
        [57,4,22,7,9,10,11,13,14,15,51,52,40,77],
        [225,29,27,6,25,5,17,16,54,55,56,229,82,78],
        [224,227,226,44,230,0x5221,228,80,81,79],
      ];
      for (const { r, c } of board.keys) layers[0][r * board.cols + c] = sample[r][c];
    } else {
      const last = board.keys.at(-1)!;
      layers[0][last.r * board.cols + last.c] = 0x5221;
    }
    this.snapshot = { format: "cerakey-via-keymap-v1", vendorId: board.vendorId, productId: board.productId, rows: board.rows, cols: board.cols, protocol: 12, layers };
    for (const control of board.lights) this.lights.set(control.id, control.id === 4 ? [145, 255] :
      [control.choices?.find(([, v]) => v > 0)?.[1] ?? Math.round((control.min + control.max) / 2)]);
  }
  async open() { this.connected = true; }
  async close() { this.connected = false; }
  async exchange(bytes: number[]) {
    if (!this.connected) throw Error("Simulated keyboard disconnected.");
    const reply = new Uint8Array(32);
    reply.set(bytes);
    const layers = this.snapshot.layers;
    switch (bytes[0]) {
      case 1: reply[2] = 12; break;
      case 0x0c: reply[1] = this.macroCount; break;
      case 0x0d: reply[1] = this.macroData.length >> 8; reply[2] = this.macroData.length & 255; break;
      case 0x0e: {
        const offset = bytes[1] << 8 | bytes[2];
        reply.set(this.macroData.slice(offset, offset + bytes[3]), 4); break;
      }
      case 0x0f: {
        const offset = bytes[1] << 8 | bytes[2];
        this.macroData.splice(offset, bytes[3], ...bytes.slice(4, 4 + bytes[3])); break;
      }
      case 0x11: reply[1] = layers.length; break;
      case 0x12: {
        const offset = (bytes[1] << 8 | bytes[2]) / 2;
        const codes = layers.flat();
        for (let i = 0; i < bytes[3] / 2; i++) { reply[4 + i * 2] = codes[offset + i] >> 8; reply[5 + i * 2] = codes[offset + i] & 255; }
        break;
      }
      case 4: { const code = layers[bytes[1]][bytes[2] * this.board.cols + bytes[3]]; reply[4] = code >> 8; reply[5] = code & 255; break; }
      case 5: layers[bytes[1]][bytes[2] * this.board.cols + bytes[3]] = bytes[4] << 8 | bytes[5]; break;
      case 8: {
        const values = this.lights.get(bytes[2])!;
        const max = this.board.lights.find(c => c.id === bytes[2])!.max;
        reply.set(bytes[2] === 1 ? [Math.ceil(values[0] * 255 / max)] : values, 3); break;
      }
      case 7: {
        const control = this.board.lights.find(c => c.id === bytes[2])!;
        this.lights.set(control.id, control.id === 1 ? [Math.round(bytes[3] * control.max / 255)] : bytes.slice(3)); break;
      }
      case 9: break;
      default: throw Error(`Unsupported simulated VIA command ${bytes[0]}`);
    }
    return reply;
  }
}
