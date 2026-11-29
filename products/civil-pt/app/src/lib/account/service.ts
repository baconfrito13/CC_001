import type { Locale } from "@/config/site";
import { accountCopy } from "@/content/app/account";
import type { BillingProvider } from "@/lib/billing/provider";
import { hmacRef } from "@/lib/core/hash";
import { errorCode, type Logger } from "@/lib/core/logger";
import type { DataStore } from "@/lib/data/types";
import type { EmailSender } from "@/lib/email/types";
import type { Tracker } from "@/lib/events";
import { loadSampleFiles } from "@/lib/sample/files";
import { SAMPLE_GROUPS, SAMPLE_SHEET } from "@/lib/sample/sample-data.generated";
import { objectPath, userPrefix } from "@/lib/storage/paths";
import type { ObjectStorage } from "@/lib/storage/types";
import { accountDeletedEmail } from "./emails";
import {
  type AccountExport,
  buildAccountExport,
  type ExportedDocumentInput,
} from "./export";

/**
 * The account's own data, independent of HTTP: the sample project (US-11), the export of
 * everything the account owns and erasing the account (US-15). Every write is limited per
 * account and per hour, and a failure leaves the account as it was: files are removed before
 * rows, the subscription is cancelled before anything is deleted, and a retry finishes the job.
 */

export interface AccountServiceDeps {
  store: DataStore;
  storage: ObjectStorage;
  billing: Pick<BillingProvider, "cancelSubscription" | "name">;
  email: EmailSender;
  events: Tracker;
  log: Logger;
  now: () => Date;
  newId: () => string;
  /** Keys the hash that stands for an erased account in the audit line. */
  salt: string;
  limits: { samplesPerHour: number; exportsPerHour: number; deletesPerHour: number };
}

const HOUR = 3600;
/** SR-11: a download link of an exported PDF is valid for 10 minutes. */
const DOWNLOAD_SECONDS = 600;
/** How many projects are read at the same time when exporting (a bounded fan-out). */
const EXPORT_PARALLEL = 6;
/** Every purchase of the account, not just the newest 20 of the account page. */
const ALL_PURCHASES = 10_000;

export type RateLimited = {
  ok: false;
  reason: "rate_limited";
  retryAfterSeconds: number;
};

export type OpenSampleOutcome =
  | { ok: true; projectId: string; sheetId: string; created: boolean }
  | RateLimited
  | { ok: false; reason: "not_found" };

export type DeleteOutcome =
  | { ok: true }
  | RateLimited
  | {
      ok: false;
      reason: "email_mismatch" | "frozen" | "provider_unavailable" | "not_found";
    };

export function createAccountService(deps: AccountServiceDeps) {
  const { store, storage, events, log } = deps;

  async function limited(key: string, limit: number): Promise<RateLimited | null> {
    const now = deps.now();
    const hit = await store.security.rateLimitHit({
      key,
      limit,
      windowSeconds: HOUR,
      now,
    });
    if (hit.allowed) return null;
    return {
      ok: false,
      reason: "rate_limited",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((hit.resetAt.getTime() - now.getTime()) / 1000),
      ),
    };
  }

  /** Both buckets' files under one prefix. Never throws: used to tidy up after a failure. */
  async function tidy(prefix: string) {
    for (const bucket of ["uploads", "geometry"] as const) {
      try {
        await storage.removePrefix({ bucket, prefix });
      } catch (error) {
        log.error("account_tidy_failed", { error_code: errorCode(error) });
      }
    }
  }

  async function inChunks<T, R>(items: readonly T[], work: (item: T) => Promise<R>) {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += EXPORT_PARALLEL) {
      out.push(...(await Promise.all(items.slice(i, i + EXPORT_PARALLEL).map(work))));
    }
    return out;
  }

  return {
    /**
     * US-11: the sample project, ready to review in seconds and free. The measured sheet is
     * stored with the app (`npm run sample`): nothing is measured here and no provider is called.
     */
    async openSample(input: {
      userId: string;
      locale: Locale;
    }): Promise<OpenSampleOutcome> {
      const over = await limited(`sample:${input.userId}`, deps.limits.samplesPerHour);
      if (over) return over;

      const projectId = deps.newId();
      const documentId = deps.newId();
      const sheetId = deps.newId();
      const copy = accountCopy[input.locale].sample;
      const files = loadSampleFiles();
      const storagePath = objectPath({
        userId: input.userId,
        projectId,
        objectId: documentId,
        kind: "pdf",
      });
      const geometryPath = objectPath({
        userId: input.userId,
        projectId,
        objectId: sheetId,
        kind: "geometry",
      });
      const ownPrefix = `${input.userId}/${projectId}/`;

      try {
        await storage.put({
          bucket: "uploads",
          path: storagePath,
          body: files.pdf,
          contentType: "application/pdf",
        });
        await storage.put({
          bucket: "geometry",
          path: geometryPath,
          body: files.geometry,
          contentType: "application/octet-stream",
        });
        const result = await store.account.createSampleProject({
          userId: input.userId,
          projectId,
          documentId,
          sheetId,
          name: copy.projectName,
          fileName: copy.fileName,
          storagePath,
          geometryPath,
          sizeBytes: files.pdf.length,
          sheet: SAMPLE_SHEET,
          groups: SAMPLE_GROUPS,
          now: deps.now(),
        });
        if (!result.ok) {
          await tidy(ownPrefix);
          return { ok: false, reason: "not_found" };
        }
        // The account already had its sample: the files stored for the new ids are not needed.
        if (!result.created) await tidy(ownPrefix);
        events.track("sample_project_opened", { created: result.created });
        return {
          ok: true,
          projectId: result.projectId,
          sheetId: result.sheetId,
          created: result.created,
        };
      } catch (error) {
        await tidy(ownPrefix);
        throw error;
      }
    },

    /**
     * US-15 criterion 1: everything the account owns, as one JSON document. The originals are
     * not inside it: each PDF comes with a download link valid for 10 minutes.
     */
    async exportData(input: {
      userId: string;
      email: string;
      locale: Locale;
    }): Promise<{ ok: true; data: AccountExport; fileName: string } | RateLimited> {
      const over = await limited(`export:${input.userId}`, deps.limits.exportsPerHour);
      if (over) return over;
      const now = deps.now();
      const { workspace, map, ledger, billing } = store;

      const projects = await workspace.listProjects({ userId: input.userId });
      const gathered = await inChunks(projects, async (summary) => {
        const documents = await workspace.listDocuments({
          userId: input.userId,
          projectId: summary.id,
        });
        const withLinks: ExportedDocumentInput[] = [];
        for (const document of documents) {
          let download: ExportedDocumentInput["download"] = null;
          if (document.status === "ready") {
            try {
              const signed = await storage.createSignedDownloadUrl({
                bucket: "uploads",
                path: document.storagePath,
                expiresInSeconds: DOWNLOAD_SECONDS,
                now,
              });
              download = { url: signed.url, validUntil: signed.expiresAt };
            } catch (error) {
              // The export is still worth having without one link: say so in the log, not in it.
              log.warn("export_link_failed", { error_code: errorCode(error) });
            }
          }
          withLinks.push({ ...document, download });
        }
        const groupsBySheet = new Map<
          string,
          Awaited<ReturnType<typeof workspace.listSheetGroups>>
        >();
        for (const document of documents) {
          for (const sheet of document.sheets) {
            if (sheet.groupCount === 0) continue;
            groupsBySheet.set(
              sheet.id,
              await workspace.listSheetGroups({
                userId: input.userId,
                sheetId: sheet.id,
              }),
            );
          }
        }
        return {
          project: { id: summary.id, name: summary.name, createdAt: summary.createdAt },
          documents: withLinks,
          groupsBySheet,
          map: await map.getMap({ userId: input.userId, projectId: summary.id }),
        };
      });

      const overview = await billing.overview({
        userId: input.userId,
        limit: ALL_PURCHASES,
      });
      const data = buildAccountExport({
        now,
        account: { email: input.email, locale: input.locale },
        projects: gathered,
        balance: await ledger.balance({ userId: input.userId, now }),
        subscription: overview.subscription,
        purchases: overview.purchases,
      });
      events.track("account_export_requested", { projects: projects.length });
      return {
        ok: true,
        data,
        fileName: `${accountCopy[input.locale].data.export.fileName.replace(/\.json$/, "")}-${now
          .toISOString()
          .slice(0, 10)}.json`,
      };
    },

    /**
     * US-15 criterion 2: erase the account. The order is what makes a failure harmless:
     *   1. the person typed the account's email (an accident is not an erasure);
     *   2. an open payment dispute blocks it (the evidence must stay);
     *   3. the subscription is cancelled at the provider (a failure stops here, nothing erased);
     *   4. the files, then the rows, then the confirmation email.
     * A retry after a failure at 3 or 4 finds the subscription already cancelled and goes on.
     */
    async deleteAccount(input: {
      userId: string;
      email: string;
      locale: Locale;
      confirmEmail: string;
    }): Promise<DeleteOutcome> {
      const over = await limited(`erase:${input.userId}`, deps.limits.deletesPerHour);
      if (over) return over;
      if (input.confirmEmail.trim().toLowerCase() !== input.email.trim().toLowerCase()) {
        return { ok: false, reason: "email_mismatch" };
      }
      const now = deps.now();
      const balance = await store.ledger.balance({ userId: input.userId, now });
      if (balance.frozen) return { ok: false, reason: "frozen" };

      const overview = await store.billing.overview({ userId: input.userId, limit: 0 });
      const subscription = overview.subscription;
      const hadSubscription = subscription !== null && subscription.status !== "canceled";
      if (subscription && hadSubscription) {
        try {
          await deps.billing.cancelSubscription(subscription.stripeSubscriptionId);
        } catch (error) {
          log.error("account_subscription_cancel_failed", {
            adapter: deps.billing.name,
            error_code: errorCode(error),
          });
          return { ok: false, reason: "provider_unavailable" };
        }
      }

      const prefix = userPrefix(input.userId);
      await storage.removePrefix({ bucket: "uploads", prefix });
      await storage.removePrefix({ bucket: "geometry", prefix });
      const erased = await store.account.deleteAccount({
        userId: input.userId,
        auditRef: hmacRef(input.userId, deps.salt),
        now: deps.now(),
      });
      if (!erased.ok) return { ok: false, reason: "not_found" };
      events.track("account_deleted", { had_subscription: hadSubscription });

      try {
        await deps.email.send(
          accountDeletedEmail({ to: input.email, locale: input.locale }),
        );
      } catch (error) {
        // The account is gone; a failed confirmation email must not turn that into an error.
        log.error("account_deleted_email_failed", { error_code: errorCode(error) });
      }
      return { ok: true };
    },
  };
}

export type AccountService = ReturnType<typeof createAccountService>;
