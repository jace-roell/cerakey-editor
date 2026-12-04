import { keyColor, lightArea } from "./config";
import type { KeyboardConfig } from "./types";
import type { Definition } from "./via/definition";
import type { EffectKind, LightingScene } from "./lighting-preview";

const limit = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;

// The browser renders interpretations of the existing effect labels. The firmware controls playback.
const peakKinds: EffectKind[] = [
  "solid", "ripple", "wave", "ripple", "swirl", "wave", "wave", "sparkle", "wave",
  "wave", "wave", "wave", "wave", "radial", "wave", "rain", "reactive",
];
const palette = [198, 0, 28, 55, 130, 180, 265, 315];

export function peakScene(config: KeyboardConfig, mode?: number, forceOn = false): LightingScene | undefined {
  const area = lightArea(config);
  const light = area && config.v2light[area]?.light;
  if (!light) return;
  const effect = mode ?? light.mode;
  const brightness = limit(light.luminance / 100);
  const bands = effect === 3 ? 1.7 : effect === 6 || effect === 10 ? 2 : effect === 9 || effect === 11 ? 2.5 : 1;
  const sharpness = effect === 8 || effect === 10 ? 5 : effect === 12 ? .5 : 1;
  const kind = !forceOn && light.open === "Close" ? "off" : peakKinds[effect] ?? "unknown";
  return {
    kind, brightness, speed: limit(light.speed / 100),
    hue: palette[light.selectStaticColor] ?? palette[0],
    reverse: light.direction === "Backward",
    rainbow: [5, 6, 14].includes(effect),
    vertical: [11, 12].includes(effect), bands, sharpness,
    custom: kind === "solid" && brightness ? ({ r, c }) => {
      const color = keyColor(config, config.keyboards[r]?.[c], r, c);
      return color ? `rgb(${color.R} ${color.G} ${color.B} / ${brightness})` : undefined;
    } : undefined,
  };
}

function viaKind(label: string): EffectKind {
  if (/^(all rgb off|off)$/.test(label)) return "off";
  if (/^(solid( color)?|static( color)?|plain)$/.test(label)) return "solid";
  if (/alphas mods/.test(label)) return "split";
  if (/gradient/.test(label)) return "gradient";
  if (/cross|nexus/.test(label)) return "cross";
  if (/splash|reactive.*wide/.test(label)) return "ripple";
  if (/reactive/.test(label)) return "reactive";
  if (/breathing/.test(label)) return "breathing";
  if (/digital rain|pixel flow|raindrops|riverflow/.test(label)) return "rain";
  if (/starlight/.test(label)) return "sparkle";
  if (/pinwheel|spiral|beacon/.test(label)) return "swirl";
  if (/out in|bloom/.test(label)) return "radial";
  if (/cycle|rainbow|band|hue/.test(label)) return "wave";
  return "unknown";
}

export function viaScene(board: Definition, lights: Map<number, number[]>, mode?: number): LightingScene | undefined {
  const effect = mode ?? lights.get(2)?.[0];
  if (effect === undefined && !lights.has(1) && !lights.has(4)) return;
  const choices = board.lights.find(c => c.id === 2)?.choices;
  const name = choices?.find(([, id]) => id === effect)?.[0].replaceAll("_", " ").toLowerCase() ?? "";
  const rainbow = /rainbow|cycle|jellybean|hue/.test(name);
  const colorControl = board.lights.find(c => c.id === 4);
  const colorExcluded = effect !== undefined && colorControl?.excludedEffects.includes(effect);
  const storedColor = rainbow || colorExcluded ? undefined : lights.get(4);
  const [hue = 145, saturation = 220] = storedColor ?? [];
  const brightness = board.lights.find(c => c.id === 1);
  const speed = board.lights.find(c => c.id === 3);
  return {
    kind: effect === 0 ? "off" : effect === undefined ? "solid" : viaKind(name),
    brightness: limit((lights.get(1)?.[0] ?? brightness?.max ?? 255) / (brightness?.max ?? 255)),
    speed: limit((lights.get(3)?.[0] ?? 128) / (speed?.max ?? 255)),
    hue: hue * 360 / 255, saturation: saturation * 100 / 255,
    rainbow,
    vertical: /up down/.test(name),
    bands: /dual|multi/.test(name) ? 2 : 1,
    sharpness: /band/.test(name) ? 3 : 1,
  };
}
