import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";

export function loansFor(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  status: Doc<"loans">["status"],
) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", status),
    )
    .collect();
}

/**
 * Record a notification in the outbox and schedule its delivery. Both happen
 * in the caller's transaction, so a loan change and its notification cannot
 * diverge.
 */
export async function emit(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  type: Doc<"events">["type"],
  recipientId: Id<"users">,
) {
  const eventId = await ctx.db.insert("events", {
    loanId: loan._id,
    type,
    recipientId,
    status: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}
