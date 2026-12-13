import Link from "next/link";

import { PROSE_BODY, PROSE_LINK, PROSE_MAIN } from "@/components/app/prose";

export const metadata = { title: "Page not found" };

/** The 404 page of every unknown address: no dead end, the two home pages are one tap away. */
export default function NotFound() {
  return (
    <main className={PROSE_MAIN}>
      <h1 className="text-4xl font-semibold tracking-tight">This page does not exist.</h1>
      <p className={PROSE_BODY}>
        <Link href="/" className={PROSE_LINK}>
          Back to Cityfil
        </Link>
        {" · "}
        <Link href="/fr" className={PROSE_LINK} lang="fr">
          Retour à Cityfil
        </Link>
      </p>
    </main>
  );
}
