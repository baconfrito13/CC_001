import Link from "next/link";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { Logo } from "@/components/Logo";
import { container } from "@/components/ui";
import { type Locale, locales, site } from "@/config/site";
import type { Dictionary } from "@/content";
import { authCopy } from "@/content/app/auth";
import { fill } from "@/lib/format";
import { localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";
import { SignOutButton } from "./SignOutButton";

/** The header of the signed-in area: where you are, who you are, and how to leave. */
export function AppHeader({
  locale,
  dict,
  email,
}: {
  locale: Locale;
  dict: Dictionary;
  email: string;
}) {
  const copy = authCopy[locale].shell;
  const home = localizedPath(locale, "/app");

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div
        className={`${container} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3`}
      >
        <Link
          href={home}
          aria-label={fill(dict.a11y.homeLink, { name: site.name })}
          className="rounded-md"
        >
          <Logo />
        </Link>

        <nav aria-label={copy.nav} className="order-3 w-full md:order-none md:w-auto">
          <ul className="-mx-2 flex items-center gap-1 text-sm font-medium">
            <li>
              <Link
                href={localizedPath(locale, "/app/projetos")}
                className="inline-flex min-h-9 items-center rounded-md px-2 hover:text-brand hover:underline hover:underline-offset-4"
              >
                {copy.projects}
              </Link>
            </li>
            <li>
              <Link
                href={localizedPath(locale, "/app/conta")}
                className="inline-flex min-h-9 items-center rounded-md px-2 hover:text-brand hover:underline hover:underline-offset-4"
              >
                {copy.account}
              </Link>
            </li>
          </ul>
        </nav>

        <div className="flex flex-wrap items-center gap-3">
          <LocaleSwitcher
            current={locale}
            label={dict.a11y.languageNav}
            options={locales.map((code) => ({
              code,
              label: localeMeta[code].label,
              htmlLang: localeMeta[code].htmlLang,
            }))}
          />
          <span className="max-w-48 truncate text-sm text-muted-foreground" title={email}>
            {fill(copy.signedInAs, { email })}
          </span>
          <SignOutButton
            label={copy.signOut}
            pendingLabel={copy.signingOut}
            redirectTo={localizedPath(locale, "/entrar")}
          />
        </div>
      </div>
    </header>
  );
}
