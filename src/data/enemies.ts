import type { EnemyDef } from '../types';
import { ACT2_ENEMIES, ACT3_ENEMIES } from './enemies_acts';
import { ORIGINAL_ACT_ONE_ENEMIES } from './actOne';

// ============================================================
// 杀戮尖塔敌人 — 1:1 对齐原版
// 数据来源：https://slay-the-spire.fandom.com/wiki/Monsters
// 数值已通过 wiki 验证（含 Ascension 调整，hpRange 为 A7+/A8+/A9+ 范围）
// ============================================================

const ACT1_ENEMIES: EnemyDef[] = [
  // ============================================================
  // Act 1 — 普通敌人 (Normal Monsters)
  // ============================================================

  // 邪教徒 — 总是先「吟唱」获取仪式，之后每回合「黑暗打击」
  {
    id: 'cultist',
    acts: [1, 2, 3], // 原版三幕均有邪教徒出场
    name: '邪教徒',
    maxHp: [38, 43],
    hpRange: [40, 44], // A7+
    color: '#7a5a8a',
    aiType: 'pattern',
    firstMove: 'incantation',
    movePattern: ['dark_strike'],
    moves: [
      {
        id: 'incantation',
        name: '吟唱',
        intent: {
          type: 'buff',
          ritual: 3,
          description: '获得 3 层仪式（每回合结束获得 3 点力量）。',
        },
        asc: { normal: { strength: 4 }, hard: { strength: 5 } },
      },
      {
        id: 'dark_strike',
        name: '黑暗打击',
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5 点伤害。',
        },
        asc: {},
      },
    ],
  },

  // 颌虫 — 首回合「撕咬」，之后随机使用三招（不能连续 3 次同一招）
  {
    id: 'jaw_worm',
    acts: [1, 3], // 第三幕有「颌虫群」遭遇
    name: '颌虫',
    maxHp: [32, 35],
    hpRange: [33, 36], // A7+
    color: '#8b5a2a',
    aiType: 'random',
    firstMove: 'chomp',
    moves: [
      {
        id: 'chomp',
        name: '撕咬',
        intent: {
          type: 'attack',
          damage: 9,
          description: '造成 9 点伤害。',
        },
        asc: { normal: { damage: 12 } },
      },
      {
        id: 'thrash',
        name: '捶打',
        intent: {
          type: 'attack_defend',
          damage: 5,
          block: 5,
          description: '造成 5 点伤害，获得 5 点格挡。',
        },
        asc: {},
      },
      {
        id: 'bellow',
        name: '低吼',
        intent: {
          type: 'defend_buff',
          strength: 3,
          block: 6,
          description: '获得 3 点力量和 6 点格挡。',
        },
        asc: { normal: { strength: 4 }, hard: { strength: 5, block: 9 } },
      },
    ],
  },

  // 酸液史莱姆（中）— 不能分裂；随机使用腐蚀喷吐/冲撞/舔舐
  // 数值经 slaythespire.wiki.gg/wiki/Slimes 核实（?action=raw）：
  //   HP 28-32（A7+ 29-34）、腐蚀喷吐 7（A2+ 8）、冲撞 10（A2+ 12）、舔舐 1 虚弱
  {
    id: 'acid_slime_m',
    acts: [1, 2],
    name: '酸液史莱姆（中）',
    maxHp: [28, 32],
    hpRange: [29, 34], // A7+
    color: '#5a8a4a',
    aiType: 'random',
    moves: [
      {
        id: 'corrosive_spit',
        name: '腐蚀喷吐',
        intent: {
          type: 'attack',
          damage: 7,
          description: '造成 7 点伤害，将 1 张「黏糊」洗入弃牌堆。',
        },
        asc: { normal: { damage: 8 } },
        custom: 'acid_slime_corrosive_spit',
      },
      {
        id: 'tackle',
        name: '冲撞',
        intent: {
          type: 'attack',
          damage: 10,
          description: '造成 10 点伤害。',
        },
        asc: { normal: { damage: 12 } },
      },
      {
        id: 'lick',
        name: '舔舐',
        intent: {
          type: 'debuff',
          weak: 1,
          description: '给予 1 层虚弱。',
        },
        asc: {},
      },
    ],
  },

  // 尖刺史莱姆（中）— 不能分裂；随机使用烈焰冲撞/舔舐
  // 数值经 wiki 核实：HP 28-32（A7+ 29-34）、烈焰冲撞 8（A2+ 10）、舔舐 1 沉重
  {
    id: 'spike_slime_m',
    acts: [1, 2],
    name: '尖刺史莱姆（中）',
    maxHp: [28, 32],
    hpRange: [29, 34], // A7+
    color: '#8a4a5a',
    aiType: 'random',
    moves: [
      {
        id: 'flame_tackle',
        name: '烈焰冲撞',
        intent: {
          type: 'attack',
          damage: 8,
          description: '造成 8 点伤害，将 1 张「黏糊」洗入弃牌堆。',
        },
        asc: { normal: { damage: 10 } },
        custom: 'spike_slime_flame_tackle',
      },
      {
        id: 'lick',
        name: '舔舐',
        intent: {
          type: 'debuff',
          frail: 1,
          description: '给予 1 层沉重。',
        },
        asc: {},
      },
    ],
  },

  // ------------------------------------------------------------
  // 小型史莱姆 — 只出现在「小型史莱姆」与「史莱姆群」两个遭遇组里，都不分裂
  // wiki：Spike Slime (S) HP 10-14（A7+ 11-15）只有冲撞 5（A2+ 6）
  //       Acid Slime (S)  HP 8-12 （A7+ 9-13） 舔舐 1 虚弱 / 冲撞 3（A2+ 4）
  // ------------------------------------------------------------
  {
    id: 'spike_slime_s',
    acts: [],
    name: '尖刺史莱姆（小）',
    maxHp: [10, 14],
    hpRange: [11, 15], // A7+
    color: '#8a4a5a',
    aiType: 'random',
    moves: [
      {
        id: 'tackle',
        name: '冲撞',
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5 点伤害。',
        },
        asc: { normal: { damage: 6 } },
      },
    ],
  },
  {
    id: 'acid_slime_s',
    acts: [],
    name: '酸液史莱姆（小）',
    maxHp: [8, 12],
    hpRange: [9, 13], // A7+
    color: '#5a8a4a',
    aiType: 'random',
    moves: [
      {
        id: 'lick',
        name: '舔舐',
        intent: {
          type: 'debuff',
          weak: 1,
          description: '给予 1 层虚弱。',
        },
        asc: {},
      },
      {
        id: 'tackle',
        name: '冲撞',
        intent: {
          type: 'attack',
          damage: 3,
          description: '造成 3 点伤害。',
        },
        asc: { normal: { damage: 4 } },
      },
    ],
  },

  // 劫掠者 — 44-48（A7+ 46-50）。与抢劫犯同一套行为：
  // 前两回合「抢夺」，之后 50% 猛冲 / 50% 烟雾弹，烟雾弹之后一回合逃跑。
  // 偷窃量 15 金币（A17+ 20），由 thief_mug 的 custom 结算。
  {
    id: 'looter',
    acts: [1, 2],
    name: '劫掠者',
    maxHp: [44, 48],
    hpRange: [46, 50], // A7+
    color: '#6a6a5a',
    aiType: 'custom',
    customAi: 'looter',
    firstMove: 'mug',
    moves: [
      {
        id: 'mug',
        name: '抢夺',
        intent: { type: 'attack', damage: 10, description: '造成 10 点伤害并窃取 15 金币。' },
        asc: { normal: { damage: 11 } },
        custom: 'thief_mug',
      },
      {
        id: 'lunge',
        name: '猛冲',
        intent: { type: 'attack', damage: 12, description: '造成 12 点伤害。' },
        asc: { normal: { damage: 14 } },
      },
      {
        id: 'smoke_bomb',
        name: '烟雾弹',
        intent: { type: 'defend', block: 6, description: '获得 6 点格挡。' },
        asc: {},
      },
      {
        id: 'escape',
        name: '逃跑',
        intent: { type: 'escape', description: '带着窃取的金币逃离战斗。' },
        asc: {},
        custom: 'thief_escape',
      },
    ],
  },

  // 绿虱 — Curl Up 3-7（首次受击时获得格挡）；随机撕咬/吐丝
  {
    id: 'green_louse',
    acts: [1, 2],
    name: '绿虱',
    maxHp: [8, 13],
    hpRange: [9, 14], // A7+
    color: '#5a8a3a',
    aiType: 'random',
    moves: [
      {
        id: 'bite',
        name: '撕咬',
        // wiki: Deals N damage. N = Number between (5-7;{{Asc|2|6-8}}), chosen at the start of combat.
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5-7 点伤害（战斗开始时随机确定）。',
        },
        randomDamage: [5, 7],
        ascRandomDamage: { normal: [6, 8] },
      },
      {
        id: 'spit_web',
        name: '吐丝',
        intent: {
          type: 'debuff',
          weak: 2,
          description: '给予 2 层虚弱。',
        },
        asc: {},
      },
    ],
  },

  // 红虱 — Curl Up 3-7；随机撕咬/成长
  {
    id: 'red_louse',
    acts: [1, 2],
    name: '红虱',
    maxHp: [8, 12],
    hpRange: [8, 12], // A7+
    color: '#8a3a3a',
    aiType: 'random',
    moves: [
      {
        id: 'bite',
        name: '撕咬',
        // wiki: Deals N damage. N = Number between (5-7;{{Asc|2|6-8}}), chosen at the start of combat.
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5-7 点伤害（战斗开始时随机确定）。',
        },
        randomDamage: [5, 7],
        ascRandomDamage: { normal: [6, 8] },
      },
      {
        id: 'grow',
        name: '成长',
        intent: {
          type: 'buff',
          strength: 3,
          description: '获得 3 点力量。',
        },
        asc: { hard: { strength: 4 } },
      },
    ],
  },

  // 真菌兽 — Spore Cloud 2（死亡时给予玩家 2 层易伤）；随机撕咬/成长
  {
    id: 'fungi_beast',
    acts: [1, 2],
    onDeath: 'spore_cloud', // 孢子云：死亡时给予玩家 2 层易伤
    name: '真菌兽',
    maxHp: [17, 22],
    hpRange: [19, 22], // A7+
    color: '#9a8a5a',
    aiType: 'random',
    moves: [
      {
        id: 'bite',
        name: '撕咬',
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5 点伤害。',
        },
        asc: {},
      },
      {
        id: 'grow',
        name: '成长',
        intent: {
          type: 'buff',
          strength: 3,
          description: '获得 3 点力量。',
        },
        asc: { normal: { strength: 4 }, hard: { strength: 5 } },
      },
    ],
  },

  // 蓝奴隶主 — 随机刺击/耙击
  {
    id: 'blue_slaver',
    acts: [1, 2],
    name: '蓝奴隶主',
    maxHp: [36, 40],
    hpRange: [38, 41], // A7+
    color: '#3a6ea5',
    aiType: 'random',
    moves: [
      {
        id: 'stab',
        name: '刺击',
        intent: {
          type: 'attack',
          damage: 10,
          description: '造成 10 点伤害。',
        },
        asc: { normal: { damage: 13 } },
      },
      {
        id: 'rake',
        name: '耙击',
        intent: {
          type: 'attack_debuff',
          damage: 5,
          weak: 1,
          description: '造成 5 点伤害，给予 1 层虚弱。',
        },
        asc: { normal: { damage: 8 }, hard: { damage: 8, weak: 2 } },
      },
    ],
  },

  // 红奴隶主 — 首回合刺击；之后在「刮击→刮击→刺击」循环中穿插缠绕
  {
    id: 'red_slaver',
    acts: [1, 2],
    name: '红奴隶主',
    maxHp: [36, 40],
    hpRange: [38, 41], // A7+
    color: '#a53a3a',
    aiType: 'custom',
    firstMove: 'stab',
    moves: [
      {
        id: 'stab',
        name: '刺击',
        intent: {
          type: 'attack',
          damage: 11,
          description: '造成 11 点伤害。',
        },
        asc: { normal: { damage: 14 } },
      },
      {
        id: 'scrape',
        name: '刮击',
        intent: {
          type: 'attack_debuff',
          damage: 6,
          vulnerable: 1,
          description: '造成 6 点伤害，给予 1 层易伤。',
        },
        asc: { normal: { damage: 9 }, hard: { damage: 9, vulnerable: 2 } },
      },
      {
        id: 'entangle',
        name: '缠绕',
        intent: {
          type: 'debuff',
          description: '给予 1 层缠绕（本回合不能打出攻击牌）。',
        },
        asc: {},
        custom: 'red_slaver_entangle',
      },
    ],
  },

  // ============================================================
  // Act 1 — 精英 (Elites)
  // ============================================================

  // 哥布林贵族 — 首回合「怒吼」获得激怒；之后随机冲锋/颅击
  {
    id: 'gremlin_nob',
    acts: [1],
    name: '哥布林贵族',
    maxHp: [65, 68],
    hpRange: [68, 72], // A8+
    color: '#8b0000',
    isElite: true,
    aiType: 'random',
    firstMove: 'bellow',
    moves: [
      {
        id: 'bellow',
        name: '怒吼',
        intent: {
          type: 'buff',
          description: '获得 2 层激怒（玩家打出技能牌时，获得 1 点力量）。',
        },
        asc: { hard: { count: 3 } },
        custom: 'gremlin_nob_enrage',
      },
      {
        id: 'rush',
        name: '冲锋',
        intent: {
          type: 'attack',
          damage: 11,
          description: '造成 11 点伤害。',
        },
        asc: { normal: { damage: 16 } },
      },
      {
        id: 'skull_bash',
        name: '颅击',
        intent: {
          type: 'attack_debuff',
          damage: 5,
          vulnerable: 2,
          description: '造成 5 点伤害，给予 2 层易伤。',
        },
        asc: { normal: { damage: 8 } },
      },
    ],
  },

  // 拉加瓦林 — 沉睡 3 回合（金属化 8 格挡/回合）；苏醒后攻击→攻击→吸魂循环
  {
    id: 'lagavulin',
    customAi: 'lagavulin',
    acts: [1],
    name: '拉加瓦林',
    maxHp: [87, 88],
    hpRange: [89, 92], // A8+
    color: '#3a6ea5',
    isElite: true,
    aiType: 'custom',
    firstMove: 'sleep',
    moves: [
      {
        id: 'sleep',
        name: '沉睡',
        intent: {
          type: 'sleep',
          block: 8,
          description: '沉睡中，每回合获得 8 点格挡（金属化）。3 回合后自动苏醒；若受到 HP 伤害则提前苏醒并被眩晕 1 回合。',
        },
        asc: {},
        custom: 'lagavulin_sleep',
      },
      {
        id: 'attack',
        name: '攻击',
        intent: {
          type: 'attack',
          damage: 15,
          description: '造成 15 点伤害。',
        },
        asc: { normal: { damage: 20 } },
      },
      {
        id: 'siphon_soul',
        name: '吸魂',
        intent: {
          type: 'debuff',
          dexterity: -1,
          strength: -1,
          description: '吸取玩家 1 点敏捷，再吸取 1 点力量。',
        },
        asc: { hard: { strength: -2, dexterity: -2 } },
      },
    ],
  },

  // 哨兵 — 3 个一组出现；1 号/3 号首回合电击，2 号首回合光束；之后交替
  {
    id: 'sentry',
    acts: [1, 2],
    // 第二幕不是精英 —— 只在困难池的「哨兵 + 球形守卫」里当普通怪登场
    eliteActs: [1],
    name: '哨兵',
    maxHp: [30, 33],
    hpRange: [31, 36], // A8+
    color: '#5b6fb8',
    isElite: true,
    aiType: 'pattern',
    firstMove: 'bolt',
    // 原版第一幕的哨兵精英战是**三只同场**（wiki: "Sentry is an Elite found in
    // Act 1 in groups of three"）。三只里「中间」那只的招式顺序相反（Beam → Bolt），
    // 由 store 生成战斗时打上 aiState.patternOffset = 1（见 spawnEnemiesWithMeta）。
    party: { from: ['sentry'], count: 2 },
    // wiki infobox：开局自带 Artifact 1（此前漏配，导致它吃到第一个 debuff）
    startBuffs: { artifact: 1 },
    movePattern: ['bolt', 'beam'],
    moves: [
      {
        id: 'beam',
        name: '光束',
        intent: {
          type: 'attack',
          damage: 7,
          description: '造成 7 点伤害。',
        },
        asc: { normal: { damage: 10 } },
      },
      {
        id: 'bolt',
        name: '电击',
        intent: {
          type: 'debuff',
          description: '将 2 张「茫然」状态牌洗入弃牌堆（A18+ 为 3 张）。',
        },
        custom: 'sentry_bolt',
        // wiki: Adds (2;{{Asc|18|3}}) Dazed
        asc: { hard: { count: 3 } },
      },
    ],
  },

  // ============================================================
  // 史莱姆的大 / 中 / 小形态
  //
  // acts 为空是刻意的：这些形态**只能**由遭遇组指定或由分裂产生，
  // 不会出现在「独立随机抽怪」的兜底池里（原版也是如此 ——
  // 大史莱姆只来自第一幕困难池的「大型史莱姆」遭遇，小史莱姆只来自
  // 「小型史莱姆 / 史莱姆群」两个遭遇）。
  // ============================================================

  // 酸液史莱姆（大）— 65-69（A7+ 68-72）。生命 ≤50% 时分裂为 2 只中史莱姆。
  {
    id: 'acid_slime_l',
    name: '酸液史莱姆（大）',
    acts: [],
    maxHp: [65, 69],
    hpRange: [68, 72], // A7+
    color: '#5a8a4a',
    aiType: 'random',
    split: { atHpPercent: 50, into: ['acid_slime_m', 'acid_slime_m'] },
    moves: [
      {
        id: 'corrosive_spit',
        name: '腐蚀喷吐',
        intent: {
          type: 'attack',
          damage: 11,
          description: '造成 11 点伤害，将 2 张「黏糊」洗入弃牌堆。',
        },
        asc: { normal: { damage: 12 } },
        custom: 'acid_slime_corrosive_spit_l',
      },
      {
        id: 'tackle',
        name: '冲撞',
        intent: {
          type: 'attack',
          damage: 16,
          description: '造成 16 点伤害。',
        },
        asc: { normal: { damage: 18 } },
      },
      {
        id: 'lick',
        name: '舔舐',
        intent: {
          type: 'debuff',
          weak: 2,
          description: '给予 2 层虚弱。',
        },
        asc: { hard: { frail: 3 } },
      },
    ],
  },

  // 尖刺史莱姆（大）— 64-70（A7+ 67-73）。生命 ≤50% 时分裂为 2 只中史莱姆。
  {
    id: 'spike_slime_l',
    name: '尖刺史莱姆（大）',
    acts: [],
    maxHp: [64, 70],
    hpRange: [67, 73], // A7+
    color: '#8a4a5a',
    aiType: 'random',
    split: { atHpPercent: 50, into: ['spike_slime_m', 'spike_slime_m'] },
    moves: [
      {
        id: 'flame_tackle',
        name: '烈焰冲撞',
        intent: {
          type: 'attack',
          damage: 16,
          description: '造成 16 点伤害，将 2 张「黏糊」洗入弃牌堆。',
        },
        asc: { normal: { damage: 18 } },
        custom: 'spike_slime_flame_tackle_l',
      },
      {
        id: 'lick',
        name: '舔舐',
        intent: {
          type: 'debuff',
          frail: 2,
          description: '给予 2 层脆弱。',
        },
        asc: { hard: { frail: 3 } },
      },
    ],
  },

  // ============================================================
  // Act 1 — Bosses
  // ============================================================

  // 史莱姆首领 — 黏液喷射→蓄力→猛砸 循环；HP≤50% 时分裂为大史莱姆
  {
    id: 'slime_boss',
    customAi: 'slime_boss',
    acts: [1],
    name: '史莱姆首领',
    maxHp: [112, 112],
    hpRange: [120, 120], // A9+
    color: '#3a8a4a',
    isBoss: true,
    aiType: 'pattern',
    firstMove: 'goop_spray',
    movePattern: ['goop_spray', 'preparing', 'slam'],
    // 生命 ≤50% 时分裂为「酸液大 + 尖刺大」，各携带首领当前生命
    split: { atHpPercent: 50, into: ['acid_slime_l', 'spike_slime_l'] },
    moves: [
      {
        id: 'goop_spray',
        name: '黏液喷射',
        intent: {
          type: 'debuff',
          description: '将 3 张「黏糊」状态牌洗入弃牌堆。',
        },
        asc: { hard: { count: 5 } },
        custom: 'slime_boss_goop_spray',
      },
      {
        id: 'preparing',
        name: '蓄力',
        intent: {
          type: 'buff',
          description: '蓄力中（本回合无效果），下回合将使用「猛砸」。',
        },
        asc: {},
        custom: 'slime_boss_preparing',
      },
      {
        id: 'slam',
        name: '猛砸',
        intent: {
          type: 'attack',
          damage: 29,
          description: '造成 29 点伤害。',
        },
        asc: { normal: { damage: 38 } },
      },
    ],
  },

  // 六火灵 — 首回合激活；第 2 回合分割；随后按火焰计数推进，6 火后地狱火
  {
    id: 'hexaghost',
    customAi: 'hexaghost',
    acts: [1],
    name: '六火灵',
    maxHp: [200, 200],
    hpRange: [211, 211], // A9+
    color: '#ff6600',
    isBoss: true,
    aiType: 'custom',
    firstMove: 'activate',
    moves: [
      {
        id: 'activate',
        name: '激活',
        intent: {
          type: 'buff',
          description: '激活（第 1 回合无动作，第 2 回合开始使用「分割」）。',
        },
        asc: {},
        custom: 'hexaghost_activate',
      },
      {
        id: 'divider',
        name: '分割',
        intent: {
          type: 'attack',
          damage: 6,
          hits: 1,
          multiplier: 1,
          description: '造成 6×(玩家当前 HP÷12，向上取整) 伤害。',
        },
        asc: {},
        custom: 'hexaghost_divider',
      },
      {
        id: 'sear',
        name: '灼烧',
        intent: {
          type: 'attack',
          damage: 5,
          description: '造成 5 点伤害，将 1 张「燃烧」洗入弃牌堆。',
        },
        asc: { hard: { count: 2 } },
        custom: 'hexaghost_sear',
      },
      {
        id: 'tackle',
        name: '冲撞',
        intent: {
          type: 'attack',
          damage: 5,
          hits: 2,
          multiplier: 2,
          description: '造成 5×2 伤害。',
        },
        asc: { normal: { damage: 6 } },
      },
      {
        id: 'inflame',
        name: '燃焰',
        intent: {
          type: 'buff',
          strength: 2,
          block: 12,
          description: '获得 2 点力量和 12 点格挡。',
        },
        asc: { hard: { strength: 3 } },
      },
      {
        id: 'inferno',
        name: '地狱火',
        intent: {
          type: 'attack',
          damage: 2,
          hits: 6,
          multiplier: 6,
          description: '造成 2×6 伤害，将 3 张「燃烧」洗入弃牌堆，并升级所有「燃烧」。',
        },
        asc: { normal: { damage: 3 } },
        custom: 'hexaghost_inferno',
      },
    ],
  },

  // 守护者 — 攻击模式：蓄力→猛击→排汽→旋风；受 30 伤害切换防御模式
  {
    id: 'the_guardian',
    customAi: 'the_guardian',
    acts: [1],
    name: '守护者',
    maxHp: [192, 192],
    hpRange: [200, 200], // A9+
    color: '#8b8b8b',
    isBoss: true,
    aiType: 'custom',
    firstMove: 'charging_up',
    phase2HpThreshold: 30, // Mode Shift 阈值
    moves: [
      // 攻击模式 (Offensive Mode)
      {
        id: 'charging_up',
        name: '蓄力',
        intent: {
          type: 'defend',
          block: 9,
          description: '获得 9 点格挡。',
        },
        asc: {},
      },
      {
        id: 'fierce_bash',
        name: '猛击',
        intent: {
          type: 'attack',
          damage: 27,
          description: '造成 27 点伤害。',
        },
        asc: { normal: { damage: 36 } },
      },
      {
        id: 'vent_steam',
        name: '排汽',
        intent: {
          type: 'debuff',
          weak: 2,
          vulnerable: 2,
          description: '给予 2 层虚弱和 2 层易伤。',
        },
        asc: {},
      },
      {
        id: 'whirlwind',
        name: '旋风',
        intent: {
          type: 'attack',
          damage: 5,
          hits: 4,
          multiplier: 4,
          description: '造成 5×4 伤害。',
        },
        asc: {},
      },
      // 防御模式 (Defensive Mode)
      {
        id: 'defensive_mode',
        name: '防御模式',
        intent: {
          type: 'buff',
          block: 20,
          description: '切换至防御模式，立即获得 20 点格挡和 3 层尖锐外皮。',
        },
        asc: {},
        custom: 'guardian_defensive_mode',
      },
      {
        id: 'roll_attack',
        name: '滚动攻击',
        intent: {
          type: 'attack',
          damage: 7,
          description: '造成 7 点伤害。',
        },
        asc: { normal: { damage: 10 } },
      },
      {
        id: 'twin_slam',
        name: '双重猛砸',
        intent: {
          type: 'attack',
          damage: 8,
          hits: 2,
          multiplier: 2,
          description: '造成 8×2 伤害，移除尖锐外皮并切换回攻击模式。',
        },
        asc: {},
        custom: 'guardian_twin_slam',
      },
    ],
  },
];

// 三幕敌人合并；导入顺序即数据顺序，id 需全局唯一
export const ENEMIES: EnemyDef[] = [...ACT1_ENEMIES, ...ACT2_ENEMIES, ...ACT3_ENEMIES, ...ORIGINAL_ACT_ONE_ENEMIES];

const ENEMY_MAP = new Map<string, EnemyDef>(ENEMIES.map(e => [e.id, e]));

export function getEnemy(id: string): EnemyDef | undefined {
  return ENEMY_MAP.get(id);
}

// 该幕该类型是否存在专属敌人（供验证器检出数据缺口）
export function hasActPool(act: number, type: 'monster' | 'elite' | 'boss'): boolean {
  return ENEMIES.some(e => matchType(e, type) && actsOf(e, type).includes(act));
}

/**
 * 敌人「在哪些幕以该档位出现」。
 * 精英允许用 eliteActs 覆盖 acts —— 哨兵的 acts 是 [1, 2]（两幕都有它），
 * 但它**只在第一幕算精英**；第二幕它是困难池里的普通怪。
 */
function actsOf(e: EnemyDef, type: 'monster' | 'elite' | 'boss'): number[] {
  if (type === 'elite' && e.eliteActs) return e.eliteActs;
  return e.acts ?? [1];
}

function matchType(e: EnemyDef, type: 'monster' | 'elite' | 'boss'): boolean {
  if (type === 'boss') return !!e.isBoss;
  if (type === 'elite') return !!e.isElite;
  return !e.isBoss && !e.isElite;
}

export function getEnemiesForAct(act: number, type: 'monster' | 'elite' | 'boss'): EnemyDef[] {
  const byType = ENEMIES.filter(e => matchType(e, type));
  const pool = byType.filter(e => actsOf(e, type).includes(act));
  // 兜底：某一幕的该类型敌人尚未填充时退回全池，避免 rng.pick([]) 崩溃。
  // 这是数据缺口而非正常状态 —— hasActPool() 会把它暴露出来，验证器报 WARN。
  return pool.length > 0 ? pool : byType;
}
