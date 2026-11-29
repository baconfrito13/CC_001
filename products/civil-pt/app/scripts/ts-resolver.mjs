/**
 * Module resolution hook for scripts that run the app's TypeScript sources with
 * `node --experimental-strip-types`. Sources import the way the bundler allows:
 *   - extensionless relative imports (`./errors`): tries `<specifier>.ts`, then `/index.ts`;
 *   - the `@/` alias of tsconfig.json: `@/lib/engine` is `src/lib/engine(.ts|/index.ts)`.
 */
const SRC = new URL("../src/", import.meta.url);
/** A real file extension: `sample-data.generated` has none, it is a TypeScript file's name. */
const EXTENSION = /\.(?:[cm]?[jt]s|json|css|node|wasm)$/i;

async function tryTypeScript(url, context, nextResolve) {
  for (const candidate of [`${url}.ts`, `${url}/index.ts`]) {
    try {
      return await nextResolve(candidate, context);
    } catch {
      // Not this one: try the next candidate.
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  // `server-only` throws outside a React Server Components build: a script is server code.
  if (specifier === "server-only") {
    return { url: "data:text/javascript,export {}", shortCircuit: true };
  }
  if (specifier.startsWith("@/") && !EXTENSION.test(specifier)) {
    const found = await tryTypeScript(
      new URL(specifier.slice(2), SRC).href,
      context,
      nextResolve,
    );
    if (found) return found;
  }
  if (/^\.{1,2}\//.test(specifier) && !EXTENSION.test(specifier) && context.parentURL) {
    const found = await tryTypeScript(
      new URL(specifier, context.parentURL).href,
      context,
      nextResolve,
    );
    if (found) return found;
  }
  return nextResolve(specifier, context);
}
