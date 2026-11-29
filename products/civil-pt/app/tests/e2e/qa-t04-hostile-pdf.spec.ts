import type { APIRequestContext } from "@playwright/test";
import { formBomb, textBomb } from "../../fixtures/abuse";
import {
  balanceOf,
  chooseFile,
  createProject,
  expect,
  fileOf,
  newEmail,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";
import { uniqueIp } from "./helpers";

/**
 * T-04 / SEC-03 (defect D-003) on the production build: a hostile PDF costs the account that sent
 * it one failed upload or one failed sheet, and every other request keeps being answered.
 *
 * Before the fix a 3.7 KB text bomb took 29 s and 3.2 GB to read and a 4.7 KB form bomb blocked the
 * request thread for good, so the server stopped answering everybody (docs/06-security.md SEC-03).
 * The playwright config gives this server short limits (PDF_INSPECT_SECONDS, PROCESSING_BUDGET_SECONDS)
 * so the test does not wait minutes; the normal tests of the suite run on the same limits.
 */

const copy = T.projects.pt;

/**
 * Ask the health route about once a second until stopped; the slowest answer is how long anyone
 * waited. It has its own client address: the route allows 60 checks a minute per client, and the
 * other tests of the suite call it from the shared address.
 */
function watchHealth(request: APIRequestContext) {
  const headers = { "x-forwarded-for": uniqueIp() };
  let running = true;
  let slowest = 0;
  let failures = 0;
  const loop = (async () => {
    while (running) {
      const started = Date.now();
      try {
        const response = await request.get("/api/health", { headers, timeout: 20_000 });
        if (response.status() !== 200) failures += 1;
      } catch {
        failures += 1;
      }
      slowest = Math.max(slowest, Date.now() - started);
      await new Promise((resolve) => setTimeout(resolve, 1_100));
    }
  })();
  return {
    async stop() {
      running = false;
      await loop;
      return { slowest, failures };
    },
  };
}

test.describe("T-04: hostile PDFs on the production server", () => {
  test("D-003: a text bomb at upload is refused like any file that is not a readable PDF, and the server answers meanwhile", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signInViaApi(page, newEmail());
    const project = await createProject(page, "Moradia T3");
    await page.goto(project.url);

    const health = watchHealth(request);
    const result = await chooseFile(page, fileOf("bomba.pdf", Buffer.from(textBomb(22))));
    expect(result.status).toBe(201);
    await expect(page.getByTestId("upload-notice")).toHaveText(
      /Só são aceites ficheiros PDF/,
      { timeout: 60_000 },
    );
    const { slowest, failures } = await health.stop();

    await expect(page.getByTestId("sheet-card")).toHaveCount(0);
    expect(failures, "health checks that failed").toBe(0);
    // Frozen, the server would have answered nothing for the 8 s limit (and 30 s before the fix).
    expect(slowest, "slowest answer of /api/health (ms)").toBeLessThan(3_000);
  });

  test("D-003: a form bomb passes the upload, fails its own sheet at the limit, charges nothing, and the server answers meanwhile", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const email = newEmail();
    await signInViaApi(page, email);
    const project = await createProject(page, "Moradia T3");
    await page.goto(project.url);
    // Reading its text is cheap, so the upload is accepted: the harm is in measuring it.
    await chooseFile(page, fileOf("bomba.pdf", Buffer.from(formBomb(26))));
    await expect(page.getByTestId("sheet-card")).toHaveCount(1, { timeout: 30_000 });
    const sheet = (await sheetStates(page, project.id))[0];
    expect(sheet, "the sheet of the bomb").toBeDefined();
    expect(await balanceOf(page, email)).toBe(5);

    const origin = new URL(page.url()).origin;
    const headers = { "content-type": "application/json", origin };
    const scaled = await page.request.put(`/api/sheets/${sheet?.id}/scale`, {
      headers,
      data: { ratio: 100 },
    });
    expect(scaled.status()).toBe(200);

    const health = watchHealth(request);
    const queued = await page.request.post(`/api/sheets/${sheet?.id}/process`, {
      headers,
    });
    expect([200, 202]).toContain(queued.status());
    await expect
      .poll(
        async () =>
          (await sheetStates(page, project.id)).find((s) => s.id === sheet?.id)?.status,
        { timeout: 150_000, intervals: [1_000] },
      )
      .toBe("failed");
    const { slowest, failures } = await health.stop();

    expect(failures, "health checks that failed").toBe(0);
    expect(slowest, "slowest answer of /api/health (ms)").toBeLessThan(3_000);
    // A sheet that fails costs nothing (US-04 criterion 4).
    expect(await balanceOf(page, email)).toBe(5);
    // Nothing is left half done: the page says so and offers the sheet again.
    await page.reload();
    await expect(page.getByTestId("sheet-card").first()).toContainText(
      copy.process.status.failed,
    );
  });
});
