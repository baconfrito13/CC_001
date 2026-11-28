import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const LOCAL_URL = `http://localhost:${PORT}`;

/**
 * BASE_URL (optional): test an already deployed site instead of a local production build,
 * e.g. `BASE_URL=https://my-product.vercel.app npm run test:smoke`. No server is started.
 * Run only the read-only smoke tests (tests/e2e/smoke.spec.ts) against real deployments:
 * the full suite submits forms and expects the test configuration of the local build.
 */
const REMOTE_URL = process.env.BASE_URL?.trim().replace(/\/+$/, "") || undefined;
const BASE_URL = REMOTE_URL ?? LOCAL_URL;

/**
 * End-to-end tests run against a production build (`next build && next start`).
 *
 * CHROMIUM_PATH (optional): path to a Chromium/Chrome binary to use instead of the browser
 * revision Playwright expects. Needed in sandboxes where only another revision is preinstalled,
 * e.g. CHROMIUM_PATH=/opt/pw-browsers/chromium. In CI, run
 * `npx playwright install --with-deps chromium` and leave it unset.
 */
const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    // Deterministic UI language for the browser; tests that care override it.
    locale: "en-GB",
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: REMOTE_URL
    ? undefined
    : {
        command: `npm run build && npm run start -- --port ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 300_000,
        stdout: "ignore",
        stderr: "pipe",
        env: {
          NEXT_PUBLIC_SITE_URL: BASE_URL,
          // Analytics is enabled for tests that verify consent gating (the script is stubbed).
          NEXT_PUBLIC_ANALYTICS_PROVIDER: "plausible",
          NEXT_PUBLIC_PLAUSIBLE_DOMAIN: "rastoplan.com",
          // `next start` always runs in production mode, where the test adapters (memory data
          // and storage, mock auth and payments, console email) are refused at boot unless this
          // switch is set. Only ever set it here and in local production builds.
          ALLOW_TEST_ADAPTERS: "true",
          // `next start` runs in production mode, where the console adapter must be explicit.
          WAITLIST_ADAPTER: "console",
          // A sheet is processed after the response that queued it, as in production, so the
          // page can be seen going from "Em fila" to "A processar" to "Pronta" (US-04.5).
          PROCESSING_MODE: "after",
          // Hostile PDFs (tests/e2e/qa-t04-hostile-pdf.spec.ts): short limits so the test of a bomb
          // does not wait minutes. The sheets of the other tests take seconds, far below them.
          PDF_INSPECT_SECONDS: "8",
          PROCESSING_BUDGET_SECONDS: "30",
          // Only feeds the CSP connect-src check: the adapters stay `memory` (the default).
          NEXT_PUBLIC_SUPABASE_URL: "https://demo-project.supabase.co",
          // Behave like production for search engines (robots.txt, no noindex).
          NEXT_PUBLIC_INDEXABLE: "true",
        },
      },
});
