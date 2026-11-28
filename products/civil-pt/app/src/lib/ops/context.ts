import "server-only";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { getEmailSender } from "@/lib/email";
import { createOpsService, type OpsService } from "./service";

/** The operator's service wired to the process-wide adapters. */
export async function getOpsService(): Promise<OpsService> {
  return createOpsService({
    store: await getDataStore(),
    email: getEmailSender(),
    log: logger,
    now: () => new Date(),
  });
}
