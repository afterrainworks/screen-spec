import { handle } from "./service.mjs";
import { BUILD } from "../editor-src/release.mjs";

// Test-only entry point. No identity provider or remote bindings.
export default {
  fetch(request, env) {
    if (new URL(request.url).origin !== "https://drill.invalid") return new Response(null, { status: 403 });
    if (request.method === "PUT" && request.headers.get("X-Screen-Build") !== BUILD)
      return new Response(null, { status: 412 });
    return handle(request, env, "local-test");
  },
};
