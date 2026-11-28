import { randomInt, randomUUID } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import { Content, MM, PdfBuilder } from "../../fixtures/pdf-builder";
import { authCopy } from "../../src/content/app/auth";
import { projectsCopy } from "../../src/content/app/projects";

export const T = { auth: authCopy, projects: projectsCopy } as const;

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
