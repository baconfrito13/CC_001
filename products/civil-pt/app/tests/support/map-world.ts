import { createLogger } from "@/lib/core/logger";
import type { MapNodeRecord, MapUnit, SheetGroupRecord } from "@/lib/data/types";
import { createTracker } from "@/lib/events";
import { createMapService, type MapServiceDeps } from "@/lib/map/service";
import { vectorA2 } from "../../fixtures/sheets";
import { reviewWorld } from "./review-world";

/**
 * The quantity map slice on top of the review world: a map service over the same store and
 * event sink, and helpers that bring a project to "a sheet processed, groups confirmed, a chapter
 * and an article ready".
 */
export function mapWorld(
  options: Parameters<typeof reviewWorld>[0] & {
    map?: Partial<MapServiceDeps["limits"]>;
  } = {},
) {
  const w = reviewWorld(options);
  const logged: string[] = [];
  const map = createMapService({
    store: w.store,
    events: createTracker([w.events], { now: () => w.now }),
    log: createLogger((_level, line) => logged.push(line)),
    now: () => w.now,
    limits: {
      editsPerHour: 300,
      assignsPerHour: 600,
      exportsPerHour: 20,
      ...options.map,
    },
  });

  /** A user with a processed sheet (`vectorA2`: two areas and a line), `confirm` groups confirmed. */
  const project = async (userId: string, confirm = 3, bytes: Uint8Array = vectorA2()) => {
    const made = await w.processed(userId, bytes);
    await w.confirm(userId, made.sheetId, made.groups, confirm);
    return made;
  };

  const must = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => {
    if (!result.ok) throw new Error(`expected ok: ${JSON.stringify(result)}`);
    return result as Extract<T, { ok: true }>;
  };

  const chapter = async (userId: string, projectId: string, title = "Pavimentos") =>
    must(await map.createNode({ userId, projectId, kind: "chapter", title })).node;

  const article = async (
    userId: string,
    projectId: string,
    parentId: string,
    over: {
      title?: string;
      unit?: MapUnit;
      thicknessM?: number | null;
      code?: string;
    } = {},
  ): Promise<MapNodeRecord> =>
    must(
      await map.createNode({
        userId,
        projectId,
        kind: "article",
        parentId,
        title: over.title ?? "Pavimento em betão betuminoso",
        ...(over.unit ? { unit: over.unit } : {}),
        ...(over.thicknessM === undefined ? {} : { thicknessM: over.thicknessM }),
        ...(over.code === undefined ? {} : { code: over.code }),
      }),
    ).node;

  const assign = (
    userId: string,
    sheetId: string,
    group: SheetGroupRecord | undefined,
    articleId: string | null,
  ) => map.assign({ userId, sheetId, groupId: group?.id ?? "", articleId });

  const eventsNamed = (name: string) =>
    w.events.events.filter((event) => event.name === name);

  return {
    ...w,
    get now() {
      return w.now;
    },
    map,
    project,
    chapter,
    article,
    assign,
    must,
    eventsNamed,
    mapLog: logged,
  };
}

export type MapWorld = ReturnType<typeof mapWorld>;
