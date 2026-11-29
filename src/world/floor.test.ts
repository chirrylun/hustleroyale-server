import { describe, expect, it } from "vitest";
import { generateFloor, MAP_H, MAP_W } from "./floor.js";
import { buildNav, findPath, nearestWalkable, standable } from "./guild-nav.js";

const layout = (n: number, seed: number) => {
  const f = generateFloor(n, seed);
  return JSON.stringify([f.start, f.exit, f.zones, f.props.length, f.mobs.map((m) => [m.kind, m.x, m.y])]);
};

describe("floor generator", () => {
  it("is big", () => {
    const f = generateFloor(1);
    expect([f.w, f.h]).toEqual([MAP_W, MAP_H]);
    expect(f.w * f.h).toBeGreaterThan(64 * 44 * 2);
  });

  it("gives the same map for the same floor and seed, so a room can share one", () => {
    expect(layout(5, 1234)).toBe(layout(5, 1234));
  });

  it("gives a different map for a different seed", () => {
    const seen = new Set([1, 2, 3, 4, 5, 6].map((s) => layout(5, s)));
    expect(seen.size).toBe(6);
  });

  it("always has a walkable way from the entry to the exit, whatever the seed", () => {
    for (const n of [1, 10, 25, 40]) {
      for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const f = generateFloor(n, seed), nav = buildNav(f.nav);
        const path = findPath(nav, nearestWalkable(nav, f.start[0] + 1, f.start[1]), nearestWalkable(nav, f.exit[0] - 1, f.exit[1]));
        expect(path.length, `floor ${n} seed ${seed}`).toBeGreaterThan(0);
      }
    }
  });

  it("keeps floor 1's boar and puts the boss in its lair", () => {
    expect(generateFloor(1, 77).mobs.some((m) => m.kind === "boar")).toBe(true);
    expect(generateFloor(101, 77).mobs.some((m) => m.boss)).toBe(true);
    expect(generateFloor(1, 77).mobs.some((m) => m.boss)).toBe(false);
  });
  it("makes a boss lair smaller, with its guards at the top levels of the floor", () => {
    for (const n of [101, 102, 103]) {
      const f = generateFloor(n, 5), z = n - 100;
      expect(f.w * f.h).toBeLessThan(MAP_W * MAP_H / 2);
      for (const m of f.mobs.filter((x) => !x.boss)) { expect(m.level).toBeGreaterThanOrEqual(z * 10 - 2); expect(m.level).toBeLessThanOrEqual(z * 10); }
    }
  });
  it("keeps each floor's mobs to its own kinds and levels", () => {
    const kinds: Record<number, string[]> = { 1: ["slime", "mushroom", "boar"], 2: ["bat", "goblin", "weaver"], 3: ["wisp", "direwolf", "golem"] };
    for (const n of [1, 2, 3]) for (const seed of [1, 9, 99]) {
      const f = generateFloor(n, seed);
      for (const m of f.mobs) { expect(kinds[n]).toContain(m.kind); expect(m.level).toBeGreaterThanOrEqual((n - 1) * 10 + 1); expect(m.level).toBeLessThanOrEqual(n * 10); }
    }
  });
});

describe("mob placement", () => {
  it("only puts mobs where a fighter can stand", () => {
    for (const n of [1, 2, 3, 101, 103]) {
      for (const seed of [1, 7919, 123456]) {
        const f = generateFloor(n, seed), nav = buildNav(f.nav);
        for (const m of f.mobs) expect(standable(nav, m.x, m.y), `floor ${n} seed ${seed} mob ${m.id}`).toBe(true);
      }
    }
  });
});

describe("training field", () => {
  it("is one open meadow of level 1-3 slimes with the three NPCs, reachable from the start", () => {
    for (const seed of [0, 1, 2, 3, 4]) {
      const f = generateFloor(-1, seed), nav = buildNav(f.nav);
      expect(f.mobs.length).toBe(6);
      expect(f.mobs.every((m) => m.kind === "slime" && m.level >= 1 && m.level <= 3 && !m.boss)).toBe(true);
      expect(f.props.some((p) => p.kind === "entry" || p.kind === "exit")).toBe(false);
      expect(f.npcs.map((n) => n.id).sort()).toEqual(["changer", "manager", "trainer"]);
      const from = nearestWalkable(nav, f.start[0] + 1, f.start[1]);
      for (const t of [...f.npcs, ...f.mobs]) {
        expect(standable(nav, ...nearestWalkable(nav, t.x, t.y))).toBe(true);
        expect(findPath(nav, from, nearestWalkable(nav, t.x - 1, t.y)).length).toBeGreaterThan(0);
      }
    }
  });
});
