import "server-only";
import { randomUUID } from "node:crypto";
import { getBilling } from "@/lib/billing/context";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { getEmailSender } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { getEvents } from "@/lib/events";
import { getObjectStorage } from "@/lib/storage";
import { type AccountService, createAccountService } from "./service";

/** Used only when HASH_SALT is not set, which production forbids (same as the auth service). */
const DEV_SALT = "rastoplan-dev-hash-salt";

/** The account service wired to the process-wide adapters. */
export async function getAccountService(): Promise<AccountService> {
  const env = getEnv();
  return createAccountService({
    store: await getDataStore(),
    storage: await getObjectStorage(),
    billing: (await getBilling()).provider,
    email: getEmailSender(),
    events: getEvents().tracker,
    log: logger,
    now: () => new Date(),
    newId: randomUUID,
    salt: env.HASH_SALT ?? DEV_SALT,
    // The sample is a click, the export and the erasure are rare: small numbers stop a loop.
    limits: { samplesPerHour: 20, exportsPerHour: 5, deletesPerHour: 5 },
  });
}
