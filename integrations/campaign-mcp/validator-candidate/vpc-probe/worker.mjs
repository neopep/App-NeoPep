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
    // Manual redirect mode is supported on our compatibility date. Never follow
    // redirects: the strict expected statuses below reject every 3xx response.
    const forward = (path, init) => env.PRIVATE_VALIDATOR.fetch(
      new Request(origin + path, init)
    );
    let stage = "denied";
    const diagnostics = {};
    try {
      const denied = await forward("/health", {
        headers: { Authorization: "Bearer invalid" }, redirect: "manual"
      });
      diagnostics.denied = denied.status;
      await denied.body?.cancel();
      if (denied.status !== 403) {
        return Response.json({ ok: false, ...diagnostics }, { status: 502 });
      }
      stage = "health";
      const health = await forward("/health", {
        headers, redirect: "manual"
      });
      diagnostics.health = health.status;
      stage = "health_body";
      const body = health.status === 200 ? await health.json() : null;
      if (health.status !== 200) await health.body?.cancel();
      if (health.status !== 200 || body?.ready !== true ||
          body?.validationEnabled !== false || body?.mode !== "candidate") {
        return Response.json({ ok: false, ...diagnostics }, { status: 502 });
      }
      stage = "uploads";
      const closed = await forward("/validate", {
        method: "POST", headers, redirect: "manual"
      });
      diagnostics.uploads = closed.status;
      await closed.body?.cancel();
      const ok = denied.status === 403 && health.status === 200 &&
        body?.ready === true && body?.validationEnabled === false &&
        body?.mode === "candidate" && closed.status === 503;
      return Response.json({ ok, denied: denied.status, health: health.status,
        uploads: closed.status, ready: body?.ready === true,
        validationEnabled: body?.validationEnabled ?? null },
        { status: ok ? 200 : 502, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      // Allowlist documented error codes; never return the raw message or headers.
      const message = String(error?.message || "");
      const code = message.match(/\b(connection_refused|connection_terminated|connection_timeout|connection_limit_reached|destination_unavailable|destination_not_found|destination_ip_prohibited|destination_ip_unroutable|proxy_loop_detected|dns_error|dns_timeout|tls_protocol_error|tls_certificate_error|http_request_error|http_upgrade_failed|http_request_denied|http_protocol_error|http_response_incomplete|connection_read_timeout|connection_write_timeout|rate_limited|proxy_internal_error)\b/)?.[1] || "unknown";
      const kind = error instanceof TypeError ? "TypeError" :
        error instanceof Error ? "Error" : "other";
      // Classify generic proxy/runtime errors without exposing the message.
      const detail = /handshake.*timeout/i.test(message) ? "handshake_timeout" :
        /fetch failed/i.test(message) ? "fetch_failed" :
        /not supported|not implemented/i.test(message) ? "unsupported_operation" :
        /cannot read propert|undefined is not|is not a function/i.test(message) ? "binding_runtime_error" :
        /invalid.*url|parse.*url/i.test(message) ? "invalid_url" :
        /timed?\s*out|timeout/i.test(message) ? "timeout" :
        /remote proxy|remote binding/i.test(message) ? "remote_proxy_error" :
        /internal error/i.test(message) ? "internal_error" : "unclassified";
      console.error("NEO_VPC_DIAGNOSTIC", stage, code, kind, detail);
      return Response.json({ ok: false, error: code, stage, ...diagnostics },
        { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  }
};
