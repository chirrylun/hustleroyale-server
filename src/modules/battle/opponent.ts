import type { SupabaseClient } from "@supabase/supabase-js";
import type { Rng, Role, Stats, UnitInit } from "../../engine/index.js";
import type { Difficulty, UnitMeta } from "./protocol.js";
import { HP_RATE, STAT_RATE, type RangeDef } from "./arena.js";
import { DIFFICULTY_CONFIG } from "./rewards.js";
import art from "../../world/gearArt.json" with { type: "json" };
import { minionMetas, one, toPassive, toSkillDef, toSkillMeta, type SkillRow } from "./team.js";

type Rarity = "common" | "uncommon" | "rare" | "legendary";

export interface PoolTemplate {
  id: string;
  name: string;
  role: Role;
  rarity: Rarity;
  archetype?: string | null;
  sprite_key: string;
  base_hp: number;
  base_atk: number;
  base_def: number;
  base_spd: number;
  base_stamina: number;
  base_magic: number;
  passive?: unknown;
  skills: SkillRow[];
}

/** Which rarities each difficulty draws its opponents from. Legendaries only show up in Boss fights. */
export const FOE_RARITY_WEIGHTS: Record<Difficulty, Partial<Record<Rarity, number>>> = {
  rookie: { common: 80, uncommon: 20 },
  hustler: { common: 45, uncommon: 40, rare: 15 },
  boss: { uncommon: 35, rare: 45, legendary: 20 },
};

const STAT_VARIANCE = 0.05;

/** The armour set each archetype wears (the same sets players earn); anything unlisted falls back to the plain novice look. */
const ARMOR_OF: Record<string, string> = {
  shield_tank: "shield_tank", fighter_tank: "fighter", debuff_tank: "warden", paladin: "paladin", soldier: "soldier",
  pure_healer: "pure_healer", healer_fighter: "battle_medic", healer_tank: "healer", bard: "bard", whitemage: "whitemage",
  magical_dps: "mage", marksman: "marksman", rogue: "rogue", necromancer: "necromancer", ninja: "ninja", samurai: "samurai",
  sharpshooter: "sharpshooter", ranger: "ranger", archer: "archer", blackmage: "blackmage",
};
/** What each archetype carries (drawn only where that weapon has art at the rank worn). */
const WEAPON_OF: Record<string, string> = {
  shield_tank: "sword", fighter_tank: "sword", paladin: "sword", soldier: "sword", samurai: "sword", debuff_tank: "mace",
  pure_healer: "mace", healer_fighter: "mace", healer_tank: "mace", bard: "lute", whitemage: "staff", magical_dps: "staff", blackmage: "staff",
  necromancer: "staff", marksman: "rifle", sharpshooter: "rifle", ranger: "bow", archer: "bow", rogue: "dagger", ninja: "dagger", thief: "dagger",
};
const ARMOR = new Set<string>(art.armor);
const WEAPON = new Set<string>(art.weapons);
const RARITY_RANK: Record<Rarity, number> = { common: 1, uncommon: 2, rare: 3, legendary: 4 };

/** How an AI fighter looks: a rookie wears the plain novice outfit, everyone else the armour of their class at a rank to match their level and rarity. */
export function foeLook(t: Pick<PoolTemplate, "archetype" | "rarity">, level: number, rng: Rng): string {
  const gender = rng.next() < 0.5 ? "female" : "male";
  const base = ARMOR_OF[t.archetype ?? ""];
  if (!base || level < 8) return `armor_novice_1_${gender}`;
  const rank = Math.min(4, Math.max(RARITY_RANK[t.rarity] ?? 1, 1 + Math.floor(level / 15)));
  const slug = `armor_${base}_${rank}`;
  if (!ARMOR.has(slug)) return `armor_novice_1_${gender}`;
  const w = WEAPON_OF[t.archetype ?? ""];
  return w && WEAPON.has(`${w}_${rank}`) ? `${slug}+gear_${w}_${rank}_${gender}` : slug;
}
const SCALE_MIN = 0.5;
const SCALE_MAX = 1.8;

export function statPower(s: Stats): number {
  return s.hp * 0.1 + s.atk + s.def + s.spd + s.magic + s.stamina * 0.5;
}

interface PoolRow extends Omit<PoolTemplate, "skills"> {
  skills: { slot: number; skill: SkillRow | SkillRow[] | null }[] | null;
}

export async function loadOpponentPool(supabase: SupabaseClient): Promise<PoolTemplate[]> {
  const { data, error } = await supabase
    .from("fighter_templates")
    .select(
      "id, name, role, rarity, archetype, sprite_key, base_hp, base_atk, base_def, base_spd, base_stamina, base_magic, passive, skills:fighter_template_skills(slot, skill:skills(slug, name, kind, damage_type, power, cooldown_ms, stamina_cost, range_units, target_rule, effect))",
    );
  if (error) throw error;
  return ((data ?? []) as unknown as PoolRow[]).map((t) => ({
    ...t,
    skills: [...(t.skills ?? [])]
      .sort((a, b) => a.slot - b.slot)
      .map((s) => one(s.skill))
      .filter((s): s is SkillRow => s !== null),
  }));
}

function weightedPick<T>(entries: [T, number][], rng: Rng): T {
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng.next() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return entries[entries.length - 1]![0];
}

export interface Opponent {
  units: UnitInit[];
  metas: UnitMeta[];
  totalHp: number;
}

/**
 * Builds the AI team for an offline match. It mirrors the player's roles (a tank, healer and
 * damage dealer if they have one of each) and is then scaled so its total strength is
 * `difficulty.power` x the player's. Matching strength is the anti-farming trick: there is no
 * weak opponent to grind and no point stacking a far stronger team to stomp for the same pay.
 */
export function buildOpponent(
  pool: PoolTemplate[],
  playerRoles: Role[],
  playerPower: number,
  difficulty: Difficulty,
  rng: Rng,
): Opponent {
  const weights = FOE_RARITY_WEIGHTS[difficulty];

  const picked = playerRoles.map((role) => {
    const ofRole = pool.filter((t) => t.role === role && t.skills.length > 0);
    if (ofRole.length === 0) throw new Error(`no_opponent_for_role:${role}`);
    const rarities = [...new Set(ofRole.map((t) => t.rarity))].filter((r) => weights[r]);
    const rarity = rarities.length
      ? weightedPick(rarities.map((r): [Rarity, number] => [r, weights[r]!]), rng)
      : undefined;
    const candidates = rarity ? ofRole.filter((t) => t.rarity === rarity) : ofRole;
    return candidates[Math.min(candidates.length - 1, Math.floor(rng.next() * candidates.length))]!;
  });

  const vary = (base: number) => base * (1 - STAT_VARIANCE + rng.next() * STAT_VARIANCE * 2);
  const raw: Stats[] = picked.map((t) => ({
    hp: vary(t.base_hp),
    atk: vary(t.base_atk),
    def: vary(t.base_def),
    spd: vary(t.base_spd),
    stamina: vary(t.base_stamina),
    magic: vary(t.base_magic),
  }));

  const rawPower = raw.reduce((sum, s) => sum + statPower(s), 0);
  const k = Math.min(SCALE_MAX, Math.max(SCALE_MIN, (DIFFICULTY_CONFIG[difficulty].power * playerPower) / rawPower));
  const scale = (n: number) => Math.max(1, Math.round(n * k));

  const units: UnitInit[] = [];
  const metas: UnitMeta[] = [];
  picked.forEach((t, i) => {
    const s = raw[i]!;
    const id = `foe-${i + 1}`;
    units.push({
      id,
      side: 2,
      name: t.name,
      role: t.role,
      stats: { hp: scale(s.hp), atk: scale(s.atk), def: scale(s.def), spd: scale(s.spd), stamina: scale(s.stamina), magic: scale(s.magic) },
      skills: t.skills.map(toSkillDef),
      passive: toPassive(t.passive),
    });
    metas.push({
      id,
      side: 2,
      name: t.name,
      role: t.role,
      spriteKey: foeLook(t, { common: 10, uncommon: 20, rare: 35, legendary: 50 }[t.rarity], rng),
      grade: null,
      level: 1,
      spd: units[i]!.stats.spd,
      controlled: false,
      skills: toSkillMeta(t.skills),
    });
  });

  return { units, metas: [...metas, ...minionMetas(units)], totalHp: units.reduce((sum, u) => sum + u.stats.hp, 0) };
}

/**
 * The AI team for an arena Challenge: it mirrors the player's roles like `buildOpponent`, but its strength comes from LEVEL, not from the
 * player's power. Each fighter is a template of the range's rarities at a level inside the range, grown the way real fighters grow
 * (+9% health and +7% everything else per level) and nudged by the range's gear factor.
 */
export function buildRangeOpponent(pool: PoolTemplate[], playerRoles: Role[], range: RangeDef, rng: Rng): Opponent {
  const base = range.min + Math.floor(rng.next() * (range.max - range.min + 1));
  const units: UnitInit[] = [];
  const metas: UnitMeta[] = [];
  playerRoles.forEach((role, i) => {
    const ofRole = pool.filter((t) => t.role === role && t.skills.length > 0);
    if (ofRole.length === 0) throw new Error(`no_opponent_for_role:${role}`);
    const rarities = [...new Set(ofRole.map((t) => t.rarity))].filter((r) => range.foeRarity[r]);
    const rarity = rarities.length ? weightedPick(rarities.map((r): [Rarity, number] => [r, range.foeRarity[r]!]), rng) : undefined;
    const candidates = rarity ? ofRole.filter((t) => t.rarity === rarity) : ofRole;
    const t = candidates[Math.min(candidates.length - 1, Math.floor(rng.next() * candidates.length))]!;
    const level = Math.min(range.max, Math.max(range.min, base + Math.floor(rng.next() * 3) - 1));
    const grow = (v: number, rate: number) => Math.max(1, Math.round(v * (1 + rate * (level - 1)) * range.gear * (1 - STAT_VARIANCE + rng.next() * STAT_VARIANCE * 2)));
    const id = `foe-${i + 1}`;
    const stats: Stats = { hp: grow(t.base_hp, HP_RATE), atk: grow(t.base_atk, STAT_RATE), def: grow(t.base_def, STAT_RATE), spd: Math.round(t.base_spd), stamina: Math.round(t.base_stamina), magic: grow(t.base_magic, STAT_RATE) };
    units.push({ id, side: 2, name: t.name, role: t.role, stats, skills: t.skills.map(toSkillDef), passive: toPassive(t.passive) });
    metas.push({ id, side: 2, name: t.name, role: t.role, spriteKey: foeLook(t, level, rng), grade: null, level, spd: stats.spd, controlled: false, skills: toSkillMeta(t.skills) });
  });
  return { units, metas: [...metas, ...minionMetas(units)], totalHp: units.reduce((sum, u) => sum + u.stats.hp, 0) };
}
