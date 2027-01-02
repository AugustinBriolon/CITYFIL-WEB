# 118. Answer where to run and how hilly it is

Date: 2027-01-02

## Status

Accepted. Completes [ADR 0037](0037-public-city-pages.md), [ADR 0038](0038-suggested-city-loops-and-route-generator.md) and
[ADR 0116](0116-one-sitemap-per-page-family-and-nearest-cities-apart.md).

## Context

Google now keeps most of the city and loop pages it has read, so the work moves from being indexed to being chosen. Loop
pages were thin: a length, a map, a list of streets. City titles spoke of kilometres of streets where people ask where to
run. People also search "courir autour de moi", which no page answered. And the copy broke French for 92 cities
("Courir à Le Havre") and for every name starting with a vowel ("les rues de Arles"), in titles included.

## Decision

- **Loops say how much they climb**, from IGN's free height service, sampled every 50 m, with rises under 3 m ignored as
  noise; how long they take at 6 and 5 min/km; and link the same distance in the eight nearest cities. The climb is asked
  once per loop and kept a year. When IGN does not answer, the page shows without it and nothing is kept.
- **Half the cities, those with an even id, try another search snippet**: "Où courir à Tarbes : parcs et parcours de 5,
  10 et 15 km". To be read in Search Console at four weeks, page by page; the better one then goes everywhere.
- **The loop generator answers "autour de moi"**: a button picks the nearest mapped city. The cities' centres are sent to
  the browser and compared there, so the visitor's position never leaves it.
- **City names follow French rules** after "à" and "de" (`toCity`, `ofCity`).
- **The sitemap leaves out the départements whose page is `noindex`**, by the same function as the page.

## Options considered

- **Send the position to the server to find the city**: simpler, but collects a location for no need.
- **Change every title at once**: nothing to compare with, and the December titles do bring clicks.
- **Name the parks a loop crosses**: their outlines are not stored (ADR 0062); left for later.

## Consequences

- One request to IGN per loop page, spread over crawls. Loops outside France show no climb.
- Loop pages are all dated 2 January 2027 at least in the sitemap, the day their content changed.
- The names test leaves H alone: "de Hyères" stays, as no simple rule tells a mute H.
