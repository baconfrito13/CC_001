import type {
  Balance,
  DocumentRecord,
  MapNodeRecord,
  ProjectMap,
  ProjectRecord,
  PurchaseRecord,
  SheetGroupRecord,
  SheetRecord,
  SubscriptionRecord,
} from "@/lib/data/types";

/**
 * What "Exportar os meus dados" hands over (US-15 criterion 1): one JSON document with
 * everything the account owns, in plain terms and without internal identifiers of the storage
 * (paths are replaced by a short-lived download link). Pure: the service gathers the records,
 * this only shapes them, so the shape is tested without a store.
 */

export const EXPORT_FORMAT = "rastoplan-account-export";
export const EXPORT_VERSION = 1;

/** A PDF of the account with the link the person can download it from. */
export interface ExportedDocumentInput extends DocumentRecord {
  download: { url: string; validUntil: Date } | null;
}

export interface ExportProjectInput {
  project: ProjectRecord;
  documents: ExportedDocumentInput[];
  /** The groups of each sheet, by sheet id (a sheet that was never processed has none). */
  groupsBySheet: ReadonlyMap<string, readonly SheetGroupRecord[]>;
  map: ProjectMap | null;
}

export interface ExportInput {
  now: Date;
  account: { email: string; locale: "en" | "pt"; id?: never };
  projects: ExportProjectInput[];
  balance: Balance;
  subscription: SubscriptionRecord | null;
  purchases: PurchaseRecord[];
}

const iso = (date: Date | null): string | null => (date ? date.toISOString() : null);

function sheetOf(
  sheet: SheetRecord,
  groups: readonly SheetGroupRecord[],
  articleOf: ReadonlyMap<string, string | null>,
) {
  return {
    id: sheet.id,
    pageNo: sheet.pageNo,
    widthPt: sheet.widthPt,
    heightPt: sheet.heightPt,
    scale: sheet.scaleRatio
      ? { ratio: sheet.scaleRatio, source: sheet.scaleSource }
      : null,
    status: sheet.status,
    scaleChangedAfterMeasuring: sheet.needsRecalc,
    givenBack: sheet.creditReturned,
    elementCount: sheet.elementCount,
    groups: groups.map((group, index) => ({
      id: group.id,
      number: index + 1,
      kind: group.kind,
      stroke: group.stroke,
      fill: group.fill,
      lineWidthPt: group.lineWidthPt,
      dash: group.dash,
      elementCount: group.elementCount,
      areaM2: group.areaM2,
      perimeterM: group.perimeterM,
      lengthM: group.lengthM,
      reviewState: group.reviewState,
      mapArticleId: articleOf.get(group.id) ?? null,
    })),
  };
}

function nodeOf(node: MapNodeRecord) {
  return {
    id: node.id,
    parentId: node.parentId,
    kind: node.kind,
    code: node.code,
    title: node.title,
    unit: node.unit,
    thicknessM: node.thicknessM,
  };
}

export function buildAccountExport(input: ExportInput) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: input.now.toISOString(),
    account: { email: input.account.email, language: input.account.locale },
    projects: input.projects.map(({ project, documents, groupsBySheet, map }) => {
      const articleOf = new Map<string, string | null>(
        (map?.groups ?? []).map((group) => [group.id, group.articleId]),
      );
      return {
        id: project.id,
        name: project.name,
        createdAt: project.createdAt.toISOString(),
        documents: documents.map((document) => ({
          id: document.id,
          fileName: document.fileName,
          sizeBytes: document.sizeBytes,
          pageCount: document.pageCount,
          status: document.status,
          uploadedAt: document.createdAt.toISOString(),
          download: document.download
            ? {
                url: document.download.url,
                validUntil: document.download.validUntil.toISOString(),
              }
            : null,
          sheets: document.sheets.map((sheet) =>
            sheetOf(sheet, groupsBySheet.get(sheet.id) ?? [], articleOf),
          ),
        })),
        quantityMap: { nodes: (map?.nodes ?? []).map(nodeOf) },
      };
    }),
    sheetBalance: {
      available: input.balance.available,
      frozen: input.balance.frozen,
      lots: input.balance.lots.map((lot) => ({
        origin: lot.origin,
        sheetsRemaining: lot.remaining,
        validUntil: lot.expiresAt.toISOString(),
      })),
    },
    subscription: input.subscription
      ? {
          plan: input.subscription.plan,
          status: input.subscription.status,
          launchPrice: input.subscription.founderPrice,
          currentPeriodEnd: iso(input.subscription.currentPeriodEnd),
          cancelsAtPeriodEnd: input.subscription.cancelAtPeriodEnd,
          graceUntil: iso(input.subscription.graceUntil),
        }
      : null,
    purchases: input.purchases.map((purchase) => ({
      id: purchase.id,
      kind: purchase.kind,
      passSize: purchase.passSize,
      sheets: purchase.sheets,
      amountMinor: purchase.amountMinor,
      taxMinor: purchase.taxMinor,
      currency: purchase.currency,
      status: purchase.status,
      refundedMinor: purchase.refundedMinor,
      date: purchase.createdAt.toISOString(),
    })),
  };
}

export type AccountExport = ReturnType<typeof buildAccountExport>;
