import { randomInt, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type Page } from "@playwright/test";
import { Content, MM, PdfBuilder } from "../../fixtures/pdf-builder";
import {
  bigSheet,
  evenSheet50k,
  PENS,
  poorStyleSheet38k,
  rasterOnly,
} from "../../fixtures/sheets";
import { accountCopy } from "../../src/content/app/account";
import { authCopy } from "../../src/content/app/auth";
import { billingCopy } from "../../src/content/app/billing";
import { projectsCopy } from "../../src/content/app/projects";
import { reviewCopy } from "../../src/content/app/review";

export const T = {
  account: accountCopy,
  auth: authCopy,
  projects: projectsCopy,
  review: reviewCopy,
  billing: billingCopy,
} as const;

// One client address per test: the sign-in limits (3 new accounts per address per day, 20 codes
// an hour) are per address, and every test runs from the same machine. The random part keeps a
// second run against a server that stayed up from sharing the counters.
const runPrefix = [randomInt(1, 255), randomInt(1, 255)];
let counter = 0;
export function clientIp(): string {
  counter += 1;
  const worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0) % 250;
  return `172.${runPrefix[0]}.${runPrefix[1]}.${(worker * 7 + counter) % 250 || 1}`;
}

/** `test` whose browser context sends its own client address with every request. */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": clientIp() });
    await use(context);
  },
});
export { expect };

export const newEmail = () => `qa-${randomUUID().slice(0, 8)}@empresa-exemplo.pt`;

/** The 6-digit code and the link of the last email to `to`, read the way a person reads their inbox. */
export async function readLogin(page: Page, to: string) {
  const response = await page.request.get(
    `/api/dev/mailbox?to=${encodeURIComponent(to)}`,
  );
  expect(response.status(), `mailbox of ${to}: ${await response.text()}`).toBe(200);
  const { text } = (await response.json()) as { text: string };
  const code = /^\s{4}(\d{6})$/m.exec(text)?.[1] ?? "";
  const link = /https?:\/\/\S+\/auth\/confirm\?\S+/.exec(text)?.[0] ?? "";
  expect(code).toMatch(/^\d{6}$/);
  expect(link).toContain("/auth/confirm?token_hash=");
  return { code, link };
}

/** Sign in without the UI (the sign-in story has its own tests): the cookie lands in the context. */
export async function signInViaApi(
  page: Page,
  email: string,
  locale: "pt" | "en" = "pt",
) {
  const origin = new URL(
    page.url() === "about:blank" ? "http://localhost:3100" : page.url(),
  ).origin;
  const headers = { "content-type": "application/json", origin };
  const sent = await page.request.post("/api/auth/otp", {
    headers,
    data: { email, locale },
  });
  expect(sent.status()).toBe(202);
  const { code } = await readLogin(page, email);
  const verified = await page.request.post("/api/auth/verify", {
    headers,
    data: { email, code, locale },
  });
  expect(verified.status()).toBe(200);
}

export async function createProject(
  page: Page,
  name: string,
  locale: "pt" | "en" = "pt",
) {
  const response = await page.request.post("/api/projects", {
    headers: {
      "content-type": "application/json",
      origin: new URL(page.url() === "about:blank" ? "http://localhost:3100" : page.url())
        .origin,
    },
    data: { name },
  });
  expect(response.status()).toBe(201);
  const { id } = (await response.json()) as { id: string };
  return { id, url: `/${locale}/app/projetos/${id}` };
}

/** What the server holds that a browser cannot see (test mode only). */
export async function devState(page: Page) {
  const response = await page.request.get("/api/dev/state");
  expect(response.status()).toBe(200);
  return (await response.json()) as {
    objects: { uploads: number; geometry: number };
    events: { name: string; props: Record<string, string | number | boolean> }[];
  };
}

export async function objectExists(page: Page, path: string): Promise<boolean> {
  const response = await page.request.get(
    `/api/dev/state?object=${encodeURIComponent(path)}`,
  );
  return ((await response.json()) as { exists: boolean }).exists;
}

// ---- PDFs: synthetic, built here (never real tender drawings) -------------------------------

const A3 = { width: 420 * MM, height: 297 * MM };

/** A PDF with one page per entry; the text (or null) is what the page's title block says. */
export function pdf(pages: (string | null)[], paddingBytes = 0): Buffer {
  const builder = new PdfBuilder();
  const font = builder.addFont();
  if (paddingBytes > 0) builder.addPadding(paddingBytes);
  for (const text of pages) {
    const content = new Content()
      .strokeGray(0)
      .lineWidth(0.5)
      .rect(40, 40, 600, 400)
      .stroke();
    content.rect(70, 70, 200, 150).stroke();
    if (text !== null) content.text(60, 20, 14, text);
    builder.addPage(A3, content, { fonts: { F1: font } });
  }
  return Buffer.from(builder.build());
}

/**
 * A drawing the engine can measure: `pages` sheets at 1:100, each with a 12.4 x 8.25 m room (red),
 * a 40 m wall line (blue) and a round column (green), and the scale in the title block. Three
 * pens, so no style dominates (US-04.6), and 3 elements and 3 groups per sheet.
 */
export function plan(pages = 1): Buffer {
  const builder = new PdfBuilder();
  const font = builder.addFont();
  const metres = (m: number) => ((m * 1000) / 100) * MM;
  for (let i = 0; i < pages; i += 1) {
    const content = new Content();
    content.strokeRgb(1, 0, 0).lineWidth(0.35);
    content.rect(30 * MM, 40 * MM, metres(12.4), metres(8.25)).stroke();
    content.strokeRgb(0, 0, 1).lineWidth(0.5);
    content
      .polyline([
        [30 * MM, 200 * MM],
        [30 * MM + metres(20), 200 * MM],
        [30 * MM + metres(20), 200 * MM + metres(5)],
        [30 * MM + metres(5), 200 * MM + metres(5)],
      ])
      .stroke();
    content.strokeRgb(0, 0.5, 0).lineWidth(0.35);
    content.circle(300 * MM, 150 * MM, metres(1.5)).stroke();
    content.text(30 * MM, 20 * MM, 12, `PLANTA ${i + 1}   ESC. 1/100`);
    builder.addPage(A3, content, { fonts: { F1: font } });
  }
  return Buffer.from(builder.build());
}

/** One vector sheet whose elements all share one pen except one in twenty (95 %: US-04.6). */
export const dominantStylePlan = (): Buffer => Buffer.from(poorStyleSheet38k());

/** A scan: one image and no vectors (US-04.2). */
export const scannedPlan = (): Buffer => Buffer.from(rasterOnly());

export const MB = 1024 * 1024;

export const fileOf = (name: string, buffer: Buffer) => ({
  name,
  mimeType: name.endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
  buffer,
});

// ---- Uploading through the page --------------------------------------------------------------

export interface UploadResult {
  documentId: string;
  uploadUrl: string;
  /** `uploads/<user>/<project>/<document>.pdf`: the key the dev inspector understands. */
  objectKey: string;
}

/** Choose a file in the upload control and capture what the page registered. */
export async function chooseFile(
  page: Page,
  file: string | { name: string; mimeType: string; buffer: Buffer },
  locale: "pt" | "en" = "pt",
) {
  const registered = page.waitForResponse(
    (r) =>
      /\/api\/projects\/[^/]+\/documents$/.test(r.url()) &&
      r.request().method() === "POST",
  );
  await page.getByLabel(T.projects[locale].project.chooseFile).setInputFiles(file);
  const response = await registered;
  const body = (await response.json().catch(() => ({}))) as Partial<UploadResult>;
  const objectKey = body.uploadUrl
    ? new URL(body.uploadUrl, "http://x").pathname.replace("/api/dev/storage/", "")
    : "";
  return { status: response.status(), ...body, objectKey } as {
    status: number;
  } & Partial<UploadResult>;
}

/** Every request the page makes: the URL, the method and the size of the body it announces. */
export function recordRequests(page: Page) {
  const done: Promise<{ url: string; method: string; bytes: number }>[] = [];
  page.on("requestfinished", (request) => {
    done.push(
      request.allHeaders().then((headers) => ({
        url: request.url(),
        method: request.method(),
        bytes: Number(headers["content-length"] ?? 0),
      })),
    );
  });
  return { all: () => Promise.all(done) };
}

// ---- Processing (slice S-04) ---------------------------------------------------------------

/** The state of every sheet of a project, as the page polls it. */
export async function sheetStates(page: Page, projectId: string) {
  const response = await page.request.get(`/api/projects/${projectId}/sheets`);
  expect(response.status()).toBe(200);
  const { sheets } = (await response.json()) as {
    sheets: { id: string; pageNo: number; status: string }[];
  };
  return sheets;
}

/** Hold the sheet after it is claimed, make it fail, or let it go on (test mode only). */
export async function controlSheet(
  page: Page,
  sheetId: string,
  action: "hold" | "fail" | "release",
) {
  const response = await page.request.post("/api/dev/processing", {
    data: { sheetId, action },
  });
  expect(response.status()).toBe(200);
}

/** Sheets the account can still use, by email (test mode only). */
export async function balanceOf(page: Page, email: string): Promise<number> {
  const response = await page.request.get(
    `/api/dev/state?balance=${encodeURIComponent(email)}`,
  );
  expect(response.status(), `balance of ${email}`).toBe(200);
  return ((await response.json()) as { available: number }).available;
}

/** Serious or critical accessibility violations (WCAG 2.2 AA and best practice) on the page now. */
export async function seriousViolations(page: Page) {
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
}

// ---- Reviewing a sheet (slice S-05) --------------------------------------------------------

/** 600 elements in the 6 pens of the fixtures: 12 groups (6 areas and 6 lines), the sheet of US-05.1. */
export const twelveGroupPlan = (): Buffer =>
  Buffer.from(bigSheet({ elements: 600, seed: 3, penOf: (i) => i % PENS.length }));

/** 50 000 elements in 12 groups: the sheet of US-05.6. */
export const plan50k = (): Buffer => Buffer.from(evenSheet50k());

const sameOrigin = (page: Page) =>
  new URL(page.url() === "about:blank" ? "http://localhost:3100" : page.url()).origin;

/**
 * A new account with a project holding `bytes`, every sheet given 1:100 and processed through
 * the API (the UI of those steps has its own tests), waiting until each is ready. Returns the
 * sheets in page order and the way to their review pages.
 */
export async function processedSheets(
  page: Page,
  bytes: Buffer,
  options: {
    pages?: number;
    locale?: "pt" | "en";
    email?: string;
    projectName?: string;
    /** The name of the uploaded file (default `planta.pdf`). */
    fileName?: string;
    /** false: upload only, leave the sheets as they are (default: scale them and process them). */
    process?: boolean;
    /** true: the account is already signed in (the test did it to buy something first). */
    signedIn?: boolean;
  } = {},
) {
  const pages = options.pages ?? 1;
  const locale = options.locale ?? "pt";
  const email = options.email ?? newEmail();
  if (!options.signedIn) await signInViaApi(page, email, locale);
  const project = await createProject(page, options.projectName ?? "Moradia T3", locale);
  await page.goto(project.url);
  await chooseFile(page, fileOf(options.fileName ?? "planta.pdf", bytes), locale);
  await expect(page.getByTestId("sheet-card")).toHaveCount(pages, { timeout: 30_000 });
  const headers = { "content-type": "application/json", origin: sameOrigin(page) };
  const listed = await sheetStates(page, project.id);
  const toProcess = options.process ?? true;
  for (const sheet of toProcess ? listed : []) {
    const scale = await page.request.put(`/api/sheets/${sheet.id}/scale`, {
      headers,
      data: { ratio: 100 },
    });
    expect(scale.status()).toBe(200);
    const queued = await page.request.post(`/api/sheets/${sheet.id}/process`, {
      headers,
    });
    expect([200, 202]).toContain(queued.status());
  }
  if (toProcess) {
    await expect
      .poll(
        async () => (await sheetStates(page, project.id)).map((sheet) => sheet.status),
        {
          timeout: 60_000,
          intervals: [500],
        },
      )
      .toEqual(listed.map(() => "ready"));
  }
  const sheets = (await sheetStates(page, project.id)).sort(
    (a, b) => a.pageNo - b.pageNo,
  );
  return {
    email,
    project,
    sheets,
    reviewUrl: (index = 0, where: "pt" | "en" = locale) =>
      `/${where}/app/folhas/${sheets[index]?.id ?? ""}`,
    sheetId: (index = 0) => sheets[index]?.id ?? "",
  };
}

/** Every WCAG 2.2 AA violation of any impact (the review page's bar is zero, not "no serious"). */
export async function wcagViolations(page: Page) {
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
  const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
  return violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(" ")),
  }));
}

/** Whether the account was activated (`profiles.activated_at`), and when (test mode only). */
export async function activationOf(page: Page, email: string) {
  const response = await page.request.get(
    `/api/dev/state?activated=${encodeURIComponent(email)}`,
  );
  expect(response.status(), `activation of ${email}`).toBe(200);
  return (await response.json()) as { activated: boolean; at: string | null };
}

/** Make a project the sample one, as the old tests of US-05.4 do (test mode only). */
export async function markSample(page: Page, projectId: string) {
  const response = await page.request.post("/api/dev/sample", { data: { projectId } });
  expect(response.status()).toBe(200);
}

// ---- The quantity map (slice S-06) ----------------------------------------------------------

/**
 * A drawing with exactly the quantities of US-06 criterion 1, at 1:100: a 10 x 10 m square in red
 * (100.00 m², perimeter 40.00 m), a 10 x 6 m rectangle in green (60.00 m², perimeter 32.00 m) and
 * a 25 m line in blue. Three pens, three groups.
 */
export function mapPlan(): Buffer {
  const builder = new PdfBuilder();
  const font = builder.addFont();
  const metres = (m: number) => ((m * 1000) / 100) * MM;
  const content = new Content();
  content.strokeRgb(1, 0, 0).lineWidth(0.35);
  content.rect(30 * MM, 40 * MM, metres(10), metres(10)).stroke();
  content.strokeRgb(0, 0.6, 0).lineWidth(0.35);
  content.rect(200 * MM, 40 * MM, metres(10), metres(6)).stroke();
  content.strokeRgb(0, 0, 1).lineWidth(0.5);
  content
    .polyline([
      [30 * MM, 200 * MM],
      [30 * MM + metres(25), 200 * MM],
    ])
    .stroke();
  content.text(30 * MM, 20 * MM, 12, "PLANTA 1   ESC. 1/100");
  builder.addPage(A3, content, { fonts: { F1: font } });
  return Buffer.from(builder.build());
}

/** What the review page of a sheet says about its groups: the id and the quantity of each. */
export async function groupsOf(page: Page, reviewUrl: string) {
  await page.goto(reviewUrl);
  await expect(page.getByTestId("group-row").first()).toBeVisible();
  return page.getByTestId("group-row").evaluateAll((rows) =>
    rows.map((row) => ({
      id: row.getAttribute("data-group-id") ?? "",
      quantity: row.querySelector("[data-testid=group-quantity]")?.textContent ?? "",
    })),
  );
}

/**
 * A new account with a processed `mapPlan()` whose three groups are confirmed (through the API
 * the review page uses: that page has its own tests). Returns where the map is.
 */
export async function mappedProject(
  page: Page,
  options: {
    locale?: "pt" | "en";
    confirm?: boolean;
    projectName?: string;
    fileName?: string;
  } = {},
) {
  const locale = options.locale ?? "pt";
  const made = await processedSheets(page, mapPlan(), {
    locale,
    ...(options.projectName ? { projectName: options.projectName } : {}),
    ...(options.fileName ? { fileName: options.fileName } : {}),
  });
  const groups = await groupsOf(page, made.reviewUrl(0));
  const headers = { "content-type": "application/json", origin: sameOrigin(page) };
  if (options.confirm ?? true) {
    for (const group of groups) {
      const response = await page.request.put(
        `/api/sheets/${made.sheetId(0)}/groups/${group.id}/review`,
        { headers, data: { state: "confirmed" } },
      );
      expect(response.status()).toBe(200);
    }
  }
  return {
    ...made,
    groups,
    mapUrl: `/${locale}/app/mapa/${made.project.id}`,
    /** The group whose quantity reads `text` on the review page ("100,00 m²"). */
    groupWith: (text: string) => groups.find((g) => g.quantity.includes(text)),
  };
}
