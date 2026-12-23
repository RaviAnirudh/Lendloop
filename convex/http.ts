/** n8n -> Convex. Every route requires a fresh HMAC signature. */
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { isFresh, verify } from "./lib/hmac";

const MAX_BODY_BYTES = 10_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Signed message: `${timestamp}.${METHOD}.${path}.${rawBody}` */
function signed(
  handler: (
    ctx: ActionCtx,
    body: Record<string, unknown>,
  ) => Promise<Response>,
) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.N8N_TO_CONVEX_SECRET;
    if (!secret) return json({ error: "not configured" }, 503);

    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const signature = request.headers.get("x-lendloop-signature") ?? "";
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: "too large" }, 413);

    const { pathname } = new URL(request.url);
    const message = `${timestamp}.${request.method}.${pathname}.${raw}`;
    if (!isFresh(timestamp) || !(await verify(secret, message, signature))) {
      return json({ error: "unauthorized" }, 401);
    }

    let body: Record<string, unknown> = {};
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "invalid JSON" }, 400);
      }
    }
    return await handler(ctx, body ?? {});
  });
}

const http = httpRouter();

http.route({
  path: "/automation/overdue-loans",
  method: "GET",
  handler: signed(async (ctx) =>
    json({ loans: await ctx.runQuery(internal.automation.overdueLoans, {}) }),
  ),
});

http.route({
  path: "/automation/deliveries/claim",
  method: "POST",
  handler: signed(async (ctx, { key }) => {
    if (typeof key !== "string") return json({ error: "key required" }, 400);
    const decision = await ctx.runMutation(internal.automation.claim, { key });
    return json({ decision });
  }),
});

http.route({
  path: "/automation/deliveries/complete",
  method: "POST",
  handler: signed(async (ctx, { key, status }) => {
    if (typeof key !== "string" || (status !== "sent" && status !== "failed")) {
      return json({ error: "key and status required" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.complete, {
      key,
      status,
    });
    return json({ result }, result === "ok" ? 200 : 404);
  }),
});

http.route({
  path: "/automation/errors",
  method: "POST",
  handler: signed(async (ctx, { key, workflow, node, message }) => {
    await ctx.runMutation(internal.automation.reportError, {
      key: String(key),
      workflow: String(workflow),
      node: String(node),
      message: String(message),
    });
    return json({ result: "ok" });
  }),
});

export default http;
