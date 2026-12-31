import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { request } from "node:https";
import { randomBytes, scryptSync, X509Certificate } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

test("mTLS, account binding, draft key isolation and absolute expiry", { timeout: 90000 }, async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ss-tls-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const read = (name) => readFileSync(join(cwd, name));
  function ssl(...args) {
    execFileSync(process.env.OPENSSL_BIN || "openssl", args, { cwd, stdio: "pipe" });
  }
  ssl(
    "req",
    "-new",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=Temporary CA",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
  );
  for (const name of ["server", "alice", "bob"]) {
    ssl(
      "req",
      "-new",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-256",
      "-nodes",
      "-subj",
      "/CN=" + name,
      "-keyout",
      name + ".key",
      "-out",
      name + ".csr",
    );
    writeFileSync(
      join(cwd, "ext"),
      name === "server"
        ? "subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth"
        : "extendedKeyUsage=clientAuth",
    );
    ssl(
      "x509",
      "-req",
      "-days",
      "1",
      "-in",
      name + ".csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-extfile",
      "ext",
      "-out",
      name + ".pem",
    );
  }
  const password = randomBytes(20).toString("hex");
  const users = ["alice", "bob"].map((user) => {
    const salt = randomBytes(16).toString("hex");
    return {
      user,
      role: "designer",
      project: "EC",
      passwordHash: salt + ":" + scryptSync(password, salt, 32).toString("hex"),
      fingerprint256: new X509Certificate(read(user + ".pem")).fingerprint256,
    };
  });
  writeFileSync(
    join(cwd, "config.json"),
    JSON.stringify({
      users,
      sessionMinutes: 1,
      database: "data",
      tls: { key: "server.key", cert: "server.pem", ca: "ca.pem" },
    }),
  );
  const p = spawn(process.execPath, ["next/npm/bin/team.mjs", join(cwd, "config.json"), "0", "--init"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => p.kill());
  const origin = String((await once(p.stdout, "data"))[0]).trim();
  function call(name, user, cookie) {
    return new Promise((ok, bad) => {
      const req = request(
        origin + "/api/" + (cookie ? "draft-key" : "login"),
        {
          agent: false,
          ca: read("ca.pem"),
          ...(name ? { cert: read(name + ".pem"), key: read(name + ".key") } : {}),
          method: cookie ? "GET" : "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-Screen-User": user,
            "X-Screen-Project": "EC",
            Cookie: cookie || "",
          },
        },
        (res) => {
          let body = "";
          res.on("data", (x) => (body += x));
          res.on("end", () =>
            ok({
              status: res.statusCode,
              cookie: res.headers["set-cookie"]?.[0],
              secret: JSON.parse(body).secret,
            }),
          );
        },
      );
      req.on("error", bad);
      req.end(cookie ? undefined : JSON.stringify({ user, password }));
    });
  }
  await assert.rejects(call(null, "alice"));
  assert.equal((await call("bob", "alice")).status, 401);
  const a = await call("alice", "alice"),
    b = await call("bob", "bob");
  assert.match(a.cookie, /; Secure/);
  const ca = a.cookie.split(";")[0],
    cb = b.cookie.split(";")[0];
  assert.equal((await call("bob", "alice", ca)).status, 401);
  const get = async () => call("alice", "alice", ca);
  const first = await get();
  assert.equal(first.status, 200);
  assert.notEqual(first.secret, (await call("bob", "bob", cb)).secret);
  assert.equal(first.secret, (await get()).secret);
  await delay(60500);
  assert.equal((await get()).status, 401);
});
