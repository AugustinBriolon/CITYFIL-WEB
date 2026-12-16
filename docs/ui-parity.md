# Web and iOS parity

The iOS app (`../CITYFIL-IOS`) is the design source of truth. This page lists where the web differs, and what
is decided for each gap. Measured on 2026-12-04 against iOS 2.2.0 (16) and web `main` at `2044ad1`.

## Baseline of the public home page

| Measure                  | Value                                  |
| ------------------------ | -------------------------------------- |
| Sections                 | 4, English only                        |
| Screenshots shown        | 3                                      |
| Scripts on the page      | 14 files, 292 kB gzipped               |
| HTML                     | 12 kB                                  |
| Animation                | one staggered fade                     |
| App Store taps per visit | not measured: no analytics on the site |

## Tokens

| Token                | iOS (`Theme.swift`)               | Web before                       | Decision                                          |
| -------------------- | --------------------------------- | -------------------------------- | ------------------------------------------------- |
| Ember (yours)        | `#FF8A3D`                         | `oklch(0.74 0.17 50)`            | Aligned                                           |
| Gold (still to take) | `#FFE08A`                         | `#E8B84A`                        | Aligned                                           |
| Conquered streets    | ember                             | green `#4ADE80`                  | Aligned; green stays for "healthy" dots as `--ok` |
| Route                | `#0A85FF`                         | none                             | Added                                             |
| Heat scale           | blue, purple, pink, orange, cream | cyan, green, yellow, orange, red | Aligned                                           |
| Reveal curve         | `cubic-bezier(0.23, 1, 0.32, 1)`  | same (`EASE_OUT`)                | Already equal                                     |
| Settle durations     | 0.25 s, 0.35 s, 0.7 s, 0.8 s      | per component                    | Align in the UI pass                              |
| Card radius          | 22 to 26 pt                       | 10 px (`--radius`)               | Align in the UI pass                              |
| Main action          | ember capsule, 54 pt high         | rounded rectangle                | Align in the UI pass                              |
| Big numbers          | rounded, heavy, tabular           | Geist, semibold                  | Align in the UI pass                              |
| Panels               | Liquid Glass                      | `glass-panel` blur               | Keep: closest web equivalent                      |

## Screens

| iOS screen                          | Web today                          | Decision                                     |
| ----------------------------------- | ---------------------------------- | -------------------------------------------- |
| Sign-in over a live map             | `/login` over the globe            | Keep, restyle                                |
| Home sheet: kilometres and cities   | `/globe` stats panel and city list | Keep, restyle                                |
| City sheet: share, bar, legend      | City detail panel                  | Keep, restyle                                |
| Layer toggles                       | Layer controls                     | Keep, colors aligned                         |
| Generated route (loop or one way)   | missing                            | Add: `/plan`, saved to the profile           |
| Saved routes, all or one city's     | Panel on `/globe`, list on `/plan` | Same on both: shape, name, length (ADR 0074) |
| Hand-drawn route                    | missing                            | Out of scope: no walking router on the web   |
| Run recording, voice, Live Activity | missing                            | Out of scope: phone only                     |
| City boards, podium, titles         | invite and share pages only        | Out of scope for this pass                   |
| Settings and privacy                | `/account`                         | Keep, restyle                                |
| French and English                  | English only                       | Public home page gets French                 |
