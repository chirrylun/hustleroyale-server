/**
 * What a floor can legitimately hold. Mirrors the web's src/lib/world/floor.ts (THEMES, levelRange, miniFor): if the
 * monster tables or the floor layout change there, change them here too.
 * Three floors; a boss lair is the floor number plus 100.
 */
import { BOSS_BASE, levelRange, miniFor, miniLevel, TRAINING_FLOOR, zoneOf } from "../../world/floor.js";
export const MAX_FLOOR = 3;
/** The highest floor number a client may name (Floor 3's boss lair). */
export const MAX_FLOOR_NO = BOSS_BASE + MAX_FLOOR;
const THEME_MOBS: string[][] = [
  ["slime", "mushroom", "boar"], // Floor 1: levels 1-10
  ["bat", "goblin", "weaver"], // Floor 2: levels 11-20
  ["wisp", "direwolf", "golem"], // Floor 3: levels 21-30
];
const THEME_BOSS = ["goblin", "golem", "direwolf"];

export const isBossFloor = (floor: number) => floor > BOSS_BASE;
/** A real floor number: 1-3, or 101-103 for a boss lair. */
export const validFloor = (floor: number) => Number.isInteger(floor) && ((floor >= 1 && floor <= MAX_FLOOR) || (floor > BOSS_BASE && floor <= MAX_FLOOR_NO));

export interface KillClaim {
  kind: string;
  level: number;
  boss: boolean;
  mini?: boolean;
}

/** True when a mob like this could have been spawned on this floor. */
export function plausibleMob(floor: number, m: KillClaim): boolean {
  if (floor === TRAINING_FLOOR) return !m.boss && !m.mini && m.kind === "slime" && Number.isInteger(m.level) && m.level >= 1 && m.level <= 3;
  if (!validFloor(floor) || !Number.isInteger(m.level)) return false;
  const t = zoneOf(floor) - 1;
  if (m.mini) return !m.boss && miniFor(floor)?.kind === m.kind && m.level === miniLevel(floor);
  if (m.boss) return isBossFloor(floor) && m.kind === THEME_BOSS[t] && m.level === zoneOf(floor) * 10 + 2;
  const [lo, hi] = levelRange(floor);
  return THEME_MOBS[t].includes(m.kind) && m.level >= lo && m.level <= hi;
}
