import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { findViewer, requireAdmin } from "./lib/auth";

/** Called after sign-in. Takes no arguments: everything comes from the JWT. */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in.");

    const profile = {
      name: (identity.givenName ?? identity.name ?? "Neighbor").slice(0, 80),
      email: identity.email?.toLowerCase(),
    };
    const existing = await findViewer(ctx);
    if (existing) {
      // role and trustedLender are deliberately never touched here.
      await ctx.db.patch(existing._id, profile);
      return existing._id;
    }
    return await ctx.db.insert("users", {
      ...profile,
      tokenIdentifier: identity.tokenIdentifier,
      role: "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await findViewer(ctx);
    if (!viewer) return null;
    const { _id, name, role, trustedLender } = viewer;
    return { _id, name, role, trustedLender };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(500);
    return users.map(({ _id, name, email, role, trustedLender }) => ({
      _id,
      name,
      email,
      role,
      trustedLender,
    }));
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Internal: unreachable from any client. Bootstrap the first admin with
 *   npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: {
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
  },
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email.toLowerCase()))
      .unique();
    if (!user) throw new ConvexError("No user with that email has signed in.");
    await ctx.db.patch(user._id, { role });
    return { userId: user._id, role };
  },
});
