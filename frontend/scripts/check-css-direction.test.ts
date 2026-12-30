import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cssFiles, findPhysicalDirections } from "./check-css-direction.mjs";

it.each([
  "a { margin-left: 1rem; }",
  "a { padding-right: 1rem; }",
  "a { text-align: left; }",
  "a { RIGHT: 0; }",
  "a { border-top-left-radius: 1px; }",
])("finds %s", (css) => {
  expect(findPhysicalDirections(`/* one\ntwo */\n${css}`)).toEqual([{ line: 3, text: css }]);
});

it.each([
  "a { margin-inline-start: 1rem; text-align: start; }",
  "/* left */ .copyright { inset-inline-end: 0; }",
])("accepts %s", (css) => {
  expect(findPhysicalDirections(css)).toEqual([]);
});

it("finds nothing in the application stylesheets", () => {
  const files = cssFiles("src");

  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(findPhysicalDirections(readFileSync(file, "utf8")), file).toEqual([]);
  }
});
