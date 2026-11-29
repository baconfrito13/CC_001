import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import {
  chooseFile,
  clientIp,
  createProject,
  devState,
  fileOf,
  MB,
  newEmail,
  objectExists,
  pdf,
  recordRequests,
  signInViaApi,
  T,
  test,
} from "./app-helpers";

const copy = T.projects.pt;

/** A big file on disk: Playwright's in-memory file payloads stop at 50 MB. */
async function bigFile(
  name: string,
  bytes: number,
  testInfo: { outputPath: (name: string) => string },
) {
  const file = testInfo.outputPath(name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.alloc(bytes, 0x20));
  return file;
}

async function signedInProject(page: Page, name = "Rede de águas — Lote 3") {
  await signInViaApi(page, newEmail());
  const project = await createProject(page, name);
  await page.goto(project.url);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return project;
}

test.describe("US-02: projects and direct upload", () => {
  test("US-02.1: a project is created from the list, and a 18 MB plan goes straight to storage and shows its 4 sheets with thumbnails within 15 s", async ({
    page,
    request,
  }) => {
    await signInViaApi(page, newEmail());
    await page.goto("/pt/app/projetos");
    await expect(page.getByText(copy.list.empty)).toBeVisible();

    await page.getByLabel(copy.list.nameLabel).fill("Rede de águas — Lote 3");
    await page.getByRole("button", { name: copy.list.create }).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Rede de águas — Lote 3" }),
    ).toBeVisible();

    const requests = recordRequests(page);
    const plan = pdf(
      [
        "PLANTA PISO 0  ESC. 1/100",
        "PLANTA PISO 1  ESC. 1/100",
        null,
        "CORTES  ESC. 1/50",
      ],
      18 * MB,
    );
    expect(plan.byteLength).toBeGreaterThan(18 * MB);

    const started = Date.now();
    const registered = await chooseFile(page, fileOf("planta-4-folhas.pdf", plan));
    expect(registered.status).toBe(201);
    await expect(page.getByTestId("sheet-card")).toHaveCount(4, { timeout: 15_000 });
    await expect(page.getByTestId("sheet-thumbnail")).toHaveCount(4, { timeout: 15_000 });
    expect(Date.now() - started).toBeLessThan(15_000);
    await expect(page.getByTestId("upload-notice")).toHaveCount(0);

    // Nothing the application receives carries the file: only the storage URL does.
    const sent = await requests.all();
    const toStorage = sent.filter(
      (r) =>
        new URL(r.url).pathname.startsWith("/api/dev/storage/") && r.method === "PUT",
    );
    expect(toStorage).toHaveLength(1);
    expect(toStorage[0]?.bytes).toBeGreaterThan(18 * MB);
    expect(
      new URL(toStorage[0]?.url ?? "").pathname + new URL(toStorage[0]?.url ?? "").search,
    ).toBe(registered.uploadUrl);
    for (const r of sent.filter(
      (r) => r !== toStorage[0] && new URL(r.url).pathname.startsWith("/api/"),
    )) {
      expect(r.bytes, `${r.method} ${r.url}`).toBeLessThanOrEqual(100 * 1024);
    }

    // Private storage: an anonymous request for the file gets 403 or 404, with or without the path.
    const direct = new URL(registered.uploadUrl ?? "", "http://localhost:3100");
    for (const url of [direct.pathname, `${direct.pathname}?exp=1&sig=00`]) {
      const anonymous = await request.get(url);
      expect([403, 404], url).toContain(anonymous.status());
    }
    // the signed URL expires within 10 minutes
    const exp = Number(direct.searchParams.get("exp"));
    expect(exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(600);
    expect(exp - Math.floor(Date.now() / 1000)).toBeGreaterThan(0);

    // the signed upload URL works once and only for uploading
    expect(
      (await request.put(direct.pathname + direct.search, { data: "again" })).status(),
    ).toBe(409);
    const asDownload = new URLSearchParams(direct.search);
    asDownload.set("op", "download");
    expect((await request.get(`${direct.pathname}?${asDownload}`)).status()).toBe(403);

    // the file name is shown, and is not part of any address
    await expect(
      page.getByRole("heading", { level: 3, name: "planta-4-folhas.pdf" }),
    ).toBeVisible();
    expect(registered.objectKey).not.toContain("planta");

    // and the list counts the sheets
    await page.goto("/pt/app/projetos");
    await expect(page.getByText("4 folhas em 1 PDF")).toBeVisible();
  });

  test("US-02.2: a PDF of 38 pages and 48 MB uploads without a 413 and shows 38 sheets", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await signedInProject(page);
    const requests = recordRequests(page);
    // The status of every answer of the app: a 413 is what the test is about. (It used to look for
    // "413" in the URLs, which carry random ids: about one run in thirty a uuid contained it.)
    const statuses: number[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/")) statuses.push(response.status());
    });
    const file = testInfo.outputPath("projeto-38-folhas.pdf");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, pdf(Array(38).fill("ESC. 1/200"), 48 * MB));

    const registered = await chooseFile(page, file);
    expect(registered.status).toBe(201);
    await expect(page.getByTestId("sheet-card")).toHaveCount(38, { timeout: 90_000 });
    await expect(page.getByTestId("upload-notice")).toHaveCount(0);
    const sent = await requests.all();
    expect(statuses.length).toBeGreaterThan(0);
    expect(statuses).not.toContain(413);
    const put = sent.find(
      (r) => r.method === "PUT" && r.url.includes("/api/dev/storage/"),
    );
    expect(put?.bytes).toBeGreaterThan(47 * MB);
  });

  test("US-02.3: a .dwg is refused with the exact message, nothing is stored and the rejection is recorded", async ({
    page,
  }) => {
    await signedInProject(page);
    const before = (await devState(page)).events.filter(
      (e) => e.name === "upload_rejected" && e.props.extension === "dwg",
    ).length;
    const result = await chooseFile(
      page,
      fileOf("desenho.dwg", Buffer.from("AC1027 not a pdf")),
    );
    expect(result.status).toBe(422);
    expect(result.uploadUrl).toBeUndefined(); // no signed URL was given, so nothing could be stored
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Só são aceites ficheiros PDF até 50 MB e 40 páginas\./,
    );
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    const events = (await devState(page)).events.filter(
      (e) => e.name === "upload_rejected" && e.props.extension === "dwg",
    );
    expect(events.length).toBe(before + 1);
    expect(events.at(-1)?.props).toEqual({ reason: "type", extension: "dwg" });
  });

  test("US-02.3: a PDF of 60 MB is refused with the same message and reason 'size'", async ({
    page,
  }, testInfo) => {
    await signedInProject(page);
    const before = (await devState(page)).events.filter(
      (e) => e.props.reason === "size",
    ).length;
    const result = await chooseFile(page, await bigFile("grande.pdf", 60 * MB, testInfo));
    expect(result.status).toBe(422);
    expect(result.uploadUrl).toBeUndefined();
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Só são aceites ficheiros PDF até 50 MB e 40 páginas\./,
    );
    const events = (await devState(page)).events.filter((e) => e.props.reason === "size");
    expect(events.length).toBe(before + 1);
    expect(events.at(-1)?.props).toEqual({ reason: "size", extension: "pdf" });
  });

  test("US-02.3: a PDF of 45 pages is refused after the upload, the object is removed and the reason is 'pages'", async ({
    page,
  }) => {
    await signedInProject(page);
    const before = (await devState(page)).events.filter(
      (e) => e.props.reason === "pages",
    ).length;
    const result = await chooseFile(
      page,
      fileOf("45-folhas.pdf", pdf(Array(45).fill(null))),
    );
    expect(result.status).toBe(201);
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Só são aceites ficheiros PDF até 50 MB e 40 páginas\./,
    );
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    expect(await objectExists(page, result.objectKey ?? "")).toBe(false);
    const events = (await devState(page)).events.filter(
      (e) => e.props.reason === "pages",
    );
    expect(events.length).toBe(before + 1);
    expect(events.at(-1)?.props).toEqual({ reason: "pages", extension: "pdf" });
    // and nothing is left in the project after a reload
    await page.reload();
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    await expect(page.getByText(copy.project.noSheets)).toBeVisible();
  });

  test("US-02.3: a text file called .pdf is refused after the upload with reason 'type' and removed", async ({
    page,
  }) => {
    await signedInProject(page);
    const result = await chooseFile(
      page,
      fileOf("falso.pdf", Buffer.from("MZ this is not a pdf at all")),
    );
    expect(result.status).toBe(201);
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Só são aceites ficheiros PDF/,
    );
    expect(await objectExists(page, result.objectKey ?? "")).toBe(false);
  });

  test("US-02.4: when the connection drops during the upload there are no partial sheets, the object is removed and the person is told", async ({
    page,
  }) => {
    const project = await signedInProject(page);
    await page.route("**/api/dev/storage/**", (route) => route.abort("connectionreset"));
    const result = await chooseFile(
      page,
      fileOf("planta.pdf", pdf([null, null], 3 * MB)),
    );
    expect(result.status).toBe(201);
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /O carregamento foi interrompido\. Tente de novo\./,
    );
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);

    // back on the page: still no partial sheets, and the incomplete object is gone
    await page.unroute("**/api/dev/storage/**");
    await page.goto(project.url);
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    await expect(page.getByText(copy.project.noSheets)).toBeVisible();
    expect(await objectExists(page, result.objectKey ?? "")).toBe(false);
    expect(
      (await devState(page)).events.some((e) => e.props.reason === "interrupted"),
    ).toBe(true);

    // and trying again works
    await chooseFile(page, fileOf("planta.pdf", pdf([null, null])));
    await expect(page.getByTestId("sheet-card")).toHaveCount(2, { timeout: 15_000 });
  });

  test("US-02.4: coming back to the page after 10 minutes, an upload nobody finished is removed and the person is told once", async ({
    page,
  }) => {
    const project = await signedInProject(page);
    // an upload that was registered and never completed (the tab was closed at 50 %)
    const registered = await page.request.post(`/api/projects/${project.id}/documents`, {
      data: { fileName: "meio.pdf", sizeBytes: 5 * MB },
    });
    expect(registered.status()).toBe(201);
    const { uploadUrl } = (await registered.json()) as { uploadUrl: string };
    const key = new URL(uploadUrl, "http://x").pathname.replace("/api/dev/storage/", "");

    // inside the 10 minutes it may still be a live upload: the page leaves it alone
    await page.goto(project.url);
    await expect(page.getByTestId("upload-notice")).toHaveCount(0);

    // 11 minutes later
    const aged = await page.request.post("/api/dev/state", {
      data: { projectId: project.id, backdateUploadsSeconds: 11 * 60 },
    });
    expect(((await aged.json()) as { backdated: number }).backdated).toBe(1);
    await page.goto(project.url);
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /O carregamento foi interrompido\. Tente de novo\./,
    );
    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    expect(await objectExists(page, key)).toBe(false);

    // the notice is shown once: the dead upload is gone
    await page.reload();
    await expect(page.getByTestId("upload-notice")).toHaveCount(0);
  });

  test("US-02.5: deleting a project asks for confirmation and removes the rows and the files; the address gives 404", async ({
    page,
  }) => {
    const project = await signedInProject(page, "Para apagar");
    const result = await chooseFile(
      page,
      fileOf("planta.pdf", pdf([null, null, null, null])),
    );
    await expect(page.getByTestId("sheet-card")).toHaveCount(4, { timeout: 15_000 });
    expect(await objectExists(page, result.objectKey ?? "")).toBe(true);

    await page.getByRole("button", { name: copy.remove.button }).click();
    const dialog = page.getByRole("dialog", { name: /Apagar «Para apagar»\?/ });
    await expect(dialog).toBeVisible();
    // Cancel leaves everything as it was
    await dialog.getByRole("button", { name: copy.remove.cancel }).click();
    await expect(dialog).toBeHidden();
    expect((await page.request.get(project.url)).status()).toBe(200);

    await page.getByRole("button", { name: copy.remove.button }).click();
    await dialog.getByRole("button", { name: copy.remove.confirm }).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/, { timeout: 10_000 });
    await expect(page.getByText(copy.list.empty)).toBeVisible();

    expect((await page.request.get(project.url)).status()).toBe(404);
    expect(await objectExists(page, result.objectKey ?? "")).toBe(false);
    expect((await devState(page)).events.some((e) => e.name === "project_deleted")).toBe(
      true,
    );
  });

  test("US-02.6: user B gets 404 and nothing for user A's project, documents, sheets and files", async ({
    page,
    browser,
    baseURL,
    request,
  }) => {
    const project = await signedInProject(page, "Projeto da Ana");
    const finalized = page.waitForResponse((r) => r.url().endsWith("/finalize"));
    const uploaded = await chooseFile(
      page,
      fileOf("planta.pdf", pdf(["ESC. 1/100", null])),
    );
    const sheetId = (
      (await (await finalized).json()) as { document: { sheets: { id: string }[] } }
    ).document.sheets[0]?.id;
    expect(sheetId).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByTestId("sheet-card")).toHaveCount(2, { timeout: 15_000 });
    const documentId = uploaded.documentId ?? "";
    const projectId = project.id;

    // user B, in a context of its own
    const other = await browser.newContext({
      baseURL: baseURL ?? "http://localhost:3100",
      extraHTTPHeaders: { "x-forwarded-for": clientIp() },
    });
    const b = await other.newPage();
    await signInViaApi(b, newEmail());
    expect((await b.request.get(`/pt/app/projetos/${projectId}`)).status()).toBe(404);
    await b.goto(`/pt/app/projetos/${projectId}`);
    await expect(b.getByText("Projeto da Ana")).toHaveCount(0);
    expect((await b.request.get(`/api/documents/${documentId}/url`)).status()).toBe(404);
    expect((await b.request.post(`/api/documents/${documentId}/finalize`)).status()).toBe(
      404,
    );
    expect(
      (
        await b.request.post(`/api/projects/${projectId}/documents`, {
          data: { fileName: "x.pdf", sizeBytes: 100 },
        })
      ).status(),
    ).toBe(404);
    expect((await b.request.delete(`/api/projects/${projectId}`)).status()).toBe(404);
    expect(
      (
        await b.request.put(`/api/sheets/${sheetId}/scale`, { data: { ratio: 500 } })
      ).status(),
    ).toBe(404);
    // B's own list shows nothing of A's
    await b.goto("/pt/app/projetos");
    await expect(b.getByText("Projeto da Ana")).toHaveCount(0);
    await expect(b.getByText(copy.list.empty)).toBeVisible();
    await other.close();

    // an anonymous visitor gets 401 from the API and a redirect from the pages
    expect((await request.get(`/api/documents/${documentId}/url`)).status()).toBe(401);
    expect((await request.delete(`/api/projects/${projectId}`)).status()).toBe(401);
    expect(
      (
        await request.put(`/api/sheets/${sheetId}/scale`, { data: { ratio: 100 } })
      ).status(),
    ).toBe(401);

    // A's project is untouched, scale included
    await page.reload();
    await expect(page.getByTestId("sheet-card")).toHaveCount(2);
    await expect(page.getByTestId("scale-summary").first()).toContainText("1:100");
    expect(await objectExists(page, uploaded.objectKey ?? "")).toBe(true);
  });

  test("the project list and the upload work from the keyboard", async ({ page }) => {
    await signInViaApi(page, newEmail());
    await page.goto("/pt/app/projetos");
    await page.getByLabel(copy.list.nameLabel).focus();
    await page.keyboard.type("Moradia T3");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);

    // the delete dialog: opens from the keyboard, Escape closes it and focus returns to the button
    const trigger = page.getByRole("button", { name: copy.remove.button });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // an empty name is refused with a message
    await page.goto("/pt/app/projetos");
    await page.getByRole("button", { name: copy.list.create }).click();
    await expect(page.getByText(copy.list.nameRequired)).toBeVisible();
  });

  test("the English interface shows the English copy for the project page and its messages", async ({
    page,
  }) => {
    const email = newEmail();
    await signInViaApi(page, email, "en");
    const project = await createProject(page, "Water network", "en");
    await page.goto(project.url);
    const en = T.projects.en;
    await expect(
      page.getByRole("heading", { level: 2, name: en.project.uploadTitle }),
    ).toBeVisible();
    await chooseFile(page, fileOf("drawing.dwg", Buffer.from("x")), "en");
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Only PDF files up to 50 MB and 40 pages are accepted\./,
    );
  });
});

test.describe("US-02: accessibility (axe)", () => {
  const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  const serious = async (page: Page) =>
    (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`${scheme} mode`, () => {
      test.use({ colorScheme: scheme });

      test("the list, a project with sheets, an upload error and the delete dialog have no serious or critical violations", async ({
        page,
      }) => {
        await signInViaApi(page, newEmail());
        await page.goto("/pt/app/projetos");
        await page.getByRole("button", { name: /Reject|Rejeitar/ }).click();
        expect(await serious(page), "empty list").toEqual([]);

        const project = await createProject(page, "Rede de águas — Lote 3");
        await page.goto("/pt/app/projetos");
        expect(await serious(page), "list").toEqual([]);

        await page.goto(project.url);
        expect(await serious(page), "empty project").toEqual([]);
        await chooseFile(page, fileOf("planta.pdf", pdf(["ESC. 1/100", null, null])));
        await expect(page.getByTestId("sheet-thumbnail")).toHaveCount(3, {
          timeout: 15_000,
        });
        expect(await serious(page), "project with sheets").toEqual([]);

        await chooseFile(page, fileOf("desenho.dwg", Buffer.from("x")));
        await expect(page.getByTestId("upload-notice")).toBeVisible();
        expect(await serious(page), "upload error").toEqual([]);

        await page.getByRole("button", { name: copy.remove.button }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        expect(await serious(page), "delete dialog").toEqual([]);
      });
    });
  }
});
