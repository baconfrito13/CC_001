import { mapCopy } from "@/content/app/map";
import type { Logger } from "@/lib/core/logger";
import {
  type AssignGroupResult,
  type CreateMapNodeResult,
  type DataStore,
  type DeleteMapNodeResult,
  MAP_UNITS,
  MAX_MAP_CODE,
  MAX_MAP_TITLE,
  MAX_THICKNESS_M,
  type MapGroupRecord,
  type MapNodeKind,
  type MapNodeRecord,
  type MapUnit,
  type UpdateMapNodeResult,
} from "@/lib/data/types";
import type { Tracker } from "@/lib/events";
import {
  type ExportBlockers,
  exportBlockers,
  isBlocked,
  nextCode,
  summarize,
} from "./quantities";
import { buildWorkbook } from "./workbook";

/**
 * The quantity map (US-06), independent of HTTP: building the tree of chapters and articles,
 * putting confirmed groups in articles, and the Excel export. The rules that decide what is
 * allowed live in the store (one SQL transaction each); this layer adds the defaults (a code for
 * a new node), the limits, the product events and the export. A project, node, sheet or group
 * that is not the caller's is "not found", never a hint.
 */

export interface MapServiceDeps {
  store: DataStore;
  events: Tracker;
  log: Logger;
  now: () => Date;
  limits: {
    /** Creating, editing and deleting chapters and articles per user per hour. */
    editsPerHour: number;
    /** Putting groups in articles (and taking them out) per user per hour. */
    assignsPerHour: number;
    /** Excel exports per user per hour (docs/04-architecture.md section 6: 20). */
    exportsPerHour: number;
  };
}

const HOUR = 3600;

export type RateLimited = {
  ok: false;
  reason: "rate_limited";
  retryAfterSeconds: number;
};

/** What was wrong with the input the person gave (never the input itself). */
export type Invalid = {
  ok: false;
  reason: "invalid";
  field: "title" | "code" | "unit" | "thickness";
};

/** The page's view of a project's map: its name and everything the quantities are made of. */
export interface MapView {
  project: { id: string; name: string };
  nodes: MapNodeRecord[];
  groups: MapGroupRecord[];
}

export interface NodeFields {
  code?: string;
  title?: string;
  unit?: MapUnit;
  thicknessM?: number | null;
}

/** A thickness the map accepts: a number from 1 mm to 100 m. */
const validThickness = (value: number | null | undefined): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0.0005 &&
  value <= MAX_THICKNESS_M;

const roundThousandths = (value: number) => Math.round(value * 1000) / 1000;

/** `Pavimentos exteriores — Lote 3` -> `pavimentos-exteriores-lote-3`: ASCII, for a file name. */
export function slugOf(name: string, fallback: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return slug === "" ? fallback : slug;
}

const FILE_NAMES = {
  pt: { prefix: "mapa-de-quantidades", fallback: "projeto" },
  en: { prefix: "quantity-map", fallback: "project" },
} as const;

export const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function createMapService(deps: MapServiceDeps) {
  const { store, events, limits } = deps;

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

  const nodesOf = async (userId: string, projectId: string) =>
    (await store.map.getMap({ userId, projectId }))?.nodes ?? null;

  /** What a node's fields become, or what is wrong with them. */
  function settle(
    kind: MapNodeKind,
    fields: {
      code: string;
      title: string;
      unit: MapUnit | null;
      thicknessM: number | null;
    },
  ):
    | {
        ok: true;
        code: string;
        title: string;
        unit: MapUnit | null;
        thicknessM: number | null;
      }
    | Invalid {
    const code = fields.code.trim();
    const title = fields.title.trim();
    if (code.length > MAX_MAP_CODE)
      return { ok: false, reason: "invalid", field: "code" };
    if (title.length > MAX_MAP_TITLE)
      return { ok: false, reason: "invalid", field: "title" };
    if (kind === "chapter") {
      // A chapter is named when it is created and stays named.
      if (title === "") return { ok: false, reason: "invalid", field: "title" };
      return { ok: true, code, title, unit: null, thicknessM: null };
    }
    if (fields.unit === null || !MAP_UNITS.includes(fields.unit)) {
      return { ok: false, reason: "invalid", field: "unit" };
    }
    if (fields.unit !== "m3") {
      return { ok: true, code, title, unit: fields.unit, thicknessM: null };
    }
    if (!validThickness(fields.thicknessM)) {
      return { ok: false, reason: "invalid", field: "thickness" };
    }
    return {
      ok: true,
      code,
      title,
      unit: "m3",
      thicknessM: roundThousandths(fields.thicknessM),
    };
  }

  return {
    /** The project and its map, or null when the project is not the user's. */
    async view(input: { userId: string; projectId: string }): Promise<MapView | null> {
      const [map, project] = await Promise.all([
        store.map.getMap(input),
        store.workspace.getProject(input),
      ]);
      if (!map || !project) return null;
      return {
        project: { id: project.id, name: project.name },
        nodes: map.nodes,
        groups: map.groups,
      };
    },

    /** A chapter, or an article under a chapter. The code is the next free one unless given. */
    async createNode(input: {
      userId: string;
      projectId: string;
      kind: MapNodeKind;
      parentId?: string | null;
      code?: string;
      title?: string;
      unit?: MapUnit;
      thicknessM?: number | null;
    }): Promise<CreateMapNodeResult | RateLimited | Invalid> {
      const over = await limited(`map:${input.userId}`, limits.editsPerHour);
      if (over) return over;
      const nodes = await nodesOf(input.userId, input.projectId);
      if (!nodes) return { ok: false, reason: "not_found" };
      const parentId = input.kind === "chapter" ? null : (input.parentId ?? null);

      const settled = settle(input.kind, {
        code: input.code ?? nextCode(nodes, parentId),
        title: input.title ?? "",
        unit: input.kind === "article" ? (input.unit ?? "m2") : null,
        thicknessM: input.thicknessM ?? null,
      });
      if (!settled.ok) return settled;
      return store.map.createNode({
        userId: input.userId,
        projectId: input.projectId,
        kind: input.kind,
        parentId,
        code: settled.code,
        title: settled.title,
        unit: settled.unit,
        thicknessM: settled.thicknessM,
        now: deps.now(),
      });
    },

    /** Changes some of a node's fields; the others keep their value. */
    async updateNode(input: {
      userId: string;
      projectId: string;
      nodeId: string;
      patch: NodeFields;
    }): Promise<UpdateMapNodeResult | RateLimited | Invalid> {
      const over = await limited(`map:${input.userId}`, limits.editsPerHour);
      if (over) return over;
      const nodes = await nodesOf(input.userId, input.projectId);
      const node = nodes?.find((candidate) => candidate.id === input.nodeId);
      if (!node) return { ok: false, reason: "not_found" };
      const patch = input.patch;
      const unit = patch.unit ?? node.unit;
      const settled = settle(node.kind, {
        code: patch.code ?? node.code,
        title: patch.title ?? node.title,
        unit,
        // A thickness that was not sent is the one the article has (when it stays a volume).
        thicknessM: patch.thicknessM !== undefined ? patch.thicknessM : node.thicknessM,
      });
      if (!settled.ok) return settled;
      return store.map.updateNode({
        userId: input.userId,
        projectId: input.projectId,
        nodeId: input.nodeId,
        code: settled.code,
        title: settled.title,
        unit: settled.unit,
        thicknessM: settled.thicknessM,
      });
    },

    async deleteNode(input: {
      userId: string;
      projectId: string;
      nodeId: string;
    }): Promise<DeleteMapNodeResult | RateLimited> {
      const over = await limited(`map:${input.userId}`, limits.editsPerHour);
      if (over) return over;
      return store.map.deleteNode(input);
    },

    /** US-06.1 and US-06.4: put a confirmed group in an article, move it, or take it out (null). */
    async assign(input: {
      userId: string;
      sheetId: string;
      groupId: string;
      articleId: string | null;
    }): Promise<
      | { ok: true; groupId: string; articleId: string | null }
      | Exclude<AssignGroupResult, { ok: true }>
      | RateLimited
    > {
      const over = await limited(`assign:${input.userId}`, limits.assignsPerHour);
      if (over) return over;
      const result = await store.map.assignGroup(input);
      if (!result.ok) return result;
      if (result.changed && result.article) {
        events.track("measurement_assigned", {
          unit: result.article.unit,
          has_thickness: result.article.hasThickness,
        });
      }
      return { ok: true, groupId: input.groupId, articleId: input.articleId };
    },

    /**
     * US-06.2: the .xlsx of the map. The same blockers the page shows stop it (nothing assigned,
     * articles without a designation, groups to recalculate): the button is only a mirror of
     * what the server decides.
     */
    async exportWorkbook(input: {
      userId: string;
      projectId: string;
      locale: "en" | "pt";
    }): Promise<
      | {
          ok: true;
          bytes: Uint8Array;
          fileName: string;
          contentType: string;
          articles: number;
          chapters: number;
        }
      | { ok: false; reason: "not_found" }
      | { ok: false; reason: "blocked"; blockers: ExportBlockers }
      | RateLimited
    > {
      const over = await limited(`export:${input.userId}`, limits.exportsPerHour);
      if (over) return over;
      const [map, project] = await Promise.all([
        store.map.getMap(input),
        store.workspace.getProject(input),
      ]);
      if (!map || !project) return { ok: false, reason: "not_found" };

      const summary = summarize(map);
      const blockers = exportBlockers(summary);
      if (isBlocked(blockers)) return { ok: false, reason: "blocked", blockers };

      const bytes = await buildWorkbook(summary, mapCopy[input.locale].workbook);
      const chapters = summary.chapters.length;
      const articles =
        summary.chapters.reduce((sum, chapter) => sum + chapter.articles.length, 0) +
        summary.loose.length;
      await store.map.recordExport({
        userId: input.userId,
        projectId: input.projectId,
        articles,
        chapters,
        now: deps.now(),
      });
      events.track("map_exported", { format: "xlsx", articles, chapters });
      const names = FILE_NAMES[input.locale];
      return {
        ok: true,
        bytes,
        fileName: `${names.prefix}-${slugOf(project.name, names.fallback)}.xlsx`,
        contentType: XLSX_CONTENT_TYPE,
        articles,
        chapters,
      };
    },
  };
}

export type MapService = ReturnType<typeof createMapService>;
