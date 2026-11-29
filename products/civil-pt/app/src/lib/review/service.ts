import { errorCode, type Logger } from "@/lib/core/logger";
import type {
  DataStore,
  ReviewState,
  SheetGroupRecord,
  TrustAnswer,
} from "@/lib/data/types";
import { toPublicSheet } from "@/lib/documents/dto";
import type { Tracker } from "@/lib/events";
import { objectPath } from "@/lib/storage/paths";
import type { ObjectStorage } from "@/lib/storage/types";
import { type PublicGroup, type ReviewView, toPublicGroup } from "./dto";

/**
 * Reviewing a processed sheet (US-05), independent of HTTP: accepting and rejecting groups, the
 * trust question and giving the sheet back. The state changes happen in the store (one SQL
 * transaction each); this layer adds the limits, the product events and the signed URL of the
 * geometry package. A sheet or group that is not the caller's is "not found", never a hint.
 */

export interface ReviewServiceDeps {
  store: DataStore;
  storage: ObjectStorage;
  events: Tracker;
  log: Logger;
  now: () => Date;
  limits: {
    /** Accept / reject / reset actions per user per hour (a group takes a few: undo, redo). */
    actionsPerHour: number;
    /** Trust answers per user per hour (docs/04-architecture.md section 6: 20). */
    trustPerHour: number;
    /** Sheets given back per user per hour (section 6: 10). */
    returnsPerHour: number;
    /** Signed URLs for the geometry package per user per hour. */
    geometryUrlsPerHour: number;
  };
}

const HOUR = 3600;

export type RateLimited = {
  ok: false;
  reason: "rate_limited";
  retryAfterSeconds: number;
};

/** The unit of the quantity a group has: areas in m², lines in m. */
const unitOf = (group: SheetGroupRecord): "m2" | "m" =>
  group.kind === "area" ? "m2" : "m";

export function createReviewService(deps: ReviewServiceDeps) {
  const { store, storage, events, log, limits } = deps;

  async function withinLimit(key: string, limit: number): Promise<number | null> {
    const now = deps.now();
    const hit = await store.security.rateLimitHit({
      key,
      limit,
      windowSeconds: HOUR,
      now,
    });
    if (hit.allowed) return null;
    return Math.max(1, Math.ceil((hit.resetAt.getTime() - now.getTime()) / 1000));
  }

  const limited = async (key: string, limit: number): Promise<RateLimited | null> => {
    const retry = await withinLimit(key, limit);
    return retry === null
      ? null
      : { ok: false, reason: "rate_limited", retryAfterSeconds: retry };
  };

  return {
    /**
     * Everything the review page of a sheet needs, or null when the sheet is not the user's
     * (the page answers 404 either way, like the project page).
     */
    async view(input: { userId: string; sheetId: string }): Promise<ReviewView | null> {
      const sheet = await store.workspace.getSheet(input);
      if (!sheet) return null;
      const [document, project, groups, trustAnswer] = await Promise.all([
        store.workspace.getDocument({
          userId: input.userId,
          documentId: sheet.documentId,
        }),
        store.workspace.getProject({ userId: input.userId, projectId: sheet.projectId }),
        store.workspace.listSheetGroups(input),
        store.review.trustAnswer(input),
      ]);
      if (!document || !project) return null;
      return {
        sheet: toPublicSheet(sheet),
        groups: groups.map(toPublicGroup),
        fileName: document.fileName,
        documentId: document.id,
        projectId: project.id,
        projectName: project.name,
        trustAnswer,
      };
    },

    /** US-05.1 and US-05.2: accept, reject or reset one group. */
    async setGroupState(input: {
      userId: string;
      sheetId: string;
      groupId: string;
      state: ReviewState;
    }) {
      const over = await limited(`review:${input.userId}`, limits.actionsPerHour);
      if (over) return over;
      const result = await store.review.setGroupState({ ...input, now: deps.now() });
      if (!result.ok) return result;
      if (result.changed && result.group.reviewState !== "pending") {
        events.track(
          result.group.reviewState === "confirmed" ? "group_confirmed" : "group_rejected",
          { type: result.group.kind, unit: unitOf(result.group) },
        );
      }
      return {
        ok: true,
        group: toPublicGroup(result.group),
        confirmed: result.confirmed,
        total: result.total,
      } as const;
    },

    /**
     * US-05.3 and US-05.4: the trust question. The server counts the confirmed groups and knows
     * whether the project is the sample one; the activation event is sent once per account.
     */
    async answerTrust(input: { userId: string; sheetId: string; answer: TrustAnswer }) {
      const over = await limited(`trust:${input.userId}`, limits.trustPerHour);
      if (over) return over;
      const result = await store.review.answerTrust({ ...input, now: deps.now() });
      if (!result.ok) return result;
      events.track("trust_check_answered", {
        answer: input.answer,
        sample: result.sample,
      });
      if (result.activated) {
        events.track("activation_reached", {
          seconds_since_upload: result.secondsSinceUpload,
          sample: false,
        });
      }
      return { ok: true, activated: result.activated, sample: result.sample } as const;
    },

    /** US-05.7: "Esta folha não funcionou". */
    async returnCredit(input: { userId: string; sheetId: string }) {
      const over = await limited(`return:${input.userId}`, limits.returnsPerHour);
      if (over) return over;
      const result = await store.review.returnSheet({ ...input, now: deps.now() });
      if (!result.ok) return result;
      if (!result.already)
        events.track("sheet_credit_returned", { reason: "not_working" });
      const sheet = await store.workspace.getSheet(input);
      if (!sheet) return { ok: false, reason: "not_found" } as const;
      return { ok: true, already: result.already, sheet: toPublicSheet(sheet) } as const;
    },

    /**
     * A short-lived URL for the sheet's geometry package, so the browser fetches it from the
     * private bucket directly (no size limit of the function applies to it). Only a sheet that
     * was measured has one.
     */
    async geometryUrl(input: { userId: string; sheetId: string }) {
      const over = await limited(`geometry:${input.userId}`, limits.geometryUrlsPerHour);
      if (over) return over;
      const sheet = await store.workspace.getSheet(input);
      if (sheet?.status !== "ready") return { ok: false, reason: "not_found" } as const;
      try {
        const signed = await storage.createSignedDownloadUrl({
          bucket: "geometry",
          path: objectPath({
            userId: input.userId,
            projectId: sheet.projectId,
            objectId: sheet.id,
            kind: "geometry",
          }),
          expiresInSeconds: 600,
          now: deps.now(),
        });
        return { ok: true, url: signed.url, expiresAt: signed.expiresAt } as const;
      } catch (error) {
        // The package is not there (storage says so): the page shows the table without a sheet.
        log.warn("geometry_url_failed", { error_code: errorCode(error) });
        return { ok: false, reason: "not_found" } as const;
      }
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
export type { PublicGroup };
