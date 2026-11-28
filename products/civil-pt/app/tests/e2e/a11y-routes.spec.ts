import { expect, type Page } from "@playwright/test";
import { PAGE_ROUTES } from "../support/routes";
import {
  newEmail,
  seriousViolations,
  signInViaApi,
  T,
  test,
  wcagViolations,
} from "./app-helpers";
import { chooseOffer, endTrial, payOnTestPage } from "./billing-helpers";

/**
 * Axe on every page of the application (docs/05-build.md, S-08): public and signed-in, both
 * languages, light and dark. The routes come from tests/support/routes.ts, which a unit test
 * keeps equal to the `page.tsx` files; this spec fails if it did not open one of them.
 * Zero serious or critical violations of WCAG 2.2 AA and best practice.
 */

const LOCALES = ["pt", "en"] as const;

async function clean(page: Page, what: string) {
  await page.waitForLoadState("networkidle");
  expect(await seriousViolations(page), what).toEqual([]);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`every route, ${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    for (const locale of LOCALES) {
      test(`${locale}: all ${PAGE_ROUTES.length} pages open and have no serious or critical violations`, async ({
        page,
      }) => {
        test.setTimeout(180_000);
        const opened = new Set<string>();
        const visit = async (route: (typeof PAGE_ROUTES)[number], url: string) => {
          await page.goto(url);
          await clean(page, `${scheme} ${url}`);
          opened.add(route);
        };

        // ---- Without a session -------------------------------------------------------------
        await visit("/", `/${locale}`);
        await visit("/pricing", `/${locale}/pricing`);
        for (const doc of ["privacy", "terms", "cookies", "legal-notice"]) {
          await visit("/legal/[doc]", `/${locale}/legal/${doc}`);
        }
        await visit("/entrar", `/${locale}/entrar`);
        await visit("/auth/confirm", `/${locale}/auth/confirm?token_hash=x&type=email`);
        // The online withdrawal exists only for consumers; a B2B product answers 404, which is
        // a page too: the not-found page.
        await visit("/withdraw", `/${locale}/withdraw`);
        await visit("/[...rest]", `/${locale}/esta-pagina-nao-existe`);

        // ---- With a session ----------------------------------------------------------------
        const email = newEmail();
        await signInViaApi(page, email, locale);
        const sample = await page.request.post("/api/account/sample", {
          headers: { origin: new URL(page.url()).origin },
          data: { locale },
        });
        expect(sample.status()).toBe(201);
        const { projectId, sheetId } = (await sample.json()) as {
          projectId: string;
          sheetId: string;
        };

        await visit("/app", `/${locale}/app`);
        await visit("/app/projetos", `/${locale}/app/projetos`);
        await visit("/app/projetos/[id]", `/${locale}/app/projetos/${projectId}`);
        await page.goto(`/${locale}/app/folhas/${sheetId}`);
        await expect(page.getByTestId("sheet-viewer")).toHaveAttribute(
          "data-status",
          "ready",
          { timeout: 30_000 },
        );
        expect(await wcagViolations(page), `${scheme} the review page`).toEqual([]);
        opened.add("/app/folhas/[id]");
        await visit("/app/mapa/[id]", `/${locale}/app/mapa/${projectId}`);
        await visit("/app/conta", `/${locale}/app/conta`);

        // ---- The test-mode pages that stand in for Stripe's --------------------------------
        await endTrial(page, email);
        await chooseOffer(page, "independente", locale);
        await expect(page).toHaveURL(/pagamento-teste/);
        await clean(page, `${scheme} the test payment page`);
        opened.add("/pagamento-teste");
        await payOnTestPage(page, { locale });
        await expect(page).toHaveURL(/\/app\/conta\?pagamento=ok/);
        await expect(page.getByTestId("subscription")).toHaveAttribute(
          "data-status",
          "active",
          { timeout: 15_000 },
        );
        await page
          .getByRole("button", { name: T.billing[locale].account.subscription.manage })
          .click();
        await expect(page).toHaveURL(/portal-teste/);
        await clean(page, `${scheme} the test portal page`);
        opened.add("/portal-teste");

        expect([...opened].sort()).toEqual([...PAGE_ROUTES].sort());
      });
    }
  });
}
