import { randomUUID } from "node:crypto";
import { type MapNodeRow, type MemoryWorkspace, sortGroups } from "./memory-workspace";
import {
  type AssignGroupResult,
  type CreateMapNodeResult,
  type DeleteMapNodeResult,
  MAP_UNITS,
  MAX_MAP_CODE,
  MAX_MAP_NODES,
  MAX_MAP_TITLE,
  MAX_THICKNESS_M,
  type MapGroupRecord,
  type MapNodeKind,
  type MapNodeRecord,
  type MapUnit,
  type ProjectMap,
  type QuantityMap,
  type RecordExportResult,
  type UpdateMapNodeResult,
} from "./types";

/**
 * The in-memory quantity map: rule for rule the SQL functions of
 * supabase/migrations/20261202100000_quantity_map.sql (get_project_map, create_map_node,
 * update_map_node, delete_map_node, assign_group, record_map_export); the contract suite proves
 * it. Every method runs to completion without awaiting, so it is as atomic as its SQL transaction.
 */

const toRecord = (row: MapNodeRow): MapNodeRecord => ({
  id: row.id,
  parentId: row.parentId,
  kind: row.kind,
  code: row.code,
  title: row.title,
  unit: row.unit,
  thicknessM: row.thicknessM,
  sortOrder: row.sortOrder,
});

/** `numeric(8, 3)`: three decimals. */
const toThousandths = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * What an article's unit and thickness become: a chapter has neither; an article has a unit; a
 * volume has a thickness and nothing else keeps one. Invalid input is a programming error (the
 * service validated it), like the `raise exception` of the SQL functions.
 */
function normaliseMeasure(
  kind: MapNodeKind,
  unit: MapUnit | null,
  thicknessM: number | null,
): { unit: MapUnit | null; thicknessM: number | null } {
  if (kind === "chapter") return { unit: null, thicknessM: null };
  if (unit === null || !MAP_UNITS.includes(unit)) throw new RangeError("invalid_unit");
  if (unit !== "m3") return { unit, thicknessM: null };
  if (
    thicknessM === null ||
    !Number.isFinite(thicknessM) ||
    thicknessM <= 0 ||
    thicknessM > MAX_THICKNESS_M
  ) {
    throw new RangeError("invalid_thickness");
  }
  return { unit, thicknessM: toThousandths(thicknessM) };
}

function checkText(code: string, title: string): void {
  if (code.length > MAX_MAP_CODE || title.length > MAX_MAP_TITLE) {
    throw new RangeError("invalid_node_text");
  }
}

export class MemoryMap implements QuantityMap {
  /** `map_exports`: one row per export (test support reads the count). */
  private readonly exports: { projectId: string; userId: string; at: Date }[] = [];

  constructor(private readonly workspace: MemoryWorkspace) {}

  /** US-15: the export records of an erased account go with it. */
  deleteUser(userId: string): void {
    for (let index = this.exports.length - 1; index >= 0; index -= 1) {
      if (this.exports[index]?.userId === userId) this.exports.splice(index, 1);
    }
  }

  /** How many exports a project has recorded (the SQL side counts `map_exports`). */
  exportCount(projectId: string): number {
    return this.exports.filter((entry) => entry.projectId === projectId).length;
  }

  private ownedProject(userId: string, projectId: string) {
    const project = this.workspace.projectRow(projectId);
    return project?.userId === userId ? project : undefined;
  }

  /** A node of this project and user, or undefined (another project's node is "not found"). */
  private ownedNode(userId: string, projectId: string, nodeId: string) {
    const node = this.workspace.nodeRow(nodeId);
    return node?.userId === userId && node.projectId === projectId ? node : undefined;
  }

  async getMap(input: { userId: string; projectId: string }): Promise<ProjectMap | null> {
    if (!this.ownedProject(input.userId, input.projectId)) return null;
    const nodes = this.workspace.nodeRows(input.projectId).map(toRecord);

    const entries: {
      created: number;
      documentId: string;
      pageNo: number;
      group: MapGroupRecord;
    }[] = [];
    for (const sheet of this.workspace.projectSheetRows(input.projectId)) {
      if (sheet.status !== "ready" || sheet.creditReturned) continue;
      const document = this.workspace.documentRow(sheet.documentId);
      const groups = this.workspace.groupRows(sheet.id);
      // "Grupo n" is the position in the review page's order (list_sheet_groups).
      sortGroups(groups).forEach((group, index) => {
        entries.push({
          created: document?.createdAt.getTime() ?? 0,
          documentId: sheet.documentId,
          pageNo: sheet.pageNo,
          group: {
            id: group.id,
            sheetId: sheet.id,
            documentId: sheet.documentId,
            fileName: document?.fileName ?? "",
            pageNo: sheet.pageNo,
            groupNo: index + 1,
            kind: group.kind,
            stroke: group.stroke,
            fill: group.fill,
            elementCount: group.elementCount,
            areaM2: group.areaM2,
            perimeterM: group.perimeterM,
            lengthM: group.lengthM,
            reviewState: group.reviewState,
            articleId: group.articleId,
            needsRecalc: sheet.needsRecalc,
          },
        });
      });
    }
    entries.sort(
      (a, b) =>
        a.created - b.created ||
        a.documentId.localeCompare(b.documentId) ||
        a.pageNo - b.pageNo ||
        a.group.groupNo - b.group.groupNo,
    );
    return { nodes, groups: entries.map((entry) => entry.group) };
  }

  async createNode(input: {
    userId: string;
    projectId: string;
    kind: MapNodeKind;
    parentId: string | null;
    code: string;
    title: string;
    unit: MapUnit | null;
    thicknessM: number | null;
    now: Date;
  }): Promise<CreateMapNodeResult> {
    if (input.kind !== "chapter" && input.kind !== "article") {
      throw new RangeError("invalid_node_kind");
    }
    checkText(input.code, input.title);
    if (!this.ownedProject(input.userId, input.projectId)) {
      return { ok: false, reason: "not_found" };
    }
    if (input.kind === "chapter") {
      if (input.parentId !== null) return { ok: false, reason: "parent_invalid" };
    } else {
      const parent =
        input.parentId === null
          ? undefined
          : this.ownedNode(input.userId, input.projectId, input.parentId);
      if (parent?.kind !== "chapter") return { ok: false, reason: "parent_invalid" };
    }
    const measure = normaliseMeasure(input.kind, input.unit, input.thicknessM);
    const siblings = this.workspace.nodeRows(input.projectId);
    if (siblings.length >= MAX_MAP_NODES) return { ok: false, reason: "too_many" };

    const sortOrder =
      siblings
        .filter((node) => node.parentId === input.parentId)
        .reduce((highest, node) => Math.max(highest, node.sortOrder), 0) + 1;
    const row = this.workspace.addNodeRow({
      id: randomUUID(),
      projectId: input.projectId,
      userId: input.userId,
      parentId: input.parentId,
      kind: input.kind,
      code: input.code,
      title: input.title,
      unit: measure.unit,
      thicknessM: measure.thicknessM,
      sortOrder,
    });
    return { ok: true, node: toRecord(row) };
  }

  async updateNode(input: {
    userId: string;
    projectId: string;
    nodeId: string;
    code: string;
    title: string;
    unit: MapUnit | null;
    thicknessM: number | null;
  }): Promise<UpdateMapNodeResult> {
    const node = this.ownedNode(input.userId, input.projectId, input.nodeId);
    if (!node) return { ok: false, reason: "not_found" };
    checkText(input.code, input.title);
    const measure = normaliseMeasure(node.kind, input.unit, input.thicknessM);
    if (node.kind === "article" && measure.unit !== "m") {
      // A line has a length and nothing else: it cannot be measured in m² or m³.
      const lines = this.workspace
        .projectSheetRows(input.projectId)
        .some((sheet) =>
          this.workspace
            .groupRows(sheet.id)
            .some((group) => group.articleId === node.id && group.kind === "length"),
        );
      if (lines) return { ok: false, reason: "incompatible_groups" };
    }
    node.code = input.code;
    node.title = input.title;
    node.unit = measure.unit;
    node.thicknessM = measure.thicknessM;
    return { ok: true, node: toRecord(node) };
  }

  async deleteNode(input: {
    userId: string;
    projectId: string;
    nodeId: string;
  }): Promise<DeleteMapNodeResult> {
    const node = this.ownedNode(input.userId, input.projectId, input.nodeId);
    if (!node) return { ok: false, reason: "not_found" };
    const removed = new Set<string>([node.id]);
    let articles = node.kind === "article" ? 1 : 0;
    if (node.kind === "chapter") {
      for (const child of this.workspace.nodeRows(input.projectId)) {
        if (child.parentId === node.id) {
          removed.add(child.id);
          articles += 1;
        }
      }
    }
    let unassigned = 0;
    for (const sheet of this.workspace.projectSheetRows(input.projectId)) {
      for (const group of this.workspace.groupRows(sheet.id)) {
        if (group.articleId !== null && removed.has(group.articleId)) {
          group.articleId = null;
          unassigned += 1;
        }
      }
    }
    for (const id of removed) this.workspace.removeNodeRow(id);
    return { ok: true, articles, unassigned };
  }

  async assignGroup(input: {
    userId: string;
    sheetId: string;
    groupId: string;
    articleId: string | null;
  }): Promise<AssignGroupResult> {
    const sheet = this.workspace.sheetRow(input.sheetId);
    if (!sheet || sheet.userId !== input.userId)
      return { ok: false, reason: "not_found" };
    const group = this.workspace
      .groupRows(input.sheetId)
      .find((candidate) => candidate.id === input.groupId);
    if (!group) return { ok: false, reason: "not_found" };

    const previous = group.articleId;
    if (input.articleId === null) {
      group.articleId = null;
      return {
        ok: true,
        changed: previous !== null,
        previousArticleId: previous,
        article: null,
      };
    }

    const article = this.ownedNode(input.userId, sheet.projectId, input.articleId);
    if (article?.kind !== "article" || article.unit === null) {
      return { ok: false, reason: "article_not_found" };
    }
    if (sheet.status !== "ready" || sheet.creditReturned) {
      return { ok: false, reason: "not_assignable" };
    }
    if (group.reviewState !== "confirmed") return { ok: false, reason: "not_confirmed" };
    if (group.kind === "length" && article.unit !== "m") {
      return { ok: false, reason: "incompatible_unit" };
    }
    group.articleId = article.id;
    return {
      ok: true,
      changed: previous !== article.id,
      previousArticleId: previous,
      article: { unit: article.unit, hasThickness: article.thicknessM !== null },
    };
  }

  async recordExport(input: {
    userId: string;
    projectId: string;
    articles: number;
    chapters: number;
    now: Date;
  }): Promise<RecordExportResult> {
    if (!this.ownedProject(input.userId, input.projectId)) {
      return { ok: false, reason: "not_found" };
    }
    if (input.articles < 0 || input.chapters < 0) throw new RangeError("invalid_counts");
    this.exports.push({
      projectId: input.projectId,
      userId: input.userId,
      at: input.now,
    });
    return { ok: true };
  }
}
