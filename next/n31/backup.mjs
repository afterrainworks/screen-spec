import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const interval = Number(process.env.BACKUP_SECONDS ?? 86400);
if (!Number.isInteger(interval) || interval < 5 || interval > 604800)
  throw Error("Invalid BACKUP_SECONDS");
const vault = fileURLToPath(new URL("../vault.mjs", import.meta.url));
const [db, key, dir] = process.argv.slice(2);
while (true) {
  const name = new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID() + ".ssv";
  execFileSync(process.execPath, [vault, "backup", db, key, join(dir, name)], { stdio: "inherit" });
  console.log("Backup complete", name);
  await delay(interval * 1000);
}
