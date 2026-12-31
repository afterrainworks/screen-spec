// Test-only IdP. Bind only to the loopback interface in an isolated test environment.
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, randomUUID, createHash, sign } from "node:crypto";
const issuer = "https://127.0.0.1:4499";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const codes = new Map();
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
createServer({ key: readFileSync("key.pem"), cert: readFileSync("cert.pem") }, async (req, res) => {
  const { pathname, searchParams: q } = new URL(req.url, issuer);
  res.setHeader("content-type", "application/json");
  const send = (x) => res.end(JSON.stringify(x));
  if (pathname === "/.well-known/openid-configuration")
    return send({
      issuer,
      authorization_endpoint: issuer + "/auth",
      token_endpoint: issuer + "/token",
      jwks_uri: issuer + "/keys",
      id_token_signing_alg_values_supported: ["RS256"],
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
    });
  if (pathname === "/keys")
    return send({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256" }] });
  if (
    pathname === "/auth" &&
    q.get("code_challenge_method") === "S256" &&
    q.get("nonce") &&
    q.get("state") &&
    q.get("client_id") === "screen"
  ) {
    const code = randomUUID();
    codes.set(code, q);
    const url = new URL(q.get("redirect_uri"));
    url.searchParams.set("code", code);
    url.searchParams.set("state", q.get("state"));
    res.writeHead(302, { location: url.href });
    return res.end();
  }
  if (pathname === "/token") {
    let s = "";
    for await (const chunk of req) s += chunk;
    const data = new URLSearchParams(s),
      code = data.get("code"),
      params = codes.get(code);
    codes.delete(code);
    if (
      params &&
      data.get("client_secret") === "test-only" &&
      data.get("redirect_uri") === params.get("redirect_uri") &&
      createHash("sha256").update(data.get("code_verifier")).digest("base64url") ===
        params.get("code_challenge")
    ) {
      const sub = params.get("as") || "d01",
        now = Math.floor(Date.now() / 1000);
      const jwt =
        encode({ alg: "RS256", kid: "test" }) +
        "." +
        encode({
          sub,
          iss: issuer,
          aud: sub === "bad-aud" ? "wrong" : "screen",
          exp: now + 120,
          iat: now,
          nonce: sub === "bad-nonce" ? "wrong" : params.get("nonce"),
        });
      return send({
        access_token: "fake",
        token_type: "Bearer",
        id_token:
          jwt +
          "." +
          (sub === "bad-signature"
            ? "invalid"
            : sign("sha256", Buffer.from(jwt), privateKey).toString("base64url")),
      });
    }
  }
  res.statusCode = 400;
  send({ error: "invalid_request" });
}).listen(4499, "127.0.0.1", () => console.log("test IdP ready"));
