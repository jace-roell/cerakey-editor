import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boardStyle, peak60Layout } from "../src/layout";
import { parseDefinition } from "../src/via/definition";
import { matchesVia, type ViaPort } from "../src/via/device";
import { zen75 } from "../src/via/zen75";
import { Keymap, readKeymap, readLight, validateSnapshot, writeLight } from "../src/via/keymap";

const layout = {
  name: "Test 75", vendorId: "0x36B0", productId: "0x3118", matrix: { rows: 6, cols: 16 },
  layouts: { keymap: [[{ a: 7, t: "#222222" }, "0,0", { x: 0.25 }, "0,1"], [{ w: 2 }, "3,14"], ["2,14"], [{ w: 6.25 }, "5,5"]] },
};
const board = parseDefinition(layout);
class SimVia implements ViaPort {
  calls: number[][] = [];
  version = 12;
  count = 4;
  words = new Uint16Array(384).map((_, i) => 0xa000 + i);
  lights = [[127], [24], [255], [128, 255]];
  async exchange(bytes: number[]) {
    this.calls.push(bytes.slice());
    const [cmd, a, b, c] = bytes;
    const reply = new Uint8Array(32);
    reply.set(bytes);
    const index = 96 * a + 16 * b + c;
    switch (cmd) {
      case 1: reply[2] = this.version; break;
      case 0x11: reply[1] = this.count; break;
      case 0x12:
        for (let i = 0; i < c; i += 2) {
          const word = this.words[(256 * a + b + i) / 2];
          reply[4+i] = word >> 8; reply[5+i] = word & 255;
        }
        break;
      case 4: reply[4] = this.words[index] >> 8; reply[5] = this.words[index] & 255; break;
      case 5: this.words[index] = bytes[4] * 256 + bytes[5]; break;
      case 8: reply.set(this.lights[b-1], 3); break;
      case 7: this.lights[b-1] = bytes.slice(3); break;
      case 9: break;
      default: throw Error("Unexpected command " + cmd);
    }
    return reply;
  }
}

describe("board definitions", () => {
  it("uses visual geometry and independent matrix addresses", () => {
    expect(board.keys[1]).toMatchObject({ x: 1.25, y: 0 });
    expect(board.keys[2]).toMatchObject({ r: 3, c: 14, x: 0, y: 1, w: 2 });
    expect(board.keys[3]).toMatchObject({ r: 2, c: 14, y: 2, w: 1 });
    expect(boardStyle(peak60Layout)).toBe("--board-width:15;--board-height:5");
    expect(peak60Layout).toHaveLength(61);
  });
  it.each([
    [["0,1", "0,1"]], [["6,0"]], [["0,16"]], [[{ r: 90 }, "0,0"]],
    [[{ w: 0 }, "0,0"]], [["0,0", { x: -1 }, "1,0"]], [["0,0\n\n0,1"]],
  ])("rejects unsupported geometry and addresses", row => {
    expect(() => parseDefinition({ ...layout, layouts: { keymap: [row] } })).toThrow(/layouts.keymap/);
  });
  it("matches both IDs and the VIA collection", () => {
    const hid = { vendorId: 0x36b0, productId: 0x3118, collections: [{ usagePage: 0xff60, usage: 0x61 }] };
    expect(matchesVia(hid as HIDDevice, board)).toBe(true);
    for (const change of [{ vendorId: 1 }, { productId: 1 }, { collections: [{ usagePage: 0xffb0, usage: 1 }] }])
      expect(matchesVia({ ...hid, ...change } as HIDDevice, board)).toBe(false);
  });
  it.skipIf(!process.env.CERAKEY_VIA_DEFINITION)("imports the vendor ZEN75 definition", () => {
    const zen = parseDefinition(JSON.parse(readFileSync(process.env.CERAKEY_VIA_DEFINITION!, "utf8")));
    expect(zen75).toMatchObject({ vendorId: zen.vendorId, productId: zen.productId, keys: zen.keys, lights: zen.lights });
    expect(zen.keys).toHaveLength(84);
    expect(zen.customCodes).toHaveLength(14);
    expect(zen.lights.map(c => c.id)).toEqual([1, 2, 3, 4]);
    expect(zen.lights[3].excludedEffects).toEqual([0, 24, 28, 29, 32]);
    expect(zen.keys.find(k => k.r === 5 && k.c === 5)?.w).toBe(6.25);
  });
});

describe("VIA sessions", () => {
  it("reads all layers and matrix holes and restores a backup", async () => {
    const sim = new SimVia();
    const original = await readKeymap(sim, board);
    expect(original.layers.flat()).toEqual([...sim.words]);
    expect(new Set(sim.calls.map(c => c[0]))).toEqual(new Set([1, 0x11, 0x12]));
    const map = new Keymap(board, structuredClone(original));
    map.draft.layers[3][62] = 0xbeef;
    await expect(map.write(sim)).rejects.toThrow("Read");
    map.refresh(await readKeymap(sim, board));
    await map.write(sim);
    expect(sim.calls.slice(-2)).toEqual([[5,3,3,14,0xbe,0xef], [4,3,3,14]]);
    expect(map.changes()).toEqual([]);
    map.restore(original);
    await map.write(sim);
    expect((await readKeymap(sim, board)).layers).toEqual(original.layers);
  });
  it("retains outstanding edits after a partial write and rereads before retry", async () => {
    const sim = new SimVia();
    const original = await readKeymap(sim, board);
    const map = new Keymap(board, original);
    map.ready = true;
    map.draft.layers[0][62] = 5;
    map.draft.layers[0][46] = 6;
    const flaky = { exchange: (b: number[]) => b[0] === 5 && b[2] === 2 ? Promise.reject(Error("disconnected")) : sim.exchange(b) };
    await expect(map.write(flaky)).rejects.toThrow("disconnected");
    expect(map.changes()).toHaveLength(1);
    await expect(map.write(sim)).rejects.toThrow("Read");
    map.refresh(await readKeymap(sim, board));
    await map.write(sim);
    expect(sim.words[62]).toBe(5);
    expect(sim.words[46]).toBe(6);
  });
  it("rejects incompatible firmware and invalid backups before a write", async () => {
    const sim = new SimVia();
    sim.version = 99;
    await expect(readKeymap(sim, board)).rejects.toThrow("protocol");
    expect(sim.calls).toEqual([[1]]);
    sim.version = 11;
    const backup = await readKeymap(sim, board);
    for (const change of [{ rows: 5 }, { productId: 0 }, { layers: [[123456]] }, { protocol: 10 }])
      expect(() => validateSnapshot(board, { ...backup, ...change })).toThrow();
    const map = new Keymap(board, backup);
    expect(() => map.restore({ ...backup, layers: backup.layers.slice(1) })).toThrow("layer count");
    await expect(readKeymap({ exchange: async () => new Uint8Array(64) }, board)).rejects.toThrow("Unexpected");
  });
  it("checks readback and requires a new read after a mismatch", async () => {
    const sim = new SimVia();
    const map = new Keymap(board, await readKeymap(sim, board));
    map.ready = true;
    map.draft.layers[1][62] = 0xff00;
    await expect(map.write({ exchange: async b => {
      const reply = await sim.exchange(b);
      if (b[0] === 4) reply[5]++;
      return reply;
    } })).rejects.toThrow("Readback");
    expect(map.ready).toBe(false);
    map.refresh(await readKeymap(sim, board));
    expect(map.changes()).toEqual([]);
  });
  it("saves verified lighting values and rejects values outside the declared range", async () => {
    const sim = new SimVia();
    const limit = { id: 1, label: "Brightness", min: 0, max: 128, excludedEffects: [] };
    await expect(writeLight(sim, limit, [129])).rejects.toThrow("Invalid");
    expect(sim.calls).toEqual([]);
    await writeLight(sim, limit, [111]);
    expect(sim.calls).toEqual([[7,3,1,222], [8,3,1], [9,3]]);
    sim.calls = [];
    await writeLight(sim, { ...limit, id: 4, max: 255 }, [2, 250]);
    expect(sim.calls).toEqual([[7,3,4,2,250], [8,3,4], [9,3]]);
    expect(await readLight(sim, 4)).toEqual([2, 250]);
  });
});
