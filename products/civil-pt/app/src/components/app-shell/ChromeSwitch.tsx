"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** `/pt/app`, `/en/app/projetos/…`: the signed-in area, which has its own header. */
const APP_AREA = /^\/[a-z]{2}\/app(\/|$)/;

/**
 * The marketing header (anchors to the landing sections, "Pedir demonstração") makes no sense
 * inside the signed-in area, which brings its own (`AppHeader`). The root layout hands the
 * marketing header over as a prop; this component decides, from the address, whether to show it.
 * The pathname is known during server rendering, so there is no flash.
 */
export function ChromeSwitch({ header }: { header: ReactNode }) {
  const pathname = usePathname() ?? "";
  return APP_AREA.test(pathname) ? null : header;
}
