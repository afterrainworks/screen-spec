import { readFileSync, readdirSync } from "node:fs";
const dir = "src/content/docs/";
const links = new Set(
  readdirSync(dir).flatMap((file) =>
    Array.from(
      readFileSync(dir + file, "utf8").matchAll(/\]\((https:\/\/[^)]+)\)/g),
      (m) => m[1].split("#")[0],
    ),
  ),
);
for (const link of links) {
  const url = new URL(link);
  if (
    ![
      "github.com",
      "yabane-guide.memorablepistachio32.chatgpt.site",
      "yabane-planning-95.memorablepistachio32.chatgpt.site",
    ].includes(url.hostname)
  )
    throw Error("Review new external host");
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    console.log(res.status, link);
    if ([404, 410].includes(res.status)) process.exitCode = 1;
    else if (res.status !== 200) console.warn("::warning::Manual check " + link + " " + res.status);
  } catch {
    console.warn("::warning::Unavailable " + link);
  }
}
