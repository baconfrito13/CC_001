import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { mapCopy } from "../../src/content/app/map";
import { reviewCopy } from "../../src/content/app/review";
import { readXlsx } from "../support/xlsx";
import {
  clientIp,
  devState,
  expect,
  mappedProject,
  newEmail,
  signInViaApi,
  test,
  wcagViolations,
} from "./app-helpers";

const pt = mapCopy.pt;
const en = mapCopy.en;

const exportButton = (page: Page) => page.getByTestId("export-button");
const exportStatus = (page: Page) => page.getByTestId("export-status");
const articles = (page: Page) => page.getByTestId("article");
const chapters = (page: Page) => page.getByTestId("chapter");
const measurement = (page: Page, text: string) =>
  page.getByTestId("measurement-row").filter({
    has: page.getByTestId("measurement-quantity").filter({ hasText: text }),
  });

const sameOrigin = (page: Page) => new URL(page.url()).origin;

/** What a page of the account does through the API, with the origin a browser sends. */
async function api(
  page: Page,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  data?: unknown,
) {
  return page.request.fetch(path, {
    method,
    headers: { "content-type": "application/json", origin: sameOrigin(page) },
    ...(data === undefined ? {} : { data }),
  });
}

/** A chapter through the form of the page. */
async function addChapter(page: Page, title: string) {
  const before = await chapters(page).count();
  await page.getByLabel(pt.structure.newChapter.label).fill(title);
  await page.getByRole("button", { name: pt.structure.newChapter.add }).click();
  await expect(chapters(page)).toHaveCount(before + 1);
  return chapters(page).nth(before);
}

/** A new article under chapter `chapterCode`: it starts blank and has the focus. */
async function addArticle(page: Page, chapterCode: string) {
  const before = await articles(page).count();
  await page
    .getByRole("button", { name: `Novo artigo no capítulo ${chapterCode}`, exact: true })
    .click();
  await expect(articles(page)).toHaveCount(before + 1);
  // The new one comes after the others of its chapter (the only one in these tests) and has the
  // focus: on its designation.
  const created = articles(page).nth(before);
  await expect(created.locator(":focus")).toHaveCount(1);
  return created;
}

const titleOf = (article: Locator) =>
  article.getByRole("textbox", { name: /^Designação do artigo/ });
const unitOf = (article: Locator) =>
  article.getByRole("combobox", { name: /^Unidade do artigo/ });
const thicknessOf = (article: Locator) =>
  article.getByRole("textbox", { name: /^Espessura do artigo/ });
const saveOf = (article: Locator) =>
  article.getByRole("button", { name: /^Guardar artigo/ });

/** Type the designation (and unit, thickness) of an article and save it. */
async function fillArticle(
  article: Locator,
  fields: { title?: string; unit?: "m" | "m2" | "m3"; thickness?: string },
) {
  if (fields.title !== undefined) await titleOf(article).fill(fields.title);
  if (fields.unit) await unitOf(article).selectOption(fields.unit);
  if (fields.thickness !== undefined) await thicknessOf(article).fill(fields.thickness);
  await saveOf(article).click();
  await expect(article.getByTestId("row-message")).toContainText(pt.structure.saved);
}

/** Put the group whose quantity reads `text` into the article called `label`. */
async function place(page: Page, text: string, label: string) {
  const row = measurement(page, text);
  const select = row.getByTestId("measurement-select");
  await select.selectOption({ label });
  await expect(select).not.toHaveAttribute("aria-busy", "true");
  await expect(row).not.toHaveAttribute("data-article-id", "");
}

const quantityOf = (article: Locator) => article.getByTestId("article-quantity");

/** The number an article shows on screen ("Quantidade: 160,00 m²" -> 160). */
async function shown(article: Locator): Promise<number> {
  const text = (await quantityOf(article).textContent()) ?? "";
  const match = /Quantidade: ([\d\s.]+,\d{2}) /.exec(text);
  return Number((match?.[1] ?? "NaN").replace(/[\s.]/g, "").replace(",", "."));
}

/** Click «Exportar para Excel» and read the file that comes down. */
async function download(page: Page) {
  const startedAt = Date.now();
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 15_000 }),
    exportButton(page).click(),
  ]);
  const took = Date.now() - startedAt;
  const path = await file.path();
  const bytes = new Uint8Array(await readFile(path));
  return { file, took, bytes, workbook: readXlsx(bytes) };
}

/** A map with a chapter and one article per group: 1.1 (m²), 1.2 (m³, 0,05) and 1.3 (m). */
async function build(page: Page, projectId: string) {
  const headers = (path: string, data: unknown) => api(page, "POST", path, data);
  const nodes = `/api/projects/${projectId}/map/nodes`;
  const chapter = (await (
    await headers(nodes, { kind: "chapter", title: "Pavimentos" })
  ).json()) as {
    node: { id: string };
  };
  const make = async (body: Record<string, unknown>) =>
    (
      (await (
        await headers(nodes, { kind: "article", parentId: chapter.node.id, ...body })
      ).json()) as {
        node: { id: string };
      }
    ).node.id;
  return {
    chapterId: chapter.node.id,
    betao: await make({ title: "Pavimento em betão betuminoso" }),
    betonilha: await make({ title: "Betonilha", unit: "m3", thicknessM: 0.05 }),
    lancil: await make({ title: "Lancil", unit: "m" }),
  };
}

test.describe("US-06: the quantity map", () => {
  test("US-06.1: two groups of 100.00 and 60.00 m² in one article give 160.00 m²; thickness 0.05 m and unit m³ give 8.00 m³", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    await page.goto(made.mapUrl);
    await expect(page.getByRole("heading", { name: pt.title, level: 1 })).toBeVisible();
    await expect(page.getByTestId("map-empty")).toBeVisible();
    // The three groups of the sheet are listed, all confirmed.
    await expect(page.getByTestId("measurement-row")).toHaveCount(3);

    await addChapter(page, "Pavimentos");
    const article = await addArticle(page, "1");
    await expect(titleOf(article)).toBeFocused();
    await fillArticle(article, { title: "Pavimento em betão betuminoso" });
    await expect(quantityOf(article)).toHaveText("Quantidade: 0,00 m²");

    await place(page, "100,00 m²", "1.1 Pavimento em betão betuminoso");
    await expect(quantityOf(article)).toHaveText("Quantidade: 100,00 m²");
    await place(page, "60,00 m²", "1.1 Pavimento em betão betuminoso");
    await expect(quantityOf(article)).toHaveText("Quantidade: 160,00 m²");
    await expect(page.getByTestId("chapter-total")).toHaveText(
      "Total do capítulo: 160,00 m²",
    );
    await expect(article.getByTestId("article-counted")).toHaveText("2 medições contam");
    await expect(article.getByTestId("article-line")).toHaveCount(2);

    // The unit and the thickness are set together.
    await unitOf(article).selectOption("m3");
    await expect(thicknessOf(article)).toBeVisible();
    await saveOf(article).click();
    await expect(article.getByTestId("row-message")).toContainText(pt.errors.thickness);
    await fillArticle(article, { thickness: "0,05" });
    await expect(quantityOf(article)).toHaveText("Quantidade: 8,00 m³");
    await expect(page.getByTestId("chapter-total")).toHaveText(
      "Total do capítulo: 8,00 m³",
    );

    // It is all saved: the page that opens next is the same.
    await page.reload();
    await expect(quantityOf(articles(page).first())).toHaveText("Quantidade: 8,00 m³");
    await expect(unitOf(articles(page).first())).toHaveValue("m3");
    await expect(thicknessOf(articles(page).first())).toHaveValue("0,05");
    await expect(page.getByTestId("measurement-row").first()).toHaveAttribute(
      "data-article-id",
      /.+/,
    );

    // Back to m²: the thickness goes away and the area counts again.
    await fillArticle(articles(page).first(), { unit: "m2" });
    await expect(thicknessOf(articles(page).first())).toHaveCount(0);
    await expect(quantityOf(articles(page).first())).toHaveText("Quantidade: 160,00 m²");

    // The events say what was measured in, never a name (SR-09).
    // (The server's events are shared by the tests running together: look for ours.)
    const { events } = await devState(page);
    const assigned = events.filter((e) => e.name === "measurement_assigned");
    expect(assigned.map((e) => e.props)).toContainEqual({
      unit: "m2",
      has_thickness: false,
    });
    expect(JSON.stringify(events)).not.toMatch(/Pavimento|Moradia|planta\.pdf/);
  });

  test("US-06.2: the Excel has «Mapa de Quantidades» and «Rasto», in under 10 s, with the quantities of the screen to two decimals", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    // A second chapter with two articles nobody measured: 2 chapters and 5 articles.
    const second = (await (
      await api(page, "POST", `/api/projects/${made.project.id}/map/nodes`, {
        kind: "chapter",
        title: "Drenagem",
      })
    ).json()) as { node: { id: string } };
    for (const body of [
      { title: "Vala de drenagem", unit: "m" },
      { title: "Caixa de visita" },
    ]) {
      const created = await api(
        page,
        "POST",
        `/api/projects/${made.project.id}/map/nodes`,
        {
          kind: "article",
          parentId: second.node.id,
          ...body,
        },
      );
      expect(created.status()).toBe(201);
    }
    const put = (group: string | undefined, articleId: string) =>
      api(page, "PUT", `/api/sheets/${made.sheetId(0)}/groups/${group}/article`, {
        articleId,
      });
    expect((await put(made.groupWith("100,00 m²")?.id, ids.betao)).status()).toBe(200);
    expect((await put(made.groupWith("60,00 m²")?.id, ids.betonilha)).status()).toBe(200);
    expect((await put(made.groupWith("25,00 m")?.id, ids.lancil)).status()).toBe(200);

    await page.goto(made.mapUrl);
    await expect(articles(page)).toHaveCount(5);
    await expect(exportButton(page)).not.toBeDisabled();
    await expect(exportStatus(page)).toContainText(
      "Pronto a exportar. Artigos: 5 · Capítulos: 2.",
    );
    const onScreen: number[] = [];
    for (let i = 0; i < 5; i += 1) onScreen.push(await shown(articles(page).nth(i)));
    expect(onScreen).toEqual([100, 3, 25, 0, 0]);

    const { file, took, workbook } = await download(page);
    expect(took).toBeLessThanOrEqual(10_000);
    expect(file.suggestedFilename()).toBe("mapa-de-quantidades-moradia-t3.xlsx");
    await expect(page.getByTestId("export-done")).toContainText(
      "Ficheiro «mapa-de-quantidades-moradia-t3.xlsx» descarregado.",
    );

    const [mapa, rasto] = workbook.sheets;
    expect(workbook.sheets.map((s) => s.name)).toEqual(["Mapa de Quantidades", "Rasto"]);
    expect(mapa?.rows[0]).toEqual(["Artigo", "Designação", "Un.", "Quantidade"]);
    // The article rows, in the order of the page, hold the numbers the page showed.
    const articleRows = (mapa?.rows ?? []).filter((r) => /^\d+\.\d+$/.test(String(r[0])));
    expect(articleRows.map((r) => r[3])).toEqual(onScreen);
    expect(articleRows.map((r) => r[1])).toEqual([
      "Pavimento em betão betuminoso",
      "Betonilha",
      "Lancil",
      "Vala de drenagem",
      "Caixa de visita",
    ]);
    // Totals per chapter, one per unit.
    const totals = (mapa?.rows ?? []).filter((r) =>
      String(r[1]).startsWith("Total do capítulo"),
    );
    expect(totals.map((r) => [r[1], r[2], r[3]])).toEqual([
      ["Total do capítulo 1", "m²", 100],
      ["Total do capítulo 1", "m", 25],
      ["Total do capítulo 1", "m³", 3],
      ["Total do capítulo 2", "m²", 0],
      ["Total do capítulo 2", "m", 0],
    ]);
    // The trace: where every number comes from.
    expect(rasto?.rows[0]).toEqual(["Artigo", "Folha", "Grupo", "Quantidade", "Estado"]);
    const trace = (rasto?.rows ?? []).slice(1);
    expect(trace).toHaveLength(3);
    expect(trace.map((r) => [r[0], r[1], r[3], r[4]])).toEqual([
      ["1.1 Pavimento em betão betuminoso", "planta.pdf · folha 1", 100, "Confirmado"],
      ["1.2 Betonilha", "planta.pdf · folha 1", 3, "Confirmado"],
      ["1.3 Lancil", "planta.pdf · folha 1", 25, "Confirmado"],
    ]);
    // "Grupo n" is the number the review page gives the group.
    const review = await Promise.all(
      ["100,00 m²", "60,00 m²", "25,00 m"].map(async (quantity) => {
        const index = made.groups.findIndex((g) => g.quantity.includes(quantity));
        return `Grupo ${index + 1}`;
      }),
    );
    expect(trace.map((r) => r[2])).toEqual(review);
    // The recorded export, with counts and no names.
    const { events } = await devState(page);
    const exported = events.filter((e) => e.name === "map_exported");
    expect(exported.map((e) => e.props)).toContainEqual({
      format: "xlsx",
      articles: 5,
      chapters: 2,
    });
    expect(JSON.stringify(events)).not.toMatch(/Pavimento|Moradia|planta\.pdf/);
  });

  test("US-06.3: with nothing assigned «Exportar» is disabled and says why, and a click does nothing", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    expect(ids.chapterId).toBeTruthy();
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/export")) requests.push(request.url());
    });
    await page.goto(made.mapUrl);
    await expect(articles(page)).toHaveCount(3);

    await expect(exportButton(page)).toBeDisabled();
    await expect(exportStatus(page).getByTestId("export-blocker")).toHaveText([
      "Atribua pelo menos uma medição a um artigo.",
    ]);
    await expect(exportButton(page)).toHaveAttribute("aria-describedby", "export-status");
    // Still reachable by keyboard, so its reason is read when it is focused.
    await exportButton(page).focus();
    await expect(exportButton(page)).toBeFocused();
    await exportButton(page).press("Enter");
    await exportButton(page).click({ force: true });
    await expect(page.getByTestId("export-done")).toHaveCount(0);
    expect(requests).toEqual([]);

    // The server says the same, with the same reason.
    const refused = await api(
      page,
      "POST",
      `/api/projects/${made.project.id}/export`,
      {},
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: "nothing_assigned" });

    // One group in one article lifts it.
    await place(page, "100,00 m²", "1.1 Pavimento em betão betuminoso");
    await expect(exportButton(page)).toBeEnabled();
    await expect(page.getByTestId("export-blocker")).toHaveCount(0);
  });

  test("US-06.4: assigning a group to another article moves it and never counts it twice", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    await build(page, made.project.id);
    await page.goto(made.mapUrl);
    // Two articles in m²: the one that exists and a second one.
    const second = await addArticle(page, "1");
    await fillArticle(second, { title: "Betão armado" });
    const first = articles(page).nth(0);

    await place(page, "100,00 m²", "1.1 Pavimento em betão betuminoso");
    await expect(quantityOf(first)).toHaveText("Quantidade: 100,00 m²");
    await expect(quantityOf(articles(page).nth(3))).toHaveText("Quantidade: 0,00 m²");

    const row = measurement(page, "100,00 m²");
    await row
      .getByTestId("measurement-select")
      .selectOption({ label: "1.4 Betão armado" });
    await expect(quantityOf(articles(page).nth(3))).toHaveText("Quantidade: 100,00 m²");
    // It left the first one and is not counted there (nor twice in the chapter).
    await expect(quantityOf(first)).toHaveText("Quantidade: 0,00 m²");
    await expect(first.getByTestId("article-line")).toHaveCount(0);
    // The chapter has articles in three units: its total in m² is 100,00 (not 200,00).
    await expect(page.getByTestId("chapter-total")).toContainText(
      "Total do capítulo: 100,00 m²",
    );
    await expect(page.getByTestId("chapter-total")).not.toContainText("200,00");
    await expect(page.getByTestId("map-announcement")).toHaveText(
      /atribuído ao artigo 1\.4/,
    );

    // The server holds it in one place only: reload and see.
    await page.reload();
    await expect(quantityOf(articles(page).nth(0))).toHaveText("Quantidade: 0,00 m²");
    await expect(quantityOf(articles(page).nth(3))).toHaveText("Quantidade: 100,00 m²");

    // Taking it out frees it.
    await measurement(page, "100,00 m²")
      .getByTestId("measurement-select")
      .selectOption({ label: pt.measurements.selectNone });
    await expect(measurement(page, "100,00 m²")).toHaveAttribute("data-article-id", "");
    await expect(quantityOf(articles(page).nth(3))).toHaveText("Quantidade: 0,00 m²");
  });

  test("US-06.5: articles without a designation block the export, are named and highlighted, and the count follows what is typed", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    await build(page, made.project.id);
    await page.goto(made.mapUrl);
    await place(page, "100,00 m²", "1.1 Pavimento em betão betuminoso");
    await expect(exportButton(page)).toBeEnabled();

    const blankA = await addArticle(page, "1");
    const blankB = await addArticle(page, "1");
    await expect(exportButton(page)).toBeDisabled();
    await expect(page.getByTestId("export-blocker")).toHaveText([
      "Falta a designação em 2 artigos.",
    ]);
    for (const blank of [blankA, blankB]) {
      await expect(blank).toHaveAttribute("data-missing-title", "true");
      await expect(blank.getByTestId("missing-title")).toHaveText(
        pt.structure.article.missingTitle,
      );
      await expect(titleOf(blank)).toHaveAttribute("aria-invalid", "true");
    }
    // The ones that have a designation are not highlighted.
    await expect(articles(page).nth(0)).toHaveAttribute("data-missing-title", "false");

    await fillArticle(blankA, { title: "Drenagem superficial" });
    await expect(page.getByTestId("export-blocker")).toHaveText([
      "Falta a designação em 1 artigo.",
    ]);
    await expect(blankA).toHaveAttribute("data-missing-title", "false");
    // A designation of spaces is none.
    await titleOf(blankB).fill("   ");
    await saveOf(blankB).click();
    await expect(page.getByTestId("export-blocker")).toHaveText([
      "Falta a designação em 1 artigo.",
    ]);
    await fillArticle(blankB, { title: "Valeta" });
    await expect(exportButton(page)).toBeEnabled();
    await expect(page.getByTestId("export-blocker")).toHaveCount(0);

    // The server refuses it too, while one is missing.
    await titleOf(blankB).fill("");
    await saveOf(blankB).click();
    await expect(exportButton(page)).toBeDisabled();
    const refused = await api(
      page,
      "POST",
      `/api/projects/${made.project.id}/export`,
      {},
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({
      reason: "missing_titles",
      missingTitles: 1,
    });
  });

  test("US-05.2 and US-06: a group rejected after it was assigned stays in the Rasto, marked, and out of the quantity", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    const put = (group: string | undefined, articleId: string) =>
      api(page, "PUT", `/api/sheets/${made.sheetId(0)}/groups/${group}/article`, {
        articleId,
      });
    await put(made.groupWith("100,00 m²")?.id, ids.betao);
    await put(made.groupWith("60,00 m²")?.id, ids.betao);

    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("60,00 m²")?.id}/review`,
      { state: "rejected" },
    );
    await page.goto(made.mapUrl);
    const first = articles(page).first();
    await expect(quantityOf(first)).toHaveText("Quantidade: 100,00 m²");
    await expect(first.getByTestId("article-counted")).toHaveText(
      "1 medição conta · 1 medição atribuída não conta",
    );
    await expect(first.locator("[data-status=rejected]")).toContainText(
      "Rejeitado (não conta)",
    );
    // A group that is not confirmed cannot be put anywhere new, but can be taken out.
    const rejected = measurement(page, "60,00 m²");
    await expect(rejected.getByTestId("measurement-select")).toBeEnabled();
    await expect(rejected.getByTestId("measurement-state")).toHaveText("Rejeitado");

    const { workbook } = await download(page);
    const trace = (workbook.sheets[1]?.rows ?? []).slice(1);
    expect(trace).toHaveLength(2);
    expect(trace.map((r) => [r[3], r[4]])).toEqual(
      expect.arrayContaining([
        [100, "Confirmado"],
        [60, "Rejeitado (não conta)"],
      ]),
    );
    const betao = (workbook.sheets[0]?.rows ?? []).find((r) => r[0] === "1.1");
    expect(betao?.[3]).toBe(100);
  });

  test("US-06: only a confirmed group can be put in an article, and a line only in metres", async ({
    page,
  }) => {
    const made = await mappedProject(page, { confirm: false });
    const ids = await build(page, made.project.id);
    await page.goto(made.mapUrl);
    // Nothing is confirmed: no group can be placed, and the page says what to do.
    const area = measurement(page, "100,00 m²");
    await expect(area.getByTestId("measurement-select")).toBeDisabled();
    await expect(area).toContainText(pt.measurements.needsConfirmation);
    const refused = await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("100,00 m²")?.id}/article`,
      { articleId: ids.betao },
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: "not_confirmed" });

    // Confirm them in the review page, as a person does, and come back.
    await page.goto(made.reviewUrl(0));
    for (let n = 1; n <= 3; n += 1) {
      await page.getByRole("button", { name: `Aceitar Grupo ${n}`, exact: true }).click();
    }
    await expect(page.getByTestId("review-progress")).toHaveText("3 de 3 confirmados");
    // The third confirmation asks the trust question: answer it later.
    await page.getByRole("button", { name: reviewCopy.pt.trust.later }).click();
    await page.getByTestId("open-map").click();
    await expect(page).toHaveURL(made.mapUrl);

    // The line cannot go in an article in m², and the page does not offer it.
    const line = measurement(page, "25,00 m");
    const options = line.getByTestId("measurement-select").locator("option");
    await expect(
      options.filter({ hasText: "1.1 Pavimento em betão betuminoso (só áreas)" }),
    ).toBeDisabled();
    await expect(options.filter({ hasText: "1.3 Lancil" })).toBeEnabled();
    await place(page, "25,00 m", "1.3 Lancil");
    await expect(quantityOf(articles(page).nth(2))).toHaveText("Quantidade: 25,00 m");
    // An area may go in an article in metres: it counts its perimeter.
    await place(page, "100,00 m²", "1.3 Lancil");
    await expect(quantityOf(articles(page).nth(2))).toHaveText("Quantidade: 65,00 m");
    // An article with a line in it cannot become m².
    await unitOf(articles(page).nth(2)).selectOption("m2");
    await saveOf(articles(page).nth(2)).click();
    await expect(articles(page).nth(2).getByTestId("row-message")).toContainText(
      pt.errors.incompatibleGroups,
    );
  });

  test("T-11: a designation that looks like a formula is written as text, behind a quote", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    await api(page, "PATCH", `/api/projects/${made.project.id}/map/nodes/${ids.betao}`, {
      title: "=cmd|' /C calc'!A0",
    });
    await api(page, "PATCH", `/api/projects/${made.project.id}/map/nodes/${ids.lancil}`, {
      title: "@SUM(1+1)",
      code: "+1",
    });
    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("100,00 m²")?.id}/article`,
      { articleId: ids.betao },
    );
    await page.goto(made.mapUrl);
    const { workbook } = await download(page);
    for (const sheet of workbook.sheets) {
      for (const cell of sheet.cells.values()) expect(cell.type).not.toBe("formula");
    }
    expect(workbook.xml).not.toMatch(/<f[\s>]/);
    const texts = workbook.sheets
      .flatMap((s) => s.rows.flat())
      .filter((v) => typeof v === "string");
    expect(texts).toContain("'=cmd|' /C calc'!A0");
    expect(texts).toContain("'@SUM(1+1)");
    expect(texts).toContain("'+1");
  });

  test("US-03.3: a group whose sheet changed scale after it was measured is flagged, and the export waits", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("100,00 m²")?.id}/article`,
      { articleId: ids.betao },
    );
    await page.goto(made.mapUrl);
    await expect(exportButton(page)).toBeEnabled();

    const scale = await api(page, "PUT", `/api/sheets/${made.sheetId(0)}/scale`, {
      ratio: 200,
    });
    expect(scale.status()).toBe(200);
    await page.reload();
    await expect(exportButton(page)).toBeDisabled();
    await expect(page.getByTestId("export-blocker")).toHaveText([
      "1 folha com medições no mapa mudou de escala depois de medida. Processe-a de novo para recalcular.",
    ]);
    await expect(page.getByTestId("measurement-recalc").first()).toBeVisible();
  });

  test("deleting an article frees its groups; deleting a chapter takes its articles along; neither loses a group", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("100,00 m²")?.id}/article`,
      { articleId: ids.betao },
    );
    await page.goto(made.mapUrl);
    await expect(measurement(page, "100,00 m²")).not.toHaveAttribute(
      "data-article-id",
      "",
    );

    await page.getByRole("button", { name: "Apagar artigo 1.1", exact: true }).click();
    const dialog = page.getByTestId("remove-dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Apagar o artigo 1.1?" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: pt.structure.remove.cancel }).click();
    await expect(dialog).toBeHidden();
    await expect(articles(page)).toHaveCount(3);

    await page.getByRole("button", { name: "Apagar artigo 1.1", exact: true }).click();
    await page.getByTestId("remove-confirm").click();
    await expect(articles(page)).toHaveCount(2);
    await expect(measurement(page, "100,00 m²")).toHaveAttribute("data-article-id", "");
    await expect(page.getByTestId("measurement-row")).toHaveCount(3);

    await page.getByRole("button", { name: "Apagar capítulo 1", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Apagar o capítulo 1?" }),
    ).toBeVisible();
    await page.getByTestId("remove-confirm").click();
    await expect(chapters(page)).toHaveCount(0);
    await expect(page.getByTestId("map-empty")).toBeVisible();
    await expect(page.getByTestId("measurement-row")).toHaveCount(3);
    await page.reload();
    await expect(chapters(page)).toHaveCount(0);
    await expect(page.getByTestId("measurement-row")).toHaveCount(3);
  });

  test("US-02.6: another account gets 404 for the page and for every route, and nothing changes", async ({
    page,
    browser,
  }) => {
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    const groupId = made.groupWith("100,00 m²")?.id ?? "";

    const context = await browser.newContext({
      extraHTTPHeaders: { "x-forwarded-for": clientIp() },
      baseURL: new URL(page.url()).origin,
    });
    const other = await context.newPage();
    await other.goto("/pt/entrar");
    await signInViaApi(other, newEmail());
    const visit = await other.goto(made.mapUrl);
    expect(visit?.status()).toBe(404);

    const nodes = `/api/projects/${made.project.id}/map/nodes`;
    const calls = await Promise.all([
      api(other, "POST", nodes, { kind: "chapter", title: "Invadido" }),
      api(other, "PATCH", `${nodes}/${ids.betao}`, { title: "Invadido" }),
      api(other, "DELETE", `${nodes}/${ids.betao}`),
      api(other, "PUT", `/api/sheets/${made.sheetId(0)}/groups/${groupId}/article`, {
        articleId: ids.betao,
      }),
      api(other, "POST", `/api/projects/${made.project.id}/export`, {}),
    ]);
    expect(calls.map((c) => c.status())).toEqual([404, 404, 404, 404, 404]);
    await context.close();

    // Nobody signed in: the page goes to the sign-in, the routes say 401.
    const anonymous = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      extraHTTPHeaders: { "x-forwarded-for": clientIp() },
    });
    const visitor = await anonymous.newPage();
    await visitor.goto(made.mapUrl);
    await expect(visitor).toHaveURL(/\/pt\/entrar/);
    const unauthorised = await visitor.request.fetch(
      `/api/projects/${made.project.id}/export`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        data: {},
      },
    );
    expect(unauthorised.status()).toBe(401);
    await anonymous.close();

    // The owner's map is as it was.
    await page.goto(made.mapUrl);
    await expect(chapters(page)).toHaveCount(1);
    await expect(titleOf(articles(page).first())).toHaveValue(
      "Pavimento em betão betuminoso",
    );
  });

  test("the project page and the review page link to the map", async ({ page }) => {
    const made = await mappedProject(page);
    await page.goto(made.project.url);
    await page.getByTestId("open-map").click();
    await expect(page).toHaveURL(made.mapUrl);
    await expect(page.getByRole("heading", { name: pt.title, level: 1 })).toBeVisible();
    await page.getByRole("link", { name: `← ${pt.back}` }).click();
    await expect(page).toHaveURL(made.project.url);
  });

  test("an empty map and a project with no processed sheet say what to do", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    await page.goto(made.mapUrl);
    await expect(page.getByTestId("map-empty")).toHaveText(pt.structure.empty);
    await expect(exportButton(page)).toBeDisabled();
    // A project that has no processed sheet has nothing to assign.
    await signInViaApi(page, newEmail());
    const response = await api(page, "POST", "/api/projects", { name: "Vazio" });
    const { id } = (await response.json()) as { id: string };
    await page.goto(`/pt/app/mapa/${id}`);
    await expect(page.getByTestId("measurements-empty")).toContainText(
      pt.measurements.empty,
    );
    await expect(
      page.getByRole("link", { name: pt.measurements.emptyLink }),
    ).toHaveAttribute("href", `/pt/app/projetos/${id}`);
  });

  test("it works with the keyboard alone, and has no accessibility violation of any impact", async ({
    page,
  }) => {
    const made = await mappedProject(page);
    await page.goto(made.mapUrl);
    expect(await wcagViolations(page), "empty map").toEqual([]);

    // A chapter: type its title and press Enter.
    await page.getByLabel(pt.structure.newChapter.label).focus();
    await page.keyboard.type("Pavimentos");
    await page.keyboard.press("Enter");
    await expect(chapters(page)).toHaveCount(1);
    // An article: focus the button and press Enter; the focus lands on its designation.
    await page
      .getByRole("button", { name: "Novo artigo no capítulo 1", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(articles(page)).toHaveCount(1);
    await expect(titleOf(articles(page).first())).toBeFocused();
    await page.keyboard.type("Pavimento em betão betuminoso");
    await page.keyboard.press("Enter");
    await expect(articles(page).first().getByTestId("row-message")).toContainText(
      pt.structure.saved,
    );

    // A group: focus its select and move with the arrows.
    const select = measurement(page, "100,00 m²").getByTestId("measurement-select");
    await select.focus();
    await page.keyboard.press("ArrowDown");
    await expect(quantityOf(articles(page).first())).toHaveText("Quantidade: 100,00 m²");

    // The page with a chapter, an article, a blocker and groups in it: no violation of any impact.
    expect(await wcagViolations(page), "populated map").toEqual([]);
    await titleOf(articles(page).first()).fill("");
    await saveOf(articles(page).first()).click();
    await expect(articles(page).first()).toHaveAttribute("data-missing-title", "true");
    expect(
      await wcagViolations(page),
      "map with an article that lacks its designation",
    ).toEqual([]);
    // The delete dialog.
    await page.getByRole("button", { name: "Apagar artigo 1.1", exact: true }).click();
    await expect(page.getByTestId("remove-dialog")).toBeVisible();
    expect(await wcagViolations(page), "delete dialog").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("remove-dialog")).toBeHidden();

    // Dark mode too.
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await wcagViolations(page), "dark").toEqual([]);
  });

  test("in English: the page, the messages and the file are in English", async ({
    page,
  }) => {
    const made = await mappedProject(page, { locale: "en" });
    const ids = await build(page, made.project.id);
    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("100.00 m²")?.id ?? made.groups[0]?.id}/article`,
      { articleId: ids.betao },
    );
    await page.goto(made.mapUrl);
    await expect(page.getByRole("heading", { name: en.title, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: en.export.button })).toBeVisible();
    expect(await wcagViolations(page), "english").toEqual([]);
    await page
      .getByRole("button", { name: en.structure.actions.addArticle })
      .first()
      .click();
    await expect(page.getByTestId("export-blocker")).toHaveText([
      "1 item has no description.",
    ]);

    // Name the new one so the export is allowed again, then export.
    await fillEnglish(page);
    const { workbook } = await download(page);
    expect(workbook.sheets.map((s) => s.name)).toEqual(["Quantity Map", "Trace"]);
    expect(workbook.sheets[0]?.rows[0]).toEqual([
      "Item",
      "Description",
      "Unit",
      "Quantity",
    ]);
  });

  test("on a 360 px screen nothing makes the page scroll sideways", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const made = await mappedProject(page);
    const ids = await build(page, made.project.id);
    await api(
      page,
      "PUT",
      `/api/sheets/${made.sheetId(0)}/groups/${made.groupWith("60,00 m²")?.id}/article`,
      { articleId: ids.betonilha },
    );
    await page.goto(made.mapUrl);
    await expect(articles(page)).toHaveCount(3);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // The article of each group is in reach without scrolling sideways.
    const select = page.getByTestId("measurement-select").first();
    const box = await select.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    expect(await wcagViolations(page), "360 px").toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("map-360.png"), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: testInfo.outputPath("map-1440.png"), fullPage: true });
  });
});

/** In the English page: give the blank article a description. */
async function fillEnglish(page: Page) {
  const blank = page.locator("[data-testid=article][data-missing-title=true]");
  await blank.getByRole("textbox", { name: /^Description of item/ }).fill("Kerb");
  await blank.getByRole("button", { name: /^Save item/ }).click();
  await expect(exportButton(page)).toBeEnabled();
}
