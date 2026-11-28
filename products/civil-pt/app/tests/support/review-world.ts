import { createLogger } from "@/lib/core/logger";
import type { SheetGroupRecord } from "@/lib/data/types";
import { createTracker } from "@/lib/events";
import { createReviewService, type ReviewServiceDeps } from "@/lib/review/service";
import { vectorA2 } from "../../fixtures/sheets";
import {
  type ProcessingWorld,
  processingWorld,
  type WorldOptions,
} from "./processing-world";

/**
 * The review slice on top of the processing world: a review service over the same store,
 * storage and event sink, and helpers that bring a sheet to "processed, groups to review".
 */
export function reviewWorld(
  options: WorldOptions & { review?: Partial<ReviewServiceDeps["limits"]> } = {},
) {
  const w = processingWorld(options);
  const logged: string[] = [];
  const review = createReviewService({
    store: w.store,
    storage: w.storage,
    events: createTracker([w.events], { now: () => w.now }),
    log: createLogger((_level, line) => logged.push(line)),
    now: () => w.now,
    limits: {
      actionsPerHour: 600,
      trustPerHour: 20,
      returnsPerHour: 10,
      geometryUrlsPerHour: 120,
      ...options.review,
    },
  });

  /** Upload `bytes`, set a scale, process the first sheet and give back its groups. */
  const processed = async (
    userId: string,
    bytes: Uint8Array = vectorA2(),
  ): Promise<{
    sheetId: string;
    projectId: string;
    documentId: string;
    groups: SheetGroupRecord[];
  }> => {
    const made = await w.sheetsFrom(userId, bytes);
    const sheet = made.sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    const requested = await w.processing.request({ userId, sheetId: sheet.id });
    if (!requested.ok) throw new Error(`not queued: ${requested.reason}`);
    await w.executor.drain();
    if ((await w.statusOf(userId, sheet.id)) !== "ready") throw new Error("not ready");
    return {
      sheetId: sheet.id,
      projectId: made.projectId,
      documentId: made.documentId,
      groups: await w.store.workspace.listSheetGroups({ userId, sheetId: sheet.id }),
    };
  };

  /** Confirm the first `n` groups of a processed sheet. */
  const confirm = async (
    userId: string,
    sheetId: string,
    groups: SheetGroupRecord[],
    n: number,
  ) => {
    for (const group of groups.slice(0, n)) {
      const result = await review.setGroupState({
        userId,
        sheetId,
        groupId: group.id,
        state: "confirmed",
      });
      if (!result.ok) throw new Error(`not confirmed: ${result.reason}`);
    }
  };

  const eventsNamed = (name: string) =>
    w.events.events.filter((event) => event.name === name);

  return {
    ...w,
    // A spread would freeze the clock at its first value: keep it a live getter.
    get now() {
      return w.now;
    },
    review,
    processed,
    confirm,
    eventsNamed,
    reviewLog: logged,
  };
}

export type ReviewWorld = ReturnType<typeof reviewWorld>;
export type { ProcessingWorld };
