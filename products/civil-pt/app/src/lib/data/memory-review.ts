import type { MemoryLedger } from "./memory";
import { type MemoryWorkspace, toGroupRecord } from "./memory-workspace";
import {
  ACTIVATION_GROUPS,
  type AnswerTrustResult,
  type ReturnSheetResult,
  type Review,
  type ReviewState,
  type SetGroupReviewResult,
  type TrustAnswer,
} from "./types";

/**
 * The in-memory review: rule for rule the SQL functions of
 * supabase/migrations/20261201100000_review.sql (set_group_review, answer_trust,
 * get_trust_answer, return_sheet); the contract suite proves it.
 *
 * Every method runs to completion without awaiting, so it is as atomic as its SQL transaction.
 */
export class MemoryReview implements Review {
  /** One answer per sheet, like the unique index of `trust_checks`. */
  private readonly answers = new Map<string, { userId: string; answer: TrustAnswer }>();
  /** `profiles.activated_at`: the account's first activation, ever. */
  private readonly activated = new Map<string, Date>();

  constructor(
    private readonly workspace: MemoryWorkspace,
    private readonly ledger: MemoryLedger,
  ) {}

  /** US-15: the trust answers and the activation of an erased account go with it. */
  deleteUser(userId: string): void {
    for (const [sheetId, answer] of [...this.answers]) {
      if (answer.userId === userId) this.answers.delete(sheetId);
    }
    this.activated.delete(userId);
  }

  /** When the account was activated, if it was (test support: the SQL side reads `profiles`). */
  activatedAt(userId: string): Date | undefined {
    return this.activated.get(userId);
  }

  async setGroupState(input: {
    userId: string;
    sheetId: string;
    groupId: string;
    state: ReviewState;
    now: Date;
  }): Promise<SetGroupReviewResult> {
    if (!["pending", "confirmed", "rejected"].includes(input.state)) {
      throw new RangeError("invalid_review_state");
    }
    const sheet = this.workspace.sheetRow(input.sheetId);
    if (!sheet || sheet.userId !== input.userId)
      return { ok: false, reason: "not_found" };
    const groups = this.workspace.groupRows(input.sheetId);
    const group = groups.find((candidate) => candidate.id === input.groupId);
    if (!group) return { ok: false, reason: "not_found" };
    if (sheet.status !== "ready" || sheet.creditReturned) {
      return { ok: false, reason: "not_reviewable" };
    }
    const previous = group.reviewState;
    group.reviewState = input.state;
    return {
      ok: true,
      changed: previous !== input.state,
      previous,
      group: toGroupRecord(group),
      confirmed: groups.filter((candidate) => candidate.reviewState === "confirmed")
        .length,
      total: groups.length,
    };
  }

  async answerTrust(input: {
    userId: string;
    sheetId: string;
    answer: TrustAnswer;
    now: Date;
  }): Promise<AnswerTrustResult> {
    if (!["yes", "almost", "no"].includes(input.answer)) {
      throw new RangeError("invalid_trust_answer");
    }
    const sheet = this.workspace.sheetRow(input.sheetId);
    if (!sheet || sheet.userId !== input.userId)
      return { ok: false, reason: "not_found" };
    if (sheet.status !== "ready") return { ok: false, reason: "not_ready" };
    const existing = this.answers.get(input.sheetId);
    if (existing) {
      return { ok: false, reason: "already_answered", answer: existing.answer };
    }

    const sample = this.workspace.projectRow(sheet.projectId)?.isSample === true;
    const confirmed = this.workspace
      .groupRows(input.sheetId)
      .filter((group) => group.reviewState === "confirmed").length;
    const uploaded = this.workspace.documentCreatedAt(sheet.documentId) ?? input.now;
    this.answers.set(input.sheetId, { userId: input.userId, answer: input.answer });

    let activated = false;
    if (
      !sample &&
      (input.answer === "yes" || input.answer === "almost") &&
      confirmed >= ACTIVATION_GROUPS &&
      !this.activated.has(input.userId)
    ) {
      this.activated.set(input.userId, input.now);
      activated = true;
    }
    return {
      ok: true,
      sample,
      confirmedGroups: confirmed,
      activated,
      secondsSinceUpload: Math.max(
        0,
        Math.floor((input.now.getTime() - uploaded.getTime()) / 1000),
      ),
    };
  }

  async trustAnswer(input: {
    userId: string;
    sheetId: string;
  }): Promise<TrustAnswer | null> {
    const found = this.answers.get(input.sheetId);
    return found?.userId === input.userId ? found.answer : null;
  }

  async returnSheet(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<ReturnSheetResult> {
    const sheet = this.workspace.sheetRow(input.sheetId);
    if (!sheet || sheet.userId !== input.userId)
      return { ok: false, reason: "not_found" };
    if (sheet.creditReturned) return { ok: true, already: true };
    if (sheet.status !== "ready") return { ok: false, reason: "not_ready" };
    const groups = this.workspace.groupRows(input.sheetId);
    if (groups.some((group) => group.reviewState === "confirmed")) {
      return { ok: false, reason: "has_confirmed" };
    }

    const released = this.ledger.releaseNow({
      sheetId: input.sheetId,
      reason: "returned",
      now: input.now,
    });
    if (!released.ok) {
      return {
        ok: false,
        reason: released.reason === "return_limit" ? "return_limit" : "not_charged",
      };
    }
    // Released before and never marked: there is no charge to give back.
    if (released.already) return { ok: false, reason: "not_charged" };

    sheet.creditReturned = true;
    for (const group of groups) {
      if (group.reviewState === "pending") group.reviewState = "rejected";
    }
    return { ok: true, already: false };
  }
}
