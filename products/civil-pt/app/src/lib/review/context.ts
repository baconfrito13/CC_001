import "server-only";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { getEvents } from "@/lib/events";
import { getObjectStorage } from "@/lib/storage";
import { createReviewService, type ReviewService } from "./service";

/** The review service wired to the process-wide adapters and the limits of the architecture. */
export async function getReviewService(): Promise<ReviewService> {
  return createReviewService({
    store: await getDataStore(),
    storage: await getObjectStorage(),
    events: getEvents().tracker,
    log: logger,
    now: () => new Date(),
    limits: {
      actionsPerHour: 600,
      trustPerHour: 20,
      returnsPerHour: 10,
      geometryUrlsPerHour: 120,
    },
  });
}
