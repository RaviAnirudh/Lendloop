/** Loans are whole calendar days, stored as YYYY-MM-DD so they sort as text. */
import { ConvexError } from "convex/values";
import { LIMITS } from "../../shared/constants";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Today" in the neighborhood's timezone, not the server's. */
export function today(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.NEIGHBORHOOD_TIMEZONE || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  // Round-trip rejects dates such as 2026-02-31.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export function assertValidRange(startDate: string, endDate: string): void {
  if (!isRealDate(startDate) || !isRealDate(endDate)) {
    throw new ConvexError("Enter valid dates.");
  }
  const now = today();
  if (startDate < now) throw new ConvexError("Start date is in the past.");
  if (endDate < startDate) {
    throw new ConvexError("End date is before the start date.");
  }
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    throw new ConvexError(`Loans are limited to ${LIMITS.maxLoanDays} days.`);
  }
  if (daysBetween(now, startDate) > LIMITS.maxDaysAhead) {
    throw new ConvexError(
      `Book no more than ${LIMITS.maxDaysAhead} days ahead.`,
    );
  }
}

/** An unreturned overdue loan still occupies the tool up to today. */
export function overlaps(
  loan: { startDate: string; endDate: string },
  startDate: string,
  endDate: string,
): boolean {
  const now = today();
  const heldUntil = loan.endDate < now ? now : loan.endDate;
  return startDate <= heldUntil && endDate >= loan.startDate;
}
