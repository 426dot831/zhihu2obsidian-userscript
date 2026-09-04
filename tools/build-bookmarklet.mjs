import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(projectDir, "zhihu2obsidian.user.js");
const outputPath = resolve(projectDir, "bookmarklet.js");
const source = await readFile(sourcePath, "utf8");
const body = source
  .replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, "")
  .trim();

await writeFile(outputPath, `javascript:(()=>{${body}\n})();\n`);
