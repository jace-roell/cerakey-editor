import { expect, it } from "vitest";
import { DemoPeak, DemoVia, peakDemoConfig, zenDemoDefinition } from "../src/dev/keyboards";
import { identityOf, readConfig } from "../src/hid/reader";
import { buildWritePlan, runPlan } from "../src/hid/writer";
import { Keymap, readControl, readKeymap, writeLight } from "../src/via/keymap";

it("round-trips a Peak60 configuration, including actuation, keymaps, lighting and macros, without fixtures", async () => {
  const port = new DemoPeak();
  const config = peakDemoConfig();
  const read = await readConfig(port, identityOf(port));
  expect(buildWritePlan(config, { baseline: read })).toEqual([]);
  config.keyboards[1][1].performance.normalPress = 1.25;
  config.keyboards[1][1].customKeys.win.fn0.bindKeyValue = 6;
  config.v2light.Keyboard.light.luminance = 45;
  config.macro.v2list[0].valid = true;
  config.macro.v2list[0].actNum = 2;
  config.macro.v2list[0].data = [{ status: 1, delay: 10, keyCode: 4 }, { status: 0, delay: 0, keyCode: 4 }];
  const result = await runPlan(port, buildWritePlan(config, { baseline: read }), () => {});
  expect(result.failed).toEqual([]);
  await port.close();
  await expect(port.send(new Uint8Array(64))).rejects.toThrow("disconnected");
  await port.open();
  const reread = await readConfig(port, identityOf(port));
  expect(buildWritePlan(config, { baseline: reread })).toEqual([]);
  expect(reread.macro.v2list[0].data).toEqual(config.macro.v2list[0].data);
});

it("uses VIA read/write commands in the simulator and retains settings on reconnect", async () => {
  const board = zenDemoDefinition();
  const port = new DemoVia(board);
  const map = new Keymap(board, await readKeymap(port, board));
  map.ready = true;
  map.draft.layers[2][0] = 0xabcd;
  await map.write(port);
  await writeLight(port, board.lights[0], [75]);
  await port.close();
  await expect(readKeymap(port, board)).rejects.toThrow("disconnected");
  await port.open();
  expect((await readKeymap(port, board)).layers[2][0]).toBe(0xabcd);
  expect(await readControl(port, board.lights[0])).toEqual([75]);
});

it("keeps unwritten VIA edits after stopping a write and verifies any change already in flight", async () => {
  const board = zenDemoDefinition();
  const port = new DemoVia(board);
  const map = new Keymap(board, await readKeymap(port, board));
  map.ready = true;
  map.draft.layers[0][0] = 100;
  map.draft.layers[0][1] = 101;
  const stop = new AbortController();
  const interrupted = { exchange: async (bytes: number[]) => {
    const reply = await port.exchange(bytes);
    if (bytes[0] === 5) stop.abort();
    return reply;
  } };
  await expect(map.write(interrupted, { signal: stop.signal })).rejects.toThrow("stopped");
  expect(map.ready).toBe(false);
  expect(map.base.layers[0][0]).toBe(100);
  expect(map.changes()).toHaveLength(1);
  map.refresh(await readKeymap(port, board));
  await map.write(port);
  expect((await readKeymap(port, board)).layers[0].slice(0, 2)).toEqual([100, 101]);
});
