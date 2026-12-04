import type { Definition } from "./definition";
import { colorHex } from "./color";
import type { Snapshot } from "./keymap";

export interface ViaPreset {
  id: string;
  name: string;
  group: "Keymap" | "Lighting";
  description: string;
  apply(): void;
}
function solidEffect(board: Definition) {
  return board.lights.find(c => c.id === 2)?.choices?.find(([label]) =>
    /^(solid( color)?|static( color)?|plain)$/i.test(label.replaceAll("_", " ")))?.[1];
}

export function lightingPreview(board: Definition, lights: Map<number, number[]>, brightnessOnly = false): string | undefined {
  const effect = lights.get(2)?.[0];
  if (effect === 0) return undefined;
  const color = lights.get(4);
  const solid = effect !== undefined && effect === solidEffect(board) && color &&
    !board.lights.find(c => c.id === 4)?.excludedEffects.includes(effect);
  if (!solid && !brightnessOnly) return undefined;
  const brightness = board.lights.find(c => c.id === 1);
  const value = lights.get(1)?.[0];
  const intensity = brightness && value !== undefined ? Math.max(0, Math.min(100, Math.round(100 * value / brightness.max))) : 100;
  if (!intensity) return undefined;
  const tint = solid ? colorHex(color) : "#cbd0d4";
  return `color-mix(in srgb, ${tint} ${intensity}%, #242629)`;
}

/** Match bindings and declared lighting controls, without assuming Peak60 matrix addresses or effect IDs. */
export function viaPresets(board: Definition, snapshot: Snapshot, lights: Map<number, number[]>, layer: number): ViaPreset[] {
  const presets: ViaPreset[] = [];
  const remap = (id: string, name: string, description: string, pairs: [number, number][]) => {
    const codes = new Map(pairs);
    if (!board.keys.some(k => codes.has(snapshot.layers[layer][k.r * board.cols + k.c]))) return;
    presets.push({ id, name, group: "Keymap", description: description + ` Applies to layer ${layer}.`, apply() {
      for (const { r, c } of board.keys) {
        const index = r * board.cols + c;
        const code = codes.get(snapshot.layers[layer][index]);
        if (code !== undefined) snapshot.layers[layer][index] = code;
      }
    } });
  };
  remap("caps-ctrl", "Caps Lock to Ctrl", "Use Caps Lock as left Ctrl.", [[57, 224]]);
  remap("swap-caps-ctrl", "Swap Caps Lock and Ctrl", "Exchange Caps Lock and left Ctrl.", [[57, 224], [224, 57]]);
  for (const [id, name, pairs] of [
    ["vim-arrows", "Vim arrows", [[11,80],[13,81],[14,82],[15,79]]],
    ["wasd-arrows", "WASD arrows", [[26,82],[4,80],[22,81],[7,79]]],
  ] as [string, string, [number, number][]][]) {
    if (layer === 0 || !pairs.every(([base]) => board.keys.some(k => snapshot.layers[0][k.r * board.cols + k.c] === base))) continue;
    presets.push({ id, name, group: "Keymap", description: `Put arrows on ${id === "vim-arrows" ? "H/J/K/L" : "W/A/S/D"} positions in layer ${layer}. Base layer stays unchanged.`, apply() {
      for (const [base, arrow] of pairs) for (const { r, c } of board.keys) {
        const index = r * board.cols + c;
        if (snapshot.layers[0][index] === base) snapshot.layers[layer][index] = arrow;
      }
    } });
  }
  const brightness = board.lights.find(c => c.id === 1 && lights.has(1));
  if (brightness) for (const [id, name, percent] of [["dim", "Dim lighting", 25], ["bright", "Bright lighting", 80]] as const) {
    presets.push({ id, name, group: "Lighting", description: `Set brightness to ${percent}%.`, apply() {
      lights.set(1, [Math.round(brightness.min + (brightness.max - brightness.min) * percent / 100)]);
    } });
  }
  const effect = board.lights.find(c => c.id === 2 && lights.has(2));
  const color = board.lights.find(c => c.id === 4 && lights.has(4));
  const solid = effect && solidEffect(board);
  if (solid !== undefined && color && !color.excludedEffects.includes(solid)) {
    for (const [id, name, hue, saturation] of [["white", "Solid white", 0, 0], ["ocean", "Ocean blue", 145, 255], ["purple", "Purple", 195, 220]] as const) {
      presets.push({ id, name, group: "Lighting", description: "Use a solid color with the keyboard's supported lighting controls.", apply() {
        lights.set(2, [solid]);
        lights.set(4, [hue, saturation]);
        if (brightness) lights.set(1, [Math.round(brightness.min + (brightness.max - brightness.min) * 0.7)]);
      } });
    }
  }
  return presets;
}
