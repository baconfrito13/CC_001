import { describe, expect, it } from "vitest";
import { buildAccountExport, EXPORT_FORMAT } from "@/lib/account/export";
import type {
  DocumentRecord,
  MapGroupRecord,
  ProjectMap,
  SheetGroupRecord,
  SheetRecord,
} from "@/lib/data/types";

const NOW = new Date("2026-12-01T10:00:00Z");

const sheet: SheetRecord = {
  id: "sheet-1",
  documentId: "doc-1",
  projectId: "project-1",
  pageNo: 1,
  widthPt: 1190.55,
  heightPt: 1683.78,
  scaleRatio: 100,
  scaleSource: "detected",
  status: "ready",
  needsRecalc: false,
  elementCount: 23,
  groupCount: 2,
  confirmedCount: 1,
  creditReturned: false,
  dominantShare: 0.26,
};

const groups: SheetGroupRecord[] = [
  {
    id: "g1",
    styleKey: "a",
    kind: "area",
    stroke: "#ff0000",
    fill: null,
    lineWidthPt: 0.35,
    dash: null,
    elementCount: 3,
    areaM2: 162.5,
    perimeterM: 145,
    lengthM: null,
    reviewState: "confirmed",
  },
  {
    id: "g2",
    styleKey: "b",
    kind: "length",
    stroke: "#0000ff",
    fill: null,
    lineWidthPt: 0.5,
    dash: null,
    elementCount: 6,
    areaM2: null,
    perimeterM: null,
    lengthM: 141,
    reviewState: "pending",
  },
];

const document: DocumentRecord = {
  id: "doc-1",
  projectId: "project-1",
  fileName: "planta.pdf",
  sizeBytes: 2000,
  pageCount: 1,
  status: "ready",
  storagePath: "user/project/doc.pdf",
  createdAt: new Date("2026-11-30T09:00:00Z"),
  sheets: [sheet],
};

const mapGroup = (id: string, articleId: string | null): MapGroupRecord => ({
  id,
  sheetId: "sheet-1",
  documentId: "doc-1",
  fileName: "planta.pdf",
  pageNo: 1,
  groupNo: 1,
  kind: "area",
  stroke: null,
  fill: null,
  elementCount: 1,
  areaM2: 1,
  perimeterM: null,
  lengthM: null,
  reviewState: "confirmed",
  articleId,
  needsRecalc: false,
});

const map: ProjectMap = {
  nodes: [
    {
      id: "chapter",
      parentId: null,
      kind: "chapter",
      code: "1",
      title: "Pavimentos",
      unit: null,
      thicknessM: null,
      sortOrder: 0,
    },
    {
      id: "article",
      parentId: "chapter",
      kind: "article",
      code: "1.1",
      title: "Betuminoso",
      unit: "m2",
      thicknessM: null,
      sortOrder: 0,
    },
  ],
  groups: [mapGroup("g1", "article")],
};

const input = () => ({
  now: NOW,
  account: { email: "ana@demo.example.test", locale: "pt" as const },
  projects: [
    {
      project: {
        id: "project-1",
        name: "Rede de águas",
        createdAt: new Date("2026-11-30"),
      },
      documents: [
        {
          ...document,
          download: {
            url: "https://files.test/doc",
            validUntil: new Date("2026-12-01T10:10:00Z"),
          },
        },
      ],
      groupsBySheet: new Map([["sheet-1", groups]]),
      map,
    },
  ],
  balance: {
    available: 4,
    frozen: false,
    lots: [
      {
        lotId: "lot-1",
        origin: "trial" as const,
        remaining: 4,
        expiresAt: new Date("2026-12-10"),
      },
    ],
  },
  subscription: null,
  purchases: [],
});

describe("account export (US-15.1)", () => {
  it("US-15.1: carries projects, sheets, groups and the lines of the quantity map", () => {
    const out = buildAccountExport(input());
    expect(out.format).toBe(EXPORT_FORMAT);
    expect(out.exportedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(out.account).toEqual({ email: "ana@demo.example.test", language: "pt" });
    const project = out.projects[0];
    expect(project?.name).toBe("Rede de águas");
    const sheetOut = project?.documents[0]?.sheets[0];
    expect(sheetOut).toMatchObject({
      pageNo: 1,
      scale: { ratio: 100, source: "detected" },
      status: "ready",
    });
    expect(sheetOut?.groups.map((g) => [g.number, g.kind, g.reviewState])).toEqual([
      [1, "area", "confirmed"],
      [2, "length", "pending"],
    ]);
    expect(project?.quantityMap.nodes.map((n) => n.title)).toEqual([
      "Pavimentos",
      "Betuminoso",
    ]);
  });

  it("US-15.1: says which article each group of the map was assigned to", () => {
    const sheetOut = buildAccountExport(input()).projects[0]?.documents[0]?.sheets[0];
    expect(sheetOut?.groups.map((g) => g.mapArticleId)).toEqual(["article", null]);
  });

  it("US-15.1: the original PDF comes with a download link and its validity", () => {
    const doc = buildAccountExport(input()).projects[0]?.documents[0];
    expect(doc?.download).toEqual({
      url: "https://files.test/doc",
      validUntil: "2026-12-01T10:10:00.000Z",
    });
  });

  it("never reveals the internal storage path of a file", () => {
    const text = JSON.stringify(buildAccountExport(input()));
    expect(text).not.toContain("user/project/doc.pdf");
    expect(text).not.toContain("storagePath");
    expect(text).not.toContain("styleKey");
  });

  it("US-15.1: the sheets still available and the purchases are in it, and dates are ISO", () => {
    const withMoney = input();
    const out = buildAccountExport({
      ...withMoney,
      subscription: {
        userId: "u",
        stripeSubscriptionId: "sub_1",
        plan: "empresa",
        status: "active",
        founderPrice: true,
        currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
        cancelAtPeriodEnd: false,
        graceUntil: null,
      },
      purchases: [
        {
          id: "p1",
          kind: "pass",
          passSize: 20,
          sheets: 20,
          amountMinor: 5900,
          taxMinor: 0,
          currency: "EUR",
          status: "paid",
          refundedMinor: 0,
          createdAt: new Date("2026-11-30T12:00:00Z"),
        },
      ],
    });
    expect(out.sheetBalance).toEqual({
      available: 4,
      frozen: false,
      lots: [
        { origin: "trial", sheetsRemaining: 4, validUntil: "2026-12-10T00:00:00.000Z" },
      ],
    });
    expect(out.subscription).toMatchObject({
      plan: "empresa",
      launchPrice: true,
      currentPeriodEnd: "2027-01-01T00:00:00.000Z",
    });
    expect(out.purchases[0]).toMatchObject({
      amountMinor: 5900,
      date: "2026-11-30T12:00:00.000Z",
    });
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });

  it("an account with nothing gives an empty but valid export", () => {
    const out = buildAccountExport({
      ...input(),
      projects: [],
      balance: { available: 0, frozen: false, lots: [] },
    });
    expect(out.projects).toEqual([]);
    expect(out.subscription).toBeNull();
    expect(out.purchases).toEqual([]);
  });
});
