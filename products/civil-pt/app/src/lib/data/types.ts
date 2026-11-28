import { z } from "zod";
import type { AccountData } from "./account-types";
import type { Billing } from "./billing-types";

export * from "./account-types";
export * from "./billing-types";

/**
 * The data layer's contract (docs/04-architecture.md sections 5 and 8).
 *
 * Two implementations satisfy it: `memory` (tests, development, the e2e suite) and the SQL
 * functions of supabase/migrations behind the `supabase` adapter. A shared contract suite
 * (tests/contract) runs the same scenarios against both, so test mode cannot drift from the
 * real ledger. Time is always passed in (`now`), never read inside: tests move the clock.
 */

export type LotOrigin = "trial" | "subscription" | "pass";
export type PaidLotOrigin = Exclude<LotOrigin, "trial">;
export type ReleaseReason = "failed" | "raster" | "low_diversity" | "returned";

export interface BalanceLot {
  lotId: string;
  origin: LotOrigin;
  remaining: number;
  expiresAt: Date;
}

export interface Balance {
  /** Sheets that can be reserved right now (usable lots only). */
  available: number;
  /** A payment dispute is open: nothing can be reserved (US-08 criterion 12). */
  frozen: boolean;
  /** Usable lots, earliest expiry first. */
  lots: BalanceLot[];
}

export type ReserveResult =
  | { ok: true; lotId: string; already: boolean }
  | { ok: false; reason: "no_balance" | "not_found" | "frozen" };

export type CommitResult =
  | { ok: true; already: boolean }
  | { ok: false; reason: "not_reserved" };

export type ReleaseResult =
  | { ok: true; already: boolean }
  | {
      ok: false;
      reason: "not_reserved" | "not_committed" | "already_committed" | "return_limit";
    };

export type GrantLotResult = { lotId: string; created: boolean };
export type TrialResult =
  | { granted: true; lotId: string }
  | { granted: false; reason: "already_used" };
export type RevokeResult =
  | { ok: true; already: boolean; keptUsed: number }
  | { ok: false; reason: "not_found" };
export type FounderResult = { granted: boolean; already: boolean };

/**
 * Why a sheet could not be reserved, for the message of US-08 criteria 5 and 6. `kind` is the
 * origin of the lot the user got last (what `quota_reached` records); `trialUsedUp` is true when
 * that lot is the free trial, still valid, with nothing left: "you reached the 5 trial sheets".
 */
export interface QuotaState {
  kind: LotOrigin;
  trialUsedUp: boolean;
}

export interface Ledger {
  /** Lot for a subscription period or a pass. Idempotent per `purchaseId`. */
  grantLot(input: {
    userId: string;
    origin: PaidLotOrigin;
    sheets: number;
    expiresAt: Date;
    purchaseId?: string;
    now: Date;
  }): Promise<GrantLotResult>;
  /** The free trial: `sheets` sheets for `days` days, once per normalised email. */
  grantTrial(input: {
    userId: string;
    email: string;
    sheets: number;
    days: number;
    now: Date;
  }): Promise<TrialResult>;
  /** Reserve a sheet from the lot that expires first. Idempotent per sheet. */
  reserveSheet(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<ReserveResult>;
  commitSheet(input: { sheetId: string; now: Date }): Promise<CommitResult>;
  releaseSheet(input: {
    sheetId: string;
    reason: ReleaseReason;
    now: Date;
  }): Promise<ReleaseResult>;
  /** Refund: the lot shrinks to the sheets already used. */
  revokeLot(input: { lotId: string; now: Date }): Promise<RevokeResult>;
  balance(input: { userId: string; now: Date }): Promise<Balance>;
  /** Atomic: at most `slots` users ever get the founder price. */
  tryFounderPrice(input: { userId: string; slots: number }): Promise<FounderResult>;
  /** Read only: does the account have the founder price already, or is a slot still free? */
  founderPriceAvailable(input: { userId: string; slots: number }): Promise<boolean>;
  /** Which "no sheets" message applies. Call it after `reserveSheet` answered `no_balance`. */
  quotaState(input: { userId: string; now: Date }): Promise<QuotaState>;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAt: Date;
}

export interface AttemptStatus {
  locked: boolean;
  failed: number;
  lockedUntil: Date | null;
}

export interface AttemptFailure extends AttemptStatus {
  /** True on the very failure that locks the email: the caller rotates the active code. */
  justLocked: boolean;
}

/** Counters that protect sign-in and the API (SR-06, T-07). Keys are hashes, never emails. */
export interface SecurityStore {
  /** Fixed-window counter: counts one hit and says whether it is within `limit`. */
  rateLimitHit(input: {
    key: string;
    limit: number;
    windowSeconds: number;
    now: Date;
  }): Promise<RateLimitResult>;
  attemptStatus(input: { emailHash: string; now: Date }): Promise<AttemptStatus>;
  /** Count a wrong code. The 5th failure locks for 15 minutes. */
  attemptFailed(input: {
    emailHash: string;
    now: Date;
    maxFailures?: number;
    lockSeconds?: number;
  }): Promise<AttemptFailure>;
  attemptReset(input: { emailHash: string }): Promise<void>;
  /**
   * Forget the counters nobody can still need (docs/04-architecture.md section 13): rate-limit
   * windows more than 25 hours old, wrong-code counts untouched for 24 hours and not locked.
   * It also forgets the trial fingerprint of an erased account once the retention of the privacy
   * policy has passed (`TRIAL_GRANT_RETENTION_MONTHS` after the trial was granted).
   */
  purgeCounters(input: { now: Date }): Promise<PurgedCounters>;
}

/**
 * How long the fingerprint of an erased account's e-mail is kept after its trial was granted,
 * as the privacy policy promises (section 2, "até 12 meses depois da data em que a avaliação foi
 * concedida"). The SQL function `purge_counters` spells the same 12 months.
 */
export const TRIAL_GRANT_RETENTION_MONTHS = 12;

export interface PurgedCounters {
  rateLimits: number;
  attempts: number;
  /** `trial_grants` rows of erased accounts older than the retention (D-002). */
  trialGrants: number;
}

export const ATTEMPT_MAX_FAILURES = 5;
export const ATTEMPT_LOCK_SECONDS = 15 * 60;

// ---------------------------------------------------------------------------------------
// Workspace: projects, documents and sheets (slice S-03, US-02 and US-03)
// ---------------------------------------------------------------------------------------

export type DocumentStatus = "pending_upload" | "ready" | "rejected";
export type SheetStatus =
  | "uploaded"
  | "queued"
  | "processing"
  | "ready"
  | "failed"
  | "unsupported_raster"
  | "low_diversity";
export type ScaleSource = "detected" | "manual";

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: Date;
}

export interface ProjectSummary extends ProjectRecord {
  /** Documents that finished uploading. */
  documentCount: number;
  sheetCount: number;
}

export interface SheetRecord {
  id: string;
  documentId: string;
  projectId: string;
  pageNo: number;
  widthPt: number;
  heightPt: number;
  scaleRatio: number | null;
  scaleSource: ScaleSource | null;
  status: SheetStatus;
  /** The scale changed after the quantities were computed (US-03 criterion 3). */
  needsRecalc: boolean;
  /** Vector elements the last processing found (null until a run measured the sheet). */
  elementCount: number | null;
  /** Groups the last successful processing produced (0 until then). */
  groupCount: number;
  /** How many of those groups the person confirmed (US-05). */
  confirmedCount: number;
  /** The person gave the sheet back to its lot: "sem grupos válidos" (US-05 criterion 7). */
  creditReturned: boolean;
  /** Share of the elements in the commonest style, 0 to 1 (US-04 criterion 6). */
  dominantShare: number | null;
}

export interface DocumentRecord {
  id: string;
  projectId: string;
  fileName: string;
  sizeBytes: number;
  pageCount: number | null;
  status: DocumentStatus;
  storagePath: string;
  createdAt: Date;
  sheets: SheetRecord[];
}

/** What the server learned about one page of a freshly uploaded PDF. */
export interface NewSheet {
  pageNo: number;
  widthPt: number;
  heightPt: number;
  scaleRatio: number | null;
  scaleSource: "detected" | null;
}

export type RegisterDocumentResult =
  | { ok: true; document: DocumentRecord }
  | { ok: false; reason: "not_found" };

export type FinalizeDocumentResult =
  | { ok: true; already: boolean; document: DocumentRecord }
  | { ok: false; reason: "not_found" | "bad_state" };

export type AbandonDocumentResult =
  | { ok: true; storagePath: string }
  | { ok: false; reason: "not_found" | "not_pending" };

export type SetScaleResult =
  | {
      ok: true;
      sheet: SheetRecord;
      previousRatio: number | null;
      previousSource: ScaleSource | null;
    }
  | { ok: false; reason: "not_found" };

export interface StalePendingDocument {
  id: string;
  userId: string;
  storagePath: string;
}

/**
 * Projects, documents and sheets. Every method takes the user it acts for and answers "not
 * found" for rows that belong to somebody else (US-02 criterion 6): the caller never needs a
 * separate ownership check and can never leak the existence of another account's project.
 */
export interface Workspace {
  createProject(input: {
    userId: string;
    name: string;
    now: Date;
  }): Promise<ProjectRecord>;
  listProjects(input: { userId: string }): Promise<ProjectSummary[]>;
  getProject(input: { userId: string; projectId: string }): Promise<ProjectRecord | null>;
  /** Removes the project, its documents and its sheets. False when it is not the user's. */
  deleteProject(input: { userId: string; projectId: string }): Promise<boolean>;
  registerDocument(input: {
    userId: string;
    projectId: string;
    documentId: string;
    storagePath: string;
    fileName: string;
    sizeBytes: number;
    now: Date;
  }): Promise<RegisterDocumentResult>;
  getDocument(input: {
    userId: string;
    documentId: string;
  }): Promise<DocumentRecord | null>;
  listDocuments(input: { userId: string; projectId: string }): Promise<DocumentRecord[]>;
  /** Creates the sheets and marks the document ready in one step. Idempotent. */
  finalizeDocument(input: {
    userId: string;
    documentId: string;
    pageCount: number;
    sheets: NewSheet[];
    now: Date;
  }): Promise<FinalizeDocumentResult>;
  /** Removes a document that never became ready; returns the object the caller must delete. */
  abandonDocument(input: {
    userId: string;
    documentId: string;
  }): Promise<AbandonDocumentResult>;
  /** Maintenance, all users: uploads registered before `before` and never finalized. */
  listStalePendingDocuments(input: {
    before: Date;
    limit: number;
  }): Promise<StalePendingDocument[]>;
  getSheet(input: { userId: string; sheetId: string }): Promise<SheetRecord | null>;
  setSheetScale(input: {
    userId: string;
    sheetId: string;
    ratio: number;
    now: Date;
  }): Promise<SetScaleResult>;
  /** The groups the last successful processing of a sheet produced (empty for another user). */
  listSheetGroups(input: {
    userId: string;
    sheetId: string;
  }): Promise<SheetGroupRecord[]>;
  /** Is there an account with this email? Only the sign-in limits use the answer. */
  userExists(email: string): Promise<boolean>;
}

// ---------------------------------------------------------------------------------------
// Processing queue (slice S-04, US-04 criteria 4 and 5, US-08 criteria 5 to 7)
// ---------------------------------------------------------------------------------------

export type ReviewState = "pending" | "confirmed" | "rejected";

/** What the engine measured for one group (one style, one kind). Quantities in metres. */
export interface SheetGroupRecord {
  /** The row's id: the review actions name the group by it. */
  id: string;
  styleKey: string;
  kind: "area" | "length";
  stroke: string | null;
  fill: string | null;
  lineWidthPt: number | null;
  dash: string | null;
  elementCount: number;
  areaM2: number | null;
  perimeterM: number | null;
  lengthM: number | null;
  reviewState: ReviewState;
}

export type NewSheetGroup = Omit<SheetGroupRecord, "id" | "reviewState">;

export type SubmitSheetResult =
  | {
      ok: true;
      status: "queued" | "processing";
      /** The sheet was already waiting or running: nothing new was queued. */
      alreadyQueued: boolean;
      /** This request reserved a sheet from the balance (false when it was already paid for). */
      charged: boolean;
    }
  | { ok: false; reason: "not_found" | "scale_required" | "no_balance" | "frozen" };

/** A sheet an executor has taken from the queue. */
export interface ClaimedSheet {
  sheetId: string;
  userId: string;
  projectId: string;
  documentId: string;
  pageNo: number;
  scaleRatio: number;
  storagePath: string;
}

export type FinishOutcome = "ready" | "unsupported_raster" | "low_diversity" | "failed";

export interface FinishInput {
  sheetId: string;
  outcome: FinishOutcome;
  /** The scale the run used: if the sheet's scale changed meanwhile, the result is flagged stale. */
  scaleRatio: number;
  now: Date;
  result: {
    elementCount?: number;
    styleCount?: number;
    dominantShare?: number;
    geometryPath?: string;
    durationMs?: number;
    /** A short code for the support team (never shown, never personal data). */
    failureReason?: string;
    groups?: NewSheetGroup[];
  };
}

export type FinishResult =
  | {
      ok: true;
      status: FinishOutcome;
      /** `kept`: a sheet paid for by an earlier run stays paid when a re-run fails. */
      ledger: "committed" | "released" | "kept";
    }
  | { ok: false; reason: "not_found" | "not_processing" };

export interface QueueDepth {
  queued: number;
  processing: number;
}

/**
 * What the operator watches (docs/04-architecture.md section 12): how many sheets finished since
 * `since` (processed or failed: a refusal is not a failure) and how many of those failed, and
 * since when the oldest sheet has been waiting in the queue.
 */
export interface ProcessingStats {
  finished: number;
  failed: number;
  oldestQueuedAt: Date | null;
}

/**
 * The processing queue. Every method changes the sheet and the ledger together, atomically
 * (one SQL transaction; one synchronous step in memory), so a crash cannot leave a sheet
 * charged but not queued, or finished but still reserved.
 */
export interface ProcessingQueue {
  /** Reserve the sheet (free when it was paid for before) and queue it. Idempotent. */
  submit(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<SubmitSheetResult>;
  /** Take the oldest queued sheet (`processing` from now on), or null. */
  claimNext(input: { now: Date; perUser: number }): Promise<ClaimedSheet | null>;
  /** Store the result and commit (ready) or release (anything else) the reservation. */
  finish(input: FinishInput): Promise<FinishResult>;
  /** Fail the sheets processing since before `before` and release them. Returns how many. */
  sweepStuck(input: { before: Date; limit: number; now: Date }): Promise<number>;
  depth(): Promise<QueueDepth>;
  /** The sheets that started processing at or after `since`, and the oldest one still waiting. */
  stats(input: { since: Date }): Promise<ProcessingStats>;
}

// ---------------------------------------------------------------------------------------
// Review (slice S-05, US-05): accepting groups, the trust question and giving a sheet back
// ---------------------------------------------------------------------------------------

export type TrustAnswer = "yes" | "almost" | "no";

/** Confirmed groups an account needs on a real sheet to be activated (PRD section 9). */
export const ACTIVATION_GROUPS = 3;

export type SetGroupReviewResult =
  | {
      ok: true;
      /** False when the group already had that state (no event is recorded for it). */
      changed: boolean;
      previous: ReviewState;
      group: SheetGroupRecord;
      /** Groups of the sheet in the state `confirmed` now, and all its groups. */
      confirmed: number;
      total: number;
    }
  | {
      ok: false;
      /** `not_reviewable`: the sheet is not `ready` any more, or it was given back. */
      reason: "not_found" | "not_reviewable";
    };

export type AnswerTrustResult =
  | {
      ok: true;
      /** The project is the sample one: the answer is recorded but never activates. */
      sample: boolean;
      /** Confirmed groups the server counted when the answer arrived. */
      confirmedGroups: number;
      /** This answer activated the account (the first one ever, on a real sheet). */
      activated: boolean;
      secondsSinceUpload: number;
    }
  | { ok: false; reason: "not_found" | "not_ready" }
  | { ok: false; reason: "already_answered"; answer: TrustAnswer };

export type ReturnSheetResult =
  | { ok: true; already: boolean }
  | {
      ok: false;
      /** `has_confirmed`: a confirmed group means the sheet worked. `not_charged`: nothing to give back. */
      reason:
        | "not_found"
        | "not_ready"
        | "has_confirmed"
        | "return_limit"
        | "not_charged";
    };

/**
 * The review of a processed sheet. Like the rest of the store, every method takes the user it
 * acts for and answers "not found" for rows that belong to somebody else.
 */
export interface Review {
  /** Accept, reject or reset one group; the quantity itself is never touched (US-05.2). */
  setGroupState(input: {
    userId: string;
    sheetId: string;
    groupId: string;
    state: ReviewState;
    now: Date;
  }): Promise<SetGroupReviewResult>;
  /** Record the trust question once per sheet; activates the account when the rules say so. */
  answerTrust(input: {
    userId: string;
    sheetId: string;
    answer: TrustAnswer;
    now: Date;
  }): Promise<AnswerTrustResult>;
  /** The answer already given for this sheet, if any. */
  trustAnswer(input: { userId: string; sheetId: string }): Promise<TrustAnswer | null>;
  /** Give the sheet back to its lot: only when no group was confirmed (US-05.7). */
  returnSheet(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<ReturnSheetResult>;
}

// ---------------------------------------------------------------------------------------
// Quantity map (slice S-06, US-06): chapters, articles and the groups assigned to them
// ---------------------------------------------------------------------------------------

/** The units of an article: lengths, areas and (with a thickness) volumes. */
export type MapUnit = "m" | "m2" | "m3";
export const MAP_UNITS: readonly MapUnit[] = ["m2", "m", "m3"];
export type MapNodeKind = "chapter" | "article";

/** Chapters and articles a project may hold (a bound on what one account can store). */
export const MAX_MAP_NODES = 500;
export const MAX_MAP_CODE = 24;
export const MAX_MAP_TITLE = 200;
/** The thickness of a volume article, in metres (the column holds three decimals). */
export const MAX_THICKNESS_M = 100;

/** A chapter (a heading with articles under it) or an article (what is measured). */
export interface MapNodeRecord {
  id: string;
  /** A chapter has none; an article is always under a chapter. */
  parentId: string | null;
  kind: MapNodeKind;
  /** "1", "1.1": what the quantity map calls it. May be empty. */
  code: string;
  /** What the person typed. An article may lack it until the export (US-06 criterion 5). */
  title: string;
  /** Articles only. */
  unit: MapUnit | null;
  /** Volume articles only (unit `m3`), in metres. */
  thicknessM: number | null;
  sortOrder: number;
}

/**
 * A measurement of the project that can go into the map: one group of a processed sheet, with
 * where it comes from (the trace of the Excel) and where it was assigned.
 */
export interface MapGroupRecord {
  id: string;
  sheetId: string;
  documentId: string;
  fileName: string;
  pageNo: number;
  /** "Grupo n" exactly as the review page of the sheet numbers it. */
  groupNo: number;
  kind: "area" | "length";
  stroke: string | null;
  fill: string | null;
  elementCount: number;
  areaM2: number | null;
  perimeterM: number | null;
  lengthM: number | null;
  reviewState: ReviewState;
  articleId: string | null;
  /** The sheet's scale changed after this was measured: the number is stale (US-03 criterion 3). */
  needsRecalc: boolean;
}

/** Everything the map page and the export start from. Groups of sheets given back are not in it. */
export interface ProjectMap {
  nodes: MapNodeRecord[];
  groups: MapGroupRecord[];
}

export type CreateMapNodeResult =
  | { ok: true; node: MapNodeRecord }
  | {
      ok: false;
      /** `parent_invalid`: not a chapter of this project. `too_many`: the project is full. */
      reason: "not_found" | "parent_invalid" | "too_many";
    };

export type UpdateMapNodeResult =
  | { ok: true; node: MapNodeRecord }
  | {
      ok: false;
      /** `incompatible_groups`: a line cannot be measured in m² or m³. */
      reason: "not_found" | "incompatible_groups";
    };

export type DeleteMapNodeResult =
  | {
      ok: true;
      /** Articles removed with it (a chapter takes its articles along). */
      articles: number;
      /** Groups that were assigned to them and are free again. */
      unassigned: number;
    }
  | { ok: false; reason: "not_found" };

export type AssignGroupResult =
  | {
      ok: true;
      /** False when the group was already there (no event is recorded for it). */
      changed: boolean;
      previousArticleId: string | null;
      /** The article it went to (null when it was taken out of the map). */
      article: { unit: MapUnit; hasThickness: boolean } | null;
    }
  | {
      ok: false;
      reason:
        | "not_found"
        | "article_not_found"
        /** Only a group the person confirmed can be put in the map. */
        | "not_confirmed"
        /** A line cannot be measured in m² or m³. */
        | "incompatible_unit"
        /** The sheet is not `ready` any more or was given back. */
        | "not_assignable";
    };

export type RecordExportResult = { ok: true } | { ok: false; reason: "not_found" };

/**
 * The quantity map of a project. Like the rest of the store, every method takes the user it
 * acts for and answers "not found" for rows that belong to somebody else. The quantities are
 * never stored: they are computed from the confirmed groups (src/lib/map/quantities.ts).
 */
export interface QuantityMap {
  /** The nodes and the groups of the project, or null when it is not the user's. */
  getMap(input: { userId: string; projectId: string }): Promise<ProjectMap | null>;
  createNode(input: {
    userId: string;
    projectId: string;
    kind: MapNodeKind;
    parentId: string | null;
    code: string;
    title: string;
    unit: MapUnit | null;
    thicknessM: number | null;
    now: Date;
  }): Promise<CreateMapNodeResult>;
  /** Replaces the four editable fields; a chapter keeps no unit and no thickness. */
  updateNode(input: {
    userId: string;
    projectId: string;
    nodeId: string;
    code: string;
    title: string;
    unit: MapUnit | null;
    thicknessM: number | null;
  }): Promise<UpdateMapNodeResult>;
  /** Removes a chapter with its articles, or one article; assigned groups become free. */
  deleteNode(input: {
    userId: string;
    projectId: string;
    nodeId: string;
  }): Promise<DeleteMapNodeResult>;
  /** Put a confirmed group in an article (moving it from another), or take it out (null). */
  assignGroup(input: {
    userId: string;
    sheetId: string;
    groupId: string;
    articleId: string | null;
  }): Promise<AssignGroupResult>;
  /** One row per export: what the north-star metric counts. */
  recordExport(input: {
    userId: string;
    projectId: string;
    articles: number;
    chapters: number;
    now: Date;
  }): Promise<RecordExportResult>;
}

export interface DataStore {
  readonly name: "memory" | "supabase";
  /** Throws when the store cannot answer: the health check turns that into a 503. */
  ping(): Promise<void>;
  readonly ledger: Ledger;
  readonly security: SecurityStore;
  readonly workspace: Workspace;
  readonly processing: ProcessingQueue;
  readonly review: Review;
  readonly map: QuantityMap;
  readonly billing: Billing;
  readonly account: AccountData;
}

// ---------------------------------------------------------------------------------------
// Validation of what the database returns (third-party boundary: never trust a response)
// ---------------------------------------------------------------------------------------

const timestamp = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "invalid timestamp")
  .transform((value) => new Date(value));

/** Ids come from the database; only their presence is checked (formats differ per adapter). */
const id = z.string().min(1);

export const reserveResultSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean(), lot_id: id })
    .transform((r): ReserveResult => ({ ok: true, lotId: r.lot_id, already: r.already })),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum(["no_balance", "not_found", "frozen"]),
    })
    .transform((r): ReserveResult => r),
]);

export const commitResultSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean() })
    .transform((r): CommitResult => r),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_reserved") })
    .transform((r): CommitResult => r),
]);

export const releaseResultSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean() })
    .transform((r): ReleaseResult => r),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum([
        "not_reserved",
        "not_committed",
        "already_committed",
        "return_limit",
      ]),
    })
    .transform((r): ReleaseResult => r),
]);

export const grantLotResultSchema = z
  .object({ lot_id: id, created: z.boolean() })
  .transform((r): GrantLotResult => ({ lotId: r.lot_id, created: r.created }));

export const trialResultSchema = z.union([
  z
    .object({ granted: z.literal(true), lot_id: id })
    .transform((r): TrialResult => ({ granted: true, lotId: r.lot_id })),
  z
    .object({ granted: z.literal(false), reason: z.literal("already_used") })
    .transform((r): TrialResult => r),
]);

export const revokeResultSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean(), kept_used: z.number().int() })
    .transform(
      (r): RevokeResult => ({ ok: true, already: r.already, keptUsed: r.kept_used }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): RevokeResult => r),
]);

export const balanceSchema = z
  .object({
    available: z.number().int().nonnegative(),
    frozen: z.boolean(),
    lots: z.array(
      z.object({
        lot_id: id,
        origin: z.enum(["trial", "subscription", "pass"]),
        remaining: z.number().int().positive(),
        expires_at: timestamp,
      }),
    ),
  })
  .transform(
    (r): Balance => ({
      available: r.available,
      frozen: r.frozen,
      lots: r.lots.map((lot) => ({
        lotId: lot.lot_id,
        origin: lot.origin,
        remaining: lot.remaining,
        expiresAt: lot.expires_at,
      })),
    }),
  );

export const quotaStateSchema = z
  .object({
    kind: z.enum(["trial", "subscription", "pass"]),
    trial_used_up: z.boolean(),
  })
  .transform((r): QuotaState => ({ kind: r.kind, trialUsedUp: r.trial_used_up }));

export const founderResultSchema = z.object({
  granted: z.boolean(),
  already: z.boolean(),
});

export const rateLimitSchema = z
  .object({
    allowed: z.boolean(),
    count: z.number().int(),
    remaining: z.number().int(),
    reset_at: timestamp,
  })
  .transform(
    (r): RateLimitResult => ({
      allowed: r.allowed,
      count: r.count,
      remaining: r.remaining,
      resetAt: r.reset_at,
    }),
  );

export const attemptStatusSchema = z
  .object({
    locked: z.boolean(),
    failed: z.number().int(),
    locked_until: timestamp.nullable(),
  })
  .transform(
    (r): AttemptStatus => ({
      locked: r.locked,
      failed: r.failed,
      lockedUntil: r.locked_until,
    }),
  );

export const attemptFailureSchema = z
  .object({
    locked: z.boolean(),
    just_locked: z.boolean(),
    failed: z.number().int(),
    locked_until: timestamp.nullable(),
  })
  .transform(
    (r): AttemptFailure => ({
      locked: r.locked,
      justLocked: r.just_locked,
      failed: r.failed,
      lockedUntil: r.locked_until,
    }),
  );

const sheetStatus = z.enum([
  "uploaded",
  "queued",
  "processing",
  "ready",
  "failed",
  "unsupported_raster",
  "low_diversity",
]);

const sheetJson = z.object({
  id,
  document_id: id,
  project_id: id,
  page_no: z.number().int().positive(),
  width_pt: z.number().positive(),
  height_pt: z.number().positive(),
  scale_ratio: z.number().int().nullable(),
  scale_source: z.enum(["detected", "manual"]).nullable(),
  status: sheetStatus,
  needs_recalc: z.boolean(),
  element_count: z.number().int().nonnegative().nullable(),
  dominant_share: z.number().min(0).max(1).nullable(),
  group_count: z.number().int().nonnegative(),
  confirmed_count: z.number().int().nonnegative(),
  credit_returned: z.boolean(),
});

const toSheet = (r: z.output<typeof sheetJson>): SheetRecord => ({
  id: r.id,
  documentId: r.document_id,
  projectId: r.project_id,
  pageNo: r.page_no,
  widthPt: r.width_pt,
  heightPt: r.height_pt,
  scaleRatio: r.scale_ratio,
  scaleSource: r.scale_source,
  status: r.status,
  needsRecalc: r.needs_recalc,
  elementCount: r.element_count,
  groupCount: r.group_count,
  confirmedCount: r.confirmed_count,
  creditReturned: r.credit_returned,
  dominantShare: r.dominant_share,
});

export const sheetSchema = sheetJson.transform(toSheet);

const documentJson = z.object({
  id,
  project_id: id,
  file_name: z.string(),
  size_bytes: z.number().int().nonnegative(),
  page_count: z.number().int().positive().nullable(),
  status: z.enum(["pending_upload", "ready", "rejected"]),
  storage_path: z.string(),
  created_at: timestamp,
  sheets: z.array(sheetJson),
});

const toDocument = (r: z.output<typeof documentJson>): DocumentRecord => ({
  id: r.id,
  projectId: r.project_id,
  fileName: r.file_name,
  sizeBytes: r.size_bytes,
  pageCount: r.page_count,
  status: r.status,
  storagePath: r.storage_path,
  createdAt: r.created_at,
  sheets: r.sheets.map(toSheet),
});

export const documentSchema = documentJson.transform(toDocument);

export const documentsSchema = z.array(documentSchema);

export const projectSchema = z
  .object({ id, name: z.string(), created_at: timestamp })
  .transform((r): ProjectRecord => ({ id: r.id, name: r.name, createdAt: r.created_at }));

export const projectListSchema = z.array(
  z
    .object({
      id,
      name: z.string(),
      created_at: timestamp,
      document_count: z.number().int().nonnegative(),
      sheet_count: z.number().int().nonnegative(),
    })
    .transform(
      (r): ProjectSummary => ({
        id: r.id,
        name: r.name,
        createdAt: r.created_at,
        documentCount: r.document_count,
        sheetCount: r.sheet_count,
      }),
    ),
);

export const registerDocumentSchema = z.union([
  z
    .object({ ok: z.literal(true), document: documentJson })
    .transform(
      (r): RegisterDocumentResult => ({ ok: true, document: toDocument(r.document) }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): RegisterDocumentResult => r),
]);

export const finalizeDocumentSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean(), document: documentJson })
    .transform(
      (r): FinalizeDocumentResult => ({
        ok: true,
        already: r.already,
        document: toDocument(r.document),
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.enum(["not_found", "bad_state"]) })
    .transform((r): FinalizeDocumentResult => r),
]);

export const abandonDocumentSchema = z.union([
  z
    .object({ ok: z.literal(true), storage_path: z.string() })
    .transform((r): AbandonDocumentResult => ({ ok: true, storagePath: r.storage_path })),
  z
    .object({ ok: z.literal(false), reason: z.enum(["not_found", "not_pending"]) })
    .transform((r): AbandonDocumentResult => r),
]);

export const stalePendingSchema = z.array(
  z.object({ id, user_id: id, storage_path: z.string() }).transform(
    (r): StalePendingDocument => ({
      id: r.id,
      userId: r.user_id,
      storagePath: r.storage_path,
    }),
  ),
);

export const setScaleSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      sheet: sheetJson,
      previous_ratio: z.number().int().nullable(),
      previous_source: z.enum(["detected", "manual"]).nullable(),
    })
    .transform(
      (r): SetScaleResult => ({
        ok: true,
        sheet: toSheet(r.sheet),
        previousRatio: r.previous_ratio,
        previousSource: r.previous_source,
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): SetScaleResult => r),
]);

// Processing queue (slice S-04)

export const submitSheetSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      status: z.enum(["queued", "processing"]),
      already_queued: z.boolean(),
      charged: z.boolean(),
    })
    .transform(
      (r): SubmitSheetResult => ({
        ok: true,
        status: r.status,
        alreadyQueued: r.already_queued,
        charged: r.charged,
      }),
    ),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum(["not_found", "scale_required", "no_balance", "frozen"]),
    })
    .transform((r): SubmitSheetResult => r),
]);

/** `null` is "nothing to do": the SQL function answers SQL null for an empty queue. */
export const claimedSheetSchema = z
  .object({
    sheet_id: id,
    user_id: id,
    project_id: id,
    document_id: id,
    page_no: z.number().int().positive(),
    scale_ratio: z.number().int().min(1).max(10_000),
    storage_path: z.string().min(1),
  })
  .transform(
    (r): ClaimedSheet => ({
      sheetId: r.sheet_id,
      userId: r.user_id,
      projectId: r.project_id,
      documentId: r.document_id,
      pageNo: r.page_no,
      scaleRatio: r.scale_ratio,
      storagePath: r.storage_path,
    }),
  )
  .nullable();

export const finishSheetSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      status: z.enum(["ready", "unsupported_raster", "low_diversity", "failed"]),
      ledger: z.enum(["committed", "released", "kept"]),
    })
    .transform((r): FinishResult => r),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum(["not_found", "not_processing"]),
    })
    .transform((r): FinishResult => r),
]);

export const sweptSchema = z.object({ swept: z.number().int().nonnegative() });

export const processingStatsSchema = z
  .object({
    finished: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    oldest_queued_at: timestamp.nullable(),
  })
  .transform(
    (r): ProcessingStats => ({
      finished: r.finished,
      failed: r.failed,
      oldestQueuedAt: r.oldest_queued_at,
    }),
  );

export const purgedCountersSchema = z
  .object({
    rate_limits: z.number().int().nonnegative(),
    attempts: z.number().int().nonnegative(),
    trial_grants: z.number().int().nonnegative(),
  })
  .transform(
    (r): PurgedCounters => ({
      rateLimits: r.rate_limits,
      attempts: r.attempts,
      trialGrants: r.trial_grants,
    }),
  );

export const queueDepthSchema = z.object({
  queued: z.number().int().nonnegative(),
  processing: z.number().int().nonnegative(),
});

const reviewState = z.enum(["pending", "confirmed", "rejected"]);

const groupJson = z.object({
  id,
  style_key: z.string(),
  kind: z.enum(["area", "length"]),
  stroke: z.string().nullable(),
  fill: z.string().nullable(),
  line_width_pt: z.number().nullable(),
  dash: z.string().nullable(),
  element_count: z.number().int().nonnegative(),
  area_m2: z.number().nullable(),
  perimeter_m: z.number().nullable(),
  length_m: z.number().nullable(),
  review_state: reviewState,
});

const toGroup = (r: z.output<typeof groupJson>): SheetGroupRecord => ({
  id: r.id,
  styleKey: r.style_key,
  kind: r.kind,
  stroke: r.stroke,
  fill: r.fill,
  lineWidthPt: r.line_width_pt,
  dash: r.dash,
  elementCount: r.element_count,
  areaM2: r.area_m2,
  perimeterM: r.perimeter_m,
  lengthM: r.length_m,
  reviewState: r.review_state,
});

export const sheetGroupsSchema = z.array(groupJson.transform(toGroup));

// Review (slice S-05)

export const setGroupReviewSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      changed: z.boolean(),
      previous: reviewState,
      group: groupJson,
      confirmed: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
    })
    .transform(
      (r): SetGroupReviewResult => ({
        ok: true,
        changed: r.changed,
        previous: r.previous,
        group: toGroup(r.group),
        confirmed: r.confirmed,
        total: r.total,
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.enum(["not_found", "not_reviewable"]) })
    .transform((r): SetGroupReviewResult => r),
]);

const trustAnswer = z.enum(["yes", "almost", "no"]);

export const answerTrustSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      sample: z.boolean(),
      confirmed_groups: z.number().int().nonnegative(),
      activated: z.boolean(),
      seconds_since_upload: z.number().int().nonnegative(),
    })
    .transform(
      (r): AnswerTrustResult => ({
        ok: true,
        sample: r.sample,
        confirmedGroups: r.confirmed_groups,
        activated: r.activated,
        secondsSinceUpload: r.seconds_since_upload,
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.enum(["not_found", "not_ready"]) })
    .transform((r): AnswerTrustResult => r),
  z
    .object({
      ok: z.literal(false),
      reason: z.literal("already_answered"),
      answer: trustAnswer,
    })
    .transform((r): AnswerTrustResult => r),
]);

/** `null` is "not answered yet": the SQL function answers SQL null when there is no row. */
export const trustAnswerSchema = trustAnswer.nullable();

export const returnSheetSchema = z.union([
  z
    .object({ ok: z.literal(true), already: z.boolean() })
    .transform((r): ReturnSheetResult => r),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum([
        "not_found",
        "not_ready",
        "has_confirmed",
        "return_limit",
        "not_charged",
      ]),
    })
    .transform((r): ReturnSheetResult => r),
]);

// Quantity map (slice S-06)

const mapUnit = z.enum(["m", "m2", "m3"]);

const mapNodeJson = z.object({
  id,
  parent_id: id.nullable(),
  kind: z.enum(["chapter", "article"]),
  code: z.string(),
  title: z.string(),
  unit: mapUnit.nullable(),
  thickness_m: z.number().nullable(),
  sort_order: z.number().int(),
});

const toMapNode = (r: z.output<typeof mapNodeJson>): MapNodeRecord => ({
  id: r.id,
  parentId: r.parent_id,
  kind: r.kind,
  code: r.code,
  title: r.title,
  unit: r.unit,
  thicknessM: r.thickness_m,
  sortOrder: r.sort_order,
});

const mapGroupJson = z.object({
  id,
  sheet_id: id,
  document_id: id,
  file_name: z.string(),
  page_no: z.number().int().positive(),
  group_no: z.number().int().positive(),
  kind: z.enum(["area", "length"]),
  stroke: z.string().nullable(),
  fill: z.string().nullable(),
  element_count: z.number().int().nonnegative(),
  area_m2: z.number().nullable(),
  perimeter_m: z.number().nullable(),
  length_m: z.number().nullable(),
  review_state: reviewState,
  article_id: id.nullable(),
  needs_recalc: z.boolean(),
});

/** `null` is "not your project": the SQL function answers SQL null. */
export const projectMapSchema = z
  .object({ nodes: z.array(mapNodeJson), groups: z.array(mapGroupJson) })
  .transform(
    (r): ProjectMap => ({
      nodes: r.nodes.map(toMapNode),
      groups: r.groups.map(
        (g): MapGroupRecord => ({
          id: g.id,
          sheetId: g.sheet_id,
          documentId: g.document_id,
          fileName: g.file_name,
          pageNo: g.page_no,
          groupNo: g.group_no,
          kind: g.kind,
          stroke: g.stroke,
          fill: g.fill,
          elementCount: g.element_count,
          areaM2: g.area_m2,
          perimeterM: g.perimeter_m,
          lengthM: g.length_m,
          reviewState: g.review_state,
          articleId: g.article_id,
          needsRecalc: g.needs_recalc,
        }),
      ),
    }),
  )
  .nullable();

export const createMapNodeSchema = z.union([
  z
    .object({ ok: z.literal(true), node: mapNodeJson })
    .transform((r): CreateMapNodeResult => ({ ok: true, node: toMapNode(r.node) })),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum(["not_found", "parent_invalid", "too_many"]),
    })
    .transform((r): CreateMapNodeResult => r),
]);

export const updateMapNodeSchema = z.union([
  z
    .object({ ok: z.literal(true), node: mapNodeJson })
    .transform((r): UpdateMapNodeResult => ({ ok: true, node: toMapNode(r.node) })),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum(["not_found", "incompatible_groups"]),
    })
    .transform((r): UpdateMapNodeResult => r),
]);

export const deleteMapNodeSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      articles: z.number().int().nonnegative(),
      unassigned: z.number().int().nonnegative(),
    })
    .transform((r): DeleteMapNodeResult => r),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): DeleteMapNodeResult => r),
]);

export const assignGroupSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      changed: z.boolean(),
      previous_article_id: id.nullable(),
      article: z.object({ unit: mapUnit, has_thickness: z.boolean() }).nullable(),
    })
    .transform(
      (r): AssignGroupResult => ({
        ok: true,
        changed: r.changed,
        previousArticleId: r.previous_article_id,
        article: r.article
          ? { unit: r.article.unit, hasThickness: r.article.has_thickness }
          : null,
      }),
    ),
  z
    .object({
      ok: z.literal(false),
      reason: z.enum([
        "not_found",
        "article_not_found",
        "not_confirmed",
        "incompatible_unit",
        "not_assignable",
      ]),
    })
    .transform((r): AssignGroupResult => r),
]);

export const recordExportSchema = z.union([
  z.object({ ok: z.literal(true) }).transform((r): RecordExportResult => r),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): RecordExportResult => r),
]);
