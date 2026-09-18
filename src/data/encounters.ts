// ============================================================
// 遭遇组（Encounter）表 — 1:1 对齐原版
//
// 原版的普通战斗不是「从怪物池里随机抽 N 只」，而是先按权重抽一个**遭遇组**，
// 再由该组按自己的规则实例化成员。区别很关键：
//   · 随机抽怪会产生原版从不存在的组合（3 只神选者、2 只颚虫并排）
//   · 原版每个遭遇组的权重是独立设计的，随机抽怪会把难度曲线抹平
//
// 数据来源：https://slaythespire.wiki.gg/wiki/Monsters
//   逐行抄录其「Easy Pool / Hard Pool」两张表的权重与 Details 列（成员构成）
//
// 规则：
//   · Easy / Hard Pool：Act1 前 3 场从 Easy 抽，Act2/Act3 前 2 场从 Easy 抽
//   · 第一幕另有 4 条互斥规则，由 Encounter.notAfter 表达
//   · 通用规则：同一场遭遇不能在紧接着的 2 场里重复
//     （「3 只暗影」在第一/第三幕共用同一个 id —— 原版这两场是同一场战斗）
// ============================================================

/** 飞升三档取值：[A0+, A2+, A17+] */
export type Tiers = [number, number, number];

/** 组内一个成员槽位 */
export interface EncounterSlot {
  /** 固定敌人 id */
  id?: string;
  /** 独立随机颜色的「虱子」——原版是同一只怪，50% 绿 / 50% 红 */
  pick?: 'louse';
  /** 从候选 id 里等概率抽 1 只（如「中型史莱姆任意」「共生体任意」） */
  pickOne?: string[];
  /**
   * 带多重度的袋子，**不放回**抽 count 只。原版写的是
   * 「4 randomly chosen from [2x Fat Gremlin, 2x Sneaky Gremlin, 2x Mad Gremlin,
   * Shield Gremlin, and Gremlin Wizard]」这类带数量的池子 ——
   * 用袋子而不是「等概率独立抽」，才能复现「同种个体有上限」的原版行为。
   */
  bag?: { id: string; n: number }[];
  /** 该槽位的数量（默认 1）。与 id / pick / pickOne / bag 配合使用 */
  count?: number;
}

export interface Encounter {
  /** 稳定标识：互斥规则与「2 场内不重复」规则都按它比较 */
  id: string;
  /** 遭遇组名（用于日志 / 验证器可读性） */
  name: string;
  /** 抽取权重（原版数值） */
  weight: number;
  /** 成员槽位，按原版站位顺序 */
  slots?: EncounterSlot[];
  /** 等概率二选一的成员组合（如「小型史莱姆」的两种搭配） */
  variants?: EncounterSlot[][];
  /** 族群标签（仅作可读性 / 验证用，不参与规则判定） */
  tag?: 'louse' | 'slime' | 'gremlin' | 'thief';
  /**
   * 原版第一幕的互斥规则：上一场打的是列表里的遭遇组时，本组不能出现。
   *   · 3 只虱子    ← 2 只虱子之后
   *   · 史莱姆群 / 大型史莱姆 ←「小型史莱姆」之后
   *   · 前院恶棍    ← 劫掠者 / 蓝奴隶主之后
   *   · 红奴隶主    ← 蓝奴隶主之后
   */
  notAfter?: string[];
  /** 开局给成员的额外增益（颚虫群的「低吼」），按飞升三档取值 */
  startBuffs?: { strength?: Tiers; block?: Tiers };
}

/** 一只虱子的槽位（颜色独立 50/50） */
const LOUSE: EncounterSlot = { pick: 'louse' };

/** 「虱子（任意）或中型史莱姆（任意）」—— 原版该槽位的实际构成（各 25%） */
const ANY_SMALL: string[] = ['green_louse', 'red_louse', 'acid_slime_m', 'spike_slime_m'];
/** 「奴隶主（任意）/ 邪教徒 / 劫掠者」—— 原版该槽位的实际构成（奴隶主合计 50%） */
const ANY_THUG: string[] = ['blue_slaver', 'red_slaver', 'cultist', 'looter'];

// ------------------------------------------------------------
// Act 1 — Exordium
// ------------------------------------------------------------

/** Act 1 Easy Pool（前 3 场普通战斗） */
export const ACT1_EASY: Encounter[] = [
  { id: 'cultist', name: '邪教徒', weight: 2, slots: [{ id: 'cultist' }] },
  { id: 'jaw_worm', name: '颚虫', weight: 2, slots: [{ id: 'jaw_worm' }] },
  {
    id: 'two_louses',
    name: '两只虱子',
    weight: 2,
    // 两个槽位各自独立抽色，允许同色
    slots: [LOUSE, LOUSE],
    tag: 'louse',
  },
  {
    id: 'small_slimes',
    name: '小型史莱姆',
    weight: 2,
    // 原版：Either (Spike Slime(M) + Acid Slime (S)) or (Acid Slime (M) + Spike Slime (S))
    variants: [
      [{ id: 'spike_slime_m' }, { id: 'acid_slime_s' }],
      [{ id: 'acid_slime_m' }, { id: 'spike_slime_s' }],
    ],
    tag: 'slime',
  },
];

/** Act 1 Hard Pool（第 4 场起）。互斥规则见各组的 notAfter。 */
export const ACT1_HARD: Encounter[] = [
  {
    id: 'gang_of_gremlins',
    name: '小鬼帮',
    weight: 1,
    // 原版：4 randomly chosen from [2x Fat, 2x Sneaky, 2x Mad, Shield, Wizard]
    slots: [{
      bag: [
        { id: 'fat_gremlin', n: 2 },
        { id: 'sneaky_gremlin', n: 2 },
        { id: 'mad_gremlin', n: 2 },
        { id: 'shield_gremlin', n: 1 },
        { id: 'gremlin_wizard', n: 1 },
      ],
      count: 4,
    }],
    tag: 'gremlin',
  },
  {
    id: 'large_slime',
    name: '大型史莱姆',
    weight: 2,
    slots: [{ pickOne: ['spike_slime_l', 'acid_slime_l'] }],
    tag: 'slime',
    notAfter: ['small_slimes'],
  },
  {
    id: 'swarm_of_slimes',
    name: '史莱姆群',
    weight: 1,
    // 原版：3x Spike Slime (S) and 2x Acid Slime (S)
    slots: [{ id: 'spike_slime_s', count: 3 }, { id: 'acid_slime_s', count: 2 }],
    tag: 'slime',
    notAfter: ['small_slimes'],
  },
  { id: 'blue_slaver', name: '蓝奴隶主', weight: 2, slots: [{ id: 'blue_slaver' }], tag: 'thief' },
  {
    id: 'red_slaver',
    name: '红奴隶主',
    weight: 1,
    slots: [{ id: 'red_slaver' }],
    tag: 'thief',
    notAfter: ['blue_slaver'],
  },
  {
    id: 'three_louses',
    name: '三只虱子',
    weight: 2,
    slots: [LOUSE, LOUSE, LOUSE],
    tag: 'louse',
    notAfter: ['two_louses'],
  },
  {
    id: 'two_fungi_beasts',
    name: '两只真菌兽',
    weight: 2,
    slots: [{ id: 'fungi_beast', count: 2 }],
  },
  {
    id: 'exordium_thugs',
    name: '前院恶棍',
    weight: 1.5,
    // First enemy: Louse (any) or Medium Slime (any)
    // Second enemy: Slaver (any), Cultist, or Looter
    slots: [{ pickOne: ANY_SMALL }, { pickOne: ANY_THUG }],
    tag: 'thief',
    notAfter: ['looter', 'blue_slaver'],
  },
  {
    id: 'exordium_wildlife',
    name: '前院野兽',
    weight: 1.5,
    // First enemy: Fungi Beast or Jaw Worm
    // Second enemy: Louse (any) or Medium Slime (any)
    slots: [{ pickOne: ['fungi_beast', 'jaw_worm'] }, { pickOne: ANY_SMALL }],
    tag: 'louse',
  },
  { id: 'looter', name: '劫掠者', weight: 2, slots: [{ id: 'looter' }], tag: 'thief' },
];

// ------------------------------------------------------------
// Act 2 — The City
// ------------------------------------------------------------

/** Act 2 Easy Pool（前 2 场普通战斗） */
export const ACT2_EASY: Encounter[] = [
  { id: 'spheric_guardian', name: '球形守卫', weight: 2, slots: [{ id: 'spheric_guardian' }] },
  { id: 'chosen', name: '神选者', weight: 2, slots: [{ id: 'chosen' }] },
  { id: 'shelled_parasite', name: '甲壳寄生物', weight: 2, slots: [{ id: 'shelled_parasite' }] },
  { id: 'three_byrds', name: '三只鸟', weight: 2, slots: [{ id: 'byrd', count: 3 }] },
  {
    id: 'two_thieves',
    name: '两个盗贼',
    weight: 2,
    // 原版：1 Looter on the left, and 1 Mugger on the right
    slots: [{ id: 'looter' }, { id: 'mugger' }],
    tag: 'thief',
  },
];

/** Act 2 Hard Pool */
export const ACT2_HARD: Encounter[] = [
  {
    id: 'chosen_and_byrd',
    name: '神选者与鸟',
    weight: 2,
    slots: [{ id: 'chosen' }, { id: 'byrd' }],
  },
  {
    id: 'cultist_and_chosen',
    name: '邪教徒与神选者',
    weight: 3,
    slots: [{ id: 'chosen' }, { id: 'cultist' }],
  },
  {
    id: 'sentry_and_spheric_guardian',
    name: '哨卫与球形守卫',
    weight: 2,
    slots: [{ id: 'sentry' }, { id: 'spheric_guardian' }],
  },
  { id: 'snake_plant', name: '蛇草', weight: 6, slots: [{ id: 'snake_plant' }] },
  { id: 'snecko', name: '蛇蜥', weight: 4, slots: [{ id: 'snecko' }] },
  {
    id: 'centurion_and_mystic',
    name: '百夫长与神秘者',
    weight: 6,
    slots: [{ id: 'centurion' }, { id: 'mystic' }],
  },
  { id: 'three_cultists', name: '三只邪教徒', weight: 3, slots: [{ id: 'cultist', count: 3 }] },
  {
    id: 'shelled_parasite_and_fungi',
    name: '甲壳寄生物与真菌兽',
    weight: 3,
    slots: [{ id: 'shelled_parasite' }, { id: 'fungi_beast' }],
  },
];

// ------------------------------------------------------------
// Act 3 — The Beyond
// ------------------------------------------------------------

/** 三种共生体（原版 Shapes）的袋子：每种 2 只 */
export const SHAPES_BAG: { id: string; n: number }[] = [
  { id: 'repulsor', n: 2 },
  { id: 'exploder', n: 2 },
  { id: 'spiker', n: 2 },
];
const SHAPES = SHAPES_BAG.map(s => s.id);

/** Act 3 Easy Pool（前 2 场普通战斗） */
export const ACT3_EASY: Encounter[] = [
  { id: 'three_darklings', name: '三只暗影', weight: 2, slots: [{ id: 'darkling', count: 3 }] },
  { id: 'orb_walker', name: '球行者', weight: 2, slots: [{ id: 'orb_walker' }] },
  {
    id: 'three_shapes',
    name: '三个共生体',
    weight: 2,
    // 原版：3 Shapes chosen from [2x Repulsor, 2x Exploder, 2x Spiker]
    slots: [{ bag: SHAPES_BAG, count: 3 }],
  },
];

/** Act 3 Hard Pool */
export const ACT3_HARD: Encounter[] = [
  {
    id: 'four_shapes',
    name: '四个共生体',
    weight: 1,
    slots: [{ bag: SHAPES_BAG, count: 4 }],
  },
  { id: 'the_maw', name: '巨口', weight: 1, slots: [{ id: 'the_maw' }] },
  {
    id: 'spheric_guardian_and_two_shapes',
    name: '球形守卫与两个共生体',
    weight: 1,
    // 原版：2 Shapes are independently chosen with equal probability（可重复）+ 1 球形守卫
    slots: [{ id: 'spheric_guardian' }, { pickOne: SHAPES, count: 2 }],
  },
  // 与 Easy 池的「三只暗影」是同一场战斗（原版如此），共用 id：
  // 通用「2 场内不重复」规则会自动阻止 Easy 之后立刻再打一次
  { id: 'three_darklings', name: '三只暗影（困难）', weight: 1, slots: [{ id: 'darkling', count: 3 }] },
  { id: 'spire_growth', name: '尖塔增生', weight: 1, slots: [{ id: 'spire_growth' }] },
  { id: 'transient', name: '瞬逝', weight: 1, slots: [{ id: 'transient' }] },
  {
    id: 'jaw_worm_horde',
    name: '颚虫群',
    weight: 1,
    // 原版：3x Jaw Worms that **start combat with the effects of Bellow**
    // 低吼：A0+ 3 力量 6 格挡 / A2+ 4 力量 6 格挡 / A17+ 5 力量 9 格挡
    slots: [{ id: 'jaw_worm', count: 3 }],
    startBuffs: { strength: [3, 4, 5], block: [6, 6, 9] },
  },
  { id: 'writhing_mass', name: '蠕动团', weight: 1, slots: [{ id: 'writhing_mass' }] },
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
      for (const slotSet of enc.variants ?? [enc.slots ?? []]) {
        for (const s of slotSet) {
          if (s.id) out.add(s.id);
          s.pickOne?.forEach(id => out.add(id));
          s.bag?.forEach(b => out.add(b.id));
          if (s.pick === 'louse') { out.add('green_louse'); out.add('red_louse'); }
        }
      }
    }
  }
  return [...out];
}

/** 按飞升等级从三档里取值 */
export function pickTier(t: Tiers, ascension: number): number {
  if (ascension >= 17) return t[2];
  if (ascension >= 2) return t[1];
  return t[0];
}
