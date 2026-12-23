import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { findViewer, requireAdmin, requireViewer } from "./lib/auth";
import { assertValidRange, overlaps, today } from "./lib/dates";
import { emit, loansFor } from "./lib/loans";

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.deletedAt) throw new ConvexError("Tool not found.");
    if (tool.ownerId === viewer._id) {
      throw new ConvexError("You can't borrow your own tool.");
    }
    assertValidRange(startDate, endDate);

    const approved = await loansFor(ctx, toolId, "approved");
    if (approved.some((loan) => overlaps(loan, startDate, endDate))) {
      throw new ConvexError("The tool is already booked for those dates.");
    }
    const pending = await loansFor(ctx, toolId, "requested");
    if (
      pending.some(
        (loan) =>
          loan.borrowerId === viewer._id && overlaps(loan, startDate, endDate),
      )
    ) {
      throw new ConvexError("You already have a request for those dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      status: "requested",
    });
    const loan = (await ctx.db.get(loanId))!;
    await emit(ctx, loan, "request_created", tool.ownerId);
    return loanId;
  },
});

/** Approve or decline. Only the tool's owner, only while still pending. */
export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.ownerId !== viewer._id) {
      throw new ConvexError("That isn't a request for your tool.");
    }
    if (loan.status !== "requested") {
      throw new ConvexError("This request was already handled.");
    }
    if (approve) {
      if (loan.endDate < today()) {
        throw new ConvexError("Those dates have passed.");
      }
      // Convex mutations are serializable, so two approvals cannot both pass.
      const approved = await loansFor(ctx, loan.toolId, "approved");
      if (approved.some((o) => overlaps(o, loan.startDate, loan.endDate))) {
        throw new ConvexError("This overlaps a loan you already approved.");
      }
    }
    await ctx.db.patch(loanId, { status: approve ? "approved" : "declined" });
    await emit(
      ctx,
      loan,
      approve ? "request_approved" : "request_declined",
      loan.borrowerId,
    );
  },
});

/** The borrower withdraws, before the loan has started. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.borrowerId !== viewer._id) {
      throw new ConvexError("That isn't your request.");
    }
    const notStarted =
      loan.status === "requested" ||
      (loan.status === "approved" && loan.startDate > today());
    if (!notStarted) throw new ConvexError("This can no longer be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled" });
    await emit(ctx, loan, "request_cancelled", loan.ownerId);
  },
});

/** Only the owner can confirm they have the tool back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireViewer(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.ownerId !== viewer._id) {
      throw new ConvexError("Only the tool's owner can mark it returned.");
    }
    if (loan.status !== "approved" || loan.startDate > today()) {
      throw new ConvexError("This loan isn't in progress.");
    }
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await emit(ctx, loan, "loan_returned", loan.borrowerId);
  },
});

/** Recent automation on one loan, without recipients or error details. */
async function activityFor(ctx: QueryCtx, loan: Doc<"loans">) {
  const [deliveries, events] = await Promise.all([
    ctx.db
      .query("deliveries")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .collect(),
    ctx.db
      .query("events")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .collect(),
  ]);
  const sent = deliveries
    .filter((d) => d.sentAt)
    .map((d) => ({
      at: d.sentAt!,
      label: d.kind === "reminder" ? "Reminder sent" : "Notification sent",
    }));
  const failed = events
    .filter((e) => e.status === "failed")
    .map((e) => ({ at: e.nextAttemptAt, label: "Notification failed" }));
  return [...sent, ...failed].sort((a, b) => b.at - a.at).slice(0, 3);
}

async function present(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
  ]);
  const now = today();
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Neighbor",
    borrowerName: borrower?.name ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    started: loan.startDate <= now,
    overdue: loan.status === "approved" && loan.endDate < now,
    activity: await activityFor(ctx, loan),
  };
}

/** "My requests": loans where the viewer is the borrower. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await findViewer(ctx);
    if (!viewer) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => present(ctx, loan)));
  },
});

/** "Incoming requests": loans of the viewer's tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await findViewer(ctx);
    if (!viewer) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => present(ctx, loan)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((loan) => present(ctx, loan)));
  },
});
