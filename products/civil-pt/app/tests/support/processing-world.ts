import { createLogger } from "@/lib/core/logger";
import { createTracker } from "@/lib/events";
import { createExecutor, type ExecutorDeps } from "@/lib/processing/executor";
import { createProcessingService } from "@/lib/processing/service";
import { type DocumentsWorld, documentsWorld, T0 } from "./documents-world";

export interface WorldOptions {
  analyze?: ExecutorDeps["analyze"];
  beforeRun?: ExecutorDeps["beforeRun"];
  limits?: Partial<ExecutorDeps["limits"]>;
  requestsPerHour?: number;
  statusReadsPerHour?: number;
  trialSheets?: number;
}

/**
 * Everything the processing slice touches, with the memory adapters and a clock the test moves:
 * the documents world (store, storage, events, upload and finalize) plus the processing service
 * and executor on top of the same store, storage and event sink.
 */
export function processingWorld(options: WorldOptions = {}) {
  const base = documentsWorld({}, T0);
  const { store, storage, events } = base;
  const tracker = createTracker([events], { now: () => base.now });
  const log = createLogger(() => {});
  const logged: string[] = [];
  const spyLog = createLogger((_level, line) => logged.push(line));

  const service = createProcessingService({
    store,
    events: tracker,
    log: spyLog,
    now: () => base.now,
    limits: {
      requestsPerHour: options.requestsPerHour ?? 60,
      statusReadsPerHour: options.statusReadsPerHour ?? 4_000,
      trialSheets: options.trialSheets ?? 5,
      stuckAfterMs: 5 * 60_000,
    },
  });
  const executor = createExecutor({
    store,
    storage,
    events: tracker,
    log: spyLog,
    now: () => base.now,
    limits: { maxElements: 500_000, lowDiversityShare: 0.9, ...options.limits },
    ...(options.analyze ? { analyze: options.analyze } : {}),
    ...(options.beforeRun ? { beforeRun: options.beforeRun } : {}),
  });

  /** A new account with the free trial, like a signed-up user. */
  const trialUser = async (sheets = 5) => {
    const userId = base.newUser();
    await store.ledger.grantTrial({
      userId,
      email: `${userId}@empresa-exemplo.pt`,
      sheets,
      days: 14,
      now: base.now,
    });
    return userId;
  };

  const balanceOf = async (userId: string) =>
    (await store.ledger.balance({ userId, now: base.now })).available;

  /**
   * Upload `bytes` into a new project and return its sheets. A sheet without a detected scale
   * gets 1:100 unless `scale` says otherwise (`null` leaves it without one).
   */
  const sheetsFrom = async (
    userId: string,
    bytes: Uint8Array,
    options: { scale?: number | null; fileName?: string } = {},
  ) => {
    const created = await base.service.createProject({ userId, name: "Obra" });
    if (!created.ok) throw new Error("project not created");
    const uploaded = await base.upload(userId, created.project.id, {
      fileName: options.fileName ?? "planta.pdf",
      bytes,
    });
    if (!uploaded.registered.ok) throw new Error("upload not registered");
    const finalized = await base.service.finalizeUpload({
      userId,
      documentId: uploaded.registered.documentId,
    });
    if (!finalized.ok) throw new Error(`finalize failed: ${finalized.reason}`);
    const scale = options.scale === undefined ? 100 : options.scale;
    if (scale !== null) {
      for (const sheet of finalized.document.sheets) {
        await base.service.setScale({ userId, sheetId: sheet.id, ratio: scale });
      }
    }
    const sheets = (
      await store.workspace.getDocument({
        userId,
        documentId: uploaded.registered.documentId,
      })
    )?.sheets;
    return {
      projectId: created.project.id,
      documentId: uploaded.registered.documentId,
      sheets: sheets ?? [],
    };
  };

  const statusOf = async (userId: string, sheetId: string) =>
    (await store.workspace.getSheet({ userId, sheetId }))?.status;

  return {
    store,
    storage,
    events,
    /** The documents service: projects, uploads, scale. */
    service: base.service,
    newUser: base.newUser,
    upload: base.upload,
    advance: base.advance,
    get now() {
      return base.now;
    },
    tracker,
    log,
    logged,
    processing: service,
    executor,
    trialUser,
    balanceOf,
    sheetsFrom,
    statusOf,
  };
}

export type ProcessingWorld = ReturnType<typeof processingWorld>;
export type { DocumentsWorld };
