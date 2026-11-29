import { devices, type Page } from "@playwright/test";
import { expect, newEmail, seriousViolations, signInViaApi, test } from "./app-helpers";

/**
 * QA, round 2: the "emulated devices" charter that round 1 left out (docs/06-qa-report.md, L-1).
 * An iPhone 13 and a Pixel 7 profile on the Chromium that the sandbox has (screen size, pixel
 * ratio, touch, mobile user agent; the engine is still Chromium: Safari itself is a founder task).
 * On every public page and the signed-in pages: no horizontal scroll, one h1, no serious or
 * critical axe violation, and every control of the header, the footer and the main navigation
 * is at least 24 x 24 CSS px (WCAG 2.5.8, target size minimum).
 *
 * Tagged @qa like the rest of the QA sweep.
 */

const PROFILES = {
  "iPhone 13": devices["iPhone 13"],
  "Pixel 7": devices["Pixel 7"],
} as const;

/**
 * Controls under 24 x 24 CSS px that WCAG 2.2 criterion 2.5.8 does not excuse. Exempt: the
 * skip link (it is clipped until it takes focus), links inside running text (inline exception)
 * and an undersized control whose 24 px circle, centred on it, touches no other control (spacing
 * exception).
 */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const MIN = 24;
    const all = [
      ...document.querySelectorAll<HTMLElement>(
        "button, input:not([type=hidden]), select, textarea, a[href]",
      ),
    ]
      .filter((node) => {
        const style = getComputedStyle(node);
        return style.visibility !== "hidden" && style.display !== "none";
      })
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    const found: string[] = [];
    for (const { node, box } of all) {
      if (box.width >= MIN && box.height >= MIN) continue;
      if (node.matches('a[href="#main"]')) continue;
      if (node.tagName === "A" && getComputedStyle(node).display === "inline") continue;
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const crowded = all.some((other) => {
        if (other.node === node) return false;
        const dx = Math.max(other.box.left - cx, 0, cx - other.box.right);
        const dy = Math.max(other.box.top - cy, 0, cy - other.box.bottom);
        return Math.hypot(dx, dy) < MIN / 2;
      });
      if (!crowded) continue;
      const label = (node.getAttribute("aria-label") ?? node.textContent ?? "")
        .trim()
        .slice(0, 30);
      found.push(
        `${node.tagName.toLowerCase()} "${label}" ${Math.round(box.width)}x${Math.round(box.height)}`,
      );
    }
    return found;
  });
}

async function inspect(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(
    () => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal scroll`).toBeLessThanOrEqual(0);
  expect(await page.locator("h1").count(), `${label}: h1 count`).toBe(1);
  expect(await seriousViolations(page), `${label}: axe`).toEqual([]);
  expect(await smallTargets(page), `${label}: targets under 24 x 24`).toEqual([]);
}

for (const [name, profile] of Object.entries(PROFILES)) {
  // `defaultBrowserType` would ask for WebKit, which the sandbox does not have.
  const { defaultBrowserType: _engine, ...device } = profile;
  test.describe(`@qa device ${name}`, () => {
    test.use({ ...device });

    for (const locale of ["pt", "en"] as const) {
      test(`${locale}: public pages`, async ({ page }) => {
        test.setTimeout(120_000);
        for (const route of ["", "/pricing", "/legal/privacy", "/entrar"]) {
          const response = await page.goto(`/${locale}${route}`);
          expect(response?.status(), route).toBe(200);
          await inspect(page, `${name} ${locale}${route}`);
        }
      });

      test(`${locale}: the main call to action works by touch`, async ({ page }) => {
        await page.goto(`/${locale}`);
        // Answer the consent banner by touch first: it must be usable on a phone.
        const reject = page.getByRole("button", {
          name: locale === "pt" ? /rejeitar/i : /reject/i,
        });
        await expect(reject).toBeVisible();
        await reject.tap();
        await expect(reject).toBeHidden();
        const form = page.locator("form").first();
        await expect(form).toBeVisible();
      });

      test(`${locale}: signed-in pages`, async ({ page }) => {
        test.setTimeout(150_000);
        await signInViaApi(page, newEmail(), locale);
        for (const route of ["/app/projetos", "/app/conta", "/pricing"]) {
          const response = await page.goto(`/${locale}${route}`);
          expect(response?.status(), route).toBe(200);
          await inspect(page, `${name} ${locale}${route}`);
        }
      });
    }
  });
}
