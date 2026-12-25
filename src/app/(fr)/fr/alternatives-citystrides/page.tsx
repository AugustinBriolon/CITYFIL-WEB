import type { Metadata } from "next";

import { alternativesCopy } from "@/components/compare/alternatives";
import { AlternativesPage } from "@/components/compare/alternatives-page";
import { ALTERNATIVES_PAIR, pageAlternates } from "@/lib/language-alternates";

export const metadata: Metadata = {
  title: alternativesCopy.fr.metaTitle,
  description: alternativesCopy.fr.metaDescription,
  alternates: pageAlternates(ALTERNATIVES_PAIR, "fr"),
};

export default function FrenchAlternativesPage() {
  return <AlternativesPage locale="fr" />;
}
