import { DatabaseSync, backup } from "node:sqlite";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  openSync,
  closeSync,
  readSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  fsyncSync,
  linkSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { dirname, join } from "node:path";
process.umask(0o077);
const [op, src, keyFile, dest] = process.argv.slice(2);
const magic = Buffer.from("SSVAULT1");
function check(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw Error("DB integrity");
    const images = new Map(
      db
        .prepare("SELECT project,key,w,h FROM images")
        .all()
        .map((x) => [JSON.stringify([x.project, x.key]), x]),
    );
    const heads = new Map();
    let revisions = 0;
    for (const { project, id, rev, body } of db
      .prepare("SELECT project,id,rev,body FROM revisions ORDER BY seq")
      .iterate()) {
      const row = JSON.parse(body),
        index = JSON.stringify([project, id]);
      if (row.rev !== rev || row.id !== id || rev !== (heads.get(index) ?? 0) + 1)
        throw Error("Revision mismatch");
      heads.set(index, rev);
      for (const d of [row.d, ...row.approved])
        for (const p of d.pages ?? []) {
          const img = images.get(JSON.stringify([project, p.key]));
          if (!img || img.w !== p.w || img.h !== p.h) throw Error("Missing image");
        }
      revisions++;
    }
    return { screens: heads.size, revisions, images: images.size };
  } finally {
    db.close();
  }
}
function sync(path) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
if (op === "keygen" && src && !keyFile) {
  writeFileSync(src, randomBytes(32), { flag: "wx", mode: 0o600, flush: true });
} else {
  if (!["backup", "restore"].includes(op) || !dest)
    throw Error("keygen KEY | backup DB KEY ARCHIVE | restore ARCHIVE KEY NEW_DB");
  const key = readFileSync(keyFile);
  if (key.length !== 32 || (process.platform !== "win32" && statSync(keyFile).mode & 0o077))
    throw Error("Private 32-byte key required");
  if (["", "-wal", "-shm", "-journal"].some((s) => existsSync(dest + s)))
    throw Error("Destination already in use");
  const dir = mkdtempSync(join(dirname(op === "backup" ? src : dest), ".vault-")),
    plain = join(dir, "snapshot");
  let out;
  try {
    let stats;
    out = op === "backup" ? mkdtempSync(join(dirname(dest), ".archive-")) : dir;
    const sealed = join(out, "sealed");
    if (op === "backup") {
      const db = new DatabaseSync(src, { readOnly: true });
      try {
        await backup(db, plain);
      } finally {
        db.close();
      }
      stats = check(plain);
      const nonce = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(magic);
      writeFileSync(sealed, Buffer.concat([magic, nonce]));
      await pipeline(createReadStream(plain), cipher, createWriteStream(sealed, { flags: "a" }));
      appendFileSync(sealed, cipher.getAuthTag());
    } else {
      const size = statSync(src).size,
        header = Buffer.alloc(20),
        tag = Buffer.alloc(16);
      const fd = openSync(src, "r");
      try {
        if (
          size <= 36 ||
          readSync(fd, header, 0, 20, 0) !== 20 ||
          !header.subarray(0, 8).equals(magic) ||
          readSync(fd, tag, 0, 16, size - 16) !== 16
        )
          throw Error("Invalid archive");
      } finally {
        closeSync(fd);
      }
      const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(8));
      decipher.setAAD(magic);
      decipher.setAuthTag(tag);
      await pipeline(
        createReadStream(src, { start: 20, end: size - 17 }),
        decipher,
        createWriteStream(plain, { flags: "wx" }),
      );
      stats = check(plain);
    }
    const output = op === "backup" ? sealed : plain;
    sync(output);
    linkSync(output, dest);
    if (process.platform !== "win32") sync(dirname(dest));
    console.log(JSON.stringify(stats));
  } finally {
    if (out && out !== dir) rmSync(out, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}
