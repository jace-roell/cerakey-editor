import { KEYCODES } from "../keycodes";
import type { Definition } from "./definition";
import type { Snapshot } from "./keymap";

export const groups = ["Basic", "Media", "Macro", "Layers", "Special", "Lighting", "Custom"] as const;
export type Group = typeof groups[number];
export interface Binding { group: Group; label: string; description: string; available: boolean }

// Numeric values follow the VIA protocol 11 and 12 keycode dictionaries.
// https://github.com/the-via/app/tree/main/src/utils/key-to-byte
export function bindings(board: Definition, snapshot: Snapshot): Map<number, Binding> {
  const catalog = new Map<number, Binding>();
  const used = new Set(snapshot.layers.flat());
  const modules = new Set(board.keycodeModules);
  const hasBacklight = ["qmk_lighting", "qmk_backlight_keycodes", "qmk_backlight_rgblight_keycodes"].some(m => modules.has(m));
  const hasRgb = board.lights.length > 0 || ["qmk_lighting", "qmk_rgblight_keycodes", "qmk_backlight_rgblight_keycodes", "qmk_rgb_matrix_keycodes"].some(m => modules.has(m));
  function add(group: Group, code: number, label: string, description = label, offered = true) {
    catalog.set(code, { group, label, description, available: offered || used.has(code) });
  }
  add("Basic", 0, "None");
  add("Basic", 1, "Transparent", "Use the binding from a lower layer");
  for (const [key, info] of Object.entries(KEYCODES)) {
    const n = Number(key);
    if ((n >= 4 && n <= 115) || (n >= 224 && n <= 231)) add("Basic", n, info.l, info.d);
  }
  const media = ["Mute", "Vol +", "Vol −", "Next Track", "Prev Track", "Stop", "Play/Pause", "Media", "Eject",
    "Mail", "Calc", "Computer", "Search", "Web Home", "Back", "Forward", "Web Stop", "Refresh", "Favorites",
    "Fast Fwd", "Rewind", "Display +", "Display −"];
  media.forEach((name, i) => add("Media", 0xa8 + i, name));
  ["Power", "Sleep", "Wake"].forEach((name, i) => add("Special", 0xa5 + i, name));
  const layerActions: [number, string, string][] = [
    [0x5200, "TO", "Switch to"], [0x5220, "MO", "Hold for"], [0x5240, "DF", "Set default"],
    [0x5260, "TG", "Toggle"], [0x5280, "OSL", "One-shot"], [0x52c0, "TT", "Tap to toggle"],
  ];
  for (const [base, name, action] of layerActions) snapshot.layers.forEach((_, i) =>
    add("Layers", base + i, `${name}(${i})`, `${action} layer ${i}`));
  const macroBase = snapshot.protocol === 11 ? 0x7702 : 0x7700;
  const macroLimit = snapshot.protocol === 11 ? 16 : 128;
  for (let i = 0; i < (snapshot.macros?.count ?? 0); i++) add("Macro", macroBase + i, "M" + i, "Play macro " + i);
  // Older keymap-only backups expose only macro slots already referenced.
  for (const code of used) {
    if (code >= macroBase && code < macroBase + macroLimit) add("Macro", code, "M" + (code - macroBase), "Play macro " + (code - macroBase));
  }
  const bl = ["BL On", "BL Off", "BL Toggle", "BL −", "BL +", "BL Cycle", "BR Toggle"];
  bl.forEach((name, i) => add("Lighting", 0x7800 + i, name, name.replace("BL", "Backlight").replace("BR", "Breathing"), hasBacklight));
  const rgb: [string, string][] = [
    ["RGB Toggle", "Toggle RGB lighting"], ["RGB Mode +", "Next RGB effect"], ["RGB Mode −", "Previous RGB effect"],
    ["Hue +", "Increase hue"], ["Hue −", "Decrease hue"], ["Sat +", "Increase saturation"], ["Sat −", "Decrease saturation"],
    ["Bright +", "Increase brightness"], ["Bright −", "Decrease brightness"], ["Speed +", "Increase effect speed"],
    ["Speed −", "Decrease effect speed"], ["Mode P", "Plain"], ["Mode B", "Breathe"], ["Mode R", "Rainbow"],
    ["Mode Sw", "Swirl"], ["Mode Sn", "Snake"], ["Mode K", "Knight"], ["Mode X", "Christmas"], ["Mode G", "Gradient"],
    ["RGB Test", "RGB test pattern"],
  ];
  rgb.forEach(([name, description], i) => add("Lighting", 0x7820 + i, name, description, hasRgb));
  if (snapshot.protocol === 12) {
    ["On", "Off", "Toggle", "Next", "Prev", "Hue +", "Hue −", "Sat +", "Sat −", "Bright +", "Bright −", "Speed +", "Speed −"]
      .forEach((name, i) => add("Lighting", 0x7840 + i, "RM " + name, "RGB matrix " + name, modules.has("qmk_rgb_matrix_keycodes")));
  }
  const customBase = snapshot.protocol === 11 ? 0x7f00 : 0x7e00;
  board.customCodes.forEach((name, i) => add("Custom", customBase + i, name));
  return catalog;
}
