import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { dateFromToday, setup } from "./setup";

// Fake timers keep scheduled notification actions from running mid-test.
beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-03-10T12:00:00Z") }));
afterEach(() => void vi.useRealTimers());

const newTool = {
  name: "Tent",
  category: "camping",
  condition: "good",
  description: "Two person.",
} as const;

describe("signed-out callers", () => {
  test("see only name and category of tools", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.publicList, {})).toEqual([
      { name: "Cordless drill", category: "power tools" },
    ]);
    expect(await t.query(api.tools.list, {})).toEqual([]);
  });

  test("cannot write or read private data", async () => {
    const { t, toolId } = await setup();
    await expect(t.mutation(api.tools.create, newTool)).rejects.toThrow("sign in");
    await expect(t.mutation(api.tools.remove, { toolId })).rejects.toThrow("sign in");
    await expect(t.query(api.tools.mine, {})).rejects.toThrow("sign in");
    await expect(t.query(api.loans.all, {})).rejects.toThrow("sign in");
    await expect(t.mutation(api.users.store, {})).rejects.toThrow("sign in");
  });
});

describe("ordinary users", () => {
  test("cannot edit or remove someone else's listing", async () => {
    const { stranger, toolId } = await setup();
    await expect(
      stranger.as.mutation(api.tools.update, { toolId, ...newTool }),
    ).rejects.toThrow("your own");
    await expect(
      stranger.as.mutation(api.tools.remove, { toolId }),
    ).rejects.toThrow("your own");
  });

  test("cannot act on other people's loans", async () => {
    const { owner, borrower, stranger, request } = await setup();
    const loanId = await request();

    await expect(
      stranger.as.mutation(api.loans.decide, { loanId, approve: true }),
    ).rejects.toThrow("your tool");
    // The borrower cannot approve their own request.
    await expect(
      borrower.as.mutation(api.loans.decide, { loanId, approve: true }),
    ).rejects.toThrow("your tool");
    await expect(
      stranger.as.mutation(api.loans.cancel, { loanId }),
    ).rejects.toThrow("your request");

    await owner.as.mutation(api.loans.decide, { loanId, approve: true });
    await expect(
      borrower.as.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow("owner");

    expect(await stranger.as.query(api.loans.mine, {})).toEqual([]);
    expect(await stranger.as.query(api.loans.incoming, {})).toEqual([]);
  });

  test("cannot use admin functions", async () => {
    const { owner } = await setup();
    await expect(owner.as.query(api.loans.all, {})).rejects.toThrow("Admins");
    await expect(owner.as.query(api.users.list, {})).rejects.toThrow("Admins");
    await expect(owner.as.query(api.admin.failures, {})).rejects.toThrow("Admins");
    await expect(
      owner.as.mutation(api.users.setTrusted, { userId: owner.id, trusted: true }),
    ).rejects.toThrow("Admins");
  });

  test("keep their role and trust flag when the profile syncs", async () => {
    const { admin } = await setup();
    await admin.as.mutation(api.users.store, {});
    expect((await admin.as.query(api.users.me, {}))?.role).toBe("admin");
  });
});

describe("admins", () => {
  test("can remove any listing, view all loans and grant trust", async () => {
    const { admin, owner, borrower, toolId, request } = await setup();
    await request();
    expect(await admin.as.query(api.loans.all, {})).toHaveLength(1);

    await admin.as.mutation(api.users.setTrusted, { userId: owner.id, trusted: true });
    expect((await borrower.as.query(api.tools.list, {}))[0].ownerTrusted).toBe(true);

    await admin.as.mutation(api.tools.remove, { toolId });
    expect(await borrower.as.query(api.tools.list, {})).toEqual([]);
    expect((await borrower.as.query(api.loans.mine, {}))[0].status).toBe("declined");
  });

  test("cannot rewrite or approve on an owner's behalf", async () => {
    const { admin, toolId, request } = await setup();
    const loanId = await request();
    await expect(
      admin.as.mutation(api.tools.update, { toolId, ...newTool }),
    ).rejects.toThrow("your own");
    await expect(
      admin.as.mutation(api.loans.decide, { loanId, approve: true }),
    ).rejects.toThrow("your tool");
  });
});

describe("loan rules", () => {
  test("reject bad ranges and self-borrowing", async () => {
    const { owner, toolId, request } = await setup();
    await expect(request(-1, 2)).rejects.toThrow("past");
    await expect(request(3, 2)).rejects.toThrow("before the start");
    await expect(request(0, 40)).rejects.toThrow("limited");
    await expect(
      owner.as.mutation(api.loans.request, {
        toolId,
        startDate: dateFromToday(1),
        endDate: dateFromToday(2),
      }),
    ).rejects.toThrow("your own tool");
  });

  test("never approve two overlapping loans", async () => {
    const { owner, stranger, toolId, request } = await setup();
    const first = await request(1, 3);
    const second = await stranger.as.mutation(api.loans.request, {
      toolId,
      startDate: dateFromToday(3),
      endDate: dateFromToday(5),
    });
    await owner.as.mutation(api.loans.decide, { loanId: first, approve: true });
    await expect(
      owner.as.mutation(api.loans.decide, { loanId: second, approve: true }),
    ).rejects.toThrow("overlaps");
  });

  test("keep an overdue tool unavailable until returned", async () => {
    const { owner, borrower, request } = await setup();
    const loanId = await request(0, 1);
    await owner.as.mutation(api.loans.decide, { loanId, approve: true });
    vi.setSystemTime(new Date("2026-03-20T12:00:00Z"));

    const [tool] = await borrower.as.query(api.tools.list, {});
    expect(tool).toMatchObject({ available: false, overdue: true });
    await expect(request(0, 2)).rejects.toThrow("already booked");

    await owner.as.mutation(api.loans.markReturned, { loanId });
    expect((await borrower.as.query(api.tools.list, {}))[0].available).toBe(true);
  });
});
