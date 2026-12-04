import { expect, it, vi } from "vitest";
import { DemoVia, zenDemoDefinition } from "../src/dev/keyboards";
import { decodeMacro, encodeMacro, macroKeycode, readMacros, replaceMacro, splitMacros, validateMacros, writeMacros } from "../src/via/macros";
import { readKeymap, validateSnapshot } from "../src/via/keymap";
import { viaPresets } from "../src/via/presets";
import { bindings } from "../src/via/bindings";

it("encodes VIA 11/12 text, key actions, and delays using the documented byte layout", () => {
  const actions = [{ type: "text", value: "hi\n" }, { type: "down", value: 224 }, { type: "tap", value: 6 },
    { type: "up", value: 224 }, { type: "delay", value: 250 }] as const;
  const bytes = [104,105,10,1,2,224,1,1,6,1,3,224,1,4,50,53,48,124];
  expect(encodeMacro([...actions])).toEqual(bytes);
  expect(decodeMacro(bytes)).toEqual(actions);
  expect(macroKeycode(11, 0)).toBe(0x7702);
  expect(macroKeycode(12, 0)).toBe(0x7700);
  expect(() => encodeMacro([{ type: "text", value: "é" }])).toThrow("ASCII");
  expect(() => encodeMacro([{ type: "delay", value: 10000 }])).toThrow("9999");
  expect(() => encodeMacro([{ type: "tap", value: 0x5221 }])).toThrow("255");
  expect(() => decodeMacro([1, 99, 3])).toThrow("cannot decode");
});

it("preserves other slots and unknown commands, checks capacity, and round-trips verified macro writes", async () => {
  const port = new DemoVia(zenDemoDefinition());
  port.macroData.splice(0, 4, 1, 99, 3, 0); // Preserve a vendor-specific command in M0.
  const original = (await readMacros(port, 12))!;
  const desired = replaceMacro(original, 2, [{ type: "text", value: "hello" }]);
  expect(splitMacros(desired)[0]).toEqual([1,99,3]);
  expect(() => replaceMacro(desired, 1, [{ type: "text", value: "x".repeat(2000) }])).toThrow("Shorten");
  await writeMacros(port, desired);
  expect(await readMacros(port, 12)).toEqual(desired);
  expect(splitMacros(desired)[2]).toEqual([104,101,108,108,111]);
  const snapshot = { ...await readKeymap(port, port.board), macros: desired };
  expect(validateSnapshot(port.board, snapshot).macros).toEqual(desired);
  const v11 = bindings(port.board, { ...snapshot, protocol: 11 });
  expect(v11.get(0x7702)?.label).toBe("M0");
  expect(v11.get(0x7711)?.label).toBe("M15");
  expect(v11.get(0x7712)).toBeUndefined();
});

it("leaves playback paused on a partial write and recovers through a reread and retry", async () => {
  const port = new DemoVia(zenDemoDefinition());
  const desired = replaceMacro((await readMacros(port, 12))!, 0, [{ type: "text", value: "x".repeat(90) }]);
  const stop = new AbortController();
  const interrupted = { exchange: async (bytes: number[]) => {
    const reply = await port.exchange(bytes);
    if (bytes[0] === 15 && bytes[1] === 0 && bytes[2] === 0) stop.abort();
    return reply;
  } };
  await expect(writeMacros(interrupted, desired, stop.signal)).rejects.toThrow("paused");
  expect(port.macroData.at(-1)).toBe(255);
  expect((await readMacros(port, 12))!.data.at(-1)).toBe(255);
  await writeMacros(port, desired);
  expect(port.macroData.at(-1)).toBe(0);
  expect(await readMacros(port, 12)).toEqual(desired);
});

it("rejects mismatched capacity and failed readback, and handles disabled macros", async () => {
  const port = new DemoVia(zenDemoDefinition());
  const macros = (await readMacros(port, 12))!;
  const spy = vi.spyOn(port, "exchange");
  await expect(writeMacros(port, { ...macros, size: 100, data: new Array(100).fill(0) })).rejects.toThrow("storage changed");
  expect(spy.mock.calls.some(([bytes]) => bytes[0] === 15)).toBe(false);
  const liar = { exchange: async (bytes: number[]) => {
    const reply = await port.exchange(bytes);
    if (bytes[0] === 14) reply[4] ^= 1;
    return reply;
  } };
  await expect(writeMacros(liar, macros)).rejects.toThrow("readback");
  expect(port.macroData.at(-1)).toBe(255);
  port.macroCount = 0;
  expect(await readMacros(port, 12)).toBeUndefined();
  expect(() => validateMacros({ count: 2, size: 3, data: [65,65,0] })).toThrow("terminators");
  expect(() => validateMacros({ count: 1, size: 2, data: [-1,0] })).toThrow("Invalid");
  const malformed = { count: 2, size: 4, data: [65,65,65,255] };
  await expect(writeMacros(port, malformed)).rejects.toThrow("terminators");
  // The final slot's terminator may also be the playback guard when storage is full.
  expect(splitMacros(validateMacros({ count: 1, size: 2, data: [65,0] }))).toEqual([[65]]);
});

it("matches keymap presets to bindings and declared lighting controls rather than Peak60 addresses", async () => {
  const board = zenDemoDefinition();
  const port = new DemoVia(board);
  const snapshot = await readKeymap(port, board);
  const caps = board.keys.find(k => snapshot.layers[0][k.r * board.cols + k.c] === 57)!;
  viaPresets(board, snapshot, port.lights, 0).find(p => p.id === "caps-ctrl")!.apply();
  expect(snapshot.layers[0][caps.r * board.cols + caps.c]).toBe(224);
  const base = [...snapshot.layers[0]];
  viaPresets(board, snapshot, port.lights, 1).find(p => p.id === "vim-arrows")!.apply();
  expect(snapshot.layers[0]).toEqual(base);
  expect(snapshot.layers[1]).toContain(80);
  viaPresets(board, snapshot, port.lights, 0).find(p => p.id === "ocean")!.apply();
  expect(port.lights.get(2)).toEqual([1]);
  expect(port.lights.get(4)).toEqual([145,255]);
  const unknownEffect = { ...board, lights: board.lights.map(c => c.id === 2 ? { ...c, choices: [["Vendor mode", 42]] as [string, number][] } : c) };
  expect(viaPresets(unknownEffect, snapshot, port.lights, 0).some(p => p.id === "ocean")).toBe(false);
  expect(viaPresets(board, snapshot, new Map(), 0).some(p => p.group === "Lighting")).toBe(false);
});
