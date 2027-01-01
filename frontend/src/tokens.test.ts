import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const tokens = new Map(
  Array.from(
    readFileSync("src/tokens.css", "utf8").matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|var\(--[\w-]+\));/g),
    ([, name = "", value = ""]) => [name, value] as const,
  ),
);

/** The value of a token. One that points to another has the color of that other. */
function color(token: string): string {
  const value = tokens.get(token);
  if (!value) throw new Error(`No color token --${token}`);
  const target = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
  return target ? color(target) : value;
}

function luminance(token: string): number {
  const hex = color(token);
  const [red = 0, green = 0, blue = 0] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [dark = 0, light = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

it.each([
  ["color-text", "color-page"],
  ["color-text", "color-surface"],
  ["color-text-muted", "color-page"],
  ["color-text-muted", "color-surface"],
  ["color-primary", "color-page"],
  ["color-primary", "color-surface"],
  ["color-danger", "color-page"],
  ["color-danger", "color-surface"],
  ["color-success", "color-page"],
  ["color-success", "color-surface"],
  ["color-on-primary", "color-primary"],
  ["color-on-primary", "color-primary-hover"],
  ["color-on-tile", "color-tile-clients"],
  ["color-on-tile", "color-tile-agenda"],
  ["color-on-tile", "color-tile-payments"],
  ["color-on-auth", "color-auth-start"],
  ["color-on-auth", "color-auth-middle"],
  ["color-on-auth", "color-auth-end"],
  ["color-on-chip-paid", "color-chip-paid"],
  ["color-on-chip-partial", "color-chip-partial"],
  ["color-on-chip-unpaid", "color-chip-unpaid"],
  ["color-on-chip-late", "color-chip-late"],
  ["color-on-chip-void", "color-chip-void"],
  ["color-on-chip-archived", "color-chip-archived"],
  ["color-on-chip-expected", "color-chip-expected"],
  ["color-on-chip-present", "color-chip-present"],
  ["color-on-chip-absent", "color-chip-absent"],
  ["color-text", "color-session"],
  ["color-text-muted", "color-session"],
  ["color-tile-agenda", "color-session"],
  ["color-tile-payments", "color-surface"],
  ["color-text-muted", "color-voided"],
  ["color-tile-clients", "color-surface"],
  ["color-tile-agenda", "color-surface"],
  ["color-tile-clients", "color-soft-clients"],
  ["color-tile-agenda", "color-soft-agenda"],
  ["color-tile-payments", "color-soft-payments"],
  ["color-due-now", "color-surface"],
  ["color-late", "color-surface"],
  ["color-upcoming", "color-surface"],
])("%s is readable on %s", (text, background) => {
  expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
});

it.each(["color-page", "color-surface"])("the focus ring is visible on %s", (background) => {
  expect(contrast("color-focus", background)).toBeGreaterThanOrEqual(3);
});

it("keeps every color in the tokens file", () => {
  const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  expect(css.match(/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(|:\s*(white|black)\b/gi)).toBeNull();
});

it("enlarges only the shekel sign, from fonts already on the device", () => {
  const css = readFileSync("src/tokens.css", "utf8");
  const [face = "", ...others] = css.match(/@font-face\s*{[^}]*}/g) ?? [];

  expect(others).toEqual([]);
  expect(face).toContain('font-family: "Shekel Sign";');
  expect(face).toContain("unicode-range: U+20AA;");
  expect(face).toMatch(/size-adjust: 1\d\d%;/);
  expect(face).toMatch(/src: local\("[^"]+"\)(, local\("[^"]+"\))*;/);
  // First, or another font would draw the sign before this one is asked.
  expect(css).toMatch(/--font: "Shekel Sign",/);
});

it("only uses tokens that exist", () => {
  const css = readFileSync("src/styles.css", "utf8");
  const declared = readFileSync("src/tokens.css", "utf8");

  for (const [, name = ""] of css.matchAll(/var\(--([\w-]+)\)/g)) {
    expect(declared).toContain(`--${name}:`);
  }
});
