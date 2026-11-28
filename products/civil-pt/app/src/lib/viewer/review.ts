import { ACTIVATION_GROUPS, type ReviewState } from "@/lib/data/types";

/**
 * The arithmetic and the rules of the review page, as pure functions (US-05): what is counted
 * in the totals, when the trust question appears, when a sheet can be given back, and the undo
 * stack. The page only draws what these say.
 */

export interface ReviewRow {
  id: string;
  kind: "area" | "length";
  areaM2: number | null;
  perimeterM: number | null;
  lengthM: number | null;
  reviewState: ReviewState;
}

export interface Totals {
  groups: number;
  areaM2: number;
  lengthM: number;
}

const empty = (): Totals => ({ groups: 0, areaM2: 0, lengthM: 0 });

/** Areas and lengths never mix: a group counts in the quantity it measures. */
function add(totals: Totals, row: ReviewRow): void {
  totals.groups += 1;
  if (row.kind === "area") totals.areaM2 += row.areaM2 ?? 0;
  else totals.lengthM += row.lengthM ?? 0;
}

/**
 * Quantities by state. A rejected group is in neither: "a quantidade do grupo 5 não entra em
 * nenhum total" (US-05 criterion 2). `confirmed` is what will go to the map; `pending` is what
 * is still to be decided.
 */
export function totalsOf(rows: readonly ReviewRow[]): {
  confirmed: Totals;
  pending: Totals;
} {
  const confirmed = empty();
  const pending = empty();
  for (const row of rows) {
    if (row.reviewState === "confirmed") add(confirmed, row);
    else if (row.reviewState === "pending") add(pending, row);
  }
  return { confirmed, pending };
}

export function progressOf(rows: readonly ReviewRow[]): {
  confirmed: number;
  total: number;
} {
  return {
    confirmed: rows.filter((row) => row.reviewState === "confirmed").length,
    total: rows.length,
  };
}

/**
 * How many groups must be confirmed before the trust question appears: three, or all of them on
 * a sheet that has fewer (PRD: "confirma 3 grupos"). The activation itself still needs three
 * (the server counts them), so a two-group sheet records the answer but activates nobody.
 */
export const trustThreshold = (total: number): number =>
  Math.max(1, Math.min(ACTIVATION_GROUPS, total));

/**
 * The question opens when a confirmation brings the count to the threshold and the sheet has
 * not been answered. `before` is the count before the action, so reaching it is one moment, not
 * a state that reopens the question every time something else changes.
 */
export function opensTrustQuestion(input: {
  before: number;
  after: number;
  total: number;
  answered: boolean;
}): boolean {
  const threshold = trustThreshold(input.total);
  return !input.answered && input.before < threshold && input.after >= threshold;
}

/** Whether the question is still owed (offered again by a button after it was dismissed). */
export function owesTrustAnswer(input: {
  confirmed: number;
  total: number;
  answered: boolean;
}): boolean {
  return !input.answered && input.confirmed >= trustThreshold(input.total);
}

/** US-05 criterion 7: only a processed sheet in which nothing was confirmed can go back. */
export function canReturnSheet(input: {
  status: string;
  confirmed: number;
  creditReturned: boolean;
}): boolean {
  return input.status === "ready" && input.confirmed === 0 && !input.creditReturned;
}

// ---------------------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------------------

export interface ReviewAction {
  groupId: string;
  from: ReviewState;
  to: ReviewState;
}

/** The longest undo history kept: more than any sheet has groups, a bound against abuse. */
export const HISTORY_LIMIT = 200;

/** A change of state, pushed on the stack; a no-op (same state) is not an action. */
export function pushAction(
  stack: readonly ReviewAction[],
  action: ReviewAction,
): ReviewAction[] {
  if (action.from === action.to) return [...stack];
  return [...stack, action].slice(-HISTORY_LIMIT);
}

/** The last action and what remains; `undefined` when there is nothing to undo. */
export function popAction(
  stack: readonly ReviewAction[],
): { action: ReviewAction; rest: ReviewAction[] } | undefined {
  const action = stack[stack.length - 1];
  return action ? { action, rest: stack.slice(0, -1) } : undefined;
}

/** `delta` rows from the selected one, stopping at the ends (no wrap: the end is information). */
export function moveSelection(
  ids: readonly string[],
  current: string | null,
  delta: number,
): string | null {
  if (ids.length === 0) return null;
  const at = current === null ? -1 : ids.indexOf(current);
  const next = at === -1 ? (delta > 0 ? 0 : ids.length - 1) : at + delta;
  return ids[Math.min(Math.max(next, 0), ids.length - 1)] ?? null;
}
