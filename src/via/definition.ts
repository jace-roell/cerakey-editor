import type { LayoutKey } from "../layout";

export interface LightControl {
  id: number;
  label: string;
  min: number;
  max: number;
  choices?: [string, number][];
  excludedEffects: number[];
}

export interface Definition {
  name: string;
  vendorId: number;
  productId: number;
  rows: number;
  cols: number;
  keys: LayoutKey[];
  customCodes: string[];
  keycodeModules: string[];
  lights: LightControl[];
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function usbId(value: unknown): number {
  const id = typeof value === "string" && /^0x[\da-f]{1,4}$/i.test(value) ? Number(value) : value;
  if (!integer(id, 1, 65535)) throw Error("Invalid USB vendor or product ID.");
  return id;
}

const lightNames = ["brightness", "effect", "effect_speed", "color"];
function readLights(menu: unknown): LightControl[] {
  if (!Array.isArray(menu)) return [];
  const lights: LightControl[] = [];
  for (const item of menu) {
    if (!record(item) || !Array.isArray(item.content)) continue;
    const [name, channel, id] = item.content;
    if (typeof name !== "string") {
      lights.push(...readLights(item.content));
      continue;
    }
    if (channel !== 3 || !integer(id, 1, 4) || name !== "id_qmk_rgb_matrix_" + lightNames[id - 1]) continue;
    const excludedEffects: number[] = [];
    if (item.showIf !== undefined) {
      if (typeof item.showIf !== "string") continue;
      const terms = item.showIf.split("&&").map(term => /^\s*\{id_qmk_rgb_matrix_effect\}\s*!=\s*(\d+)\s*$/.exec(term));
      if (terms.some(term => !term)) continue;
      excludedEffects.push(...terms.map(term => Number(term![1])));
    }
    const control: LightControl = { id, label: String(item.label ?? lightNames[id-1]), min: 0, max: 255, excludedEffects };
    if (id === 1 || id === 3) {
      if (item.type !== "range" || !Array.isArray(item.options)) continue;
      const [min, max] = item.options;
      if (!integer(min, 0, 255) || !integer(max, min + 1, 255) || (id === 1 && min !== 0)) continue;
      Object.assign(control, { min, max });
    } else if (id === 2) {
      if (item.type !== "dropdown" || !Array.isArray(item.options) || !item.options.length ||
          !item.options.every(o => Array.isArray(o) && typeof o[0] === "string" && integer(o[1], 0, 255))) continue;
      control.choices = item.options as [string, number][];
    } else if (item.type !== "color") continue;
    lights.push(control);
  }
  return lights;
}

export function parseDefinition(value: unknown): Definition {
  if (!record(value) || typeof value.name !== "string" || !value.name.trim() ||
      !record(value.matrix) || !record(value.layouts) || !Array.isArray(value.layouts.keymap)) {
    throw Error("A VIA definition needs a name, matrix, and layouts.keymap.");
  }
  if (value.layouts.labels !== undefined) throw Error("layouts.labels: alternate layouts are unsupported.");
  const { rows, cols } = value.matrix;
  if (!integer(rows, 1, 255) || !integer(cols, 1, 255)) throw Error("Invalid VIA matrix size.");
  const used = new Set<string>();
  const keys: LayoutKey[] = [];
  let y = 0;
  let color: string | undefined;
  for (const [rowIndex, row] of value.layouts.keymap.entries()) {
    const path = `layouts.keymap[${rowIndex}]`;
    if (!Array.isArray(row)) throw Error(path + " must be a key row.");
    let x = 0, w = 1, h = 1;
    for (const [i, item] of row.entries()) {
      const at = `${path}[${i}]`;
      if (record(item)) {
        for (const [prop, v] of Object.entries(item)) {
          // KLE legend styling does not affect a key's position or matrix address.
          if (["a", "t", "f", "f2", "fa"].includes(prop)) continue;
          if (prop === "c" && typeof v === "string" && /^#[\da-f]{6}$/i.test(v)) { color = v.toLowerCase(); continue; }
          if (!["x", "y", "w", "h"].includes(prop) || typeof v !== "number" || !Number.isFinite(v))
            throw Error(at + ": unsupported layout property " + prop);
          if (prop === "x") x += v;
          if (prop === "y") y += v;
          if (prop === "w") w = v;
          if (prop === "h") h = v;
        }
        continue;
      }
      if (typeof item !== "string" || !/^\d+,\d+$/.test(item)) throw Error(at + ": expected a single matrix address.");
      const [r, c] = item.split(",").map(Number);
      const address = r + "," + c;
      if (r >= rows || c >= cols || used.has(address)) throw Error(at + ": duplicate or out-of-range address " + address);
      if (x < 0 || y < 0 || w < 0.125 || h < 0.125 || x + w > 256 || y + h > 256)
        throw Error(at + ": invalid key position or size.");
      if (keys.some(k => x < k.x+k.w && x+w > k.x && y < k.y+k.h && y+h > k.y))
        throw Error(at + ": overlapping keys.");
      used.add(address);
      keys.push({ r, c, x, y, w, h, color });
      x += w;
      w = h = 1;
    }
    y++;
  }
  if (!keys.length) throw Error("The VIA definition contains no keys.");
  const custom = value.customKeycodes ?? [];
  if (!Array.isArray(custom) || custom.length > 32 || !custom.every(k => record(k) && typeof k.name === "string"))
    throw Error("Invalid customKeycodes.");
  return { name: value.name, vendorId: usbId(value.vendorId), productId: usbId(value.productId),
    keycodeModules: Array.isArray(value.keycodes) ? value.keycodes.filter((code): code is string => typeof code === "string") : [],
    rows, cols, keys, customCodes: custom.map(k => k.name), lights: readLights(value.menus) };
}
