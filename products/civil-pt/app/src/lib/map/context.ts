import "server-only";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { getEvents } from "@/lib/events";
import { createMapService, type MapService } from "./service";

/** The map service wired to the process-wide adapters and the limits of the architecture. */
export async function getMapService(): Promise<MapService> {
  return createMapService({
    store: await getDataStore(),
    events: getEvents().tracker,
    log: logger,
    now: () => new Date(),
    limits: {
      editsPerHour: 300,
      assignsPerHour: 600,
      exportsPerHour: 20,
    },
  });
}
