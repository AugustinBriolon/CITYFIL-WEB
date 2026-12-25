import { describe, expect, it } from "vitest";

import { forAll, type Random } from "@tests/property";

import { citySlugCandidates, departmentCode, isLatinName, slugify } from "./cities/city-slug";
import { rankingWindow, rankRunners } from "./conquest/ranking";
import { rankRunnersByMeters, uniqueStreetMeters } from "./conquest/runner-score";
import { toCoverageShare, toStrictCoverageShare } from "./coverage/street-coverage";
import { formatFacingPoint, nudgeSpin, pushSpin, SPIN, stepSpin, wrapLongitude, type Spin } from "./globe/spin";
import { hostRedirect } from "./hosts/host-routing";
import { visitorUrl } from "./hosts/visitor-url";
import { visualOrder } from "./og/visual-order";
import { turnType } from "./coverage/run-plan-route";
import { newSavedRouteSchema } from "./routes/saved-route";
import { satelliteViewUrl } from "./streets/street-report";

/** Properties for the pure fixes outside the planner; each block names the fix commits it guards. */

const RUNS = 300;

const LETTERS = ["a", "é", "œ", "Æ", "ç", "Z", "-", " ", "'", "9", "ß", "ø", "서", "م", "ж", "ı", "́"];
const word = (random: Random, alphabet = LETTERS) =>
  Array.from({ length: random.int(0, 14) }, () => random.pick(alphabet)).join("");
const userId = (random: Random) => `u${random.int(0, 30)}`;

describe("city slugs (93f058b)", () => {
  it("are lowercase ASCII words joined by single hyphens, and stable", () => {
    forAll(
      RUNS,
      (random) => word(random),
      (name) => {
        const slug = slugify(name);
        expect(slug).toMatch(/^([a-z0-9]+(-[a-z0-9]+)*)?$/);
        expect(slugify(slug)).toBe(slug);
      },
    );
  });

  it("offer distinct, non-empty candidates ending in an id no other city shares", () => {
    forAll(
      RUNS,
      (random) => ({
        name: word(random),
        inseeCode: random.pick([null, "92025", "2A004", "97411", "abc", ""]),
        osmRelationId: random.int(1, 9_999_999),
      }),
      (city) => {
        const candidates = citySlugCandidates(city);
        expect(new Set(candidates).size).toBe(candidates.length);
        expect(candidates.at(-1)).toMatch(new RegExp(`${city.osmRelationId}$`));
        // A name in another script never yields a slug that reads like a different word.
        if (!isLatinName(city.name)) expect(candidates).toEqual([`ville-${city.osmRelationId}`]);
      },
    );
  });

  it("read the département as a prefix of a valid INSEE code only", () => {
    forAll(
      RUNS,
      (random) => word(random, ["0", "1", "2", "7", "9", "A", "B", "x"]),
      (code) => {
        const department = departmentCode(code);
        if (department != null) expect(code.startsWith(department)).toBe(true);
      },
    );
  });
});

describe("rankings (c7fdd48, 1161226)", () => {
  const runners = (random: Random) => {
    const seen = new Map<string, number>();
    for (let index = random.int(0, 12); index > 0; index--) seen.set(userId(random), random.float(-50, 5_000));
    return [...seen].map(([id, coveredMeters]) => ({ userId: id, coveredMeters }));
  };

  it("rank every runner once, 1..n, by share between 0 and 1, whatever the input order", () => {
    forAll(
      RUNS,
      (random) => ({ list: runners(random), total: random.pick([0, -1, 1_000, 4_000]) }),
      ({ list, total }) => {
        const ranked = rankRunners(list, total);
        expect(ranked.map((runner) => runner.rank)).toEqual(ranked.map((_, index) => index + 1));
        expect(ranked.every((runner) => runner.share > 0 && runner.share <= 1)).toBe(true);
        for (let index = 1; index < ranked.length; index++) {
          expect(ranked[index - 1]!.share).toBeGreaterThanOrEqual(ranked[index]!.share);
        }
        expect(rankRunners([...list].reverse(), total)).toEqual(ranked);
      },
    );
  });

  it("always place the viewer, and count only runners who ran", () => {
    forAll(
      RUNS,
      (random) => ({
        list: runners(random),
        viewer: { userId: userId(random), coveredMeters: random.float(0, 3_000) },
      }),
      ({ list, viewer }) => {
        const window = rankingWindow(list, viewer, 4_000, 3);
        expect(window.you.userId).toBe(viewer.userId);
        const listed = list.some((runner) => runner.userId === viewer.userId);
        const everyone = listed ? list : [...list, viewer];
        expect(window.total).toBe(everyone.filter((runner) => runner.coveredMeters > 0).length);
        expect(window.you.rank).toBeLessThanOrEqual(window.total + (window.you.share > 0 ? 0 : 1));
        expect(window.top.length).toBeLessThanOrEqual(3);

        const board = rankRunnersByMeters(
          list.map(({ userId: id, coveredMeters }) => ({ userId: id, meters: coveredMeters })),
          viewer.userId,
          3,
        );
        expect(board.you.userId).toBe(viewer.userId);
        expect(board.you.rank).toBeGreaterThanOrEqual(1);
        expect(board.you.rank).toBeLessThanOrEqual(board.total + (board.you.meters > 0 ? 0 : 1));
      },
    );
  });

  it("never let a negative city take metres off a runner (ADR 0044)", () => {
    forAll(
      RUNS,
      (random) =>
        Array.from({ length: random.int(0, 8) }, (_, areaId) => ({ areaId, coveredMeters: random.float(-500, 900) })),
      (cities) => {
        expect(uniqueStreetMeters(cities)).toBeGreaterThanOrEqual(0);
        expect(uniqueStreetMeters(cities)).toBeGreaterThanOrEqual(
          Math.max(0, ...cities.map((city) => city.coveredMeters)),
        );
      },
    );
  });
});

describe("coverage shares (9b7df70)", () => {
  it("stay between 0 and 1, and exist only once streets are imported", () => {
    forAll(
      RUNS,
      (random) => ({
        status: random.pick(["pending", "matching", "ready"] as const),
        coveredMeters: random.float(-100, 10_000),
        strictCoveredMeters: random.float(-100, 10_000),
        totalMeters: random.pick([0, -5, random.float(1, 8_000)]),
      }),
      (city) => {
        for (const share of [toCoverageShare(city), toStrictCoverageShare(city)]) {
          if (city.status === "pending" || city.totalMeters <= 0) expect(share).toBeNull();
          else {
            expect(share).toBeGreaterThanOrEqual(0);
            expect(share).toBeLessThanOrEqual(1);
          }
        }
      },
    );
  });
});

describe("turn instructions (307ea68, 0a54523)", () => {
  it("depend on the heading change only modulo a full turn, mirrored left and right", () => {
    const mirror = {
      left: "right",
      right: "left",
      "slight-left": "slight-right",
      "slight-right": "slight-left",
    } as const;
    forAll(
      RUNS,
      (random) => ({ delta: random.float(-720, 720), turns: random.int(-3, 3) }),
      ({ delta, turns }) => {
        const type = turnType(delta);
        expect(turnType(delta + turns * 360)).toBe(type);
        const opposite = turnType(-delta);
        if (type == null || type === "u-turn" || Math.abs(Math.abs(((delta % 360) + 360) % 360) - 180) < 1e-9) return;
        expect(opposite).toBe(mirror[type as keyof typeof mirror]);
      },
    );
  });
});

describe("sign-in globe spin (c0f0c58)", () => {
  it("never turns faster than its cap, however it is pushed or how long a frame lasts", () => {
    forAll(
      RUNS,
      (random) => ({
        pushes: Array.from({ length: random.int(1, 30) }, () => ({
          wheel: random.float(-5_000, 5_000),
          key: random.pick([1, -1] as const),
          seconds: random.pick([0, 1 / 120, 1 / 30, 0.5, 5]),
        })),
      }),
      ({ pushes }) => {
        let spin: Spin = { velocity: SPIN.cruise, target: SPIN.cruise };
        for (const push of pushes) {
          const target =
            push.wheel > 0 === push.key > 0 ? pushSpin(spin.target, push.wheel) : nudgeSpin(spin.target, push.key);
          spin = { ...spin, target };
          spin = stepSpin(spin, push.seconds);
          expect(Math.abs(spin.target)).toBeLessThanOrEqual(SPIN.max + 1e-9);
          expect(Math.abs(spin.velocity)).toBeLessThanOrEqual(SPIN.max + 1e-9);
        }
      },
    );
  });

  it("is the same at 30 or 120 frames a second", () => {
    forAll(
      RUNS,
      (random) => ({ velocity: random.float(-120, 120), target: random.float(-120, 120) }),
      (spin) => {
        let fast = spin;
        for (let frame = 0; frame < 4; frame++) fast = stepSpin(fast, 1 / 120);
        const slow = stepSpin(spin, 1 / 30);
        expect(fast.velocity).toBeCloseTo(slow.velocity, 9);
        expect(fast.target).toBeCloseTo(slow.target, 9);
      },
    );
  });

  it("keeps any longitude within -180..180 and writes it as a place", () => {
    forAll(
      RUNS,
      (random) => ({ lat: random.float(-90, 90), lng: random.float(-1e6, 1e6) }),
      ({ lat, lng }) => {
        const wrapped = wrapLongitude(lng);
        expect(wrapped).toBeGreaterThanOrEqual(-180);
        expect(wrapped).toBeLessThan(180);
        expect(formatFacingPoint(lat, lng)).toMatch(/^\d+\.\d\d° [NS] · \d+\.\d\d° [EW]$/);
      },
    );
  });
});

describe("hosts (aeffeed, 41d2baf)", () => {
  const paths = [
    "/",
    "/globe",
    "/plan/x",
    "/login",
    "/privacy",
    "/support",
    "/fr/courir",
    "/nope",
    "/opengraph-image",
    "/admin",
  ];

  it("redirect only the two production hosts, never to an unknown host, and never in a loop", () => {
    forAll(
      RUNS,
      (random) => ({
        host: random.pick(["app.cityfil.run", "cityfil.run", "www.cityfil.run", "preview.vercel.app", "localhost"]),
        path: random.pick(paths) + random.pick(["", "/deep", "?q=1"]),
        appHost: random.pick([undefined, "app.cityfil.run", "cityfil.run"]),
      }),
      ({ host, path, appHost }) => {
        const target = hostRedirect(new URL(`https://${host}${path}`), appHost);
        if (target == null) return;
        expect(appHost).toBe("app.cityfil.run");
        expect(["app.cityfil.run", "cityfil.run", "www.cityfil.run"]).toContain(target.hostname);
        expect(hostRedirect(target, appHost)).toBeNull();
      },
    );
  });

  // Proof by exhaustion: every host, every page prefix with and without a sub-path, every APP_HOST setting.
  it("never send a request round in a loop, on any host, path or setting", () => {
    const hosts = ["app.cityfil.run", "cityfil.run", "www.cityfil.run", "preview.vercel.app", "localhost"];
    const prefixes = ["/", "/fr", "/privacy", "/support", "/compare", "/run-every-street", "/invite", "/share"];
    const appPrefixes = ["/login", "/globe", "/plan", "/account", "/settings", "/admin", "/opengraph-image", "/nope"];
    for (const appHost of [undefined, "app.cityfil.run", "cityfil.run", "app.example.org"]) {
      for (const host of [...hosts, "app.example.org", "example.org"]) {
        for (const prefix of [...prefixes, ...appPrefixes]) {
          for (const suffix of ["", "/x", "-x"]) {
            let url = new URL(`https://${host}${prefix === "/" ? "" : prefix}${suffix}`);
            for (let hop = 0; hop < 3; hop++) url = hostRedirect(url, appHost) ?? url;
            expect(hostRedirect(url, appHost)).toBeNull();
          }
        }
      }
    }
  });

  it("read the visitor's host from the proxy headers, keeping only http or https", () => {
    forAll(
      RUNS,
      (random) => ({
        host: random.pick([null, "cityfil.run", "app.cityfil.run:8443", "localhost:3000"]),
        proto: random.pick([null, "http", "https", "https, http", "javascript", "ftp"]),
        path: random.pick(["/", "/globe?x=1", "/fr/courir/paris"]),
      }),
      ({ host, proto, path }) => {
        const headers = new Headers();
        if (host) headers.set("host", host);
        if (proto) headers.set("x-forwarded-proto", proto);
        const url = visitorUrl(new Request(`http://localhost:8080${path}`, { headers }));
        expect(["http:", "https:"]).toContain(url.protocol);
        expect(url.host).toBe(host ?? "localhost:8080");
        expect(url.pathname + url.search).toBe(path);
      },
    );
  });
});

describe("share card text (d436c44)", () => {
  it("only reorders right-to-left words, keeping every word", () => {
    forAll(
      RUNS,
      (random) => word(random, ["م", "ح", "د", " ", "a", "ש", "1", "-"]),
      (text) => {
        const shown = visualOrder(text);
        expect(shown.split(/\s+/).filter(Boolean).sort()).toEqual(text.split(/\s+/).filter(Boolean).sort());
        if (/[A-Za-z]/.test(text)) expect(shown).toBe(text);
        expect(visualOrder(shown).trim().split(/\s+/)).toEqual(text.trim().split(/\s+/));
      },
    );
  });
});

describe("saved routes (99ee281)", () => {
  it("refuse a plan past the point cap however it is split into streets", () => {
    forAll(
      40,
      (random) => {
        const lines = random.int(1, 6);
        const perLine = Math.ceil(20_001 / lines);
        return { lines, perLine };
      },
      ({ lines, perLine }) => {
        const line = Array.from({ length: perLine }, (_, index) => [2 + index * 1e-6, 48] as [number, number]);
        const plan = {
          streets: {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { kind: "route" },
                geometry: { type: "MultiLineString", coordinates: Array(lines).fill(line) },
              },
            ],
          },
        };
        const route = {
          areaId: 1,
          cityName: "X",
          name: "Y",
          pathMeters: 1,
          targetMeters: 0,
          shareGain: 0,
          loop: false,
          plan,
        };
        expect(newSavedRouteSchema.safeParse(route).success).toBe(false);
      },
    );
  });
});

describe("street reports (6630a68)", () => {
  it("send only the tapped coordinates to the satellite view", () => {
    forAll(
      RUNS,
      (random) => ({ lat: random.float(-90, 90), lng: random.float(-180, 180) }),
      (point) => {
        const url = new URL(satelliteViewUrl(point));
        expect(url.hostname).toBe("www.google.com");
        expect(url.searchParams.get("q")).toBe(`${point.lat},${point.lng}`);
        expect([...url.searchParams.keys()].sort()).toEqual(["ll", "q", "t", "z"]);
      },
    );
  });
});
