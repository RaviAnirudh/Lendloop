/** Values shared by the Convex backend and the Next.js UI. */

export const CATEGORIES = [
  "power tools",
  "hand tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export const CONDITIONS = ["like new", "good", "fair", "well used"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];

export const LIMITS = {
  nameLength: 80,
  descriptionLength: 500,
  maxLoanDays: 30,
  maxDaysAhead: 180,
} as const;
