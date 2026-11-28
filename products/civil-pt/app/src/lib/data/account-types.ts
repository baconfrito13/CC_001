import { z } from "zod";
import type { NewSheetGroup } from "./types";

/**
 * The account half of the data contract (slice S-08): the sample project of US-11 and erasing an
 * account for US-15. The `memory` adapter and the SQL functions of
 * supabase/migrations/20261204100000_account.sql both satisfy it; tests/contract/account.contract.ts
 * runs the same scenarios against both. Time is passed in (`now`), never read inside.
 */

/** What the server knows about the sample sheet before it creates the rows (US-11). */
export interface SampleProjectInput {
  userId: string;
  /** Ids chosen by the caller, so the files can be stored under them before the rows exist. */
  projectId: string;
  documentId: string;
  sheetId: string;
  /** The name of the project, in the account's language (it is the project's real name). */
  name: string;
  fileName: string;
  storagePath: string;
  geometryPath: string;
  sizeBytes: number;
  sheet: {
    widthPt: number;
    heightPt: number;
    scaleRatio: number;
    elementCount: number;
    styleCount: number;
    dominantShare: number;
  };
  groups: readonly NewSheetGroup[];
  now: Date;
}

export type OpenSampleResult =
  /**
   * `created` false: the account already has its sample project and nothing was made; the ids
   * are the existing ones, and the caller removes the files it had stored for the new ids.
   */
  | {
      ok: true;
      created: boolean;
      projectId: string;
      documentId: string;
      sheetId: string;
    }
  | { ok: false; reason: "not_found" };

export type DeleteAccountResult = { ok: true } | { ok: false; reason: "not_found" };

export interface AccountData {
  /**
   * The sample project: one project marked `is_sample`, one document, one processed sheet with
   * its groups, no reservation (it costs nothing). At most one per account at a time; asking
   * again while it exists returns it. Deleting the project like any other lets the account
   * open a fresh one.
   */
  createSampleProject(input: SampleProjectInput): Promise<OpenSampleResult>;
  /**
   * Erase the account: the rows of every table go with it (projects, documents, sheets, groups,
   * the map, the lots and the subscription). Purchases stay for the fiscal retention but lose
   * their owner; the customer id of Stripe is remembered (without the person) so the events
   * that still arrive for it are acknowledged. The caller removes the files first.
   * `auditRef` is a keyed hash of the account id: the only trace of who was erased.
   */
  deleteAccount(input: {
    userId: string;
    auditRef: string;
    now: Date;
  }): Promise<DeleteAccountResult>;
}

const id = z.string().min(1);

export const openSampleSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      created: z.boolean(),
      project_id: id,
      document_id: id,
      sheet_id: id,
    })
    .transform(
      (r): OpenSampleResult => ({
        ok: true,
        created: r.created,
        projectId: r.project_id,
        documentId: r.document_id,
        sheetId: r.sheet_id,
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): OpenSampleResult => r),
]);

export const deleteAccountSchema = z.union([
  z.object({ ok: z.literal(true) }).transform((): DeleteAccountResult => ({ ok: true })),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): DeleteAccountResult => r),
]);
