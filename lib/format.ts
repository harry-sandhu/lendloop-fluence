export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function dateInputValueToMs(value: string): number {
  // `value` comes from <input type="date">, e.g. "2026-12-05". Interpreted
  // as UTC midnight so date-range comparisons are stable regardless of the
  // browser's local timezone.
  return new Date(`${value}T00:00:00.000Z`).getTime();
}

export function msToDateInputValue(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// These mirror the literal unions in convex/schema.ts exactly. Declared as
// `Record<Category, string>` (not `Record<string, string>`) so that
// `keyof typeof CATEGORY_LABELS` elsewhere in the app resolves to the real
// literal union instead of widening to `string` -- which is what lets
// values picked from these maps be passed straight into Convex mutations
// that expect the literal union types.
export type Category = "power_tools" | "garden" | "kitchen" | "camping" | "other";
export type Condition = "new" | "good" | "fair" | "worn";
export type LoanStatus = "pending" | "approved" | "declined" | "returned" | "cancelled";

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "New",
  good: "Good",
  fair: "Fair",
  worn: "Worn",
};

export const STATUS_LABELS: Record<LoanStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  returned: "Returned",
  cancelled: "Cancelled",
};

// Tailwind bg/text pairs, same "bg-*-100 text-*-700" pattern as the
// Available/On loan availability badges, so every status badge in the app
// reads at a glance instead of blending into one flat color.
export const STATUS_COLORS: Record<LoanStatus, string> = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-brand-100 text-brand-700",
  declined: "bg-red-100 text-red-700",
  returned: "bg-gray-100 text-gray-700",
  cancelled: "bg-gray-100 text-gray-500",
};
