// ============================================================
// 遭遇组（Encounter）表 — 对齐原版
//
// 原版的普通战斗不是「从怪物池里随机抽 N 只」，而是先按权重抽一个**遭遇组**，
// 再由该组按自己的规则实例化成员。区别很关键：
//   · 随机抽怪会产生原版从不存在的组合（3 只神选者、2 只颚虫并排）
//   · 原版每个遭遇组的权重是独立设计的，随机抽怪会把难度曲线抹平
//
// 数据来源：https://slaythespire.wiki.gg/wiki/Monsters
//   Act 1：前 3 场从 Easy Pool 抽，其余从 Hard Pool 抽
//   Act 2：前 2 场从 Easy Pool 抽，其余从 Hard Pool 抽
//   Act 3：前 2 场从 Easy Pool 抽，其余从 Hard Pool 抽
//
// ⚠️ 与原版的已知差异（见文件末尾「未实现项」）：
//   缺 Looter（劫掠者）、小型史莱姆(spike_slime_s/acid_slime_s)、
//   The Maw / Spire Growth / Transient / Writhing Mass。
//   引用不到这些 id 的遭遇组已改用现有敌人替代或暂时省略 —— 没有臆造数据。
// ============================================================

/** 组内一个成员槽位 */
export interface EncounterSlot {
  /** 固定敌人 id */
  id?: string;
  /** 独立随机颜色的「虱子」——原版是同一只怪，50% 绿 / 50% 红 */
  pick?: 'louse';
  /** 从候选 id 里等概率抽 1 只（如「中型史莱姆任意」「共生体任意」） */
  pickOne?: string[];
  /** 该槽位的数量（默认 1）。配合 id/pick/pickOne 使用 */
  count?: number;
}

export interface Encounter {
  /** 遭遇组名（仅用于日志 / 验证器可读性） */
  name: string;
  /** 抽取权重（原版数值） */
  weight: number;
  /** 成员槽位，按原版站位顺序 */
  slots: EncounterSlot[];
  /**
   * 族群标签。原版有一条互斥规则：第 3 场 Easy 若是某族，第 4 场 Hard 不能接同族。
   * 目前实现为「上一场打过的族群不会紧接着再来一次」。
   */
  tag?: 'louse' | 'slime' | 'gremlin' | 'thief';
}

/** 一只虱子的槽位（颜色独立 50/50） */
const LOUSE: EncounterSlot = { pick: 'louse' };

// ------------------------------------------------------------
// Act 1 — Exordium
// ------------------------------------------------------------

/** Act 1 Easy Pool（前 3 场普通战斗） */
export const ACT1_EASY: Encounter[] = [
  { name: '邪教徒', weight: 2, slots: [{ id: 'cultist' }] },
  { name: '颚虫', weight: 2, slots: [{ id: 'jaw_worm' }] },
  {
    name: '两只虱子',
    weight: 2,
    // 两个槽位各自独立抽色，允许同色
    slots: [LOUSE, LOUSE],
    tag: 'louse',
  },
  {
    name: '中型史莱姆',
    weight: 2,
    // ⚠️ 原版是 (尖刺中 + 酸液小) / (酸液中 + 尖刺小)；小型史莱姆未实现，
    //    这里近似为「尖刺中 + 酸液中」两只中型。难度略高于原版。
    slots: [{ id: 'spike_slime_m' }, { id: 'acid_slime_m' }],
    tag: 'slime',
  },
];

/**
 * Act 1 Hard Pool（第 4 场起）。
 *
 * 原版互斥规则（仅第一幕，见 wiki「Rules of Monster Encounters」）：
 * 第 3 场 Easy 若是某族，第 4 场（首个 Hard）不能接同族 ——
 *   · 2 只虱子之后，不能接 3 只虱子
 *   · 2 只史莱姆之后，不能接「史莱姆群」或「大型史莱姆」
 *   · 劫掠者之后，不能接「前院恶棍」或红/蓝奴隶主
 * 这里由 spawnEnemies 的 lastTag 过滤实现（族群标签：louse / slime / thief）。
 */
export const ACT1_HARD: Encounter[] = [
  {
    name: '小鬼帮',
    weight: 1,
    // 原版：从 2×胖 / 2×疯 / 2×潜行 / 盾牌 / 法师 里随机 4 只（可重复）
    slots: [
      {
        pickOne: ['fat_gremlin', 'mad_gremlin', 'sneaky_gremlin', 'shield_gremlin', 'gremlin_wizard'],
        count: 4,
      },
    ],
    tag: 'gremlin',
  },
  {
    name: '大型史莱姆',
    weight: 2,
    slots: [{ pickOne: ['spike_slime_l', 'acid_slime_l'] }],
    tag: 'slime',
  },
  {
    name: '大型史莱姆（双）',
    weight: 1,
    // ⚠️ 原版「史莱姆群」= 3 尖刺(小) + 2 酸液(小)；小型史莱姆未实现，
    //    这里近似为两只大型。难度明显高于原版，仅作占位。
    slots: [{ id: 'spike_slime_l' }, { id: 'acid_slime_l' }],
    tag: 'slime',
  },
  { name: '蓝奴隶主', weight: 2, slots: [{ id: 'blue_slaver' }], tag: 'thief' },
  { name: '红奴隶主', weight: 1, slots: [{ id: 'red_slaver' }], tag: 'thief' },
  {
    name: '三只虱子',
    weight: 2,
    slots: [LOUSE, LOUSE, LOUSE],
    tag: 'louse',
  },
  {
    name: '两只真菌兽',
    weight: 2,
    slots: [{ id: 'fungi_beast', count: 2 }],
  },
  {
    name: '前院恶棍',
    weight: 1.5,
    // ⚠️ 原版第二只候选含劫掠者（未实现），此处只保留现有的奴隶主 / 邪教徒。
    slots: [
      { pickOne: ['green_louse', 'red_louse', 'acid_slime_m', 'spike_slime_m'] },
      { pickOne: ['blue_slaver', 'red_slaver', 'cultist'] },
    ],
    tag: 'thief',
  },
  {
    name: '前院野兽',
    weight: 1.5,
    slots: [
      { pickOne: ['fungi_beast', 'jaw_worm'] },
      { pickOne: ['green_louse', 'red_louse', 'acid_slime_m', 'spike_slime_m'] },
    ],
    tag: 'louse',
  },
];

// ------------------------------------------------------------
// Act 2 — The City
// ------------------------------------------------------------

/** Act 2 Easy Pool（前 2 场普通战斗） */
export const ACT2_EASY: Encounter[] = [
  { name: '球形守卫', weight: 2, slots: [{ id: 'spheric_guardian' }] },
  { name: '神选者', weight: 2, slots: [{ id: 'chosen' }] },
  { name: '甲壳寄生物', weight: 2, slots: [{ id: 'shelled_parasite' }] },
  { name: '三只鸟', weight: 2, slots: [{ id: 'byrd', count: 3 }] },
  {
    name: '抢劫犯',
    weight: 2,
    // ⚠️ 原版是「左劫掠者 + 右抢劫犯」；劫掠者未实现，这里退化为单只抢劫犯。
    slots: [{ id: 'mugger' }],
  },
];

/** Act 2 Hard Pool */
export const ACT2_HARD: Encounter[] = [
  { name: '神选者与鸟', weight: 2, slots: [{ id: 'chosen' }, { id: 'byrd' }] },
  { name: '邪教徒与神选者', weight: 3, slots: [{ id: 'chosen' }, { id: 'cultist' }] },
  { name: '哨卫与球形守卫', weight: 2, slots: [{ id: 'sentry' }, { id: 'spheric_guardian' }] },
  { name: '蛇草', weight: 6, slots: [{ id: 'snake_plant' }] },
  { name: '蛇蜥', weight: 4, slots: [{ id: 'snecko' }] },
  { name: '百夫长与神秘者', weight: 6, slots: [{ id: 'centurion' }, { id: 'mystic' }] },
  { name: '三只邪教徒', weight: 3, slots: [{ id: 'cultist', count: 3 }] },
  {
    name: '甲壳寄生物与真菌兽',
    weight: 3,
    slots: [{ id: 'shelled_parasite' }, { id: 'fungi_beast' }],
  },
];

// ------------------------------------------------------------
// Act 3 — The Beyond
// ------------------------------------------------------------

/** 三种共生体（原版 Shapes），同一遭遇组内等概率抽 */
const SHAPES = ['repulsor', 'exploder', 'spiker'];

/** Act 3 Easy Pool（前 2 场普通战斗） */
export const ACT3_EASY: Encounter[] = [
  { name: '三只暗影', weight: 2, slots: [{ id: 'darkling', count: 3 }] },
  { name: '球行者', weight: 2, slots: [{ id: 'orb_walker' }] },
  {
    name: '三个共生体',
    weight: 2,
    slots: [{ pickOne: SHAPES, count: 3 }],
  },
];

/** Act 3 Hard Pool */
export const ACT3_HARD: Encounter[] = [
  {
    name: '四个共生体',
    weight: 1,
    slots: [{ pickOne: SHAPES, count: 4 }],
  },
  {
    name: '球形守卫与两个共生体',
    weight: 1,
    slots: [{ id: 'spheric_guardian' }, { pickOne: SHAPES, count: 2 }],
  },
  { name: '三只暗影（困难）', weight: 1, slots: [{ id: 'darkling', count: 3 }] },
  { name: '颚虫群', weight: 1, slots: [{ id: 'jaw_worm', count: 3 }] },
  // ⚠️ The Maw / Spire Growth / Transient / Writhing Mass 未实现，对应遭遇组暂缺
];

// ------------------------------------------------------------
// 每幕的遭遇表与 Easy Pool 场次
// ------------------------------------------------------------

export interface ActEncounters {
  easy: Encounter[];
  hard: Encounter[];
  /** 该幕前 N 场普通战斗从 Easy Pool 抽（原版规则） */
  easyCount: number;
}

export const ENCOUNTERS: Record<number, ActEncounters> = {
  1: { easy: ACT1_EASY, hard: ACT1_HARD, easyCount: 3 },
  2: { easy: ACT2_EASY, hard: ACT2_HARD, easyCount: 2 },
  3: { easy: ACT3_EASY, hard: ACT3_HARD, easyCount: 2 },
};

/** 遭遇组里引用的全部敌人 id（供验证器核对是否都有定义） */
export function encounterEnemyIds(): string[] {
  const out = new Set<string>();
  for (const act of Object.values(ENCOUNTERS)) {
    for (const enc of [...act.easy, ...act.hard]) {
      for (const s of enc.slots) {
        if (s.id) out.add(s.id);
        s.pickOne?.forEach(id => out.add(id));
        if (s.pick === 'louse') { out.add('green_louse'); out.add('red_louse'); }
      }
    }
  }
  return [...out];
}
