# 110. Find cities abroad at any admin level

Date: 2027-01-01

## Status

Accepted. Extends the city lookup of [ADR 0008](0008-street-coverage-from-osm-with-postgis.md).

## Context

A runner's city was an OpenStreetMap boundary of `admin_level` 8, France's communes. Other countries number theirs
differently: Dublin, Stockholm and Oslo are 7, Munich and Tagbilaran 6, Berlin and Taipei 4. Runs there had no city, no
streets and no percentage. Accepting levels 6 and 7 everywhere had once imported whole départements.

## Decision

- **Level 8 first, as before**, and nothing else in France.
- **Abroad, without one: the most local boundary of level 4 to 7** that Nominatim calls a city, a municipality, a town
  or a part of one. Never a county, a region or a state.
- **No larger than a box of 10,000 km²**: Uppsala's municipality passes, Beijing does not.
- **Neighbourhoods never hold a city back.** Abroad they are ADR 0094's even groups. When a city cannot be cut, its
  page answers without them, and its percentage stands.

## Consequences

- One to two more Nominatim requests for a place abroad, once per place.
- A city has the name its country gives the boundary: "Stockholms kommun".
- Countryside abroad that belongs to a county only (rural Alabama) still has no city.
