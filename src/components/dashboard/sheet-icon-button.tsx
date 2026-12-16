import type { LucideIcon } from "lucide-react";

export type SheetIconButtonProps = {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  /** Fills the symbol: there is something behind it. */
  filled?: boolean;
  autoFocus?: boolean;
};

/** The round control the phone's sheets use, shared by the globe's panels. */
export function SheetIconButton({ icon: Icon, label, onClick, filled = false, autoFocus }: SheetIconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      autoFocus={autoFocus}
      onClick={onClick}
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-muted-foreground transition-[color,background-color,scale] duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.96] can-hover:hover:bg-white/[0.14] can-hover:hover:text-foreground"
    >
      <Icon className="size-4" fill={filled ? "currentColor" : "none"} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}
