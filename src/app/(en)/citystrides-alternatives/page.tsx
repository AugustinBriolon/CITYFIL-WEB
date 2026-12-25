import type { Metadata } from "next";

import { alternativesCopy } from "@/components/compare/alternatives";
import { AlternativesPage } from "@/components/compare/alternatives-page";
import { ALTERNATIVES_PAIR, pageAlternates } from "@/lib/language-alternates";

export const metadata: Metadata = {
  title: alternativesCopy.en.metaTitle,
  description: alternativesCopy.en.metaDescription,
  alternates: pageAlternates(ALTERNATIVES_PAIR, "en"),
};

export default function EnglishAlternativesPage() {
  return <AlternativesPage locale="en" />;
}
