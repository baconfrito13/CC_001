import type { Metadata, ResolvedMetadata } from "next";
import { defaultLocale, type Locale, locales, site } from "@/config/site";
import { localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/** Canonical URL + hreflang alternates (including x-default) for a page path like "/pricing". */
export function buildAlternates(
  locale: Locale,
  path = "",
): NonNullable<Metadata["alternates"]> {
  const languages: Record<string, string> = {};
  for (const code of locales) {
    languages[localeMeta[code].hreflang] = `${site.url}${localizedPath(code, path)}`;
  }
  languages["x-default"] = `${site.url}${localizedPath(defaultLocale, path)}`;
  return { canonical: `${site.url}${localizedPath(locale, path)}`, languages };
}

/**
 * Open Graph + Twitter metadata shared by pages. The image is `[locale]/opengraph-image.tsx`.
 *
 * Next.js applies a file-based image to the segment that holds the file, and an `openGraph` (or
 * `twitter`) object set by a page replaces its parent's whole object, images included (D-006,
 * SE-30: pricing and the legal pages were shared without a picture). A page below `[locale]`
 * therefore passes `await parent` from its `generateMetadata`, and the images the layout resolved
 * (URL with its content hash, type, size and alt) are carried over unchanged. The home page sits in
 * the segment of the file and needs no `parent`.
 */
export function buildSocialMetadata(
  locale: Locale,
  path: string,
  title: string,
  description: string,
  parent?: Pick<ResolvedMetadata, "openGraph" | "twitter">,
): Pick<Metadata, "openGraph" | "twitter"> {
  const images = parent?.openGraph?.images;
  const twitterImages = parent?.twitter?.images;
  return {
    openGraph: {
      type: "website",
      siteName: site.name,
      title,
      description,
      url: `${site.url}${localizedPath(locale, path)}`,
      locale: localeMeta[locale].ogLocale,
      alternateLocale: locales
        .filter((l) => l !== locale)
        .map((l) => localeMeta[l].ogLocale),
      ...(images?.length ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(twitterImages?.length ? { images: twitterImages } : {}),
    },
  };
}
