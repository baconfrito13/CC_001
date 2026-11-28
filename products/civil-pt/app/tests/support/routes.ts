/**
 * Every page of the application, as a route template under `src/app/[locale]` (the locale prefix
 * is left out). The unit test `tests/unit/routes-covered.test.ts` keeps this list equal to the
 * `page.tsx` files, and the e2e spec `tests/e2e/a11y-routes.spec.ts` opens every one of them in
 * both languages and both colour schemes and runs axe on it: a page added without a place here
 * fails the build, so no route can escape the accessibility gate (docs/05-build.md, S-08).
 */
export const PAGE_ROUTES = [
  "/",
  "/pricing",
  "/legal/[doc]",
  "/entrar",
  "/auth/confirm",
  "/withdraw",
  "/[...rest]",
  "/pagamento-teste",
  "/portal-teste",
  "/app",
  "/app/projetos",
  "/app/projetos/[id]",
  "/app/folhas/[id]",
  "/app/mapa/[id]",
  "/app/conta",
] as const;

export type PageRoute = (typeof PAGE_ROUTES)[number];

/** `src/app/[locale]/(auth)/auth/confirm/page.tsx` becomes `/auth/confirm`. */
export function routeOfPageFile(file: string): string {
  const inside = file
    .replaceAll("\\", "/")
    .replace(/^.*src\/app\/\[locale\]/, "")
    .replace(/\/page\.tsx$/, "")
    .replace(/\/\([^/]+\)/g, "");
  return inside === "" ? "/" : inside;
}
