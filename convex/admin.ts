import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

/** Everything that failed, so no automation problem stays silent. */
export const failures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("events")
      .withIndex("by_status_next", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    const errors = await ctx.db.query("automationErrors").order("desc").take(50);
    return {
      events: events.map((e) => ({
        _id: e._id,
        type: e.type,
        attempts: e.attempts,
        error: e.lastError ?? "unknown",
      })),
      workflowErrors: errors.map((e) => ({
        _id: e._id,
        at: e._creationTime,
        workflow: e.workflow,
        node: e.node,
        message: e.message,
      })),
    };
  },
});

export const retryEvent = mutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireAdmin(ctx);
    const event = await ctx.db.get(eventId);
    if (event?.status !== "failed") return;
    await ctx.db.patch(eventId, {
      status: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
  },
});
