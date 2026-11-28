import { expect, type Page } from "@playwright/test";
import {
  activationOf,
  balanceOf,
  clientIp,
  devState,
  markSample,
  newEmail,
  plan,
  plan50k,
  processedSheets,
  signInViaApi,
  T,
  test,
  twelveGroupPlan,
  wcagViolations,
} from "./app-helpers";

const copy = T.review.pt;
const en = T.review.en;

// ---- what the page shows ---------------------------------------------------------------------

const row = (page: Page, n: number) => page.getByTestId("group-row").nth(n - 1);
const rowName = (n: number) => `Grupo ${n}`;
const showButton = (page: Page, n: number) =>
  page.getByRole("button", { name: `Realçar ${rowName(n)} no desenho`, exact: true });
const acceptButton = (page: Page, n: number) =>
  page.getByRole("button", { name: `Aceitar ${rowName(n)}`, exact: true });
const rejectButton = (page: Page, n: number) =>
  page.getByRole("button", { name: `Rejeitar ${rowName(n)}`, exact: true });
const progress = (page: Page) => page.getByTestId("review-progress");
const viewer = (page: Page) => page.getByTestId("sheet-viewer");

/** The accent colour of the highlight (src/lib/viewer/controller.ts) found on the overlay canvas. */
async function highlightPixels(page: Page) {
  return page.getByTestId("highlight-canvas").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let count = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let i = 0; i < data.length; i += 4) {
      const [r = 0, g = 0, b = 0, a = 0] = [
        data[i],
        data[i + 1],
        data[i + 2],
        data[i + 3],
      ];
      if (a > 200 && Math.abs(r - 224) < 24 && g < 48 && Math.abs(b - 122) < 36) {
        const pixel = i / 4;
        const x = pixel % width;
        const y = Math.floor(pixel / width);
        count += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return { count, minX, minY, maxX, maxY, width, height };
  });
}

/** How long the last highlight took from the click to the canvas (User Timing, in milliseconds). */
const lastHighlightMs = (page: Page) =>
  page.evaluate(() => {
    const entries = performance.getEntriesByName("rastoplan-highlight");
    return entries.at(-1)?.duration ?? null;
  });

const clearHighlightTimings = (page: Page) =>
  page.evaluate(() => performance.clearMeasures("rastoplan-highlight"));

async function openReview(
  page: Page,
  bytes: Buffer,
  options: Parameters<typeof processedSheets>[2] = {},
) {
  const made = await processedSheets(page, bytes, options);
  await page.goto(made.reviewUrl(0));
  await expect(page.getByTestId("group-row").first()).toBeVisible();
  return made;
}

/** Confirm groups 1..n with the buttons. */
async function confirmFirst(page: Page, n: number) {
  for (let i = 1; i <= n; i += 1) await acceptButton(page, i).click();
}

const trustDialog = (page: Page) => page.getByTestId("trust-dialog");

// ----------------------------------------------------------------------------------------------

test.describe("US-05: reviewing a sheet", () => {
  test("US-05.1: choosing a group highlights its elements in a distinct colour, centres the view on them in 300 ms, and accepting counts '1 de 12 confirmados'", async ({
    page,
  }) => {
    await openReview(page, twelveGroupPlan());
    await expect(page.getByTestId("group-row")).toHaveCount(12);
    await expect(progress(page)).toHaveText("0 de 12 confirmados");
    await expect(
      page.getByRole("heading", { name: "Rever a folha 1", level: 1 }),
    ).toBeVisible();
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    expect((await highlightPixels(page)).count, "nothing is highlighted yet").toBe(0);

    await clearHighlightTimings(page);
    await showButton(page, 3).click();
    await expect(viewer(page)).not.toHaveAttribute("data-drawn-group", "");
    await expect(page.getByTestId("highlight-announcement")).toContainText(
      "Realçado: Grupo 3",
    );
    await expect(showButton(page, 3)).toHaveAttribute("aria-current", "true");

    // The group's elements are on the canvas, in the highlight colour (at least one element).
    const found = await highlightPixels(page);
    expect(found.count).toBeGreaterThan(20);
    // And the view is centred on them.
    const centreX = (found.minX + found.maxX) / 2 / found.width;
    const centreY = (found.minY + found.maxY) / 2 / found.height;
    expect(Math.abs(centreX - 0.5), "centred horizontally").toBeLessThan(0.12);
    expect(Math.abs(centreY - 0.5), "centred vertically").toBeLessThan(0.12);
    // Within 300 ms of the click (the browser's own User Timing, taken in the page).
    const took = await lastHighlightMs(page);
    expect(took, "a highlight was timed").not.toBeNull();
    expect(took ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(300);

    await acceptButton(page, 3).click();
    await expect(row(page, 3)).toHaveAttribute("data-state", "confirmed");
    await expect(row(page, 3).getByTestId("group-state")).toHaveText("Confirmado");
    await expect(progress(page)).toHaveText("1 de 12 confirmados");

    // It was saved: the page that opens next shows the same.
    await page.reload();
    await expect(progress(page)).toHaveText("1 de 12 confirmados");
    await expect(row(page, 3)).toHaveAttribute("data-state", "confirmed");
  });

  test("US-05.1: each group is drawn in its own place: choosing another one moves the highlight", async ({
    page,
  }) => {
    await openReview(page, plan(1));
    await expect(page.getByTestId("group-row")).toHaveCount(3);
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });

    await showButton(page, 3).click(); // the 40 m wall line
    await expect(viewer(page)).not.toHaveAttribute("data-drawn-group", "");
    const wall = await highlightPixels(page);
    const wallGroup = await viewer(page).getAttribute("data-drawn-group");
    await showButton(page, 2).click(); // the 12.40 x 8.25 m room
    await expect(viewer(page)).not.toHaveAttribute("data-drawn-group", wallGroup ?? "");
    const room = await highlightPixels(page);
    expect(wall.count).toBeGreaterThan(0);
    expect(room.count).toBeGreaterThan(0);
    // Different elements: the boxes the two highlights cover are not the same.
    expect([wall.minX, wall.minY, wall.maxX, wall.maxY]).not.toEqual([
      room.minX,
      room.minY,
      room.maxX,
      room.maxY,
    ]);
  });

  test("US-05.2: a rejected group is in no total, Ctrl+Z restores it, and the geometry is never deleted", async ({
    page,
  }) => {
    const made = await openReview(page, plan(1));
    // plan(): group 1 is the green column (7,07 m²), 2 the red room (102,30 m²), 3 the blue wall (40,00 m)
    await expect(row(page, 1).getByTestId("group-quantity")).toContainText("7,07 m²");
    await expect(row(page, 2).getByTestId("group-quantity")).toContainText("102,30 m²");
    await expect(row(page, 3).getByTestId("group-quantity")).toContainText("40,00 m");
    const confirmed = page.getByTestId("totals-confirmed");
    const pending = page.getByTestId("totals-pending");
    await expect(confirmed).toHaveText("—");
    await expect(pending).toHaveText("109,37 m² · 40,00 m");

    await acceptButton(page, 2).click();
    await expect(confirmed).toHaveText("102,30 m²");
    await expect(pending).toHaveText("7,07 m² · 40,00 m");

    // Reject group 1: its quantity leaves every total.
    await rejectButton(page, 1).click();
    await expect(row(page, 1)).toHaveAttribute("data-state", "rejected");
    await expect(row(page, 1).getByTestId("group-state")).toHaveText("Rejeitado");
    await expect(confirmed).toHaveText("102,30 m²");
    await expect(pending).toHaveText("40,00 m");
    await expect(progress(page)).toHaveText("1 de 3 confirmados");

    // Ctrl+Z (with the focus inside the review) brings it back.
    await page.keyboard.press("Control+z");
    await expect(row(page, 1)).toHaveAttribute("data-state", "pending");
    await expect(pending).toHaveText("7,07 m² · 40,00 m");
    await expect(confirmed).toHaveText("102,30 m²");

    // "Anular" does the same with a click: undo the confirmation of group 2.
    await page.getByRole("button", { name: "Anular a última ação (Ctrl+Z)" }).click();
    await expect(row(page, 2)).toHaveAttribute("data-state", "pending");
    await expect(confirmed).toHaveText("—");
    await expect(page.getByTestId("undo")).toBeDisabled();

    // Reject and reload: the rejected group is still on the sheet with its quantity.
    await rejectButton(page, 2).click();
    await expect(row(page, 2)).toHaveAttribute("data-state", "rejected");
    await page.reload();
    await expect(page.getByTestId("group-row")).toHaveCount(3);
    await expect(row(page, 2)).toHaveAttribute("data-state", "rejected");
    await expect(row(page, 2).getByTestId("group-quantity")).toContainText("102,30 m²");
    const events = (await devState(page)).events;
    expect(
      events.some((e) => e.name === "group_rejected" && e.props.type === "area"),
    ).toBe(true);
    expect(made.sheets).toHaveLength(1);
  });

  test("US-05.3: the question appears at the third confirmation; 'Sim' on a real sheet records the answer and activates the account once", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(2), { pages: 2 });
    await page.goto(made.reviewUrl(0));
    await expect(page.getByTestId("group-row")).toHaveCount(3);
    expect((await activationOf(page, made.email)).activated).toBe(false);

    await confirmFirst(page, 2);
    await expect(trustDialog(page)).toBeHidden();
    await acceptButton(page, 3).click();
    await expect(trustDialog(page)).toBeVisible();
    await expect(
      trustDialog(page).getByRole("heading", {
        name: "As quantidades coincidem com o que mediria à mão?",
      }),
    ).toBeVisible();
    for (const label of ["Sim", "Quase", "Não"]) {
      await expect(
        trustDialog(page).getByRole("button", { name: label, exact: true }),
      ).toBeVisible();
    }

    await trustDialog(page).getByRole("button", { name: "Sim", exact: true }).click();
    await expect(trustDialog(page)).toBeHidden();
    await expect(page.getByTestId("trust-answered")).toContainText(
      "Resposta a esta folha: Sim.",
    );
    await expect(page.getByTestId("trust-ask")).toHaveCount(0);

    const first = await activationOf(page, made.email);
    expect(first.activated).toBe(true);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) =>
          e.name === "trust_check_answered" &&
          e.props.answer === "yes" &&
          e.props.sample === false,
      ),
    ).toBe(true);
    expect(
      events.some(
        (e) =>
          e.name === "activation_reached" &&
          e.props.sample === false &&
          Number.isInteger(e.props.seconds_since_upload) &&
          Number(e.props.seconds_since_upload) >= 0,
      ),
    ).toBe(true);

    // The question is not asked again for this sheet, not even after a reload.
    await page.reload();
    await expect(trustDialog(page)).toBeHidden();
    await expect(page.getByTestId("trust-answered")).toContainText("Sim");

    // A second sheet, same account: its answer is recorded but the activation does not repeat.
    await page.goto(made.reviewUrl(1));
    await confirmFirst(page, 3);
    await trustDialog(page).getByRole("button", { name: "Sim", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toBeVisible();
    const second = await activationOf(page, made.email);
    expect(second).toEqual(first);
  });

  test("US-05.3: 'Quase' activates the account; 'Não' does not; 'Responder mais tarde' leaves the question to come back to", async ({
    page,
  }) => {
    const almost = await openReview(page, plan(1));
    await confirmFirst(page, 3);
    await trustDialog(page).getByRole("button", { name: "Quase", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toContainText("Quase");
    expect((await activationOf(page, almost.email)).activated).toBe(true);

    const no = await openReview(page, plan(1));
    await confirmFirst(page, 3);
    await trustDialog(page).getByRole("button", { name: "Não", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toContainText("Não");
    expect((await activationOf(page, no.email)).activated).toBe(false);

    const later = await openReview(page, plan(1));
    await confirmFirst(page, 3);
    await trustDialog(page)
      .getByRole("button", { name: "Responder mais tarde", exact: true })
      .click();
    await expect(trustDialog(page)).toBeHidden();
    await expect(page.getByTestId("trust-answered")).toHaveCount(0);
    // Nothing was recorded, and a button offers the question again (also after a reload).
    expect((await activationOf(page, later.email)).activated).toBe(false);
    await page.reload();
    await expect(trustDialog(page)).toBeHidden();
    await page.getByTestId("trust-ask").click();
    await expect(trustDialog(page)).toBeVisible();
    await trustDialog(page).getByRole("button", { name: "Sim", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toContainText("Sim");
    expect((await activationOf(page, later.email)).activated).toBe(true);
  });

  test("US-05.3: the browser's word is not taken: an answer with fewer than 3 confirmed groups never activates", async ({
    page,
  }) => {
    const made = await openReview(page, plan(1));
    await confirmFirst(page, 2);
    const response = await page.request.post(`/api/sheets/${made.sheetId()}/trust`, {
      headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
      data: { answer: "yes" },
    });
    expect(response.status()).toBe(204);
    expect((await activationOf(page, made.email)).activated).toBe(false);
    // One answer per sheet.
    const again = await page.request.post(`/api/sheets/${made.sheetId()}/trust`, {
      headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
      data: { answer: "no" },
    });
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({
      reason: "already_answered",
      answer: "yes",
    });
  });

  test("US-05.4: in the sample project the answer is recorded as a sample and does not activate", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1));
    await markSample(page, made.project.id);
    await page.goto(made.reviewUrl(0));
    await confirmFirst(page, 3);
    await expect(trustDialog(page)).toBeVisible();
    await trustDialog(page).getByRole("button", { name: "Sim", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toContainText("Sim");

    expect((await activationOf(page, made.email)).activated).toBe(false);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) =>
          e.name === "trust_check_answered" &&
          e.props.answer === "yes" &&
          e.props.sample === true,
      ),
    ).toBe(true);
  });

  test("US-05.5: with the keyboard alone: Tab through the table, Enter accepts, R rejects, Ctrl+Z undoes, the question is answered, and axe finds nothing", async ({
    page,
  }) => {
    await openReview(page, plan(1));
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    expect(await wcagViolations(page), "the review page, nothing chosen").toEqual([]);

    // Tab walks the buttons of the table in reading order.
    await page.getByRole("region", { name: "Tabela de grupos" }).focus();
    await page.keyboard.press("Tab");
    await expect(showButton(page, 1)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(acceptButton(page, 1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row(page, 1)).toHaveAttribute("data-state", "confirmed");
    // The button that was pressed keeps the focus: a keyboard user does not lose their place.
    await expect(acceptButton(page, 1)).toBeFocused();
    await expect(viewer(page)).not.toHaveAttribute("data-drawn-group", "");

    await page.keyboard.press("Tab");
    await expect(rejectButton(page, 1)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(showButton(page, 2)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("highlight-announcement")).toContainText("Grupo 2");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(row(page, 2)).toHaveAttribute("data-state", "confirmed");
    expect(await wcagViolations(page), "with a group highlighted and confirmed").toEqual(
      [],
    );

    // R rejects the chosen group; Ctrl+Z undoes it.
    await page.keyboard.press("r");
    await expect(row(page, 2)).toHaveAttribute("data-state", "rejected");
    await page.keyboard.press("Control+z");
    await expect(row(page, 2)).toHaveAttribute("data-state", "confirmed");
    // J and K move the chosen group.
    await page.keyboard.press("j");
    await expect(page.getByTestId("highlight-announcement")).toContainText("Grupo 3");
    await page.keyboard.press("a");
    await expect(row(page, 3)).toHaveAttribute("data-state", "confirmed");

    // The third confirmation asked the question: the focus is on "Sim", and Enter answers it.
    await expect(trustDialog(page)).toBeVisible();
    await expect(
      trustDialog(page).getByRole("button", { name: "Sim", exact: true }),
    ).toBeFocused();
    expect(await wcagViolations(page), "with the trust question open").toEqual([]);
    await page.keyboard.press("Enter");
    await expect(trustDialog(page)).toBeHidden();
    await expect(page.getByTestId("trust-answered")).toContainText("Sim");
    // Closing the dialog gives the focus back to where it was.
    await expect(page.getByTestId("review-workspace")).toBeVisible();
    expect(await wcagViolations(page), "after the answer").toEqual([]);
  });

  test("US-05.5: the sheet itself answers the keyboard: + and − zoom, arrows pan, 0 fits", async ({
    page,
  }) => {
    await openReview(page, plan(1));
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    const scale = async () => Number(await viewer(page).getAttribute("data-scale"));
    const fit = await scale();
    await viewer(page).focus();
    await page.keyboard.press("+");
    await expect.poll(scale).toBeGreaterThan(fit * 1.4);
    await page.keyboard.press("+");
    // Each key is one step of 1.5 (two presses: 2.25 times the fit). Read the value only once the
    // second press has been applied: a bare read right after the key can still see the first
    // step, and the "-" that follows would then be compared with a stale number (D-004).
    await expect.poll(scale).toBeGreaterThan(fit * 1.8);
    const zoomed = await scale();
    await page.keyboard.press("-");
    await expect.poll(scale).toBeLessThan(zoomed);
    await page.keyboard.press("0");
    await expect.poll(scale).toBeCloseTo(fit, 4);
    // The buttons do the same for a mouse.
    await page.getByRole("button", { name: "Aproximar" }).click();
    await expect.poll(scale).toBeGreaterThan(fit * 1.4);
    await page.getByRole("button", { name: "Ver a folha toda" }).click();
    await expect.poll(scale).toBeCloseTo(fit, 4);
    // Arrows only move the sheet: the zoom does not change.
    await page.keyboard.press("+");
    await expect.poll(scale).toBeGreaterThan(fit * 1.4);
    const before = await scale();
    await viewer(page).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowDown");
    // Let the frame that applies the keys be drawn before looking.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
    );
    expect(await scale()).toBeCloseTo(before, 6);
  });

  test("US-05.6: with 50,000 elements in 12 groups, each highlight answers in 300 ms or less (p95 of 20 repetitions, zooming in between)", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await openReview(page, plan50k());
    await expect(page.getByTestId("group-row")).toHaveCount(12);
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 60_000,
    });
    // The first highlight of a group builds its path; the figure is the whole thing, build included.
    await clearHighlightTimings(page);
    const times: number[] = [];
    for (let repetition = 0; repetition < 20; repetition += 1) {
      const group = (repetition % 5) + 1;
      await showButton(page, group).click();
      await expect(page.getByTestId("highlight-announcement")).toContainText(
        rowName(group),
      );
      await expect
        .poll(
          async () =>
            (await page.evaluate(
              () => performance.getEntriesByName("rastoplan-highlight").length,
            )) > repetition,
        )
        .toBe(true);
      expect(
        (await highlightPixels(page)).count,
        `group ${group} is on the canvas`,
      ).toBeGreaterThan(50);
      times.push((await lastHighlightMs(page)) ?? Number.POSITIVE_INFINITY);
      // Zoom in and out between the highlights, as the person would.
      await page
        .getByRole("button", { name: repetition % 2 === 0 ? "Aproximar" : "Afastar" })
        .click();
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1] ?? Number.POSITIVE_INFINITY;
    test.info().annotations.push({
      type: "highlight p95 (ms)",
      description: `${p95.toFixed(0)} (median ${(times[10] ?? 0).toFixed(0)}, max ${(times[19] ?? 0).toFixed(0)})`,
    });
    expect(p95).toBeLessThanOrEqual(300);
  });

  test("US-05.7: 'Esta folha não funcionou' gives the sheet back, marks it 'sem grupos válidos', and records the event", async ({
    page,
  }) => {
    const made = await openReview(page, plan(1));
    expect(await balanceOf(page, made.email)).toBe(4);
    await expect(page.getByTestId("return-credit")).toBeEnabled();

    await page
      .getByRole("button", { name: "Esta folha não funcionou", exact: true })
      .click();
    const dialog = page.getByTestId("return-dialog");
    await expect(dialog).toBeVisible();
    expect(await wcagViolations(page), "the confirmation dialog").toEqual([]);
    // Cancelling gives nothing back.
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    expect(await balanceOf(page, made.email)).toBe(4);

    await page.getByTestId("return-credit").click();
    await dialog.getByRole("button", { name: "Devolver a folha" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("returned-badge")).toHaveText("Sem grupos válidos");
    expect(await balanceOf(page, made.email)).toBe(5);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) => e.name === "sheet_credit_returned" && e.props.reason === "not_working",
      ),
    ).toBe(true);

    // Nothing of it can be reviewed any more, and the button is gone for good.
    await expect(acceptButton(page, 1)).toBeDisabled();
    await expect(rejectButton(page, 1)).toBeDisabled();
    await expect(page.getByTestId("return-credit")).toBeDisabled();
    expect(await wcagViolations(page), "a sheet given back").toEqual([]);

    // It is still so after a reload, and the project page says it too.
    await page.reload();
    await expect(page.getByTestId("returned-badge")).toBeVisible();
    expect(await balanceOf(page, made.email)).toBe(5);
    await page.goto(made.project.url);
    await expect(page.getByTestId("sheet-returned")).toHaveText("Sem grupos válidos");
    await expect(page.getByTestId("process-hint")).toContainText("gasta uma folha");
  });

  test("US-05.7: a sheet with a confirmed group cannot be given back; at most 3 sheets go back to one lot", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(4), { pages: 4 });
    await page.goto(made.reviewUrl(0));
    await acceptButton(page, 1).click();
    await expect(page.getByTestId("return-credit")).toBeDisabled();
    await expect(
      page.getByText("Só pode devolver uma folha em que não confirmou nenhum grupo."),
    ).toBeVisible();
    // The server says no as well.
    const refused = await page.request.post(
      `/api/sheets/${made.sheetId(0)}/return-credit`,
      {
        headers: {
          "content-type": "application/json",
          origin: new URL(page.url()).origin,
        },
        data: {},
      },
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: "has_confirmed" });
    expect(await balanceOf(page, made.email)).toBe(1);

    for (const index of [1, 2, 3]) {
      await page.goto(made.reviewUrl(index));
      await page.getByTestId("return-credit").click();
      await page.getByTestId("return-confirm").click();
      await expect(page.getByTestId("returned-badge")).toBeVisible();
    }
    // 4 sheets processed out of 5, 3 given back: one used, 4 free.
    expect(await balanceOf(page, made.email)).toBe(4);
  });

  test("US-05.7: the limit of 3 returns to one lot is explained when the fourth is asked", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(4), { pages: 4 });
    for (const index of [0, 1, 2]) {
      await page.goto(made.reviewUrl(index));
      await page.getByTestId("return-credit").click();
      await page.getByTestId("return-confirm").click();
      await expect(page.getByTestId("returned-badge")).toBeVisible();
    }
    await page.goto(made.reviewUrl(3));
    await page.getByTestId("return-credit").click();
    await page.getByTestId("return-confirm").click();
    await expect(page.getByTestId("return-error")).toContainText(
      "Já devolveu 3 folhas do mesmo lote",
    );
    await expect(page.getByTestId("returned-badge")).toHaveCount(0);
    expect(await balanceOf(page, made.email)).toBe(4);
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  test("US-05.7: with the keyboard only: Tab to the button, Enter opens the dialog, Enter confirms", async ({
    page,
  }) => {
    const made = await openReview(page, plan(1));
    await page.getByTestId("return-credit").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("return-dialog")).toBeVisible();
    // The focus is inside the dialog: Tab from the first button reaches the second, not the page.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("return-confirm")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("returned-badge")).toBeVisible();
    await expect(page.getByTestId("returned-notice")).toBeFocused();
    expect(await balanceOf(page, made.email)).toBe(5);
  });
});

test.describe("US-05: the page, around the review", () => {
  test("the API refuses what it should: no session 401, another origin 403, another user's sheet 404, bad bodies 400", async ({
    page,
    browser,
    baseURL,
  }) => {
    const made = await processedSheets(page, plan(1));
    await page.goto(made.reviewUrl(0));
    const groupId = await row(page, 1).getAttribute("data-group-id");
    const sheetId = made.sheetId();
    const url = `/api/sheets/${sheetId}/groups/${groupId}/review`;
    const origin = new URL(page.url()).origin;
    const json = { "content-type": "application/json", origin };

    expect(
      (
        await page.request.put(url, {
          headers: { ...json, origin: "https://evil.example" },
          data: { state: "confirmed" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (await page.request.put(url, { headers: json, data: { state: "done" } })).status(),
    ).toBe(400);
    expect(
      (
        await page.request.put(url, {
          headers: json,
          data: { state: "confirmed", areaM2: 1 },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await page.request.put(`/api/sheets/${sheetId}/groups/not-a-uuid/review`, {
          headers: json,
          data: { state: "confirmed" },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.put(url, { headers: json, data: { state: "confirmed" } })
      ).status(),
    ).toBe(200);

    // User B, in a context of its own: the same calls find nothing.
    const other = await browser.newContext({
      baseURL: baseURL ?? "http://localhost:3100",
      extraHTTPHeaders: { "x-forwarded-for": clientIp() },
    });
    const b = await other.newPage();
    await signInViaApi(b, newEmail());
    const bJson = { "content-type": "application/json", origin };
    expect(
      (
        await b.request.put(url, { headers: bJson, data: { state: "rejected" } })
      ).status(),
    ).toBe(404);
    expect(
      (
        await b.request.post(`/api/sheets/${sheetId}/trust`, {
          headers: bJson,
          data: { answer: "yes" },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await b.request.post(`/api/sheets/${sheetId}/return-credit`, {
          headers: bJson,
          data: {},
        })
      ).status(),
    ).toBe(404);
    expect((await b.request.get(`/api/sheets/${sheetId}/geometry-url`)).status()).toBe(
      404,
    );
    expect((await b.request.get(`/pt/app/folhas/${sheetId}`)).status()).toBe(404);
    await b.goto(`/pt/app/folhas/${sheetId}`);
    await expect(b.getByText("Moradia T3")).toHaveCount(0);
    await other.close();

    // And A's group is untouched by B.
    await page.reload();
    await expect(row(page, 1)).toHaveAttribute("data-state", "confirmed");

    // Without a session the page goes to the sign-in, the API says 401.
    const anonymous = await browser.newContext({
      baseURL: baseURL ?? "http://localhost:3100",
      extraHTTPHeaders: { "x-forwarded-for": clientIp() },
    });
    const visitor = await anonymous.newPage();
    await visitor.goto(`/pt/app/folhas/${sheetId}`);
    await expect(visitor).toHaveURL(/\/pt\/entrar/);
    expect(
      (
        await visitor.request.put(url, { headers: bJson, data: { state: "confirmed" } })
      ).status(),
    ).toBe(401);
    await anonymous.close();
  });

  test("a review that the server no longer allows (the sheet was given back elsewhere) is taken back on screen and says so", async ({
    page,
  }) => {
    const made = await openReview(page, plan(1));
    // Another tab gives the sheet back...
    const gave = await page.request.post(`/api/sheets/${made.sheetId()}/return-credit`, {
      headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
      data: {},
    });
    expect(gave.status()).toBe(200);
    // ...and this page, which does not know yet, tries to accept a group.
    await acceptButton(page, 1).click();
    await expect(page.getByTestId("review-error")).toHaveText(copy.errors.locked);
    await expect(row(page, 1)).toHaveAttribute("data-state", "pending");
    await expect(progress(page)).toHaveText("0 de 3 confirmados");
    await expect(acceptButton(page, 1)).toBeDisabled();
  });

  test("the project page links each processed sheet to its review, with the progress", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1));
    await page.goto(made.project.url);
    await expect(page.getByTestId("sheet-review-link")).toHaveAttribute(
      "href",
      `/pt/app/folhas/${made.sheetId()}`,
    );
    await expect(page.getByTestId("sheet-review-progress")).toHaveText(
      "0 de 3 confirmados",
    );
    await page.getByTestId("sheet-review-link").click();
    await expect(page).toHaveURL(new RegExp(`/pt/app/folhas/${made.sheetId()}$`));
    await expect(page.getByTestId("group-row")).toHaveCount(3);
    await acceptButton(page, 1).click();
    await expect(progress(page)).toHaveText("1 de 3 confirmados");
    await page.getByRole("link", { name: /Voltar ao projeto/ }).click();
    await expect(page).toHaveURL(made.project.url);
    await expect(page.getByTestId("sheet-review-progress")).toHaveText(
      "1 de 3 confirmados",
    );
  });

  test("a sheet that was not processed has no review: it says so and leads back to the project", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1), { process: false });
    await page.goto(made.reviewUrl(0));
    await expect(page.getByTestId("review-not-ready")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Esta folha ainda não tem grupos para rever" }),
    ).toBeVisible();
    await expect(page.getByTestId("group-table")).toHaveCount(0);
    expect(await wcagViolations(page), "not ready").toEqual([]);
    await page.getByTestId("review-not-ready").getByRole("link").click();
    await expect(page).toHaveURL(made.project.url);
  });

  test("when the drawing and the geometry cannot be fetched the table still works, with a message instead of the sheet", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1));
    await page.route("**/api/documents/*/url", (route) =>
      route.fulfill({ status: 404, body: "{}" }),
    );
    await page.route("**/api/sheets/*/geometry-url", (route) =>
      route.fulfill({ status: 404, body: "{}" }),
    );
    await page.goto(made.reviewUrl(0));
    await expect(page.getByTestId("group-row")).toHaveCount(3);
    await expect(page.getByTestId("viewer-message")).toContainText(
      "Não foi possível abrir o desenho desta folha",
    );
    await expect(viewer(page)).toHaveAttribute("data-status", "both-error");
    // Nothing to highlight, but everything else works.
    await showButton(page, 1).click();
    await expect(page.getByTestId("highlight-announcement")).toContainText(
      "Realçado: Grupo 1",
    );
    expect((await highlightPixels(page)).count).toBe(0);
    await acceptButton(page, 1).click();
    await expect(progress(page)).toHaveText("1 de 3 confirmados");
    expect(await wcagViolations(page), "no drawing").toEqual([]);
  });

  test("when only the PDF cannot be fetched the highlight still shows, on a blank sheet", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1));
    await page.route("**/api/documents/*/url", (route) =>
      route.fulfill({ status: 404, body: "{}" }),
    );
    await page.goto(made.reviewUrl(0));
    await expect(viewer(page)).toHaveAttribute("data-status", "pdf-error", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("viewer-message")).toContainText(
      "Não foi possível abrir o desenho",
    );
    await showButton(page, 2).click();
    await expect(viewer(page)).not.toHaveAttribute("data-drawn-group", "");
    expect((await highlightPixels(page)).count).toBeGreaterThan(20);
  });

  test("when only the geometry cannot be fetched the sheet is drawn and the message says there is no highlight", async ({
    page,
  }) => {
    const made = await processedSheets(page, plan(1));
    await page.route("**/api/sheets/*/geometry-url", (route) =>
      route.fulfill({ status: 404, body: "{}" }),
    );
    await page.goto(made.reviewUrl(0));
    await expect(viewer(page)).toHaveAttribute("data-status", "geometry-error", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("viewer-message")).toContainText(
      "não há realce no desenho",
    );
    await showButton(page, 2).click();
    expect((await highlightPixels(page)).count).toBe(0);
  });

  test("T-12: the customer's file name is shown as text, never as HTML", async ({
    page,
  }) => {
    // A name that would run a handler if the page ever wrote it as markup.
    const hostile = "<img src=x onerror=window.__t12=1>.pdf";
    const made = await processedSheets(page, plan(1), { fileName: hostile });
    await page.goto(made.reviewUrl(0));
    await expect(page.getByTestId("group-row").first()).toBeVisible();
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    // The file line under the title is the name, letter for letter.
    await expect(page.getByText(hostile, { exact: true }).first()).toBeVisible();
    // No element was made out of it and nothing ran.
    await expect(page.locator("img[src='x']")).toHaveCount(0);
    expect(await page.evaluate(() => "__t12" in window)).toBe(false);
    // The text of the PDF is a picture on the canvas: there is no text layer of HTML to inject into.
    await expect(page.locator(".textLayer, [data-text-layer]")).toHaveCount(0);
  });

  test("SR-13: the sheet is drawn and highlighted under the CSP without a single violation", async ({
    page,
  }) => {
    const refused: string[] = [];
    page.on("console", (message) => {
      const text = message.text();
      if (/content security policy|refused to/i.test(text)) refused.push(text);
    });
    page.on("pageerror", (error) => refused.push(`pageerror: ${error.message}`));
    await openReview(page, plan(1));
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    await showButton(page, 1).click();
    await expect(page.getByTestId("highlight-announcement")).toContainText(rowName(1));
    expect((await highlightPixels(page)).count).toBeGreaterThan(50);
    // The page really sends a policy (the test would prove nothing without one).
    const response = await page.request.get(page.url());
    expect(response.headers()["content-security-policy"]).toContain("worker-src");
    expect(refused).toEqual([]);
  });

  test("the page speaks English and is accessible there too", async ({ page }) => {
    const made = await processedSheets(page, plan(1), { locale: "en" });
    await page.goto(made.reviewUrl(0, "en"));
    await expect(
      page.getByRole("heading", { name: "Review sheet 1", level: 1 }),
    ).toBeVisible();
    await expect(page.getByTestId("review-progress")).toHaveText("0 of 3 confirmed");
    await page.getByRole("button", { name: "Accept Group 1", exact: true }).click();
    await expect(page.getByTestId("review-progress")).toHaveText("1 of 3 confirmed");
    await expect(page.getByTestId("totals")).toContainText(en.totals.confirmed);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await wcagViolations(page), "English").toEqual([]);
  });

  test("on a phone the page does not scroll sideways, and the sheet is above the table", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openReview(page, plan(1));
    await expect(viewer(page)).toHaveAttribute("data-status", "ready", {
      timeout: 30_000,
    });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, "horizontal overflow of the page").toBeLessThanOrEqual(0);
    const viewerBox = await viewer(page).boundingBox();
    const tableBox = await page.getByTestId("group-table").boundingBox();
    expect(viewerBox?.y ?? 0).toBeLessThan(tableBox?.y ?? 0);
    expect(await wcagViolations(page), "360 px").toEqual([]);
  });
});
