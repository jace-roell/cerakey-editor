import type { LayoutKey } from "./layout";

export type EffectKind = "off" | "solid" | "split" | "gradient" | "breathing" | "wave" | "radial" | "swirl" | "sparkle" | "rain" | "reactive" | "ripple" | "cross" | "unknown";
export interface LightingScene {
  kind: EffectKind;
  brightness: number;
  speed: number;
  hue: number;
  saturation?: number;
  reverse?: boolean;
  rainbow?: boolean;
  vertical?: boolean;
  bands?: number;
  sharpness?: number;
  custom?: (key: LayoutKey) => string | undefined;
}

export const moving = (kind: EffectKind) => !["off", "solid", "split", "gradient", "unknown"].includes(kind);
export const reactive = (kind: EffectKind) => kind === "reactive" || kind === "ripple" || kind === "cross";

interface Point { x: number; y: number }
interface Press extends Point { at: number }

export function effectColor(scene: LightingScene, point: Point, time: number, presses: Press[] = []): string | undefined {
  if (scene.kind === "off" || scene.kind === "unknown" || !scene.brightness) return;
  const { x, y } = point;
  const t = time * (.22 + .95 * scene.speed);
  const position = scene.vertical ? y : x;
  const angle = Math.atan2(y - .5, x - .5) / (2 * Math.PI);
  const radius = Math.hypot(x - .5, y - .5);
  const direction = scene.reverse ? -1 : 1;
  const wave = (phase: number) => .5 + .5 * Math.sin(phase * 2 * Math.PI);
  let hue = scene.hue;
  let level = 1;
  switch (scene.kind) {
    case "split": level = y < .2 || x > .85 ? .45 : 1; break;
    case "gradient": hue += 120 * position; break;
    case "breathing":
      level = .18 + .82 * wave(t * direction);
      if (scene.rainbow) hue += t * direction * 360;
      break;
    case "wave":
    case "radial":
    case "swirl": {
      const coordinate = scene.kind === "wave" ? position : scene.kind === "radial" ? radius : angle;
      const phase = coordinate * (scene.bands ?? 1) - t * direction * .5;
      if (scene.rainbow) hue += phase * 360;
      else level = .08 + .92 * wave(phase) ** (scene.sharpness ?? 1);
      break;
    }
    case "sparkle": {
      const seed = Math.sin(x * 139 + y * 91) * 9000;
      level = .08 + .92 * wave(t * .8 + seed) ** 7;
      if (scene.rainbow) hue += seed * 360;
      break;
    }
    case "rain": {
      const seed = Math.sin(Math.round(x * 22) * 89) * 4000;
      level = .07 + .93 * wave(y - t * direction + seed) ** 6;
      if (scene.rainbow) hue += seed * 360;
      break;
    }
    case "reactive":
    case "ripple":
    case "cross":
      level = presses.reduce((light, press) => {
        const age = (time - press.at) * (.8 + scene.speed * .6);
        if (age < 0 || age > 1.2) return light;
        const dx = Math.abs(press.x - x);
        const dy = Math.abs(press.y - y) * .55;
        const distance = Math.hypot(dx, dy);
        const spread = scene.kind === "reactive" ? distance
          : Math.abs(distance - age * .65 / (scene.bands ?? 1));
        const hit = scene.kind === "cross"
          ? Math.max(0, 1 - Math.min(dx, dy) * 35) * Math.max(0, 1 - distance * 2)
          : Math.max(0, 1 - spread * (scene.kind === "reactive" ? 24 : 11));
        return Math.max(light, hit * (1 - age / 1.2));
      }, 0);
      break;
  }
  const opacity = Math.min(1, scene.brightness * level);
  if (opacity < .025) return;
  // Spectrum previews need saturation even when the selected solid color is white.
  const saturation = scene.rainbow ? 100 : scene.saturation ?? 90;
  return `hsl(${Math.round(hue % 360)} ${saturation}% ${Math.round(100 - .44 * saturation)}% / ${opacity.toFixed(2)})`;
}

/** Small, still examples for browsing. Only the main keyboard animates. */
export function effectSample(scene: LightingScene): string {
  const presses = [{ x: .43, y: .5, at: .25 }];
  const sampleScene = { ...scene, brightness: Math.max(scene.brightness, .7) };
  const sample = Array.from({ length: 24 }, (_, i) => {
    const color = effectColor(sampleScene, { x: (i % 8) / 7, y: Math.floor(i / 8) / 2 }, .55, presses);
    return color ? `<i style="--sample-light:${color}"></i>` : "<i></i>";
  }).join("");
  return `<span class="effect-sample" aria-hidden="true">${sample}</span>`;
}

export interface EffectChoice { id: number; name: string; scene: LightingScene }

export function effectGallery(choices: EffectChoice[], selected: number | undefined, escape: (s: string) => string): string {
  const groups = [
    { name: "Steady", choices: choices.filter(({ scene }) => !moving(scene.kind) && scene.kind !== "unknown") },
    { name: "Animated", choices: choices.filter(({ scene }) => moving(scene.kind) && !reactive(scene.kind)) },
    { name: "Reactive", choices: choices.filter(({ scene }) => reactive(scene.kind)) },
    { name: "Other effects", choices: choices.filter(({ scene }) => scene.kind === "unknown") },
  ];
  return `<section class="effect-gallery" aria-label="Lighting effects">${groups.filter(group => group.choices.length).map(group =>
    `<div class="effect-group"><h3>${group.name}</h3><div class="effect-grid">${group.choices.map(({ id, name, scene }) =>
      `<button type="button" class="effect-choice" data-preview-effect="${id}" aria-pressed="${id === selected}">${effectSample(scene)}<span>${escape(name)}</span></button>`
    ).join("")}</div></div>`
  ).join("")}</section>`;
}

export class KeyboardLightingPreview {
  private frame?: number;
  private paused = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private scene?: LightingScene;
  private keys: { key: LayoutKey; point: Point; swatch: HTMLElement }[] = [];
  private presses: Press[] = [];
  private time = 0;
  private nextPress = .12;

  show(board: HTMLElement, layout: LayoutKey[], scene?: LightingScene) {
    this.stop();
    board.classList.toggle("show-light", !!scene);
    if (!scene) return;
    this.scene = scene;
    const width = Math.max(...layout.map(key => key.x + key.w));
    const height = Math.max(...layout.map(key => key.y + key.h));
    const positions = new Map(layout.map(k => [`${k.r}:${k.c}`, k]));
    for (const node of board.querySelectorAll<HTMLElement>("[data-preview-key]")) {
      const key = positions.get(node.dataset.previewKey!);
      if (!key) continue;
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.setAttribute("aria-hidden", "true");
      node.append(swatch);
      this.keys.push({ key, point: { x: (key.x + key.w / 2) / width, y: (key.y + key.h / 2) / height }, swatch });
    }
    this.paint();
    this.play();
  }

  get isPaused() { return this.paused; }

  toggle() {
    this.paused = !this.paused;
    if (this.paused && this.frame !== undefined) {
      window.cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
    if (!this.paused && this.frame === undefined) this.play();
  }

  stop() {
    if (this.frame !== undefined) window.cancelAnimationFrame(this.frame);
    this.frame = undefined;
    for (const { swatch } of this.keys) swatch.remove();
    this.keys = [];
    this.scene = undefined;
    this.presses = [];
    this.time = 0;
    this.nextPress = .12;
  }

  private paint() {
    const scene = this.scene!;
    for (const { key, point, swatch } of this.keys) {
      const color = scene.custom?.(key) ?? effectColor(scene, point, this.time, this.presses);
      swatch.style.setProperty("--key-light", color ?? "transparent");
      swatch.hidden = !color;
    }
  }

  private play() {
    if (this.paused || !this.scene || !moving(this.scene.kind) || !this.scene.brightness || !this.keys.length || !window.requestAnimationFrame) return;
    let last: number | undefined;
    const animate = (now: number) => {
      if (last === undefined) last = now - 40;
      const elapsed = now - last;
      if (elapsed >= 40) {
        last = now;
        this.time += Math.min(elapsed, 80) / 1000;
        if (reactive(this.scene!.kind) && this.time >= this.nextPress) {
          const key = this.keys[Math.floor(Math.random() * this.keys.length)];
          this.presses = this.presses.filter(press => this.time - press.at < 2);
          this.presses.push({ ...key.point, at: this.time });
          this.nextPress = this.time + .32 + Math.random() * .7;
        }
        this.paint();
      }
      this.frame = window.requestAnimationFrame(animate);
    };
    this.frame = window.requestAnimationFrame(animate);
  }
}

export function previewBar(title: string, action: string | undefined, scene: LightingScene | undefined, paused: boolean, escape: (s: string) => string) {
  return `<span><b>${escape(title)}</b>${scene?.kind === "unknown" ? " · Preview unavailable" : reactive(scene?.kind ?? "off") ? " · Simulated key presses" : scene ? " · On-screen preview" : ""}</span>
    <div class="row">${scene && scene.brightness > 0 && moving(scene.kind) ? `<button class="btn small" data-board-preview="motion">${paused ? "Play" : "Pause"}</button>` : ""}
    ${action ? `<button class="btn small" data-board-preview="clear">Clear preview</button><button class="btn small primary" data-board-preview="apply">${action}</button>` : ""}</div>`;
}
