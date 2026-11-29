import { randomUUID } from "node:crypto";
import type {
  AbandonDocumentResult,
  DocumentRecord,
  FinalizeDocumentResult,
  MapNodeRecord,
  NewSheet,
  NewSheetGroup,
  OpenSampleResult,
  ProjectRecord,
  ProjectSummary,
  RegisterDocumentResult,
  SampleProjectInput,
  ScaleSource,
  SetScaleResult,
  SheetGroupRecord,
  SheetRecord,
  StalePendingDocument,
  Workspace,
} from "./types";

/**
 * In-memory projects, documents and sheets, mirroring the SQL functions of
 * supabase/migrations/20261129100000_projects_documents.sql rule for rule (the contract suite
 * in tests/contract proves it). Every method runs to completion without awaiting, so each
 * operation is atomic like its SQL counterpart.
 */

interface ProjectRow {
  id: string;
  userId: string;
  name: string;
  createdAt: Date;
  /** The sample project of US-11: trust answers there never activate the account. */
  isSample?: boolean;
}

interface DocumentRow {
  id: string;
  projectId: string;
  userId: string;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
  pageCount: number | null;
  status: DocumentRecord["status"];
  createdAt: Date;
}

/**
 * A stored sheet: what `SheetRecord` shows plus what only the server needs. `groupCount` and
 * `confirmedCount` are not stored: they count the group rows, like the SQL `sheet_json`.
 */
interface SheetRow extends Omit<SheetRecord, "groupCount" | "confirmedCount"> {
  userId: string;
  createdAt: Date;
  styleCount: number | null;
  geometryPath: string | null;
  durationMs: number | null;
  failureReason: string | null;
  queuedAt: Date | null;
  processingStartedAt: Date | null;
  processedAt: Date | null;
}

/** The fields a sheet needs at birth; everything the processing fills in starts empty. */
export type SheetSeed = Pick<
  SheetRow,
  | "id"
  | "documentId"
  | "projectId"
  | "userId"
  | "pageNo"
  | "widthPt"
  | "heightPt"
  | "scaleRatio"
  | "scaleSource"
  | "status"
  | "createdAt"
> &
  Partial<
    Pick<
      SheetRow,
      | "needsRecalc"
      | "elementCount"
      | "styleCount"
      | "dominantShare"
      | "processedAt"
      | "creditReturned"
    >
  >;

export function newSheetRow(seed: SheetSeed): SheetRow {
  return {
    needsRecalc: false,
    creditReturned: false,
    elementCount: null,
    styleCount: null,
    dominantShare: null,
    geometryPath: null,
    durationMs: null,
    failureReason: null,
    queuedAt: null,
    processingStartedAt: null,
    processedAt: null,
    ...seed,
  };
}

/**
 * A group as the memory store keeps it: what `SheetGroupRecord` shows plus the article it was
 * assigned to (US-06). `sheet_groups.article_id` in SQL: a re-run of the sheet replaces the rows,
 * and with them the assignment.
 */
export type GroupRow = SheetGroupRecord & { articleId: string | null };

/** What every caller outside the memory store sees of a group: no article. */
export function toGroupRecord(row: SheetGroupRecord): SheetGroupRecord {
  return {
    id: row.id,
    styleKey: row.styleKey,
    kind: row.kind,
    stroke: row.stroke,
    fill: row.fill,
    lineWidthPt: row.lineWidthPt,
    dash: row.dash,
    elementCount: row.elementCount,
    areaM2: row.areaM2,
    perimeterM: row.perimeterM,
    lengthM: row.lengthM,
    reviewState: row.reviewState,
  };
}

/** The order of `list_sheet_groups`: areas first, bigger groups first, then by style key. */
export function sortGroups<T extends SheetGroupRecord>(groups: readonly T[]): T[] {
  return [...groups].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      b.elementCount - a.elementCount ||
      (a.styleKey < b.styleKey ? -1 : a.styleKey > b.styleKey ? 1 : 0),
  );
}

/** A chapter or article of a project's quantity map (`map_nodes`). */
export interface MapNodeRow extends MapNodeRecord {
  projectId: string;
  userId: string;
  /** Creation order: the tie-break of `sort_order`, like `created_at` in SQL. */
  seq: number;
}

/** Accounts of the mock sign-in (and the owners of the demo data). */
export interface MemoryUser {
  id: string;
  email: string;
  locale: "en" | "pt";
  role: "user" | "admin";
}

export class MemoryUserDirectory {
  private readonly byId = new Map<string, MemoryUser>();
  private readonly byEmail = new Map<string, MemoryUser>();

  private static key(email: string) {
    return email.trim().toLowerCase();
  }

  add(user: MemoryUser): void {
    this.byId.set(user.id, user);
    this.byEmail.set(MemoryUserDirectory.key(user.email), user);
  }

  /** The account is gone (US-15): its email can sign up again as a new account. */
  remove(id: string): void {
    const user = this.byId.get(id);
    if (!user) return;
    this.byId.delete(id);
    this.byEmail.delete(MemoryUserDirectory.key(user.email));
  }

  findByEmail(email: string): MemoryUser | undefined {
    return this.byEmail.get(MemoryUserDirectory.key(email));
  }

  findById(id: string): MemoryUser | undefined {
    return this.byId.get(id);
  }
}

export class MemoryWorkspace implements Workspace {
  private readonly projects = new Map<string, ProjectRow>();
  private readonly documents = new Map<string, DocumentRow>();
  private readonly sheets = new Map<string, SheetRow>();
  private readonly groups = new Map<string, GroupRow[]>();
  private readonly mapNodes = new Map<string, MapNodeRow>();
  private nodeSeq = 0;

  constructor(private readonly directory: MemoryUserDirectory) {}

  /** Who owns this sheet? The ledger reserves only the owner's own sheets. */
  sheetOwner(sheetId: string): string | undefined {
    return this.sheets.get(sheetId)?.userId;
  }

  private toSheet(row: SheetRow): SheetRecord {
    // Explicit fields: what the server keeps for itself (paths, timings) never leaves here.
    return {
      id: row.id,
      documentId: row.documentId,
      projectId: row.projectId,
      pageNo: row.pageNo,
      widthPt: row.widthPt,
      heightPt: row.heightPt,
      scaleRatio: row.scaleRatio,
      scaleSource: row.scaleSource,
      status: row.status,
      needsRecalc: row.needsRecalc,
      elementCount: row.elementCount,
      groupCount: this.groups.get(row.id)?.length ?? 0,
      confirmedCount:
        this.groups.get(row.id)?.filter((group) => group.reviewState === "confirmed")
          .length ?? 0,
      creditReturned: row.creditReturned,
      dominantShare: row.dominantShare,
    };
  }

  private toDocument(row: DocumentRow): DocumentRecord {
    return {
      id: row.id,
      projectId: row.projectId,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
      pageCount: row.pageCount,
      status: row.status,
      storagePath: row.storagePath,
      createdAt: row.createdAt,
      sheets: [...this.sheets.values()]
        .filter((sheet) => sheet.documentId === row.id)
        .sort((a, b) => a.pageNo - b.pageNo)
        .map((sheet) => this.toSheet(sheet)),
    };
  }

  private ownedProject(userId: string, projectId: string): ProjectRow | undefined {
    const row = this.projects.get(projectId);
    return row?.userId === userId ? row : undefined;
  }

  private ownedDocument(userId: string, documentId: string): DocumentRow | undefined {
    const row = this.documents.get(documentId);
    return row?.userId === userId ? row : undefined;
  }

  async createProject(input: {
    userId: string;
    name: string;
    now: Date;
  }): Promise<ProjectRecord> {
    if (input.name.length < 1 || input.name.length > 120) {
      throw new RangeError("invalid_project_name");
    }
    const row: ProjectRow = {
      id: randomUUID(),
      userId: input.userId,
      name: input.name,
      createdAt: input.now,
    };
    this.projects.set(row.id, row);
    return { id: row.id, name: row.name, createdAt: row.createdAt };
  }

  async listProjects(input: { userId: string }): Promise<ProjectSummary[]> {
    return [...this.projects.values()]
      .filter((project) => project.userId === input.userId)
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((project) => ({
        id: project.id,
        name: project.name,
        createdAt: project.createdAt,
        documentCount: [...this.documents.values()].filter(
          (doc) => doc.projectId === project.id && doc.status === "ready",
        ).length,
        sheetCount: [...this.sheets.values()].filter(
          (sheet) => sheet.projectId === project.id,
        ).length,
      }));
  }

  async getProject(input: {
    userId: string;
    projectId: string;
  }): Promise<ProjectRecord | null> {
    const row = this.ownedProject(input.userId, input.projectId);
    return row ? { id: row.id, name: row.name, createdAt: row.createdAt } : null;
  }

  async deleteProject(input: { userId: string; projectId: string }): Promise<boolean> {
    if (!this.ownedProject(input.userId, input.projectId)) return false;
    this.projects.delete(input.projectId);
    for (const doc of [...this.documents.values()]) {
      if (doc.projectId === input.projectId) this.documents.delete(doc.id);
    }
    for (const sheet of [...this.sheets.values()]) {
      if (sheet.projectId === input.projectId) {
        this.sheets.delete(sheet.id);
        this.groups.delete(sheet.id);
      }
    }
    for (const node of [...this.mapNodes.values()]) {
      if (node.projectId === input.projectId) this.mapNodes.delete(node.id);
    }
    return true;
  }

  async registerDocument(input: {
    userId: string;
    projectId: string;
    documentId: string;
    storagePath: string;
    fileName: string;
    sizeBytes: number;
    now: Date;
  }): Promise<RegisterDocumentResult> {
    if (!this.ownedProject(input.userId, input.projectId)) {
      return { ok: false, reason: "not_found" };
    }
    if (
      input.fileName.length < 1 ||
      input.fileName.length > 255 ||
      input.sizeBytes <= 0
    ) {
      throw new RangeError("invalid_document");
    }
    if (this.documents.has(input.documentId)) throw new Error("duplicate_document");
    const row: DocumentRow = {
      id: input.documentId,
      projectId: input.projectId,
      userId: input.userId,
      storagePath: input.storagePath,
      fileName: input.fileName,
      sizeBytes: input.sizeBytes,
      pageCount: null,
      status: "pending_upload",
      createdAt: input.now,
    };
    this.documents.set(row.id, row);
    return { ok: true, document: this.toDocument(row) };
  }

  async getDocument(input: {
    userId: string;
    documentId: string;
  }): Promise<DocumentRecord | null> {
    const row = this.ownedDocument(input.userId, input.documentId);
    return row ? this.toDocument(row) : null;
  }

  async listDocuments(input: {
    userId: string;
    projectId: string;
  }): Promise<DocumentRecord[]> {
    return [...this.documents.values()]
      .filter((doc) => doc.projectId === input.projectId && doc.userId === input.userId)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((doc) => this.toDocument(doc));
  }

  async finalizeDocument(input: {
    userId: string;
    documentId: string;
    pageCount: number;
    sheets: NewSheet[];
    now: Date;
  }): Promise<FinalizeDocumentResult> {
    const doc = this.ownedDocument(input.userId, input.documentId);
    if (!doc) return { ok: false, reason: "not_found" };
    if (doc.status === "ready") {
      return { ok: true, already: true, document: this.toDocument(doc) };
    }
    if (doc.status !== "pending_upload") return { ok: false, reason: "bad_state" };

    // All or nothing, like the SQL transaction: check every page first.
    const pages = new Set<number>();
    for (const sheet of input.sheets) {
      if (pages.has(sheet.pageNo)) throw new Error("duplicate_page");
      pages.add(sheet.pageNo);
      if (
        sheet.scaleRatio !== null &&
        (sheet.scaleRatio < 1 || sheet.scaleRatio > 10_000)
      ) {
        throw new RangeError("invalid_scale");
      }
    }
    for (const sheet of input.sheets) {
      const row = newSheetRow({
        id: randomUUID(),
        documentId: doc.id,
        projectId: doc.projectId,
        userId: doc.userId,
        pageNo: sheet.pageNo,
        widthPt: sheet.widthPt,
        heightPt: sheet.heightPt,
        scaleRatio: sheet.scaleRatio,
        scaleSource: sheet.scaleSource,
        status: "uploaded",
        createdAt: input.now,
      });
      this.sheets.set(row.id, row);
    }
    doc.status = "ready";
    doc.pageCount = input.pageCount;
    return { ok: true, already: false, document: this.toDocument(doc) };
  }

  async abandonDocument(input: {
    userId: string;
    documentId: string;
  }): Promise<AbandonDocumentResult> {
    const doc = this.ownedDocument(input.userId, input.documentId);
    if (!doc) return { ok: false, reason: "not_found" };
    if (doc.status !== "pending_upload") return { ok: false, reason: "not_pending" };
    this.documents.delete(doc.id);
    return { ok: true, storagePath: doc.storagePath };
  }

  async listStalePendingDocuments(input: {
    before: Date;
    limit: number;
  }): Promise<StalePendingDocument[]> {
    return [...this.documents.values()]
      .filter((doc) => doc.status === "pending_upload" && doc.createdAt < input.before)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .slice(0, Math.max(input.limit, 0))
      .map((doc) => ({ id: doc.id, userId: doc.userId, storagePath: doc.storagePath }));
  }

  async getSheet(input: {
    userId: string;
    sheetId: string;
  }): Promise<SheetRecord | null> {
    const row = this.sheets.get(input.sheetId);
    return row?.userId === input.userId ? this.toSheet(row) : null;
  }

  async setSheetScale(input: {
    userId: string;
    sheetId: string;
    ratio: number;
    now: Date;
  }): Promise<SetScaleResult> {
    const row = this.sheets.get(input.sheetId);
    if (!row || row.userId !== input.userId) return { ok: false, reason: "not_found" };
    if (!Number.isInteger(input.ratio) || input.ratio < 1 || input.ratio > 10_000) {
      throw new RangeError("invalid_scale");
    }
    const previousRatio = row.scaleRatio;
    const previousSource = row.scaleSource;
    const source: ScaleSource =
      previousSource === "detected" && previousRatio === input.ratio
        ? "detected"
        : "manual";
    row.needsRecalc =
      row.needsRecalc || (row.status === "ready" && previousRatio !== input.ratio);
    row.scaleRatio = input.ratio;
    row.scaleSource = source;
    return { ok: true, sheet: this.toSheet(row), previousRatio, previousSource };
  }

  async listSheetGroups(input: {
    userId: string;
    sheetId: string;
  }): Promise<SheetGroupRecord[]> {
    const row = this.sheets.get(input.sheetId);
    if (row?.userId !== input.userId) return [];
    // Same order as the SQL function: areas first, bigger groups first, then by style key.
    return sortGroups(this.groups.get(row.id) ?? []).map(toGroupRecord);
  }

  async userExists(email: string): Promise<boolean> {
    return this.directory.findByEmail(email) !== undefined;
  }

  // The processing queue (memory-processing.ts) works on the same rows. These are the only
  // doors into them; the interface above never hands out a mutable row.

  sheetRow(sheetId: string): SheetRow | undefined {
    return this.sheets.get(sheetId);
  }

  sheetRows(): IterableIterator<SheetRow> {
    return this.sheets.values();
  }

  documentStoragePath(documentId: string): string | undefined {
    return this.documents.get(documentId)?.storagePath;
  }

  /** The groups of a run replace those of the one before (the quantities belong to the run). */
  replaceGroups(sheetId: string, groups: readonly NewSheetGroup[]): void {
    this.groups.set(
      sheetId,
      groups.map((group) => ({
        ...group,
        id: randomUUID(),
        reviewState: "pending" as const,
        articleId: null,
      })),
    );
  }

  /**
   * The live group rows of a sheet: the review (memory-review.ts) changes their state in place and
   * the map (memory-map.ts) their article. Copy them with `toGroupRecord` before handing one out.
   */
  groupRows(sheetId: string): GroupRow[] {
    return this.groups.get(sheetId) ?? [];
  }

  // The quantity map (memory-map.ts) works on these rows, like the review does on the groups.

  documentRow(documentId: string): DocumentRow | undefined {
    return this.documents.get(documentId);
  }

  /** The sheets of a project (ready or not), in no particular order. */
  projectSheetRows(projectId: string): SheetRow[] {
    return [...this.sheets.values()].filter((sheet) => sheet.projectId === projectId);
  }

  nodeRows(projectId: string): MapNodeRow[] {
    return [...this.mapNodes.values()]
      .filter((node) => node.projectId === projectId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.seq - b.seq);
  }

  nodeRow(nodeId: string): MapNodeRow | undefined {
    return this.mapNodes.get(nodeId);
  }

  addNodeRow(row: Omit<MapNodeRow, "seq">): MapNodeRow {
    const stored: MapNodeRow = { ...row, seq: ++this.nodeSeq };
    this.mapNodes.set(stored.id, stored);
    return stored;
  }

  /** Removes one node row (the caller removes its children and frees its groups). */
  removeNodeRow(nodeId: string): void {
    this.mapNodes.delete(nodeId);
  }

  projectRow(projectId: string): ProjectRow | undefined {
    return this.projects.get(projectId);
  }

  documentCreatedAt(documentId: string): Date | undefined {
    return this.documents.get(documentId)?.createdAt;
  }

  /**
   * US-11: the sample project, mirroring `create_sample_project`: one project marked as the
   * sample, a ready document, a processed sheet and its groups, no reservation. One per account.
   */
  createSample(input: SampleProjectInput): OpenSampleResult {
    const existing = [...this.projects.values()]
      .filter((project) => project.userId === input.userId && project.isSample)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      )[0];
    if (existing) {
      const sheet = [...this.sheets.values()]
        .filter((candidate) => candidate.projectId === existing.id)
        .sort((a, b) => a.pageNo - b.pageNo || a.id.localeCompare(b.id))[0];
      if (sheet) {
        return {
          ok: true,
          created: false,
          projectId: existing.id,
          documentId: sheet.documentId,
          sheetId: sheet.id,
        };
      }
    }
    this.projects.set(input.projectId, {
      id: input.projectId,
      userId: input.userId,
      name: input.name,
      createdAt: input.now,
      isSample: true,
    });
    this.documents.set(input.documentId, {
      id: input.documentId,
      projectId: input.projectId,
      userId: input.userId,
      storagePath: input.storagePath,
      fileName: input.fileName,
      sizeBytes: input.sizeBytes,
      pageCount: 1,
      status: "ready",
      createdAt: input.now,
    });
    this.sheets.set(
      input.sheetId,
      newSheetRow({
        id: input.sheetId,
        documentId: input.documentId,
        projectId: input.projectId,
        userId: input.userId,
        pageNo: 1,
        widthPt: input.sheet.widthPt,
        heightPt: input.sheet.heightPt,
        scaleRatio: input.sheet.scaleRatio,
        scaleSource: "detected",
        status: "ready",
        createdAt: input.now,
        elementCount: input.sheet.elementCount,
        styleCount: input.sheet.styleCount,
        dominantShare: input.sheet.dominantShare,
        processedAt: input.now,
      }),
    );
    const row = this.sheets.get(input.sheetId);
    if (row) row.geometryPath = input.geometryPath;
    this.replaceGroups(input.sheetId, input.groups);
    return {
      ok: true,
      created: true,
      projectId: input.projectId,
      documentId: input.documentId,
      sheetId: input.sheetId,
    };
  }

  /** US-15: every project of the account, with its documents, sheets, groups and map. */
  deleteAllOf(userId: string): void {
    for (const project of [...this.projects.values()]) {
      if (project.userId !== userId) continue;
      this.projects.delete(project.id);
    }
    for (const doc of [...this.documents.values()]) {
      if (doc.userId === userId) this.documents.delete(doc.id);
    }
    for (const sheet of [...this.sheets.values()]) {
      if (sheet.userId !== userId) continue;
      this.sheets.delete(sheet.id);
      this.groups.delete(sheet.id);
    }
    for (const node of [...this.mapNodes.values()]) {
      if (node.userId === userId) this.mapNodes.delete(node.id);
    }
  }

  /** Test mode: make a project the sample one (US-11 will create it that way). */
  markSample(projectId: string): boolean {
    const row = this.projects.get(projectId);
    if (!row) return false;
    row.isSample = true;
    return true;
  }

  // Test and demo support (the SQL side gets this from the seed and from `auth.users`).

  /**
   * Make the pending uploads of one project look `ms` older (test mode: the e2e suite cannot
   * wait ten minutes to see an upload become stale). Returns how many it moved.
   */
  backdatePending(projectId: string, ms: number): number {
    let moved = 0;
    for (const doc of this.documents.values()) {
      if (doc.projectId === projectId && doc.status === "pending_upload") {
        doc.createdAt = new Date(doc.createdAt.getTime() - ms);
        moved += 1;
      }
    }
    return moved;
  }

  /** What slice S-04 does when a sheet finishes processing: used by tests of scale rules. */
  setSheetStatus(sheetId: string, status: SheetRecord["status"]): void {
    const row = this.sheets.get(sheetId);
    if (row) row.status = status;
  }

  /** Load a sheet that already exists (demo data); the project and document must exist. */
  seedProject(row: ProjectRow): void {
    this.projects.set(row.id, row);
  }

  seedDocument(row: DocumentRow): void {
    this.documents.set(row.id, row);
  }

  seedSheet(seed: SheetSeed): void {
    this.sheets.set(seed.id, newSheetRow(seed));
  }

  seedGroups(
    sheetId: string,
    groups: readonly (SheetGroupRecord & { articleId?: string | null })[],
  ): void {
    this.groups.set(
      sheetId,
      groups.map((group) => ({ ...group, articleId: group.articleId ?? null })),
    );
  }

  /** Load a chapter or article that already exists (demo data); the project must exist. */
  seedMapNode(node: Omit<MapNodeRow, "seq">): void {
    this.addNodeRow(node);
  }
}

export type { DocumentRow, ProjectRow, SheetRow };
