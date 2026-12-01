// Isolated remote-binding development probe. Never deploy this Worker.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/probe") {
      return new Response(null, { status: 404 });
    }
    const auth = request.headers.get("Authorization") || "";
    if (!/^Bearer [a-f0-9]{64}$/.test(auth)) {
      return Response.json({ ok: false }, { status: 403 });
    }
    const origin = "http://127.0.0.1:8788";
    const headers = { Authorization: auth };
    try {
      const denied = await env.PRIVATE_VALIDATOR.fetch(origin + "/health", {
        headers: { Authorization: "Bearer invalid" }, redirect: "error"
      });
      const health = await env.PRIVATE_VALIDATOR.fetch(origin + "/health", {
        headers, redirect: "error"
      });
      const closed = await env.PRIVATE_VALIDATOR.fetch(origin + "/validate", {
        method: "POST", headers, redirect: "error"
      });
      const body = health.status === 200 ? await health.json() : null;
      const ok = denied.status === 403 && health.status === 200 &&
        body?.ready === true && body?.validationEnabled === false &&
        body?.mode === "candidate" && closed.status === 503;
      return Response.json({ ok, denied: denied.status, health: health.status,
        uploads: closed.status, ready: body?.ready === true,
        validationEnabled: body?.validationEnabled ?? null },
        { status: ok ? 200 : 502, headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ ok: false, error: "private_binding_unavailable" },
        { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  }
};
