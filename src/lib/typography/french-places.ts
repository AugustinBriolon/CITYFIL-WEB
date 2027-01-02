/** "Le Havre" and "Les Ulis" merge their article with the preposition before it; "La Ciotat" and "L'Union" keep theirs. */
const ARTICLE = /^(Le|Les) (?=\S)/;
/** A vowel sound takes "d'"; a Y only before a consonant ("d'Yvetot", "de Yutz"). H is left alone: no rule tells "d'Hyères" from "de Ham". */
const ELIDED = /^(?:[aeiouàâäéèêëîïôöùûüœæ]|y[^aeiouàâäéèêëîïôöùûüœæ])/i;

/** "à Tarbes", "au Havre", "aux Ulis". */
export function toCity(name: string): string {
  const article = ARTICLE.exec(name)?.[1];
  if (!article) return `à ${name}`;
  return `${article === "Le" ? "au" : "aux"} ${name.slice(article.length + 1)}`;
}

/** "de Tarbes", "d'Arles", "du Havre", "des Ulis". */
export function ofCity(name: string): string {
  const article = ARTICLE.exec(name)?.[1];
  if (article) return `${article === "Le" ? "du" : "des"} ${name.slice(article.length + 1)}`;
  return ELIDED.test(name) ? `d'${name}` : `de ${name}`;
}
