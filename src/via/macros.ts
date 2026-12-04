import { integer, record } from "./definition";
import type { ViaPort } from "./device";
import { command } from "./protocol";

// VIA 11/12: slots share a null-delimited byte buffer; the last byte guards playback.
// Protocol references: the-via/app src/utils/keyboard-api.ts and macro-api/macro-api.v11.ts.
export interface MacroBuffer { count: number; size: number; data: number[] }
export type MacroAction = { type: "text"; value: string } | { type: "tap" | "down" | "up" | "delay"; value: number };
const tags = ["", "tap", "down", "up", "delay"] as const;

export function validateMacros(value: unknown, limit = 128): MacroBuffer {
  if (!record(value) || !integer(value.count, 1, limit) || !integer(value.size, value.count, 65535) ||
      !Array.isArray(value.data) || value.data.length !== value.size || !value.data.every(n => integer(n, 0, 255)) ||
      ![0, 255].includes(value.data.at(-1)!)) throw Error("Invalid VIA macro buffer.");
  const macros = value as unknown as MacroBuffer;
  if (macros.data.at(-1) !== 255) splitMacros(macros);
  return macros;
}
export function splitMacros(macros: MacroBuffer): number[][] {
  const result: number[][] = [];
  let start = 0;
  for (let i = 0; i < macros.size && result.length < macros.count; i++) {
    if (macros.data[i] === 0) { result.push(macros.data.slice(start, i)); start = i + 1; }
  }
  if (result.length !== macros.count) throw Error("Macro buffer is missing slot terminators.");
  return result;
}
export function decodeMacro(bytes: number[]): MacroAction[] {
  const actions: MacroAction[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte === 1) {
      const type = tags[bytes[++i]];
      if (type === "delay") {
        const end = bytes.indexOf(124, i + 1);
        const digits = String.fromCharCode(...bytes.slice(i + 1, end));
        if (end < 0 || !/^\d{1,4}$/.test(digits)) throw Error("This macro contains an unsupported delay.");
        actions.push({ type, value: Number(digits) });
        i = end;
      } else if (type === "tap" || type === "down" || type === "up") {
        const value = bytes[++i];
        if (!integer(value, 1, 255)) throw Error("This macro contains an unsupported key command.");
        actions.push({ type, value });
      } else throw Error("This macro contains commands the action editor cannot decode. Its bytes are preserved in Raw JSON.");
    } else {
      if (![9, 10, 13].includes(byte) && (byte < 32 || byte > 126)) throw Error("This macro contains text the action editor cannot decode. Its bytes are preserved in Raw JSON.");
      const last = actions.at(-1);
      if (last?.type === "text") last.value += String.fromCharCode(byte);
      else actions.push({ type: "text", value: String.fromCharCode(byte) });
    }
  }
  return actions;
}
export function encodeMacro(actions: MacroAction[]): number[] {
  return actions.flatMap(action => {
    if (action.type === "text") {
      if (/[^\x09\x0a\x0d\x20-\x7e]/.test(action.value)) throw Error("Macro text supports ASCII characters, tabs, and newlines. Text follows the keyboard's host layout.");
      return Array.from(action.value, c => c.charCodeAt(0));
    }
    if (action.type === "delay") {
      if (!integer(action.value, 0, 9999)) throw Error("Macro delays must be between 0 and 9999 ms.");
      return [1, 4, ...String(action.value).split("").map(c => c.charCodeAt(0)), 124];
    }
    if (!["tap", "down", "up"].includes(action.type) || !integer(action.value, 1, 255)) throw Error("Macro keycodes must be between 1 and 255.");
    return [1, tags.indexOf(action.type), action.value];
  });
}
export function replaceMacro(macros: MacroBuffer, index: number, actions: MacroAction[]): MacroBuffer {
  if (!integer(index, 0, macros.count - 1)) throw Error("Invalid macro slot.");
  const slots = splitMacros(macros);
  slots[index] = encodeMacro(actions);
  const data = slots.flatMap(slot => [...slot, 0]);
  if (data.length > macros.size) throw Error(`Macros need ${data.length} bytes; the keyboard has ${macros.size}. Shorten the sequence.`);
  data.push(...new Array(macros.size - data.length).fill(0));
  return { ...macros, data };
}
export const macrosEqual = (a?: MacroBuffer, b?: MacroBuffer): boolean =>
  a === b || !!a && !!b && a.count === b.count && a.size === b.size && a.data.every((n, i) => n === b.data[i]);
export const macroKeycode = (protocol: number, index: number) => (protocol === 11 ? 0x7702 : 0x7700) + index;

export async function readMacros(port: ViaPort, protocol: number): Promise<MacroBuffer | undefined> {
  const count = (await command(port, [0x0c]))[1];
  if (!count) return undefined;
  const reply = await command(port, [0x0d]);
  const size = reply[1] * 256 + reply[2];
  if (count > (protocol === 11 ? 16 : 128) || size < count) throw Error("Unsupported macro slot count or storage size.");
  const data: number[] = [];
  for (let offset = 0; offset < size; offset += 28) {
    const length = Math.min(28, size - offset);
    const bytes = await command(port, [0x0e, offset >> 8, offset & 255, length]);
    data.push(...bytes.slice(4, 4 + length));
  }
  return validateMacros({ count, size, data }, protocol === 11 ? 16 : 128);
}

export async function writeMacros(port: ViaPort, macros: MacroBuffer, signal?: AbortSignal): Promise<void> {
  validateMacros(macros);
  const enabledData = [...macros.data];
  enabledData[enabledData.length - 1] = 0;
  // An interrupted buffer can be read and backed up, but must be complete before playback resumes.
  validateMacros({ ...macros, data: enabledData });
  const count = (await command(port, [0x0c]))[1];
  const sizeReply = await command(port, [0x0d]);
  if (count !== macros.count || sizeReply[1] * 256 + sizeReply[2] !== macros.size) throw Error("Macro storage changed. Read the keyboard again.");
  const write = async (offset: number, data: number[]) => {
    await command(port, [0x0f, offset >> 8, offset & 255, data.length, ...data]);
    const reply = await command(port, [0x0e, offset >> 8, offset & 255, data.length]);
    if (data.some((n, i) => reply[4 + i] !== n)) throw Error("Macro readback failed.");
  };
  if (signal?.aborted) throw Error("Macro write stopped.");
  const last = macros.size - 1;
  // Leave playback paused after an interrupted write. A verified retry clears the guard.
  await write(last, [255]);
  for (let offset = 0; offset < last; offset += 28) {
    if (signal?.aborted) throw Error("Macro write stopped. Playback is paused until macros are written successfully.");
    await write(offset, macros.data.slice(offset, Math.min(offset + 28, last)));
  }
  if (signal?.aborted) throw Error("Macro write stopped. Playback is paused until macros are written successfully.");
  await write(last, [0]);
  macros.data[last] = 0;
}
