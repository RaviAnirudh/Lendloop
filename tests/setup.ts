import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { today } from "../convex/lib/dates";

export const modules = import.meta.glob("../convex/**/*.{ts,js}");

export function dateFromToday(days: number): string {
  return new Date(Date.parse(today()) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** An owner with one tool, a borrower, a bystander and an admin. */
export async function setup() {
  const t = convexTest(schema, modules);

  async function signIn(name: string) {
    const as = t.withIdentity({
      tokenIdentifier: `test|${name}`,
      name,
      email: `${name}@example.com`,
    });
    const id = await as.mutation(api.users.store, {});
    return { as, id };
  }

  const owner = await signIn("olive");
  const borrower = await signIn("ben");
  const stranger = await signIn("sam");
  const admin = await signIn("ada");
  await t.mutation(internal.users.setRole, {
    email: "ada@example.com",
    role: "admin",
  });

  const toolId = await owner.as.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power tools",
    condition: "good",
    description: "18V, two batteries.",
  });

  const request = (start = 0, end = 2) =>
    borrower.as.mutation(api.loans.request, {
      toolId,
      startDate: dateFromToday(start),
      endDate: dateFromToday(end),
    });

  return { t, owner, borrower, stranger, admin, toolId, request };
}
