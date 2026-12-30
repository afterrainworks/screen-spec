import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = "src/content/docs/";
mkdirSync("dist/plain", { recursive: true });
for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
  const src = readFileSync(dir + file, "utf8");
  const title = src.match(/^title: (.*)$/m)[1];
  writeFileSync("dist/plain/" + file, src.replace(/^---[\s\S]*?---\n/, "# " + title + "\n"));
}
