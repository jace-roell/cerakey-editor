import { integer, record, type Definition, type LightControl } from "./definition";
import type { ViaPort } from "./device";

export interface Snapshot {
  format: "cerakey-via-keymap-v1";
  vendorId: number;
  productId: number;
  rows: number;
  cols: number;
  protocol: number;
  layers: number[][];
}

function compatibleProtocol(n: unknown): n is number { return n === 11 || n === 12; }

export function validateSnapshot(board: Definition, value: unknown): Snapshot {
  if (!record(value) || value.format !== "cerakey-via-keymap-v1" || value.vendorId !== board.vendorId ||
      value.productId !== board.productId || value.rows !== board.rows || value.cols !== board.cols ||
      !compatibleProtocol(value.protocol) || !Array.isArray(value.layers) || !integer(value.layers.length, 1, 32) ||
      !value.layers.every(l => Array.isArray(l) && l.length === board.rows * board.cols && l.every(k => integer(k, 0, 65535))))
    throw Error("The keymap backup is invalid or belongs to another keyboard.");
  return value as unknown as Snapshot;
}

async function command(port: ViaPort, bytes: number[], echo = bytes.length): Promise<Uint8Array> {
  const reply = await port.exchange(bytes);
  if (reply.length !== 32 || bytes.slice(0, echo).some((b, i) => reply[i] !== b))
    throw Error("Unexpected VIA reply to command " + bytes[0] + ".");
  return reply;
}

export async function readKeymap(port: ViaPort, board: Definition): Promise<Snapshot> {
  // The first read can wake a sleeping keyboard. Only retry this read-only query.
  let version: Uint8Array | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { version = await command(port, [1]); break; }
    catch (error) { if (attempt === 2) throw error; }
  }
  const protocol = version![1] * 256 + version![2];
  if (!compatibleProtocol(protocol)) throw Error("Unsupported VIA protocol " + protocol + ". Supported versions are 11 and 12.");
  const count = (await command(port, [0x11]))[1];
  const size = board.rows * board.cols;
  if (!integer(count, 1, 32) || size * count * 2 > 65536) throw Error("Invalid layer count or keymap size.");
  const layers = Array.from({ length: count }, () => new Array<number>(size));
  for (let start = 0; start < count * size; start += 14) {
    const offset = start * 2;
    const length = Math.min(14, count * size - start) * 2;
    const reply = await command(port, [0x12, offset >> 8, offset & 255, length]);
    for (let i = 0; i < length; i += 2) {
      const key = start + i / 2;
      layers[Math.floor(key / size)][key % size] = reply[4+i] * 256 + reply[5+i];
    }
  }
  return { format: "cerakey-via-keymap-v1", vendorId: board.vendorId, productId: board.productId,
    rows: board.rows, cols: board.cols, protocol, layers };
}

export class Keymap {
  base: Snapshot;
  draft: Snapshot;
  ready = false;
  constructor(readonly board: Definition, snapshot: Snapshot) {
    this.base = validateSnapshot(board, snapshot);
    this.draft = structuredClone(snapshot);
  }

  changes() {
    return this.draft.layers.flatMap((codes, layer) => this.board.keys.flatMap(({ r, c }) => {
      const index = r * this.board.cols + c;
      return codes[index] === this.base.layers[layer][index] ? [] : [{ layer, r, c, index, code: codes[index] }];
    }));
  }

  check(snapshot: Snapshot): void {
    validateSnapshot(this.board, snapshot);
    if (snapshot.layers.length !== this.base.layers.length || snapshot.protocol !== this.base.protocol)
      throw Error("The layer count or protocol differs from the open keymap.");
  }

  refresh(snapshot: Snapshot): void {
    this.check(snapshot);
    const edits = this.changes();
    this.base = snapshot;
    this.draft = structuredClone(snapshot);
    for (const e of edits) this.draft.layers[e.layer][e.index] = e.code;
    this.ready = true;
  }

  restore(snapshot: Snapshot): void {
    this.check(snapshot);
    for (const [l, layer] of snapshot.layers.entries()) for (const { r, c } of this.board.keys) {
      const i = r * this.board.cols + c;
      this.draft.layers[l][i] = layer[i];
    }
  }

  async write(port: ViaPort): Promise<void> {
    if (!this.ready) throw Error("Read the keyboard before writing.");
    this.ready = false;
    for (const { layer, r, c, index, code } of this.changes()) {
      await command(port, [5, layer, r, c, code >> 8, code & 255]);
      const read = await command(port, [4, layer, r, c]);
      if (read[4] * 256 + read[5] !== code) throw Error(`Readback failed at layer ${layer}, key ${r},${c}.`);
      this.base.layers[layer][index] = code;
    }
    this.ready = true;
  }
}

export async function readLight(port: ViaPort, id: number): Promise<number[]> {
  if (!integer(id, 1, 4)) throw Error("Unknown lighting control.");
  const reply = await command(port, [8, 3, id]);
  return [...reply.slice(3, id === 4 ? 5 : 4)];
}

export async function writeLight(port: ViaPort, control: LightControl, values: number[]): Promise<void> {
  const { id, min, max, choices } = control;
  if (!integer(id, 1, 4) || values.length !== (id === 4 ? 2 : 1) || !values.every(n => integer(n, min, max)) ||
      (choices && !choices.some(([, n]) => n === values[0]))) throw Error("Invalid lighting value.");
  // QMK scales matrix brightness to a full byte on the wire. Round up so
  // firmware that truncates the write recovers the requested device level.
  const wire = id === 1 ? [Math.ceil(values[0] * 255 / max)] : values;
  await command(port, [7, 3, id, ...wire]);
  const actual = await readControl(port, control);
  if (actual.some((n, i) => n !== values[i])) throw Error("Lighting readback failed.");
  await command(port, [9, 3]);
}

export async function readControl(port: ViaPort, control: LightControl): Promise<number[]> {
  const raw = await readLight(port, control.id);
  return control.id === 1 ? [Math.round(raw[0] * control.max / 255)] : raw;
}
