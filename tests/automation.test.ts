import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { sign } from "../convex/lib/hmac";
import { setup } from "./setup";

const SECRET = "test-secret";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-03-10T12:00:00Z") });
  vi.stubEnv("N8N_TO_CONVEX_SECRET", SECRET);
  vi.stubEnv("CONVEX_TO_N8N_SECRET", SECRET);
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function call(
  t: Awaited<ReturnType<typeof setup>>["t"],
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  { secret = SECRET, age = 0 } = {},
) {
  const raw = body ? JSON.stringify(body) : "";
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  return t.fetch(path, {
    method,
    body: raw || undefined,
    headers: {
      "x-lendloop-timestamp": timestamp,
      "x-lendloop-signature": await sign(secret, `${timestamp}.${method}.${path}.${raw}`),
    },
  });
}

async function overdueLoan() {
  const context = await setup();
  const loanId = await context.request(0, 1);
  await context.owner.as.mutation(api.loans.decide, { loanId, approve: true });
  vi.setSystemTime(new Date("2026-03-15T12:00:00Z"));
  return { ...context, loanId };
}

describe("HTTP endpoints", () => {
  test("reject unsigned, wrongly signed and stale requests", async () => {
    const { t } = await setup();
    const path = "/automation/overdue-loans";
    expect((await t.fetch(path, { method: "GET" })).status).toBe(401);
    expect((await call(t, "GET", path, undefined, { secret: "wrong" })).status).toBe(401);
    expect((await call(t, "GET", path, undefined, { age: 3600 })).status).toBe(401);
    expect((await call(t, "GET", path)).status).toBe(200);
  });

  test("send a reminder once, however often the run repeats", async () => {
    const { t, borrower } = await overdueLoan();
    const list = async () =>
      (await (await call(t, "GET", "/automation/overdue-loans")).json()).loans;

    const [due] = await list();
    expect(due).toMatchObject({ toolName: "Cordless drill", daysOverdue: 4 });
    expect(due.borrower).toEqual({ name: "ben", email: "ben@example.com" });

    const claim = async () =>
      (await (await call(t, "POST", "/automation/deliveries/claim", { key: due.key })).json()).decision;
    expect(await claim()).toBe("send");
    expect(await claim()).toBe("in_progress");

    const done = { key: due.key, status: "sent" };
    await call(t, "POST", "/automation/deliveries/complete", done);
    await call(t, "POST", "/automation/deliveries/complete", done);
    // A late failure report cannot undo a successful send.
    await call(t, "POST", "/automation/deliveries/complete", { key: due.key, status: "failed" });

    expect(await claim()).toBe("already_sent");
    expect(await list()).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("deliveries").collect())).toHaveLength(1);
    const [loan] = await borrower.as.query(api.loans.mine, {});
    expect(loan.activity.map((a) => a.label)).toEqual(["Reminder sent"]);
  });

  test("allow a failed reminder to be retried, but not a returned loan", async () => {
    const { t, owner, loanId } = await overdueLoan();
    const key = `overdue:${loanId}:2026-03-15`;
    const claim = () => t.mutation(internal.automation.claim, { key });

    expect(await claim()).toBe("send");
    await t.mutation(internal.automation.complete, { key, status: "failed" });
    expect(await claim()).toBe("send");

    await t.mutation(internal.automation.complete, { key, status: "failed" });
    await owner.as.mutation(api.loans.markReturned, { loanId });
    expect(await claim()).toBe("obsolete");
  });

  test("record each n8n failure once", async () => {
    const { t, admin } = await setup();
    const report = { key: "exec-1", workflow: "w", node: "n", message: "boom" };
    await call(t, "POST", "/automation/errors", report);
    await call(t, "POST", "/automation/errors", report);
    expect((await admin.as.query(api.admin.failures, {})).workflowErrors).toHaveLength(1);
  });
});

describe("outbound webhook", () => {
  test("sends a signed, minimal payload", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { t, request } = await setup();
    await request();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const [, init] = fetchMock.mock.calls[0];
    const headers = init.headers as Record<string, string>;
    const raw = init.body as string;
    expect(headers["x-lendloop-signature"]).toBe(
      await sign(SECRET, `${headers["x-lendloop-timestamp"]}.${raw}`),
    );
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual([
      "counterpartName", "endDate", "eventId", "recipient", "startDate", "toolName", "type",
    ]);
    expect(JSON.parse(raw).recipient).toEqual({ name: "olive", email: "olive@example.com" });
  });

  test("retries, then surfaces the failure", async () => {
    const fetchMock = vi.fn(async () => new Response("no", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { t, admin, borrower, request } = await setup();
    await request();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    const { events } = await admin.as.query(api.admin.failures, {});
    expect(events).toMatchObject([{ attempts: 6, error: "n8n responded 500" }]);
    const [loan] = await borrower.as.query(api.loans.mine, {});
    expect(loan.activity[0].label).toBe("Notification failed");
  });
});
