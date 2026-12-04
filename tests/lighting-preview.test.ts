import { expect, it } from "vitest";
import { effectColor, effectSample } from "../src/lighting-preview";
import { viaScene } from "../src/lighting-scenes";
import { zen75 } from "../src/via/zen75";

it("shows a spectrum on the keyboard and tiles with Solid white selected", () => {
  const lights = new Map([[1, [64]], [2, [1]], [3, [128]], [4, [0, 0]]]);
  const solid = viaScene(zen75, lights)!;
  const rainbow = viaScene(zen75, lights, 17)!;
  const left = { x: .15, y: .5 };
  const right = { x: .55, y: .5 };

  expect(effectColor(solid, left, 0)).toBe("hsl(0 0% 100% / 0.50)");
  expect(effectColor(rainbow, left, 0)).toMatch(/ 100% /);
  expect(effectColor(rainbow, left, 0)).not.toEqual(effectColor(rainbow, right, 0));
  expect(new Set(effectSample(rainbow).match(/hsl\([^)]*\)/g)).size).toBeGreaterThan(3);
  expect(lights.get(4)).toEqual([0, 0]);
});

it("uses the effect palette when the VIA definition hides the Color control", () => {
  const white = new Map([[4, [0, 0]]]);
  const red = new Map([[4, [0, 255]]]);
  expect(viaScene(zen75, white, 24)).toEqual(viaScene(zen75, red, 24));
  expect(viaScene(zen75, white, 1)).not.toEqual(viaScene(zen75, red, 1));
});
