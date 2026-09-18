import type { EnemyDef } from '../../types';
import { getEnemy } from '../../data/enemies';
import {
  ENCOUNTERS, pickTier, type Encounter, type EncounterSlot,
} from '../../data/encounters';
import type { RNG } from '../../rng';

/** generateEncounter 的结果：敌人定义 + 本场遭遇的元信息 */
export interface GeneratedEncounter {
  defs: EnemyDef[];
  /** 遭遇组名（日志用） */
  name: string;
  /** 遭遇组 id（互斥 / 不重复规则用） */
  id: string;
  tag?: Encounter['tag'];
  /** 开局给成员的额外增益，已按飞升档解析成具体数值（颚虫群的「低吼」） */
  startBuffs?: { strength?: number; block?: number };
}

/**
 * 按权重抽一个遭遇组，再把它实例化成敌人**定义**列表。
 *
 * 与「从怪物池独立随机抽 N 只」的关键区别：
 *   · 组内的站位、数量、组合都是原版设计好的，不会出现原版没有的搭配
 *   · 权重是逐组设计的（如第二幕「蛇草」权重 6、「神选者与鸟」权重 2）
 *   · 成员来自「带多重度的袋子」时是不放回抽取，同种个体有数量上限
 *
 * @param act        当前幕
 * @param combatsIn  本幕已进行的普通战斗次数（决定走 Easy 还是 Hard Pool）
 * @param rng        种子随机源
 * @param history    本幕**最近若干场**遭遇的 id（最新在最后），用于
 *                   ① 原版第一幕互斥规则（notAfter）② 通用「2 场之内不重复」
 * @param ascension  飞升等级（颚虫群的「低吼」等开局增益按档取值）
 */
export function generateEncounter(
  act: number,
  combatsIn: number,
  rng: RNG,
  history: string[] = [],
  ascension = 0
): GeneratedEncounter {
  const table = ENCOUNTERS[act] ?? ENCOUNTERS[1];
  // 原版：前 N 场从 Easy Pool 抽，其余从 Hard Pool
  const pool = combatsIn < table.easyCount ? table.easy : table.hard;
  const prevId = history[history.length - 1];
  // 通用规则：同一场遭遇不能在紧接着的 2 场里重复
  const recent = history.slice(-2);

  // 两层过滤：先排除「2 场内重复」与 notAfter 违例，两个条件同时判定。
  // 若过滤后为空（理论上不会，池子远大于 2），退回完整池以免抽不出怪。
  let usable = pool.filter(e =>
    !recent.includes(e.id) && !(prevId && e.notAfter?.includes(prevId)));
  if (usable.length === 0) {
    usable = pool.filter(e => !(prevId && e.notAfter?.includes(prevId)));
  }
  if (usable.length === 0) usable = pool;

  const enc = weightedPick(usable, rng);
  const defs = instantiate(enc, rng);
  return { defs, name: enc.name, id: enc.id, tag: enc.tag, ...startBuffsOf(enc, ascension) };
}

/** 遭遇组给成员的开局增益（颚虫群的「低吼」），按飞升三档取值 */
function startBuffsOf(enc: Encounter, ascension: number): Pick<GeneratedEncounter, 'startBuffs'> {
  const sb = enc.startBuffs;
  if (!sb) return {};
  const out: { strength?: number; block?: number } = {};
  if (sb.strength) out.strength = pickTier(sb.strength, ascension);
  if (sb.block) out.block = pickTier(sb.block, ascension);
  return { startBuffs: out };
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
  // variants：等概率二选一的整套成员组合（「小型史莱姆」的两种搭配）
  const slots = enc.variants ? rng.pick(enc.variants) : (enc.slots ?? []);
  const out: EnemyDef[] = [];
  for (const slot of slots) {
    const count = slot.count ?? 1;
    if (slot.bag) {
      // 袋子：不放回抽取，同种个体受 n 限制
      const pool: string[] = slot.bag.flatMap(b => Array(b.n).fill(b.id) as string[]);
      for (let i = 0; i < count && pool.length > 0; i++) {
        const idx = rng.int(0, pool.length - 1);
        const def = getEnemy(pool[idx]);
        pool.splice(idx, 1);
        if (def) out.push(def);
      }
    } else if (slot.pickOne) {
      // 每个槽位独立抽取（原版允许重复，如「球形守卫 + 2 共生体」可能两只同形）
      for (let i = 0; i < count; i++) {
        const def = getEnemy(rng.pick(slot.pickOne));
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
