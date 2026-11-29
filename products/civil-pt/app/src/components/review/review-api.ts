import { parseSheet } from "@/components/projects/sheet-state";
import type { ReviewState, TrustAnswer } from "@/lib/data/types";
import type { PublicSheet } from "@/lib/documents/dto";

/**
 * The review page's calls to the server. Every answer is read by hand (no schema library in the
 * browser bundle) and reduced to what the page decides on; anything unexpected is a plain
 * "error", never something drawn on screen.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const json = (response: Response): Promise<unknown> => response.json().catch(() => null);

const headers = { "content-type": "application/json" };

type Failure = "not_reviewable" | "rate_limited" | "error";

/** The `reason` of a 409 problem+json answer. */
const conflictReason = (body: unknown): string | null =>
  isRecord(body) && body.code === "conflict" && typeof body.reason === "string"
    ? body.reason
    : null;

export async function saveGroupState(
  sheetId: string,
  groupId: string,
  state: ReviewState,
): Promise<{ ok: true } | { ok: false; reason: Failure }> {
  const response = await fetch(`/api/sheets/${sheetId}/groups/${groupId}/review`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ state }),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.ok) return { ok: true };
  const body = await json(response);
  if (response.status === 409 && conflictReason(body) === "not_reviewable") {
    return { ok: false, reason: "not_reviewable" };
  }
  return { ok: false, reason: response.status === 429 ? "rate_limited" : "error" };
}

export async function sendTrustAnswer(
  sheetId: string,
  answer: TrustAnswer,
): Promise<
  | { ok: true }
  | { ok: false; reason: "already_answered"; answer: TrustAnswer }
  | { ok: false; reason: "rate_limited" | "error" }
> {
  const response = await fetch(`/api/sheets/${sheetId}/trust`, {
    method: "POST",
    headers,
    body: JSON.stringify({ answer }),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.ok) return { ok: true };
  const body = await json(response);
  if (response.status === 409 && conflictReason(body) === "already_answered") {
    const given = isRecord(body) ? body.answer : null;
    if (given === "yes" || given === "almost" || given === "no") {
      return { ok: false, reason: "already_answered", answer: given };
    }
  }
  return { ok: false, reason: response.status === 429 ? "rate_limited" : "error" };
}

export type ReturnFailure =
  | "has_confirmed"
  | "return_limit"
  | "not_ready"
  | "rate_limited"
  | "error";

export async function sendReturnCredit(
  sheetId: string,
): Promise<{ ok: true; sheet: PublicSheet } | { ok: false; reason: ReturnFailure }> {
  const response = await fetch(`/api/sheets/${sheetId}/return-credit`, {
    method: "POST",
    headers,
    body: "{}",
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  const body = await json(response);
  if (response.ok) {
    const sheet = parseSheet(isRecord(body) ? body.sheet : null);
    return sheet ? { ok: true, sheet } : { ok: false, reason: "error" };
  }
  if (response.status === 409) {
    const reason = conflictReason(body);
    if (
      reason === "has_confirmed" ||
      reason === "return_limit" ||
      reason === "not_ready"
    ) {
      return { ok: false, reason };
    }
  }
  return { ok: false, reason: response.status === 429 ? "rate_limited" : "error" };
}
