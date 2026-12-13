"use client";

import { IOS_APP_STORE_URL } from "@/lib/ios-app-store";
import { reportStoreTap, type StoreTapSource } from "@/lib/store-tap";
import { cn } from "@/lib/utils";

/**
 * Link to Cityfil on the App Store, drawn like Apple's badge: black, the Apple mark, two lines.
 * Sized as the Strava connect button (237 × 48) so the two stack without a step between them; a capsule like every
 * other button. The wording is Apple's own for each language.
 */
const BADGE_COPY = {
  en: { label: "Download on the App Store", top: "Download on the" },
  fr: { label: "Télécharger dans l'App Store", top: "Télécharger dans l'" },
} as const;

export function AppStoreButton({
  className,
  locale = "en",
  source,
}: {
  className?: string;
  locale?: keyof typeof BADGE_COPY;
  /** The page showing the button, so taps can be counted per page (ADR 0061). */
  source: StoreTapSource;
}) {
  const copy = BADGE_COPY[locale];
  return (
    <a
      href={IOS_APP_STORE_URL}
      aria-label={copy.label}
      onClick={() => reportStoreTap({ source, locale })}
      className={cn(
        "flex h-12 w-[237px] items-center justify-center gap-2.5 rounded-full border border-white/25 bg-black text-white",
        "transition-[filter,transform] duration-150 ease-out hover:brightness-125 active:scale-[0.97]",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-7 fill-current" aria-hidden="true">
        <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
      </svg>
      <span className="flex flex-col text-left leading-none">
        <span className="text-[0.625rem] font-medium tracking-wide">{copy.top}</span>
        <span className="text-xl font-semibold tracking-tight">App Store</span>
      </span>
    </a>
  );
}
