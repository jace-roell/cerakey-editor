export interface LayoutKey {
  r: number;
  c: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
}

/** Peak60 61-key ANSI: matrix row/col -> position in key units. Row 0 and cols 14-20 are unused. */
export const peak60Layout: LayoutKey[] = (() => {
  const rows: [number, [number, number][]][] = [
    [1, [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 2]]],
    [2, [[0, 1.5], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1.5]]],
    [3, [[0, 1.75], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [13, 2.25]]],
    [4, [[0, 2.25], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [13, 2.75]]],
    [5, [[0, 1.25], [1, 1.25], [2, 1.25], [6, 6.25], [10, 1.25], [11, 1.25], [12, 1.25], [13, 1.25]]],
  ];
  const out: LayoutKey[] = [];
  rows.forEach(([r, keys], y) => {
    let x = 0;
    for (const [c, w] of keys) {
      out.push({ r, c, x, y, w, h: 1 });
      x += w;
    }
  });
  return out;
})();

export function keyStyle(key: LayoutKey): string {
  return `left:calc(${key.x} * var(--key-pitch));top:calc(${key.y} * var(--key-pitch));width:calc(${key.w} * var(--key-pitch) - var(--key-gap));height:calc(${key.h} * var(--key-pitch) - var(--key-gap))`;
}

function boardSize(keys: LayoutKey[]) {
  return {
    width: Math.max(...keys.map(key => key.x + key.w)),
    height: Math.max(...keys.map(key => key.y + key.h)),
  };
}

export function boardStyle(keys: LayoutKey[]): string {
  const { width, height } = boardSize(keys);
  return `--board-width:${width};--board-height:${height}`;
}

/** The same physical layout drawn at card scale. Colors come only from the editor’s RGB values. */
export function keyboardPreview(keys: LayoutKey[], colors: (key: LayoutKey) => string | undefined): string {
  const { width, height } = boardSize(keys);
  return `<div class="mini-kb" aria-hidden="true" style="aspect-ratio:${width}/${height}">${keys.map(key => {
    const color = colors(key);
    return `<i style="left:${100 * key.x / width}%;top:${100 * key.y / height}%;width:calc(${100 * key.w / width}% - 2px);height:calc(${100 * key.h / height}% - 2px)${color ? `;--preview-color:${color}` : ""}"></i>`;
  }).join("")}</div>`;
}
