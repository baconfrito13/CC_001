import { z } from "zod";
import {
  abandonDocumentSchema,
  answerTrustSchema,
  assignGroupSchema,
  attemptFailureSchema,
  attemptStatusSchema,
  balanceSchema,
  claimEventSchema,
  claimedSheetSchema,
  commitResultSchema,
  contactSchema,
  createMapNodeSchema,
  customerDeletedSchema,
  customerLookupSchema,
  type DataStore,
  deleteAccountSchema,
  deleteMapNodeSchema,
  disputeSchema,
  documentSchema,
  documentsSchema,
  expiredGracesSchema,
  finalizeDocumentSchema,
  finishSheetSchema,
  founderResultSchema,
  grantLotResultSchema,
  handledEventsSchema,
  okSchema,
  openSampleSchema,
  overviewSchema,
  paymentFailedSchema,
  processingStatsSchema,
  projectListSchema,
  projectMapSchema,
  projectSchema,
  purgedCountersSchema,
  queueDepthSchema,
  quotaStateSchema,
  rateLimitSchema,
  recordExportSchema,
  recordPurchaseSchema,
  refundSchema,
  registerDocumentSchema,
  releaseResultSchema,
  reserveResultSchema,
  returnSheetSchema,
  revokeResultSchema,
  setGroupReviewSchema,
  setScaleSchema,
  sheetGroupsSchema,
  sheetSchema,
  stalePendingSchema,
  submitSheetSchema,
  subscriptionChangeSchema,
  sweptSchema,
  trialResultSchema,
  trustAnswerSchema,
  updateMapNodeSchema,
  upsertSubscriptionSchema,
} from "./types";

/**
 * Calls one SQL function of supabase/migrations and returns what it returned (jsonb).
 * Supabase: `supabase.rpc(name, args)`. Tests: a PGlite or Postgres connection.
 */
export type RpcCaller = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

/** The all-zero uuid: "no account", for the lookups that search by something else. */
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** A failed call. Carries only the function name and a code, never arguments or messages. */
export class DataStoreError extends Error {
  constructor(
    public readonly fn: string,
    public readonly code: string,
  ) {
    super(`data store call ${fn} failed (${code})`);
    this.name = "DataStoreError";
  }
}

/**
 * The data contract on top of the ledger and security SQL functions. Every response is parsed
 * with zod: a database that answers with an unexpected shape fails loudly instead of
 * silently handing out sheets.
 */
export function createRpcDataStore(call: RpcCaller, name: DataStore["name"]): DataStore {
  const run = async <T extends z.ZodType>(
    fn: string,
    args: Record<string, unknown>,
    schema: T,
  ): Promise<z.output<T>> => {
    const raw = await call(fn, args);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new DataStoreError(fn, "unexpected_response");
    return parsed.data;
  };
  const iso = (date: Date) => date.toISOString();
  /** Functions that answer "the row or nothing": SQL null becomes null here. */
  const maybe = <T extends z.ZodType>(schema: T) => z.nullable(schema);
  const deleted = z.object({ ok: z.boolean() }).transform((result) => result.ok);

  return {
    name,
    async ping() {
      const result = await call("db_ping", {});
      if (result !== true) throw new DataStoreError("db_ping", "unexpected_response");
    },
    ledger: {
      grantLot: (i) =>
        run(
          "grant_lot",
          {
            p_user: i.userId,
            p_origin: i.origin,
            p_sheets: i.sheets,
            p_expires_at: iso(i.expiresAt),
            p_purchase: i.purchaseId ?? null,
            p_now: iso(i.now),
          },
          grantLotResultSchema,
        ),
      grantTrial: (i) =>
        run(
          "grant_trial",
          {
            p_user: i.userId,
            p_email: i.email,
            p_sheets: i.sheets,
            p_days: i.days,
            p_now: iso(i.now),
          },
          trialResultSchema,
        ),
      reserveSheet: (i) =>
        run(
          "reserve_sheet",
          { p_user: i.userId, p_sheet: i.sheetId, p_now: iso(i.now) },
          reserveResultSchema,
        ),
      commitSheet: (i) =>
        run(
          "commit_sheet",
          { p_sheet: i.sheetId, p_now: iso(i.now) },
          commitResultSchema,
        ),
      releaseSheet: (i) =>
        run(
          "release_sheet",
          { p_sheet: i.sheetId, p_reason: i.reason, p_now: iso(i.now) },
          releaseResultSchema,
        ),
      revokeLot: (i) =>
        run("revoke_lot", { p_lot: i.lotId, p_now: iso(i.now) }, revokeResultSchema),
      balance: (i) =>
        run("ledger_balance", { p_user: i.userId, p_now: iso(i.now) }, balanceSchema),
      tryFounderPrice: (i) =>
        run(
          "try_founder_price",
          { p_user: i.userId, p_slots: i.slots },
          founderResultSchema,
        ),
      quotaState: (i) =>
        run(
          "ledger_quota_state",
          { p_user: i.userId, p_now: iso(i.now) },
          quotaStateSchema,
        ),
      founderPriceAvailable: (i) =>
        run(
          "founder_price_available",
          { p_user: i.userId, p_slots: i.slots },
          z.object({ available: z.boolean() }).transform((r) => r.available),
        ),
    },
    workspace: {
      createProject: (i) =>
        run(
          "create_project",
          { p_user: i.userId, p_name: i.name, p_now: iso(i.now) },
          projectSchema,
        ),
      listProjects: (i) => run("list_projects", { p_user: i.userId }, projectListSchema),
      getProject: (i) =>
        run(
          "get_project",
          { p_user: i.userId, p_project: i.projectId },
          maybe(projectSchema),
        ),
      deleteProject: (i) =>
        run("delete_project", { p_user: i.userId, p_project: i.projectId }, deleted),
      registerDocument: (i) =>
        run(
          "register_document",
          {
            p_user: i.userId,
            p_project: i.projectId,
            p_document: i.documentId,
            p_path: i.storagePath,
            p_file_name: i.fileName,
            p_size: i.sizeBytes,
            p_now: iso(i.now),
          },
          registerDocumentSchema,
        ),
      getDocument: (i) =>
        run(
          "get_document",
          { p_user: i.userId, p_document: i.documentId },
          maybe(documentSchema),
        ),
      listDocuments: (i) =>
        run(
          "list_documents",
          { p_user: i.userId, p_project: i.projectId },
          documentsSchema,
        ),
      finalizeDocument: (i) =>
        run(
          "finalize_document",
          {
            p_user: i.userId,
            p_document: i.documentId,
            p_page_count: i.pageCount,
            p_sheets: i.sheets.map((sheet) => ({
              page_no: sheet.pageNo,
              width_pt: sheet.widthPt,
              height_pt: sheet.heightPt,
              scale_ratio: sheet.scaleRatio,
              scale_source: sheet.scaleSource,
            })),
            p_now: iso(i.now),
          },
          finalizeDocumentSchema,
        ),
      abandonDocument: (i) =>
        run(
          "abandon_document",
          { p_user: i.userId, p_document: i.documentId },
          abandonDocumentSchema,
        ),
      listStalePendingDocuments: (i) =>
        run(
          "list_stale_pending_documents",
          { p_before: iso(i.before), p_limit: i.limit },
          stalePendingSchema,
        ),
      getSheet: (i) =>
        run("get_sheet", { p_user: i.userId, p_sheet: i.sheetId }, maybe(sheetSchema)),
      setSheetScale: (i) =>
        run(
          "set_sheet_scale",
          { p_user: i.userId, p_sheet: i.sheetId, p_ratio: i.ratio, p_now: iso(i.now) },
          setScaleSchema,
        ),
      listSheetGroups: (i) =>
        run(
          "list_sheet_groups",
          { p_user: i.userId, p_sheet: i.sheetId },
          sheetGroupsSchema,
        ),
      userExists: (email) => run("auth_user_exists", { p_email: email }, z.boolean()),
    },
    processing: {
      submit: (i) =>
        run(
          "submit_sheet",
          { p_user: i.userId, p_sheet: i.sheetId, p_now: iso(i.now) },
          submitSheetSchema,
        ),
      claimNext: (i) =>
        run(
          "claim_next_sheet",
          { p_now: iso(i.now), p_per_user: i.perUser },
          claimedSheetSchema,
        ),
      finish: (i) =>
        run(
          "finish_sheet",
          {
            p_sheet: i.sheetId,
            p_outcome: i.outcome,
            p_data: {
              element_count: i.result.elementCount ?? null,
              style_count: i.result.styleCount ?? null,
              dominant_share: i.result.dominantShare ?? null,
              geometry_path: i.result.geometryPath ?? null,
              duration_ms: i.result.durationMs ?? null,
              failure_reason: i.result.failureReason ?? null,
              groups: (i.result.groups ?? []).map((group) => ({
                style_key: group.styleKey,
                kind: group.kind,
                stroke: group.stroke,
                fill: group.fill,
                line_width_pt: group.lineWidthPt,
                dash: group.dash,
                element_count: group.elementCount,
                area_m2: group.areaM2,
                perimeter_m: group.perimeterM,
                length_m: group.lengthM,
              })),
            },
            p_scale_ratio: i.scaleRatio,
            p_now: iso(i.now),
          },
          finishSheetSchema,
        ),
      async sweepStuck(i) {
        const result = await run(
          "sweep_stuck_sheets",
          { p_before: iso(i.before), p_limit: i.limit, p_now: iso(i.now) },
          sweptSchema,
        );
        return result.swept;
      },
      depth: () => run("queue_depth", {}, queueDepthSchema),
      stats: (i) =>
        run("processing_stats", { p_since: iso(i.since) }, processingStatsSchema),
    },
    review: {
      setGroupState: (i) =>
        run(
          "set_group_review",
          {
            p_user: i.userId,
            p_sheet: i.sheetId,
            p_group: i.groupId,
            p_state: i.state,
            p_now: iso(i.now),
          },
          setGroupReviewSchema,
        ),
      answerTrust: (i) =>
        run(
          "answer_trust",
          { p_user: i.userId, p_sheet: i.sheetId, p_answer: i.answer, p_now: iso(i.now) },
          answerTrustSchema,
        ),
      trustAnswer: (i) =>
        run(
          "get_trust_answer",
          { p_user: i.userId, p_sheet: i.sheetId },
          trustAnswerSchema,
        ),
      returnSheet: (i) =>
        run(
          "return_sheet",
          { p_user: i.userId, p_sheet: i.sheetId, p_now: iso(i.now) },
          returnSheetSchema,
        ),
    },
    map: {
      getMap: (i) =>
        run(
          "get_project_map",
          { p_user: i.userId, p_project: i.projectId },
          projectMapSchema,
        ),
      createNode: (i) =>
        run(
          "create_map_node",
          {
            p_user: i.userId,
            p_project: i.projectId,
            p_kind: i.kind,
            p_parent: i.parentId,
            p_code: i.code,
            p_title: i.title,
            p_unit: i.unit,
            p_thickness: i.thicknessM,
            p_now: iso(i.now),
          },
          createMapNodeSchema,
        ),
      updateNode: (i) =>
        run(
          "update_map_node",
          {
            p_user: i.userId,
            p_project: i.projectId,
            p_node: i.nodeId,
            p_code: i.code,
            p_title: i.title,
            p_unit: i.unit,
            p_thickness: i.thicknessM,
          },
          updateMapNodeSchema,
        ),
      deleteNode: (i) =>
        run(
          "delete_map_node",
          { p_user: i.userId, p_project: i.projectId, p_node: i.nodeId },
          deleteMapNodeSchema,
        ),
      assignGroup: (i) =>
        run(
          "assign_group",
          {
            p_user: i.userId,
            p_sheet: i.sheetId,
            p_group: i.groupId,
            p_article: i.articleId,
          },
          assignGroupSchema,
        ),
      recordExport: (i) =>
        run(
          "record_map_export",
          {
            p_user: i.userId,
            p_project: i.projectId,
            p_articles: i.articles,
            p_chapters: i.chapters,
            p_now: iso(i.now),
          },
          recordExportSchema,
        ),
    },
    security: {
      rateLimitHit: (i) =>
        run(
          "rl_hit",
          {
            p_key: i.key,
            p_limit: i.limit,
            p_window_seconds: i.windowSeconds,
            p_now: iso(i.now),
          },
          rateLimitSchema,
        ),
      attemptStatus: (i) =>
        run(
          "auth_attempt_status",
          { p_email_hash: i.emailHash, p_now: iso(i.now) },
          attemptStatusSchema,
        ),
      attemptFailed: (i) =>
        run(
          "auth_attempt_failed",
          {
            p_email_hash: i.emailHash,
            p_now: iso(i.now),
            ...(i.maxFailures === undefined ? {} : { p_max: i.maxFailures }),
            ...(i.lockSeconds === undefined ? {} : { p_lock_seconds: i.lockSeconds }),
          },
          attemptFailureSchema,
        ),
      async attemptReset(i) {
        await call("auth_attempt_reset", { p_email_hash: i.emailHash });
      },
      purgeCounters: (i) =>
        run("purge_counters", { p_now: iso(i.now) }, purgedCountersSchema),
    },
    billing: {
      claimEvent: (i) =>
        run(
          "claim_event",
          { p_event: i.eventId, p_type: i.type, p_now: iso(i.now) },
          claimEventSchema,
        ),
      handledEvents: (i) =>
        run("handled_events", { p_ids: [...i.eventIds] }, handledEventsSchema),
      async releaseEvent(i) {
        await run("release_event", { p_event: i.eventId }, okSchema);
      },
      async linkCustomer(i) {
        await run(
          "link_customer",
          { p_user: i.userId, p_customer: i.customerId },
          okSchema,
        );
      },
      async userOfCustomer(i) {
        const found = await run(
          "billing_customer_lookup",
          { p_user: NIL_UUID, p_customer: i.customerId },
          customerLookupSchema,
        );
        return found.userId;
      },
      customerDeleted: (i) =>
        run("customer_deleted", { p_customer: i.customerId }, customerDeletedSchema),
      async customerOf(i) {
        const found = await run(
          "billing_customer_lookup",
          { p_user: i.userId, p_customer: "" },
          customerLookupSchema,
        );
        return found.customerId;
      },
      contact: (i) => run("billing_contact", { p_user: i.userId }, contactSchema),
      recordPurchase: (i) =>
        run(
          "record_purchase",
          {
            p_user: i.userId,
            p_kind: i.kind,
            p_pass_size: i.passSize,
            p_sheets: i.sheets,
            p_amount_minor: i.amountMinor,
            p_tax_minor: i.taxMinor,
            p_currency: i.currency,
            p_stripe_ref: i.stripeRef,
            p_payment_ref: i.paymentRef,
            p_now: iso(i.now),
          },
          recordPurchaseSchema,
        ),
      upsertSubscription: (i) =>
        run(
          "upsert_subscription",
          {
            p_user: i.userId,
            p_sub: i.subscriptionId,
            p_plan: i.plan,
            p_founder: i.founderPrice,
            p_period_end: i.currentPeriodEnd ? iso(i.currentPeriodEnd) : null,
            p_cancel_at_period_end: i.cancelAtPeriodEnd,
            p_event_at: iso(i.eventAt),
            p_now: iso(i.now),
          },
          upsertSubscriptionSchema,
        ),
      paymentFailed: (i) =>
        run(
          "subscription_payment_failed",
          {
            p_user: i.userId,
            p_sub: i.subscriptionId,
            p_grace_days: i.graceDays,
            p_now: iso(i.now),
          },
          paymentFailedSchema,
        ),
      paymentSucceeded: (i) =>
        run(
          "subscription_paid",
          { p_user: i.userId, p_sub: i.subscriptionId, p_now: iso(i.now) },
          subscriptionChangeSchema,
        ),
      cancelSubscription: (i) =>
        run(
          "subscription_cancel",
          { p_user: i.userId, p_sub: i.subscriptionId, p_now: iso(i.now) },
          subscriptionChangeSchema,
        ),
      expireGraces: (i) =>
        run(
          "expire_graces",
          { p_now: iso(i.now), p_limit: i.limit },
          expiredGracesSchema,
        ),
      applyRefund: (i) =>
        run(
          "apply_refund",
          {
            p_refs: [...i.refs],
            p_charged: i.chargedMinor,
            p_refunded: i.refundedMinor,
            p_now: iso(i.now),
          },
          refundSchema,
        ),
      disputeOpened: (i) =>
        run("dispute_opened", { p_refs: [...i.refs], p_now: iso(i.now) }, disputeSchema),
      disputeClosed: (i) =>
        run(
          "dispute_closed",
          { p_refs: [...i.refs], p_won: i.won, p_now: iso(i.now) },
          disputeSchema,
        ),
      overview: (i) =>
        run(
          "billing_overview",
          { p_user: i.userId, p_limit: i.limit ?? 20 },
          overviewSchema,
        ),
    },
    account: {
      createSampleProject: (i) =>
        run(
          "create_sample_project",
          {
            p_user: i.userId,
            p_project: i.projectId,
            p_document: i.documentId,
            p_sheet: i.sheetId,
            p_name: i.name,
            p_file_name: i.fileName,
            p_path: i.storagePath,
            p_geometry_path: i.geometryPath,
            p_size: i.sizeBytes,
            p_width: i.sheet.widthPt,
            p_height: i.sheet.heightPt,
            p_scale: i.sheet.scaleRatio,
            p_elements: i.sheet.elementCount,
            p_styles: i.sheet.styleCount,
            p_dominant: i.sheet.dominantShare,
            p_groups: i.groups.map((group) => ({
              style_key: group.styleKey,
              kind: group.kind,
              stroke: group.stroke,
              fill: group.fill,
              line_width_pt: group.lineWidthPt,
              dash: group.dash,
              element_count: group.elementCount,
              area_m2: group.areaM2,
              perimeter_m: group.perimeterM,
              length_m: group.lengthM,
            })),
            p_now: iso(i.now),
          },
          openSampleSchema,
        ),
      deleteAccount: (i) =>
        run(
          "delete_account",
          { p_user: i.userId, p_audit_ref: i.auditRef, p_now: iso(i.now) },
          deleteAccountSchema,
        ),
    },
  };
}
