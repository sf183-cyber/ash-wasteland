import type { EnemyDef } from '../../types';
import { getEnemy } from '../../data/enemies';
import { ENCOUNTERS, type Encounter, type EncounterSlot } from '../../data/encounters';
import type { RNG } from '../../rng';

/**
 * 按权重抽一个遭遇组，再把它实例化成敌人**定义**列表。
 *
 * 与「从怪物池独立随机抽 N 只」的关键区别：
 *   · 组内的站位、数量、组合都是原版设计好的，不会出现原版没有的搭配
 *   · 权重是逐组设计的（如第二幕「蛇草」权重 6、「神选者与鸟」权重 2）
 *
 * @param act        当前幕
 * @param combatsIn  本幕已进行的普通战斗次数（决定走 Easy 还是 Hard Pool）
 * @param rng        种子随机源
 * @param lastTag    上一场遭遇的族群标签（用于原版的「不连续同类」规则），无则传 undefined
 */
export function generateEncounter(
  act: number,
  combatsIn: number,
  rng: RNG,
  lastTag?: Encounter['tag']
): { defs: EnemyDef[]; name: string; tag?: Encounter['tag'] } {
  const table = ENCOUNTERS[act] ?? ENCOUNTERS[1];
  // 原版：前 N 场从 Easy Pool 抽，其余从 Hard Pool
  const pool = combatsIn < table.easyCount ? table.easy : table.hard;

  // 原版互斥：不与上一场同族（如「2 只虱子」之后不接「3 只虱子」）。
  // 若过滤后为空（理论上不会，因为每族只占少数组），就退回完整池。
  const filtered = lastTag ? pool.filter(e => e.tag !== lastTag) : pool;
  const usable = filtered.length > 0 ? filtered : pool;

  const enc = weightedPick(usable, rng);
  const defs = instantiate(enc, rng);
  return { defs, name: enc.name, tag: enc.tag };
}

/** 按 weight 加权抽取 */
function weightedPick(pool: Encounter[], rng: RNG): Encounter {
  const total = pool.reduce((sum, e) => sum + e.weight, 0);
  let roll = rng.float(0, total);
  for (const e of pool) {
    roll -= e.weight;
    if (roll <= 0) return e;
  }
  return pool[pool.length - 1];
}

/** 把遭遇组的槽位展开成敌人定义列表（保持站位顺序） */
function instantiate(enc: Encounter, rng: RNG): EnemyDef[] {
  const out: EnemyDef[] = [];
  for (const slot of enc.slots) {
    const count = slot.count ?? 1;
    if (slot.pickOne) {
      // 每个槽位独立抽取（原版允许重复，如「4 只共生体」可能是 3 爆裂 + 1 尖刺）
      for (let i = 0; i < count; i++) {
        const id = rng.pick(slot.pickOne);
        const def = getEnemy(id);
        if (def) out.push(def);
      }
    } else if (slot.pick === 'louse') {
      // 虱子：每只独立 50% 绿 / 50% 红
      for (let i = 0; i < count; i++) {
        const def = getEnemy(rng.chance(0.5) ? 'green_louse' : 'red_louse');
        if (def) out.push(def);
      }
    } else if (slot.id) {
      const def = getEnemy(slot.id);
      for (let i = 0; i < count && def; i++) out.push(def);
    }
  }
  return out;
}

/** 该幕是否有可用的遭遇组（供验证器检出数据缺口） */
export function hasEncounters(act: number): boolean {
  const t = ENCOUNTERS[act];
  return !!t && t.easy.length > 0 && t.hard.length > 0;
}

export type { EncounterSlot };
