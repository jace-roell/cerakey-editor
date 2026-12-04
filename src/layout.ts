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

const pitch = 59;
const gap = 5;

export function keyStyle(key: LayoutKey): string {
  return `left:${key.x * pitch}px;top:${key.y * pitch}px;width:${key.w * pitch - gap}px;height:${key.h * pitch - gap}px`;
}

export function boardStyle(keys: LayoutKey[]): string {
  const width = Math.max(...keys.map(key => key.x + key.w));
  const height = Math.max(...keys.map(key => key.y + key.h));
  return `width:${width * pitch - gap}px;height:${height * pitch - gap}px`;
}
