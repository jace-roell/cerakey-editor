// VIA stores hue and saturation as bytes. Brightness has its own control.
export function colorHex([hue, saturation]: number[]): string {
  const sector = (hue / 255) * 6;
  const channel = (offset: number) => {
    const k = (offset + sector) % 6;
    const level = 1 - (saturation / 255) * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(level * 255).toString(16).padStart(2, "0");
  };
  return "#" + [5, 3, 1].map(channel).join("");
}

export function hueSaturation(color: string, previousHue: number): number[] {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i+2), 16));
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta === 0) return [previousHue, 0];
  let sector = (g - b) / delta;
  if (max === g) sector = 2 + (b - r) / delta;
  else if (max === b) sector = 4 + (r - g) / delta;
  return [Math.round(((sector + 6) % 6) * 255 / 6), Math.round(delta / max * 255)];
}
