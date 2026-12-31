import * as client from "openid-client";

export function provider({ issuer, origin, clientId, clientSecret }) {
  if (
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    new URL(issuer).protocol !== "https:" ||
    !clientId ||
    !clientSecret
  )
    throw Error("Invalid OIDC configuration");
  const callback = origin + "/oidc/callback",
    flows = new Map();
  let config;
  async function discover() {
    if (!config) {
      const c = await client.discovery(new URL(issuer), clientId, clientSecret);
      client.enableNonRepudiationChecks(c);
      config = c;
    }
    return config;
  }
  const cookie = "; Path=/; HttpOnly; Secure; SameSite=Lax";
  return {
    async start(res) {
      const c = await discover();
      for (const [id, flow] of flows) if (flow.expires < Date.now()) flows.delete(id);
      if (flows.size >= 512) throw Error("Too many sign-in requests");
      const id = client.randomState(),
        state = client.randomState(),
        nonce = client.randomNonce(),
        verifier = client.randomPKCECodeVerifier();
      const url = client.buildAuthorizationUrl(c, {
        redirect_uri: callback,
        scope: "openid",
        response_type: "code",
        state,
        nonce,
        code_challenge: await client.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      });
      flows.set(id, {
        expires: Date.now() + 300000,
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: verifier,
      });
      res.setHeader("Set-Cookie", "__Host-ssFlow=" + id + cookie + "; Max-Age=300");
      res.setHeader("Location", url.href);
    },
    async finish(req, url) {
      const id = req.headers.cookie?.match(/(?:^|; *)__Host-ssFlow=([^;]+)/)?.[1];
      const flow = flows.get(id);
      flows.delete(id);
      if (!flow || flow.expires <= Date.now()) throw Error("Sign-in expired");
      const tokens = await client.authorizationCodeGrant(await discover(), url, {
        ...flow,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub || claims.iss !== issuer || typeof claims.sub !== "string")
        throw Error("Unverified identity");
      return claims.sub;
    },
    clear: "__Host-ssFlow=" + cookie + "; Max-Age=0",
  };
}
