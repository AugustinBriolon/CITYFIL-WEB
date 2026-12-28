import Image from "next/image";

import { cn } from "@/lib/utils";

export type CityfilLogoProps = {
  className?: string;
};

/** The app icon, with the bolder road lines that stay sharp at small sizes. The name beside it says what it is. */
export function CityfilMark({ className }: { className?: string }) {
  return <Image src="/brand/cityfil/app-icon-small.svg" alt="" width={28} height={28} className={className} />;
}

export function CityfilLogo({ className }: CityfilLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <CityfilMark className="size-7" />
      <span>Cityfil</span>
    </span>
  );
}
