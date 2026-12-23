/** Convex -> n8n: deliver outbox events to the request-notification webhook. */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { sign } from "./lib/hmac";

const RETRY_DELAYS_MS = [30e3, 2 * 60e3, 10 * 60e3, 30 * 60e3, 60 * 60e3];

/**
 * Data minimization: this is everything n8n learns about an event. No user
 * ids, roles, descriptions, or the other person's contact details.
 */
export const payload = internalQuery({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;
    const [tool, recipient, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(event.recipientId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    const counterpart = event.recipientId === loan.ownerId ? borrower : owner;
    return {
      eventId,
      type: event.type,
      recipient: {
        name: recipient?.name ?? "Neighbor",
        email: recipient?.email ?? null,
      },
      counterpartName: counterpart?.name ?? "A neighbor",
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const body = await ctx.runQuery(internal.notifications.payload, {
      eventId,
    });
    if (!body) return;

    let error: string | undefined;
    try {
      const url = process.env.N8N_WEBHOOK_URL;
      const secret = process.env.CONVEX_TO_N8N_SECRET;
      if (!url || !secret) throw new Error("n8n webhook is not configured");

      const raw = JSON.stringify(body);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": await sign(secret, `${timestamp}.${raw}`),
        },
        body: raw,
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) error = `n8n responded ${response.status}`;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "request failed";
    }

    await ctx.runMutation(internal.notifications.recordAttempt, {
      eventId,
      error,
    });
  },
});

export const recordAttempt = internalMutation({
  args: { eventId: v.id("events"), error: v.optional(v.string()) },
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return;
    const attempts = event.attempts + 1;

    if (!error) {
      await ctx.db.patch(eventId, {
        status: "delivered",
        attempts,
        lastError: undefined,
      });
      return;
    }

    const delay = RETRY_DELAYS_MS[attempts - 1];
    console.warn(`Event ${eventId} attempt ${attempts} failed: ${error}`);
    if (delay === undefined) {
      await ctx.db.patch(eventId, {
        status: "failed",
        attempts,
        nextAttemptAt: Date.now(),
        lastError: error,
      });
      return;
    }
    await ctx.db.patch(eventId, {
      attempts,
      nextAttemptAt: Date.now() + delay,
      lastError: error,
    });
    await ctx.scheduler.runAfter(delay, internal.notifications.deliver, {
      eventId,
    });
  },
});

/**
 * Safety net: scheduled actions run at most once, so re-queue any event whose
 * attempt is well overdue. Duplicates are harmless thanks to the claim step.
 */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const stuck = await ctx.db
      .query("events")
      .withIndex("by_status_next", (q) =>
        q.eq("status", "pending").lt("nextAttemptAt", Date.now() - 2 * 60e3),
      )
      .take(50);
    for (const event of stuck) {
      await ctx.db.patch(event._id, { nextAttemptAt: Date.now() });
      await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
        eventId: event._id,
      });
    }
    return stuck.length;
  },
});
