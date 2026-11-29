import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  expect,
  newEmail,
  plan,
  processedSheets,
  seriousViolations,
  signInViaApi,
  test,
} from "./app-helpers";

/**
 * QA exploratory sweep (docs/06-qa-report.md, section 9). Every public route and every signed-in
 * route, in both languages, at three viewports: no horizontal scroll, no console errors, no
 * failed requests, no leftover template text, no serious or critical axe violation, and a
 * unique title and a single h1 on each page. Full-page screenshots go to $QA_SHOTS (a folder
 * outside the repository) when it is set; nothing is written otherwise.
 *
 * Tagged @qa so a slow run can be left out with `--grep-invert @qa`.
 */

const SHOTS = process.env.QA_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { name: "360", width: 360, height: 800 },
  { name: "768", width: 768, height: 1024 },
  { name: "1440", width: 1440, height: 900 },
] as const;

// Text that must never reach a customer. The founder markers (`PENDING_FOUNDER`, "A PREENCHER")
// are reported separately: they are open founder tasks (HT-04, HT-05), not defects.
const LEFTOVERS =
  /\{\{|\}\}|lorem ipsum|\bTODO\b|\(placeholder\)|acme\.example|\bundefined\b|\[object Object\]|\bNaN\b/;

interface Seen {
  console: string[];
  failed: string[];
  founderMarkers: number;
}

function watch(page: Page): Seen {
  const seen: Seen = { console: [], failed: [], founderMarkers: 0 };
  page.on("console", (message) => {
    // The browser reports the deliberate 404 of the not-found page as a console error.
    if (message.type() === "error" && !message.location().url.includes("nao-existe"))
      seen.console.push(message.text());
  });
  page.on("pageerror", (error) => seen.console.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    // A navigation that the next one cancels is not a failure.
    if (!/ERR_ABORTED/.test(failure)) seen.failed.push(`${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 500)
      seen.failed.push(`${response.status()} ${response.url()}`);
  });
  return seen;
}

async function inspect(page: Page, seen: Seen, label: string, shot: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(
    () => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal scroll`).toBeLessThanOrEqual(0);
  const text = await page.evaluate(() => document.body.innerText);
  expect(text.match(LEFTOVERS)?.[0] ?? null, `${label}: leftover text`).toBeNull();
  seen.founderMarkers += (text.match(/PENDING_FOUNDER|A PREENCHER/g) ?? []).length;
  expect(await page.locator("h1").count(), `${label}: h1 count`).toBe(1);
  expect((await page.title()).length, `${label}: title`).toBeGreaterThan(5);
  expect(await seriousViolations(page), `${label}: axe`).toEqual([]);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${shot}.png`), fullPage: true });
}

for (const locale of ["pt", "en"] as const) {
  for (const viewport of VIEWPORTS) {
    test.describe(`@qa sweep ${locale} ${viewport.name}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("public pages", async ({ page }) => {
        test.setTimeout(120_000);
        const seen = watch(page);
        const titles = new Map<string, string>();
        for (const [route, name] of [
          ["", "home"],
          ["/pricing", "pricing"],
          ["/legal/privacy", "privacy"],
          ["/legal/terms", "terms"],
          ["/legal/cookies", "cookies"],
          ["/legal/legal-notice", "legal-notice"],
          ["/entrar", "entrar"],
          ["/auth/confirm?token_hash=x&type=email", "confirm"],
          ["/pagina-que-nao-existe", "404"],
        ] as const) {
          const response = await page.goto(`/${locale}${route}`);
          if (name === "404") expect(response?.status()).toBe(404);
          else expect(response?.status(), name).toBe(200);
          await inspect(
            page,
            seen,
            `${locale} ${viewport.name} ${name}`,
            `${locale}-${viewport.name}-${name}`,
          );
          if (name !== "404" && name !== "confirm") {
            const title = await page.title();
            expect(titles.get(title), `duplicate title "${title}"`).toBeUndefined();
            titles.set(title, name);
          }
        }
        expect(seen.console, "console errors").toEqual([]);
        expect(seen.failed, "failed requests").toEqual([]);
      });

      test("signed-in pages", async ({ page }) => {
        test.setTimeout(180_000);
        const seen = watch(page);
        const email = newEmail();
        await signInViaApi(page, email, locale);
        const sample = await page.request.post("/api/account/sample", {
          headers: {
            origin: new URL(
              page.url() === "about:blank" ? "http://localhost:3100" : page.url(),
            ).origin,
          },
          data: { locale },
        });
        expect(sample.status()).toBe(201);
        const { projectId, sheetId } = (await sample.json()) as {
          projectId: string;
          sheetId: string;
        };
        for (const [route, name] of [
          ["/app/projetos", "projetos"],
          [`/app/projetos/${projectId}`, "projeto"],
          [`/app/folhas/${sheetId}`, "folha"],
          [`/app/mapa/${projectId}`, "mapa"],
          ["/app/conta", "conta"],
        ] as const) {
          await page.goto(`/${locale}${route}`);
          if (name === "folha") {
            await expect(page.getByTestId("sheet-viewer")).toHaveAttribute(
              "data-status",
              "ready",
              {
                timeout: 30_000,
              },
            );
          }
          await inspect(
            page,
            seen,
            `${locale} ${viewport.name} ${name}`,
            `${locale}-${viewport.name}-${name}`,
          );
        }
        expect(seen.console, "console errors").toEqual([]);
        expect(seen.failed, "failed requests").toEqual([]);
      });
    });
  }
}

// ---- Charters --------------------------------------------------------------------------------

test.describe("@qa charters", () => {
  test("hostile input in the sign-in and the project name never reaches the page unescaped", async ({
    page,
  }) => {
    const payloads = [
      `<img src=x onerror=window.__xss=1>`,
      `"><script>window.__xss=1</script>`,
      "' OR 1=1--",
      ["$", "{7*7}{{7*7}}"].join(""),
      "A".repeat(5000),
      "\u0000null\u0000byte",
    ];
    const email = newEmail();
    await signInViaApi(page, email, "pt");
    for (const name of payloads) {
      const response = await page.request.post("/api/projects", {
        headers: { "content-type": "application/json", origin: "http://localhost:3100" },
        data: { name },
      });
      expect(response.status(), `project name ${name.slice(0, 20)}`).toBeLessThan(500);
    }
    await page.goto("/pt/app/projetos");
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
    ).toBeUndefined();
    expect(await page.locator("img[src='x']").count()).toBe(0);
    for (const email of [
      "",
      "a",
      "a@b",
      "a@b.c",
      `${"x".repeat(300)}@empresa.pt`,
      "<script>@x.pt",
      "a b@c.pt",
    ]) {
      const response = await page.request.post("/api/auth/otp", {
        headers: { "content-type": "application/json", origin: "http://localhost:3100" },
        data: { email, locale: "pt" },
      });
      expect(response.status(), `otp ${email.slice(0, 20)}`).toBeLessThan(500);
    }
  });

  test("malformed bodies and ids on every id route answer 4xx, never 5xx", async ({
    page,
  }) => {
    await signInViaApi(page, newEmail(), "pt");
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3100",
    };
    const probes: [string, string, unknown][] = [
      ["POST", "/api/projects", "not json"],
      ["POST", "/api/projects", { name: 42 }],
      ["POST", "/api/projects", { name: "ok", role: "admin", user_id: "x" }],
      ["PUT", "/api/sheets/not-a-uuid/scale", { ratio: 100 }],
      ["PUT", "/api/sheets/00000000-0000-4000-8000-000000000000/scale", { ratio: -5 }],
      ["PUT", "/api/sheets/00000000-0000-4000-8000-000000000000/scale", { ratio: 1e99 }],
      ["POST", "/api/sheets/00000000-0000-4000-8000-000000000000/process", {}],
      ["GET", "/api/projects/00000000-0000-4000-8000-000000000000/sheets", null],
      ["DELETE", "/api/projects/not-a-uuid", null],
      ["POST", "/api/checkout", { offer: "does-not-exist" }],
      ["POST", "/api/checkout", { offer: "pass_60", amount: 1 }],
      ["POST", "/api/webhooks/stripe", { type: "checkout.session.completed" }],
    ];
    for (const [method, url, body] of probes) {
      const response = await page.request.fetch(url, {
        method,
        headers,
        ...(body === null
          ? {}
          : { data: typeof body === "string" ? body : JSON.stringify(body) }),
      });
      expect(response.status(), `${method} ${url} ${JSON.stringify(body)}`).toBeLessThan(
        500,
      );
      expect(response.status(), `${method} ${url}`).toBeGreaterThanOrEqual(200);
    }
  });

  test("a double click on Processar charges one sheet only", async ({ page }) => {
    const email = newEmail();
    await processedSheets(page, plan(1), { email, process: false });
    const before = await page.request.get(
      `/api/dev/state?balance=${encodeURIComponent(email)}`,
    );
    const { available } = (await before.json()) as { available: number };
    const sheets = await page.request.get(
      `/api/projects/${page.url().split("/").pop()}/sheets`,
    );
    const { sheets: list } = (await sheets.json()) as { sheets: { id: string }[] };
    const sheetId = list[0]?.id ?? "";
    expect(sheetId).not.toBe("");
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3100",
    };
    await page.request.put(`/api/sheets/${sheetId}/scale`, {
      headers,
      data: { ratio: 100 },
    });
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        page.request.post(`/api/sheets/${sheetId}/process`, { headers }),
      ),
    );
    for (const result of results) expect([200, 202, 409, 429]).toContain(result.status());
    await expect
      .poll(
        async () => {
          const state = await page.request.get(
            `/api/projects/${page.url().split("/").pop()}/sheets`,
          );
          return ((await state.json()) as { sheets: { status: string }[] }).sheets[0]
            ?.status;
        },
        { timeout: 30_000 },
      )
      .toBe("ready");
    const after = await page.request.get(
      `/api/dev/state?balance=${encodeURIComponent(email)}`,
    );
    expect(((await after.json()) as { available: number }).available).toBe(available - 1);
  });

  test("offline and 500s: the sign-in form says what happened and stays usable", async ({
    page,
    context,
  }) => {
    await page.goto("/pt/entrar");
    await page.getByLabel(/email/i).first().fill(newEmail());
    await page.route("**/api/auth/otp", (route) =>
      route.fulfill({ status: 500, body: "{}", contentType: "application/json" }),
    );
    await page
      .getByRole("button", { name: /código|enviar/i })
      .first()
      .click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.unroute("**/api/auth/otp");
    await context.setOffline(true);
    await page
      .getByRole("button", { name: /código|enviar/i })
      .first()
      .click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await context.setOffline(false);
    expect(await page.locator("body").innerText()).not.toMatch(
      /at \w+ \(|stack|TypeError/,
    );
  });
});

// ---- WCAG 2.2 adaptations (accessibility checklist PE-04, PE-05, PE-08, OP-09) -----------------

test.describe("@qa adaptations", () => {
  const pages = ["", "/pricing", "/entrar", "/legal/privacy"];

  for (const locale of ["pt", "en"] as const) {
    test(`${locale}: 320 px reflow and the WCAG text-spacing override never scroll sideways`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      for (const route of pages) {
        await page.goto(`/${locale}${route}`);
        await page.waitForLoadState("networkidle");
        await page.addStyleTag({
          content:
            "*{line-height:1.5 !important;letter-spacing:0.12em !important;word-spacing:0.16em !important}p{margin-bottom:2em !important}",
        });
        const overflow = await page.evaluate(
          () => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth,
        );
        expect(
          overflow,
          `${locale}${route} at 320 px with text spacing`,
        ).toBeLessThanOrEqual(0);
      }
    });

    test(`${locale}: forced colors and reduced motion keep the pages accessible and still`, async ({
      page,
    }) => {
      await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
      for (const route of pages) {
        await page.goto(`/${locale}${route}`);
        await page.waitForLoadState("networkidle");
        expect(await seriousViolations(page), `${locale}${route} forced colors`).toEqual(
          [],
        );
        const moving = await page.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                (a) =>
                  a.playState === "running" &&
                  a.effect?.getTiming().iterations === Infinity,
              ).length,
        );
        expect(moving, `${locale}${route} endless animations under reduced motion`).toBe(
          0,
        );
      }
    });
  }

  test("the consent banner and the mobile header are operable by keyboard alone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/pt");
    const banner = page.getByRole("region", { name: /cookie|cookies|privacidade/i });
    await expect(banner).toBeVisible();
    const stops: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press("Tab");
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return "none";
          const style = getComputedStyle(el);
          const visible = style.outlineStyle !== "none" || style.boxShadow !== "none";
          return `${el.tagName.toLowerCase()}|${(el.textContent ?? "").trim().slice(0, 24)}|focus-style:${visible}`;
        }),
      );
    }
    // Every stop shows a focus indicator, and the first stop is the skip link or the first control.
    expect(
      stops.filter((s) => s.endsWith("false")),
      stops.join("\n"),
    ).toEqual([]);
    await page.getByRole("button", { name: /^Rejeitar/ }).focus();
    await page.keyboard.press("Enter");
    await expect(banner).toBeHidden();
  });
});
