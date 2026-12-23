/** Internal functions behind the signed HTTP endpoints that n8n calls. */
import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { daysBetween, today } from "./lib/dates";

/** How long a claim blocks others before we assume its run died. */
export const CLAIM_LEASE_MS = 10 * 60e3;

export const reminderKey = (loanId: string, date: string) =>
  `overdue:${loanId}:${date}`;

function findDelivery(ctx: QueryCtx, key: string) {
  return ctx.db
    .query("deliveries")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

export const overdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = today();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").lt("endDate", now),
      )
      .take(500);

    const due = [];
    for (const loan of loans) {
      const key = reminderKey(loan._id, now);
      if ((await findDelivery(ctx, key))?.status === "sent") continue;
      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);
      due.push({
        key,
        borrower: {
          name: borrower?.name ?? "Neighbor",
          email: borrower?.email ?? null,
        },
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, now),
      });
    }
    return due;
  },
});

/**
 * Turn a key into the loan it refers to, rejecting anything that does not
 * correspond to real, current work.
 */
async function resolveKey(ctx: QueryCtx, key: string) {
  const [prefix, rawId, date, ...rest] = key.split(":");
  if (rest.length) return null;
  if (prefix === "event" && rawId && !date) {
    const id = ctx.db.normalizeId("events", rawId);
    const event = id && (await ctx.db.get(id));
    return event ? { loanId: event.loanId, kind: "request" as const } : null;
  }
  if (prefix === "overdue" && rawId && date === today()) {
    const id = ctx.db.normalizeId("loans", rawId);
    const loan = id && (await ctx.db.get(id));
    // Re-checked at send time: it may have been returned since the fetch.
    return loan && loan.status === "approved" && loan.endDate < date
      ? { loanId: loan._id, kind: "reminder" as const }
      : null;
  }
  return null;
}

/**
 * Atomically reserve the right to send one message. Because mutations are
 * serializable, concurrent or retried runs cannot both get "send".
 */
export const claim = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const existing = await findDelivery(ctx, key);
    if (existing?.status === "sent") return "already_sent" as const;

    const target = await resolveKey(ctx, key);
    if (!target) return "obsolete" as const;

    const now = Date.now();
    if (!existing) {
      await ctx.db.insert("deliveries", {
        key,
        ...target,
        status: "claimed",
        claimedAt: now,
      });
      return "send" as const;
    }
    if (
      existing.status === "claimed" &&
      now - existing.claimedAt < CLAIM_LEASE_MS
    ) {
      return "in_progress" as const;
    }
    await ctx.db.patch(existing._id, { status: "claimed", claimedAt: now });
    return "send" as const;
  },
});

/** Write the outcome back. Repeating it changes nothing; "sent" is final. */
export const complete = internalMutation({
  args: {
    key: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, { key, status }) => {
    const delivery = await findDelivery(ctx, key);
    if (!delivery) return "unknown" as const;
    if (delivery.status !== "sent") {
      await ctx.db.patch(delivery._id, {
        status,
        sentAt: status === "sent" ? Date.now() : undefined,
      });
    }
    return "ok" as const;
  },
});

export const reportError = internalMutation({
  args: {
    key: v.string(),
    workflow: v.string(),
    node: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationErrors")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (existing) return;
    await ctx.db.insert("automationErrors", {
      key: args.key.slice(0, 100),
      workflow: args.workflow.slice(0, 100),
      node: args.node.slice(0, 100),
      message: args.message.slice(0, 500),
    });
  },
});
