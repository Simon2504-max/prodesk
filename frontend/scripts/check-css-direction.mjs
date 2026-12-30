// Fails when a stylesheet uses a physical direction (left, right). The interface is
// right-to-left: use logical properties such as margin-inline-start or text-align: start.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

/**
 * @param {string} css
 * @returns {{ line: number, text: string }[]}
 */
export function findPhysicalDirections(css) {
  // Blank out comments and keep their line breaks, so line numbers stay right.
  const code = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  return code.split("\n").flatMap((text, index) =>
    /(?<!\w)(left|right)(?!\w)/i.test(text) ? [{ line: index + 1, text: text.trim() }] : [],
  );
}

/**
 * @param {string} directory
 * @returns {string[]}
 */
export function cssFiles(directory) {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".css"))
    .map((name) => join(directory, name));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = cssFiles(fileURLToPath(new URL("../src", import.meta.url)));
  let failures = 0;
  for (const file of files) {
    for (const { line, text } of findPhysicalDirections(readFileSync(file, "utf8"))) {
      failures += 1;
      process.stderr.write(`${file}:${line}: physical direction: ${text}\n`);
    }
  }
  if (files.length === 0) {
    failures += 1;
    process.stderr.write("No CSS file found: is the path right?\n");
  }
  process.stdout.write(`${files.length} CSS file(s) checked, ${failures} problem(s)\n`);
  process.exitCode = failures ? 1 : 0;
}
