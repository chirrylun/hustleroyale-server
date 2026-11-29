import { describe, expect, it } from "vitest";
import { FloorRuns } from "./run.js";
import { plausibleMob } from "./rules.js";

describe("plausibleMob", () => {
  it("accepts mobs of the floor's theme and level, refuses the rest", () => {
    expect(plausibleMob(1, { kind: "boar", level: 1, boss: false })).toBe(true);
    expect(plausibleMob(1, { kind: "mushroom", level: 10, boss: false })).toBe(true); // floor 1 holds levels 1-10
    expect(plausibleMob(1, { kind: "slime", level: 11, boss: false })).toBe(false);
    expect(plausibleMob(1, { kind: "bat", level: 3, boss: false })).toBe(false); // bats live in the caves
    expect(plausibleMob(2, { kind: "spider", level: 12, boss: false })).toBe(false);
    expect(plausibleMob(2, { kind: "weaver", level: 12, boss: false })).toBe(true);
    expect(plausibleMob(2, { kind: "weaver", level: 10, boss: false })).toBe(false);
    expect(plausibleMob(3, { kind: "wisp", level: 30, boss: false })).toBe(true);
    expect(plausibleMob(4, { kind: "slime", level: 31, boss: false })).toBe(false); // only three floors
    expect(plausibleMob(1, { kind: "goblin", level: 12, boss: true })).toBe(false); // bosses are in their lair
    expect(plausibleMob(101, { kind: "goblin", level: 12, boss: true })).toBe(true);
    expect(plausibleMob(101, { kind: "slime", level: 12, boss: true })).toBe(false);
    expect(plausibleMob(102, { kind: "golem", level: 22, boss: true })).toBe(true);
    expect(plausibleMob(103, { kind: "direwolf", level: 32, boss: true })).toBe(true);
  });
});

describe("FloorRuns", () => {
  it("needs a run, the right floor, and no double boss", () => {
    const r = new FloorRuns();
    const boar = { kind: "boar", level: 1, boss: false };
    expect(r.check("u", 1, boar, 1000)).toBe("no_run");
    r.start("u", 1, 1000);
    expect(r.check("u", 2, boar, 1000)).toBe("wrong_floor");
    expect(r.check("u", 1, boar, 2000)).toBeNull();
    expect(r.check("u", 1, boar, 2050)).toBe("too_fast");
    r.start("u", 101, 3000);
    const boss = { kind: "goblin", level: 12, boss: true };
    expect(r.check("u", 101, boss, 4000)).toBeNull();
    r.paid("u", boss);
    expect(r.check("u", 101, boss, 5000)).toBe("boss_done");
  });
  it("only lets a special mob in on its own floor, at its level", () => {
    expect(plausibleMob(1, { kind: "slimeking", level: 18, boss: false, mini: true })).toBe(true);
    expect(plausibleMob(1, { kind: "slimeking", level: 7, boss: false, mini: true })).toBe(false);
    expect(plausibleMob(2, { kind: "slimeking", level: 28, boss: false, mini: true })).toBe(false);
    expect(plausibleMob(2, { kind: "broodmother", level: 28, boss: false, mini: true })).toBe(true);
    expect(plausibleMob(3, { kind: "rimewarden", level: 38, boss: false, mini: true })).toBe(true);
    expect(plausibleMob(101, { kind: "slimeking", level: 18, boss: false, mini: true })).toBe(false); // none in a boss lair
    expect(plausibleMob(1, { kind: "slimeking", level: 18, boss: false })).toBe(false); // not a normal mob
  });
});
