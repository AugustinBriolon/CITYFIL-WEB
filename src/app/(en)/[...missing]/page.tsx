import { notFound } from "next/navigation";

/**
 * Any path no other route matches is answered 404 (`not-found.tsx` beside the layout), never a redirect:
 * search engines read "unknown address, go home" as a soft 404 and keep coming back for it.
 */
export default function MissingPage() {
  notFound();
}
