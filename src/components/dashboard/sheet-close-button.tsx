import { X } from "lucide-react";

import { SheetIconButton, type SheetIconButtonProps } from "./sheet-icon-button";

/** The round close control of the globe's panels. */
export function SheetCloseButton(props: Pick<SheetIconButtonProps, "label" | "onClick" | "autoFocus">) {
  return <SheetIconButton icon={X} {...props} />;
}
