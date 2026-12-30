import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("declares a Hebrew, right-to-left page", () => {
  const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");

  expect(page.documentElement.lang).toBe("he");
  expect(page.documentElement.dir).toBe("rtl");
});
