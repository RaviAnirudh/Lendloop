import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { LIMITS } from "../shared/constants";
import { findViewer, requireViewer } from "./lib/auth";
import { today } from "./lib/dates";
import { emit, loansFor } from "./lib/loans";
import { category, condition } from "./lib/validators";

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name || name.length > LIMITS.nameLength) {
    throw new ConvexError(`Name must be 1-${LIMITS.nameLength} characters.`);
  }
  if (!description || description.length > LIMITS.descriptionLength) {
    throw new ConvexError(
      `Description must be 1-${LIMITS.descriptionLength} characters.`,
    );
  }
  return { ...input, name, description };
}

function activeTools(ctx: QueryCtx) {
  return ctx.db
    .query("tools")
    .withIndex("by_deletedAt", (q) => q.eq("deletedAt", undefined))
    .order("desc")
    .take(200);
}

async function availability(ctx: QueryCtx, toolId: Id<"tools">) {
  const now = today();
  const approved = await loansFor(ctx, toolId, "approved");
  approved.sort((a, b) => a.startDate.localeCompare(b.startDate));
  const current = approved.find((loan) => loan.startDate <= now);
  const next = approved.find((loan) => loan.startDate > now);
  return {
    available: !current,
    // Dates only: who holds the tool is not other neighbors' business.
    dueBack: current?.endDate ?? null,
    overdue: current ? current.endDate < now : false,
    nextBooking: next
      ? { startDate: next.startDate, endDate: next.endDate }
      : null,
  };
}

async function present(ctx: QueryCtx, tool: Doc<"tools">, viewer: Doc<"users">) {
  const owner = await ctx.db.get(tool.ownerId);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    ownerName: owner?.name ?? "Neighbor",
    ownerTrusted: owner?.trustedLender ?? false,
    mine: tool.ownerId === viewer._id,
    ...(await availability(ctx, tool._id)),
  };
}

/** The only unauthenticated query. Returns name and category, nothing else. */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const result: { name: string; category: string }[] = [];
    for (const tool of await activeTools(ctx)) {
      if ((await availability(ctx, tool._id)).available) {
        result.push({ name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const viewer = await findViewer(ctx);
    if (!viewer) return [];
    const tools = (await activeTools(ctx)).filter(
      (tool) => !args.category || tool.category === args.category,
    );
    return await Promise.all(tools.map((tool) => present(ctx, tool, viewer)));
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.filter((t) => !t.deletedAt).map((t) => present(ctx, t, viewer)),
    );
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    return await ctx.db.insert("tools", { ...clean(args), ownerId: viewer._id });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    // Owners only. Admins can remove listings but not rewrite them.
    if (!tool || tool.deletedAt || tool.ownerId !== viewer._id) {
      throw new ConvexError("You can only edit your own listings.");
    }
    await ctx.db.patch(toolId, clean(fields));
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    const isOwner = tool?.ownerId === viewer._id;
    if (!tool || tool.deletedAt || (!isOwner && viewer.role !== "admin")) {
      throw new ConvexError("You can only remove your own listings.");
    }

    const now = today();
    const approved = await loansFor(ctx, toolId, "approved");
    const inProgress = approved.some((loan) => loan.startDate <= now);
    // An owner must get the tool back first. An admin takedown goes through,
    // and the in-progress loan stays open so it can still be returned.
    if (inProgress && viewer.role !== "admin") {
      throw new ConvexError("Mark the current loan as returned first.");
    }

    for (const loan of await loansFor(ctx, toolId, "requested")) {
      await ctx.db.patch(loan._id, { status: "declined" });
      await emit(ctx, loan, "request_declined", loan.borrowerId);
    }
    for (const loan of approved.filter((l) => l.startDate > now)) {
      await ctx.db.patch(loan._id, { status: "cancelled" });
      await emit(ctx, loan, "request_cancelled", loan.borrowerId);
    }
    await ctx.db.patch(toolId, { deletedAt: Date.now() });
  },
});
