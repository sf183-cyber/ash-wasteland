import type { EnemyDef } from '../types';

// ============================================================
// 第二幕 / 第三幕敌人
// ============================================================
// 数值来源：https://slaythespire.wiki.gg/wiki/（?action=raw 逐页核对）
// HP 为主难度区间，hpRange 为 A7+/A8+/A9+ 区间。
//
// 说明：StS 里不少敌人靠专属 Power 工作 —— Malleable / Life Link / Curiosity /
// Minion / Time Warp / Intangible 这些管线**都已建**（见 data/buffInfo.ts 与
// engine/combat/buffs.ts）。目前仍未实现的只有「鸟」的 Flying（受攻击伤害减半、
// 一回合内打够次数才落地）。
// 注意：数据里任何 custom 都必须在 engine/combat/enemies.ts 的 applyEnemyMoveCustom
// 里有对应分支，否则会落到 default 分支打出 [未实现] 提示。
// ============================================================

export const ACT2_ENEMIES: EnemyDef[] = [
  // ============================================================
  // Act 2 — 普通敌人
  // ============================================================

  // 鸟 — 25-31（A7+ 26-33）。飞行机制（Flying 3：受攻击伤害减半，一回合内打够次数才落地）
  // 未实现，故只保留落地后的三招。
  {
    id: 'byrd',
    name: '鸟',
    acts: [2],
    maxHp: [25, 31],
    hpRange: [26, 33],
    color: '#8fb8d8',
    // wiki Byrd：Powers = Flying 3（{{Asc|17|4}}）
    //   Flying = 受到的**攻击**伤害减半；一回合内被打够充能次数就落地；
    //   没被扣光的话在自己回合开始时回满。间接伤害不计数也不减半。
    startBuffs: { flying: 3 },
    ascStartBuffs: { hard: { flying: 4 } },
    aiType: 'custom',
    customAi: 'byrd',
    firstMove: 'peck',
    moves: [
      {
        id: 'peck',
        name: '啄击',
        intent: { type: 'attack', damage: 1, hits: 5, multiplier: 5, description: '造成 1×5 伤害（A2+ 为 1×6）。' },
        // wiki: Deals (1×5;{{Asc|2|1×6}}) damage
        asc: { normal: { hits: 6 } },
      },
      {
        id: 'caw',
        name: '啼叫',
        intent: { type: 'buff', strength: 1, description: '获得 1 点力量。' },
        asc: {},
      },
      {
        id: 'swoop',
        name: '俯冲',
        intent: { type: 'attack', damage: 12, description: '造成 12 点伤害（A2+ 为 14）。' },
        // wiki: Deals (12;{{Asc|2|14}}) damage
        asc: { normal: { damage: 14 } },
      },
      // ---- 落地后的三步（由 byrd 的 AI 按 moveHistory 依次取出）----
      {
        id: 'stunned',
        name: '眩晕',
        intent: { type: 'stun', description: '什么都不做。' },
      },
      {
        id: 'headbutt',
        name: '头槌',
        intent: { type: 'attack', damage: 3, description: '造成 3 点伤害。' },
        asc: {},
      },
      {
        id: 'go_airborne',
        name: '起飞',
        intent: { type: 'unknown', description: '重新飞上天空（获得 3 层飞行，A17+ 为 4）。' },
        custom: 'byrd_go_airborne',
        // wiki: Gains (3;{{Asc|17|4}}) Flying
        asc: { hard: { count: 4 } },
      },
    ],
  },

  // 神选者 — 95-99（A7+ 98-103）
  {
    id: 'chosen',
    name: '神选者',
    acts: [2],
    maxHp: [95, 99],
    hpRange: [98, 103],
    color: '#7a6aa5',
    aiType: 'custom',
    customAi: 'chosen',
    firstMove: 'poke',
    moves: [
      {
        id: 'poke',
        name: '戳刺',
        intent: { type: 'attack', damage: 5, hits: 2, multiplier: 2, description: '造成 5×2 伤害。' },
        asc: { normal: { damage: 6 } },
      },
      {
        id: 'hex',
        name: '六芒诅咒',
        intent: { type: 'debuff', description: '给予「六芒诅咒」（打出非攻击牌时洗入茫然）。' },
        asc: {},
        custom: 'chosen_hex',
      },
      {
        id: 'debilitate',
        name: '削弱',
        intent: { type: 'debuff_attack', damage: 10, vulnerable: 2, description: '造成 10 点伤害并给予 2 层易伤。' },
        asc: { normal: { damage: 12 } },
      },
      {
        id: 'drain',
        name: '汲取',
        intent: { type: 'debuff', weak: 3, description: '给予你 3 层虚弱，自身获得 3 点力量。' },
        asc: {},
        custom: 'chosen_drain',
      },
      {
        id: 'zap',
        name: '电击',
        intent: { type: 'attack', damage: 18, description: '造成 18 点伤害。' },
        asc: { normal: { damage: 21 } },
      },
    ],
  },

  // 甲壳寄生虫 — 68-72（A7+ 70-75）。板甲 14；吸命回复未格挡伤害。
  {
    id: 'shelled_parasite',
    name: '甲壳寄生虫',
    acts: [2],
    maxHp: [68, 72],
    hpRange: [70, 75],
    color: '#8a7a5a',
    aiType: 'custom',
    customAi: 'shelled_parasite',
    firstMove: 'double_strike',
    startBuffs: { platedArmor: 14 },
    moves: [
      {
        id: 'double_strike',
        name: '双重打击',
        intent: { type: 'attack', damage: 6, hits: 2, multiplier: 2, description: '造成 6×2 伤害。' },
        asc: { normal: { damage: 7 } },
      },
      {
        id: 'life_suck',
        name: '吸命',
        intent: { type: 'buff_attack', damage: 10, description: '造成 10 点伤害，回复等同于未格挡伤害的生命。' },
        asc: { normal: { damage: 12 } },
        custom: 'shelled_parasite_life_suck',
      },
      {
        id: 'fell',
        name: '猛击',
        intent: { type: 'debuff_attack', damage: 18, frail: 2, description: '造成 18 点伤害并给予 2 层沉重。' },
        asc: { normal: { damage: 21 } },
      },
    ],
  },

  // 球形守卫 — 20 血，开局 40 格挡 + 3 工件 + 壁垒（格挡不随回合结束清零）
  {
    id: 'spheric_guardian',
    name: '球形守卫',
    acts: [2, 3],
    maxHp: [20, 20],
    color: '#a0b8c8',
    aiType: 'custom',
    customAi: 'spheric_guardian',
    firstMove: 'activate',
    startBuffs: { artifact: 3, barricade: 1 },
    startBlock: 40,
    moves: [
      {
        id: 'activate',
        name: '激活',
        intent: { type: 'defend', block: 25, description: '获得 25 点格挡。' },
        asc: { hard: { block: 35 } },
      },
      {
        id: 'debuff_attack',
        name: '削弱攻击',
        intent: { type: 'debuff_attack', damage: 10, frail: 5, description: '造成 10 点伤害并给予 5 层沉重。' },
        asc: { normal: { damage: 11 } },
      },
      {
        id: 'slam',
        name: '猛击',
        intent: { type: 'attack', damage: 10, hits: 2, multiplier: 2, description: '造成 10×2 伤害。' },
        asc: { normal: { damage: 11 } },
      },
      {
        id: 'harden',
        name: '硬化',
        intent: { type: 'attack_defend', damage: 10, block: 15, description: '造成 10 点伤害并获得 15 点格挡。' },
        asc: { normal: { damage: 11 } },
      },
    ],
  },

  // 蛇草 — 75-79（A7+ 78-82）。开局 3 层柔韧（受击时先加等量格挡，每次交锋递减）。
  {
    id: 'snake_plant',
    name: '蛇草',
    acts: [2],
    maxHp: [75, 79],
    hpRange: [78, 82],
    color: '#5a9a5a',
    aiType: 'random',
    startBuffs: { malleable: 3 },
    moves: [
      {
        id: 'chomp_chomp',
        name: '连咬',
        intent: { type: 'attack', damage: 7, hits: 3, multiplier: 3, description: '造成 7×3 伤害。' },
        asc: { normal: { damage: 8 } },
      },
      {
        id: 'enfeebling_spores',
        name: '衰弱孢子',
        intent: { type: 'debuff', frail: 2, weak: 2, description: '给予 2 层沉重和 2 层虚弱。' },
        asc: {},
      },
    ],
  },

  // 蛇蜥 — 114-120（A7+ 120-125）。困惑（Confused）会随机化手牌费用。
  {
    id: 'snecko',
    name: '蛇蜥',
    acts: [2],
    maxHp: [114, 120],
    hpRange: [120, 125],
    color: '#6a8a3a',
    aiType: 'custom',
    customAi: 'snecko',
    firstMove: 'perplexing_glare',
    moves: [
      {
        id: 'perplexing_glare',
        name: '困惑凝视',
        intent: { type: 'debuff', description: '给予「困惑」：你的手牌与之后抽到的牌费用随机化。' },
        custom: 'snecko_perplexing_glare',
      },
      {
        id: 'bite',
        name: '撕咬',
        intent: { type: 'attack', damage: 15, description: '造成 15 点伤害。' },
        asc: { normal: { damage: 18 } },
      },
      {
        id: 'tail_whip',
        name: '尾鞭',
        intent: { type: 'debuff_attack', damage: 8, vulnerable: 2, description: '造成 8 点伤害并给予 2 层易伤。' },
        asc: { normal: { damage: 10 }, hard: { damage: 10, weak: 2 } },
      },
    ],
  },

  // 百夫长 — 76-80（A7+ 78-83）
  {
    id: 'centurion',
    name: '百夫长',
    acts: [2],
    maxHp: [76, 80],
    hpRange: [78, 83],
    color: '#b8a060',
    aiType: 'random',
    moves: [
      {
        id: 'slash',
        name: '斩击',
        intent: { type: 'attack', damage: 12, description: '造成 12 点伤害。' },
        asc: { normal: { damage: 14 } },
      },
      {
        id: 'protect',
        name: '保护',
        intent: { type: 'defend', description: '为神秘者提供 15 点格挡（无神秘者时为自己）。' },
        asc: { hard: { block: 20 } },
        custom: 'centurion_protect',
      },
      {
        id: 'fury',
        name: '狂怒',
        intent: { type: 'attack', damage: 6, hits: 3, multiplier: 3, description: '造成 6×3 伤害。' },
        asc: { normal: { damage: 7 } },
      },
    ],
  },

  // 神秘者 — 48-56（A7+ 50-58）。治疗未满血敌人 / 全体加力量。
  {
    id: 'mystic',
    name: '神秘者',
    acts: [2],
    maxHp: [48, 56],
    hpRange: [50, 58],
    color: '#8a6ab8',
    aiType: 'custom',
    customAi: 'mystic',
    moves: [
      {
        id: 'attack',
        name: '攻击',
        intent: { type: 'debuff_attack', damage: 8, frail: 2, description: '造成 8 点伤害并给予 2 层沉重。' },
        asc: { normal: { damage: 9 } },
      },
      {
        id: 'buff',
        name: '祝福',
        intent: { type: 'buff', description: '所有敌人获得 2 点力量。' },
        asc: { normal: { strength: 3 }, hard: { strength: 4 } },
        custom: 'mystic_buff',
      },
      {
        id: 'heal',
        name: '治疗',
        intent: { type: 'buff', description: '所有敌人回复 16 点生命。' },
        asc: { hard: { count: 20 } },
        custom: 'mystic_heal',
      },
    ],
  },

  // 劫匪 — 48-52（A7+ 50-54）。抢夺会偷走金币；逃跑时带走，被击杀则夺回。
  {
    id: 'mugger',
    name: '劫匪',
    acts: [2],
    maxHp: [48, 52],
    hpRange: [50, 54],
    color: '#5a7a8a',
    aiType: 'custom',
    customAi: 'mugger',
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
        intent: { type: 'attack', damage: 16, description: '造成 16 点伤害。' },
        asc: { normal: { damage: 18 } },
      },
      {
        id: 'smoke_bomb',
        name: '烟雾弹',
        intent: { type: 'defend', block: 11, description: '获得 11 点格挡。' },
        asc: { hard: { block: 17 } },
      },
      {
        id: 'escape',
        name: '逃跑',
        intent: { type: 'unknown', description: '带着窃取的金币逃离战斗。' },
        asc: {},
        custom: 'thief_escape',
      },
    ],
  },

  // ============================================================
  // Act 2 — 精英
  // ============================================================

  // 小鬼头目 — 140-148（A9+ 145-155）
  {
    id: 'gremlin_leader',
    name: '小鬼头目',
    acts: [2],
    maxHp: [140, 148],
    hpRange: [145, 155],
    color: '#a05a5a',
    isElite: true,
    aiType: 'custom',
    customAi: 'gremlin_leader',
    // wiki: 「As an Elite encounter alongside: 2 random Gremlins」
    // minion=true → 打上「爪牙」标记：头目一死，小鬼们退出战斗（Minion）
    party: {
      from: ['mad_gremlin', 'sneaky_gremlin', 'fat_gremlin', 'shield_gremlin', 'gremlin_wizard'],
      count: 2,
      minion: true,
    },
    moves: [
      {
        id: 'encourage',
        name: '鼓舞',
        intent: { type: 'defend_buff', block: 6, description: '其他敌人获得 6 点格挡，全体获得 3 点力量。' },
        // wiki: 全体 +3 力量、其他敌人 +6 格挡；A3+ 力量 4，A18+ 力量 5 且格挡 10
        asc: { normal: { strength: 4 }, hard: { strength: 5, block: 10 } },
        custom: 'gremlin_leader_encourage',
      },
      {
        id: 'stab',
        name: '刺击',
        intent: { type: 'attack', damage: 6, hits: 3, multiplier: 3, description: '造成 6×3 伤害。' },
        asc: {},
      },
      {
        id: 'rally',
        name: '集结！',
        intent: { type: 'unknown', description: '召唤 2 只随机小鬼。' },
        asc: {},
        custom: 'gremlin_leader_rally',
      },
    ],
  },

  // 刺书 — 160-164（A9+ 168-172）。连续刺击段数随使用次数增长。
  {
    id: 'book_of_stabbing',
    name: '刺书',
    acts: [2],
    maxHp: [160, 164],
    hpRange: [168, 172],
    color: '#8a4a6a',
    isElite: true,
    aiType: 'custom',
    customAi: 'book_of_stabbing',
    moves: [
      {
        id: 'multi_stab',
        name: '连续刺击',
        intent: { type: 'attack', damage: 6, hits: 2, multiplier: 2, description: '造成 6×N 伤害（N = 本场使用次数 + 2）。' },
        asc: { normal: { damage: 7 } },
        custom: 'book_multi_stab',
      },
      {
        id: 'big_stab',
        name: '猛刺',
        intent: { type: 'attack', damage: 21, description: '造成 21 点伤害。' },
        asc: { normal: { damage: 24 } },
      },
    ],
  },

  // 工头 — 54-60（A7+ 57-64）
  {
    id: 'taskmaster',
    name: '工头',
    acts: [2],
    maxHp: [54, 60],
    hpRange: [57, 64],
    color: '#7a5a4a',
    isElite: true,
    aiType: 'random',
    // wiki: 第二幕的「Slavers」精英 = 工头 + 2 个奴隶主（蓝/红各一，这里每只独立随机）。
    // 奴隶主**不是**爪牙（Minion 只覆盖小鬼帮/青铜球/火炬头/匕首），主人死了它们不跑。
    party: { from: ['blue_slaver', 'red_slaver'], count: 2 },
    moves: [
      {
        id: 'scouring_whip',
        name: '鞭笞',
        intent: { type: 'debuff_attack', damage: 7, description: '造成 7 点伤害，将 1 张「伤口」洗入弃牌堆。' },
        asc: { normal: { count: 2 }, hard: { count: 3, strength: 1 } },
        custom: 'taskmaster_scouring_whip',
      },
    ],
  },

  // ============================================================
  // Act 2 — Boss
  // ============================================================

  // 青铜自动机 — 300（A9+ 320），开局 3 工件，首回合召唤 2 个青铜球
  {
    id: 'bronze_automaton',
    name: '青铜自动机',
    acts: [2],
    maxHp: [300, 300],
    hpRange: [320, 320],
    color: '#b08040',
    isBoss: true,
    aiType: 'custom',
    customAi: 'bronze_automaton',
    firstMove: 'spawn_orbs',
    startBuffs: { artifact: 3 },
    moves: [
      {
        id: 'spawn_orbs',
        name: '召唤能量球',
        intent: { type: 'unknown', description: '召唤 2 个青铜球。' },
        asc: {},
        custom: 'automaton_spawn_orbs',
      },
      {
        id: 'flail',
        name: '连枷',
        intent: { type: 'attack', damage: 7, hits: 2, multiplier: 2, description: '造成 7×2 伤害。' },
        asc: { normal: { damage: 8 } },
      },
      {
        id: 'boost',
        name: '增强',
        intent: { type: 'defend_buff', block: 9, strength: 3, description: '获得 3 点力量和 9 点格挡。' },
        asc: { normal: { strength: 4, block: 12 } },
      },
      {
        id: 'hyper_beam',
        name: '超能光束',
        intent: { type: 'attack', damage: 45, description: '造成 45 点伤害。' },
        asc: { normal: { damage: 50 } },
      },
      {
        id: 'stunned',
        name: '眩晕',
        intent: { type: 'unknown', description: '本回合无动作。' },
        asc: {},
      },
    ],
  },

  // 青铜球 — 52-58（A7+ 54-60），仅由自动机召唤
  {
    id: 'bronze_orb',
    name: '青铜球',
    acts: [],
    maxHp: [52, 58],
    hpRange: [54, 60],
    ascTier: 'boss',   // 青铜自动机的召唤物，血量按 Boss 档
    color: '#c8a050',
    aiType: 'custom',
    customAi: 'bronze_orb',
    moves: [
      {
        id: 'stasis',
        name: '停滞',
        intent: { type: 'debuff', description: '夺取你抽牌堆中最高稀有度的一张牌，直到它死亡才归还。' },
        asc: {},
        custom: 'bronze_orb_stasis',
      },
      {
        id: 'support_beam',
        name: '支援光束',
        intent: { type: 'defend', description: '青铜自动机获得 12 点格挡。' },
        asc: {},
        custom: 'bronze_orb_support_beam',
      },
      {
        id: 'beam',
        name: '光束',
        intent: { type: 'attack', damage: 8, description: '造成 8 点伤害。' },
        asc: {},
      },
    ],
  },

  // 冠军 — 420（A9+ 440）。血线过半后进入二阶段（愤怒 → 处决 → 随机×2 + 处决）
  {
    id: 'the_champ',
    name: '冠军',
    acts: [2],
    maxHp: [420, 420],
    hpRange: [440, 440],
    color: '#b05050',
    isBoss: true,
    aiType: 'custom',
    customAi: 'the_champ',
    moves: [
      {
        id: 'heavy_slash',
        name: '重斩',
        intent: { type: 'attack', damage: 16, description: '造成 16 点伤害。' },
        asc: { normal: { damage: 18 } },
      },
      {
        id: 'face_slap',
        name: '扇击',
        intent: { type: 'debuff_attack', damage: 12, frail: 2, vulnerable: 2, description: '造成 12 点伤害，给予 2 层沉重与 2 层易伤。' },
        asc: { normal: { damage: 14 } },
      },
      {
        id: 'defensive_stance',
        name: '防御姿态',
        intent: { type: 'defend_buff', block: 15, description: '获得 15 点格挡和 5 层金属化。' },
        asc: { normal: { block: 18 }, hard: { block: 20 } },
        custom: 'champ_defensive_stance',
      },
      {
        id: 'gloat',
        name: '自夸',
        intent: { type: 'buff', strength: 2, description: '获得 2 点力量。' },
        asc: { normal: { strength: 3 }, hard: { strength: 4 } },
      },
      {
        id: 'taunt',
        name: '嘲讽',
        intent: { type: 'debuff', weak: 2, vulnerable: 2, description: '给予 2 层虚弱和 2 层易伤。' },
        asc: {},
      },
      {
        id: 'anger',
        name: '愤怒',
        intent: { type: 'buff', strength: 6, description: '清除自身所有负面状态，获得 6 点力量。' },
        asc: { normal: { strength: 9 }, hard: { strength: 12 } },
        custom: 'champ_anger',
      },
      {
        id: 'execute',
        name: '处决',
        intent: { type: 'attack', damage: 10, hits: 2, multiplier: 2, description: '造成 10×2 伤害。' },
        asc: {},
      },
    ],
  },

  // 收藏家 — 282（A9+ 300），首回合召唤至多 2 个火炬头，第 4 回合必用超强诅咒
  {
    id: 'the_collector',
    name: '收藏家',
    acts: [2],
    maxHp: [282, 282],
    hpRange: [300, 300],
    color: '#9a5aa8',
    isBoss: true,
    aiType: 'custom',
    customAi: 'the_collector',
    firstMove: 'spawn',
    moves: [
      {
        id: 'spawn',
        name: '召唤',
        intent: { type: 'unknown', description: '召唤至多 2 个火炬头。' },
        asc: {},
        custom: 'collector_spawn',
      },
      {
        id: 'fireball',
        name: '火球',
        intent: { type: 'attack', damage: 18, description: '造成 18 点伤害。' },
        asc: { normal: { damage: 21 } },
      },
      {
        id: 'buff',
        name: '祝福',
        intent: { type: 'defend_buff', block: 15, description: '所有敌人获得 3 点力量，自身获得 15 点格挡。' },
        asc: { normal: { strength: 4, block: 18 }, hard: { strength: 5, block: 23 } },
        custom: 'collector_buff',
      },
      {
        id: 'mega_debuff',
        name: '超强诅咒',
        intent: { type: 'debuff', weak: 3, vulnerable: 3, frail: 3, description: '给予 3 层虚弱、3 层易伤、3 层沉重。' },
        asc: { hard: { weak: 5, vulnerable: 5, frail: 5 } },
      },
    ],
  },

  // 火炬头 — 38-40（A7+ 40-45），仅由收藏家召唤
  {
    id: 'torch_head',
    name: '火炬头',
    acts: [],
    maxHp: [38, 40],
    hpRange: [40, 45],
    ascTier: 'boss',   // 收藏家的召唤物，血量按 Boss 档
    color: '#d08040',
    aiType: 'random',
    moves: [
      {
        id: 'tackle',
        name: '冲撞',
        intent: { type: 'attack', damage: 7, description: '造成 7 点伤害。' },
        asc: {},
      },
    ],
  },
];

export const ACT3_ENEMIES: EnemyDef[] = [
  // ============================================================
  // Act 3 — 普通敌人
  // ============================================================

  // 暗灵 — 48-56（A9+ 50-59）。生命链接已实现（见下方 startBuffs，
  // 同类还有存活时死亡不消失，2 个己方回合后以 50% 生命复活）。
  {
    id: 'darkling',
    name: '暗灵',
    acts: [3],
    maxHp: [48, 56],
    hpRange: [50, 59],
    color: '#4a4a6a',
    // 生命链接（wiki Life Link）：同类还有存活时，死亡后 2 个己方回合以 50% 生命复活。
    // 三只同时死则没人可依 → 真死（Fatal 只看最后一只）。
    startBuffs: { lifeLink: 1 },
    aiType: 'random',
    moves: [
      {
        id: 'harden',
        name: '硬化',
        intent: { type: 'defend', block: 12, description: '获得 12 点格挡。' },
        // wiki: 12 格挡；A17+ 额外获得 2 力量
        asc: { hard: { strength: 2 } },
      },
      {
        id: 'nip',
        name: '啃咬',
        // wiki: Deals N damage. N = Number between (7-11;{{Asc|2|9-13}}), chosen at the start of combat.
        intent: { type: 'attack', damage: 9, description: '造成 9 点伤害（开局在 7-11 间随机确定）。' },
        randomDamage: [7, 11],
        ascRandomDamage: { normal: [9, 13] },
      },
      {
        id: 'chomp',
        name: '撕咬',
        intent: { type: 'attack', damage: 8, hits: 2, multiplier: 2, description: '造成 8×2 伤害（A2+ 为 9×2）。' },
        // wiki: Deals (8×2;{{Asc|2|9×2}}) damage.
        asc: { normal: { damage: 9 } },
      },
    ],
  },

  // 光球行者 — 90-96（A9+ 92-102）
  {
    id: 'orb_walker',
    name: '光球行者',
    acts: [3],
    maxHp: [90, 96],
    hpRange: [92, 102],
    color: '#7a7ad0',
    aiType: 'random',
    moves: [
      {
        id: 'laser',
        name: '激光',
        intent: { type: 'debuff_attack', damage: 10, description: '造成 10 点伤害，将 1 张「燃烧」洗入抽牌堆、1 张洗入弃牌堆。' },
        asc: { normal: { damage: 11 } },
        custom: 'orb_walker_laser',
      },
      {
        id: 'claw',
        name: '爪击',
        intent: { type: 'attack', damage: 15, description: '造成 15 点伤害。' },
        asc: { normal: { damage: 16 } },
      },
    ],
  },

  // ------------------------------------------------------------
  // 共生体（原版 Shapes）— 三种形态共用同一遭遇组「3 Shapes / 4 Shapes」，
  // 组内从下面三个里等概率抽取（见 data/encounters.ts 的 SHAPES）。
  // ------------------------------------------------------------

  // 排斥者 — 29-35（A7+ 31-38）
  {
    id: 'repulsor',
    name: '排斥者',
    acts: [3],
    maxHp: [29, 35],
    hpRange: [31, 38],
    color: '#5a8a8a',
    aiType: 'random',
    moves: [
      {
        id: 'daze',
        name: '眩晕波',
        intent: { type: 'debuff', description: '将 2 张「茫然」洗入抽牌堆。' },
        asc: {},
        custom: 'repulsor_daze',
      },
      {
        id: 'attack',
        name: '攻击',
        intent: { type: 'attack', damage: 11, description: '造成 11 点伤害。' },
        asc: { normal: { damage: 13 } },
      },
    ],
  },

  // 自爆者 — 30（A7+ 30-35），固定 攻击→攻击→自爆
  {
    id: 'exploder',
    name: '自爆者',
    acts: [3],
    maxHp: [30, 30],
    hpRange: [30, 35],
    color: '#d07050',
    aiType: 'pattern',
    movePattern: ['attack', 'attack', 'explode'],
    moves: [
      {
        id: 'attack',
        name: '攻击',
        intent: { type: 'attack', damage: 9, description: '造成 9 点伤害。' },
        asc: { normal: { damage: 11 } },
      },
      {
        id: 'explode',
        name: '自爆',
        intent: { type: 'attack', damage: 30, description: '造成 30 点伤害并自毁。' },
        asc: {},
        custom: 'enemy_self_destruct',
      },
    ],
  },

  // 尖刺体 — 42-56（A7+ 44-60），开局 3 荆棘
  {
    id: 'spiker',
    name: '尖刺体',
    acts: [3],
    maxHp: [42, 56],
    hpRange: [44, 60],
    color: '#8a6a4a',
    aiType: 'random',
    startBuffs: { thorns: 3 },
    // wiki：Thorns 3（{{Asc|2|4}} | {{Asc|17|7}}）—— 普通怪，A2/A17 即 normal/hard 档
    ascStartBuffs: { normal: { thorns: 4 }, hard: { thorns: 7 } },
    moves: [
      {
        id: 'attack',
        name: '攻击',
        intent: { type: 'attack', damage: 7, description: '造成 7 点伤害。' },
        asc: { normal: { damage: 9 } },
      },
      {
        id: 'buff_thorns',
        name: '增生尖刺',
        intent: { type: 'buff', thorns: 2, description: '获得 2 层荆棘。' },
        asc: {},
      },
    ],
  },

  // ============================================================
  // Act 3 — 第三幕专属普通敌人（巨口 / 尖塔增生 / 瞬逝 / 蠕动团）
  // 数值来源：https://slaythespire.wiki.gg/wiki/<页>?action=raw 逐页核对
  // ============================================================

  // 巨口 — 300（全飞升档固定，wiki 明确「唯一不随飞升改变最大生命的敌人」）。
  // 首招固定「咆哮」；之后 Slam/Nom Nom 各半；Nom Nom 后必接「垂涎」。
  {
    id: 'the_maw',
    name: '巨口',
    acts: [3],
    maxHp: [300, 300],
    color: '#8a5a7a',
    aiType: 'custom',
    customAi: 'the_maw',
    firstMove: 'roar',
    moves: [
      {
        id: 'roar',
        name: '咆哮',
        intent: { type: 'debuff', weak: 3, frail: 3, description: '给予 3 层虚弱和 3 层沉重。' },
        asc: { hard: { weak: 5, frail: 5 } },
      },
      {
        id: 'slam',
        name: '猛击',
        intent: { type: 'attack', damage: 25, description: '造成 25 点伤害。' },
        asc: { normal: { damage: 30 } },
      },
      {
        // 段数 = ceil(当前回合数 / 2)，由 setIntentFromNextMove 动态写入
        id: 'nom_nom',
        name: '狼吞虎咽',
        intent: { type: 'attack', damage: 5, hits: 1, multiplier: 5, description: '造成 5×N 伤害（N = 回合数 ÷ 2 向上取整）。' },
        asc: {},
      },
      {
        id: 'drool',
        name: '垂涎',
        intent: { type: 'buff', strength: 3, description: '获得 3 点力量。' },
        asc: { hard: { strength: 5 } },
      },
    ],
  },

  // 尖塔增生 — 170（A9+ 190）。收束（Constricted）每回合结束扣等量生命且不衰减。
  {
    id: 'spire_growth',
    name: '尖塔增生',
    acts: [3],
    maxHp: [170, 170],
    hpRange: [190, 190],
    color: '#6a8a5a',
    aiType: 'custom',
    customAi: 'spire_growth',
    moves: [
      {
        id: 'constrict',
        name: '收束',
        intent: { type: 'debuff', description: '给予 10 层「收束」（每回合结束失去等量生命，不衰减）。' },
        asc: { normal: { count: 12 } },
        custom: 'spire_growth_constrict',
      },
      {
        id: 'quick_tackle',
        name: '快速冲撞',
        intent: { type: 'attack', damage: 16, description: '造成 16 点伤害。' },
        asc: { normal: { damage: 18 } },
      },
      {
        id: 'smash',
        name: '重砸',
        intent: { type: 'attack', damage: 22, description: '造成 22 点伤害。' },
        asc: { normal: { damage: 25 } },
      },
    ],
  },

  // 瞬逝 — 999 生命，活满 5 回合（A17+ 6）后自动消亡；伤害每回合 +10。
  // 攻击基准 20 + 回合数×10（A2+ 改为 30 + 回合数×10，故用 ascDamageBonus 覆盖为 +10）
  {
    id: 'transient',
    name: '瞬逝',
    acts: [3],
    maxHp: [999, 999],
    color: '#6ac0d0',
    aiType: 'custom',
    customAi: 'transient',
    fadingTurns: 5,
    moves: [
      {
        id: 'attack',
        name: '攻击',
        // wiki: Deals (20+N;{{Asc|2|30+N}}) damage，N = 当前回合数 × 10
        // 基值 20 是 A0 档；A2+ 的 30 由 asc 换成基准，动态部分在 setIntentFromNextMove 里叠加。
        intent: { type: 'attack', damage: 20, description: '造成 (20 + 回合数×10) 点伤害（A2+ 基准 30）。' },
        asc: { normal: { damage: 30 } },
      },
    ],
  },

  // 蠕动团 — 160（A9+ 175）。开局 4 层柔韧 + 反应（受攻击伤害时重掷意图）。
  // 「寄生」会把一张「寄生」诅咒**永久**加入牌组（经 pendingDeckAdds 交给 store 落盘）。
  {
    id: 'writhing_mass',
    name: '蠕动团',
    acts: [3],
    maxHp: [160, 160],
    hpRange: [175, 175],
    color: '#8a4a8a',
    aiType: 'custom',
    customAi: 'writhing_mass',
    startBuffs: { malleable: 4, reactive: 1 },
    moves: [
      {
        id: 'multi_hit',
        name: '连环击',
        intent: { type: 'attack', damage: 7, hits: 3, multiplier: 3, description: '造成 7×3 伤害。' },
        asc: { normal: { damage: 9 } },
      },
      {
        id: 'debuff_attack',
        name: '削弱攻击',
        intent: { type: 'debuff_attack', damage: 10, weak: 2, vulnerable: 2, description: '造成 10 点伤害并给予 2 层虚弱和 2 层易伤。' },
        asc: { normal: { damage: 12 } },
      },
      {
        id: 'big_hit',
        name: '重击',
        intent: { type: 'attack', damage: 32, description: '造成 32 点伤害。' },
        asc: { normal: { damage: 38 } },
      },
      {
        id: 'block_attack',
        name: '格挡攻击',
        intent: { type: 'attack_defend', damage: 15, block: 16, description: '造成 15 点伤害并获得 16 点格挡。' },
        asc: { normal: { damage: 16 } },
      },
      {
        id: 'parasite',
        name: '寄生',
        intent: { type: 'debuff', description: '将一张「寄生」永久加入你的牌组。' },
        asc: {},
        custom: 'writhing_mass_parasite',
      },
    ],
  },

  // ============================================================
  // Act 3 — 精英
  // ============================================================

  // 巨首 — 500（A9+ 520）。前 4 回合随机，之后固定「时候到了」且伤害递增。
  {
    id: 'giant_head',
    name: '巨首',
    acts: [3],
    maxHp: [500, 500],
    hpRange: [520, 520],
    color: '#9a9a8a',
    isElite: true,
    aiType: 'custom',
    customAi: 'giant_head',
    moves: [
      {
        id: 'count',
        name: '计数',
        intent: { type: 'attack', damage: 13, description: '造成 13 点伤害。' },
        asc: {},
      },
      {
        id: 'glare',
        name: '凝视',
        intent: { type: 'debuff', weak: 1, description: '给予 1 层虚弱。' },
        asc: {},
      },
      {
        id: 'it_is_time',
        name: '时候到了',
        intent: { type: 'attack', damage: 30, description: '造成 30 点伤害（每次使用 +5，上限 60）。' },
        asc: { normal: { damage: 40 } },
        custom: 'giant_head_it_is_time',
      },
    ],
  },

  // 复仇女神 — 185（A9+ 200）。隔回合无形已实现：
  // 从第 2 个己方回合起每两回合叠 1 层（engine/combat/enemies.ts 的 NEMESIS_INTANGIBLE_START）。
  {
    id: 'nemesis',
    name: '复仇女神',
    acts: [3],
    maxHp: [185, 185],
    hpRange: [200, 200],
    color: '#8a5a8a',
    isElite: true,
    aiType: 'custom',
    customAi: 'nemesis',
    moves: [
      {
        id: 'tri_attack',
        name: '三重攻击',
        intent: { type: 'attack', damage: 6, hits: 3, multiplier: 3, description: '造成 6×3 伤害。' },
        // wiki: 6×3，A3+ 为 7×3
        asc: { normal: { damage: 7 } },
      },
      {
        id: 'tri_burn',
        name: '三重燃烧',
        // wiki: 洗入 3 张「燃烧」，A18+ 为 5 张
        asc: { hard: { count: 5 } },
        intent: { type: 'debuff', description: '将 3 张「燃烧」洗入弃牌堆。' },
        custom: 'nemesis_tri_burn',
      },
      {
        id: 'scythe',
        name: '镰刀',
        intent: { type: 'attack', damage: 45, description: '造成 45 点伤害。' },
        // wiki: 45 —— **升档不变**。显式写出来，否则会吃到「精英 +2」的类型近似加成
        asc: { normal: { damage: 45 } },
      },
    ],
  },

  // 爬虫法师 — 180-190（A9+ 190-200）
  {
    id: 'reptomancer',
    name: '爬虫法师',
    acts: [3],
    maxHp: [180, 190],
    hpRange: [190, 200],
    color: '#5a8a6a',
    isElite: true,
    aiType: 'custom',
    customAi: 'reptomancer',
    firstMove: 'spawn_dagger',
    // 原版开场就有 2 把匕首同场（wiki Reptomancer「Found With: Two other Daggers」），
    // 之后她的首招「召唤匕首」再把数量往上推（场上上限 4）。匕首是 Minion ——
    // 爬虫法师一死它们就退出战斗。
    party: { from: ['dagger'], count: 2, minion: true },
    moves: [
      {
        id: 'spawn_dagger',
        name: '召唤匕首',
        intent: { type: 'unknown', description: '召唤 1 个匕首（场上上限 4）。' },
        asc: { hard: { count: 2 } },
        custom: 'reptomancer_spawn_dagger',
      },
      {
        id: 'big_bite',
        name: '巨咬',
        intent: { type: 'attack', damage: 30, description: '造成 30 点伤害。' },
        asc: { normal: { damage: 34 } },
      },
      {
        id: 'snake_strike',
        name: '蛇击',
        intent: { type: 'debuff_attack', damage: 13, hits: 2, multiplier: 2, weak: 1, description: '造成 13×2 伤害并给予 1 层虚弱。' },
        asc: { normal: { damage: 16 } },
      },
    ],
  },

  // 匕首 — 20-25，仅由爬虫法师召唤；固定 创伤→爆炸
  {
    id: 'dagger',
    name: '匕首',
    acts: [],
    maxHp: [20, 25],
    color: '#a8a8a8',
    aiType: 'pattern',
    movePattern: ['wound', 'explode'],
    moves: [
      {
        id: 'wound',
        name: '创伤',
        intent: { type: 'debuff_attack', damage: 9, description: '造成 9 点伤害，将 1 张「伤口」洗入弃牌堆。' },
        asc: {},
        custom: 'dagger_wound',
      },
      {
        id: 'explode',
        name: '爆炸',
        intent: { type: 'attack', damage: 25, description: '造成 25 点伤害并自毁。' },
        asc: {},
        custom: 'enemy_self_destruct',
      },
    ],
  },

  // ============================================================
  // Act 3 — Boss
  // ============================================================

  // 觉醒者 — 300（A9+ 320）。一阶段死亡后满血复活进入二阶段（重生）。
  {
    id: 'awakened_one',
    name: '觉醒者',
    acts: [3],
    maxHp: [300, 300],
    hpRange: [320, 320],
    color: '#6a4a8a',
    isBoss: true,
    aiType: 'custom',
    customAi: 'awakened_one',
    firstMove: 'slash',
    // 这场 BOSS 战开局长着 **2 只邪教徒**同场（wiki Cultist「Act 3: In the
    // Awakened One boss fight, alongside: 1 other Cultist」）。注意它们**不是**
    // Minion：击杀时 Fatal 类效果照常触发（wiki 明确说明）。
    bossParty: ['cultist', 'cultist'],
    // 好奇（wiki Curiosity）：玩家每打出一张能力牌，觉醒者获得 1 点力量。
    // ⚠️ A19+ 原版为 2，本项目的飞升升档统一走 engine/ascension.ts 的类型近似，这里先给 1。
    startBuffs: { regen: 10, curiosity: 1 },
    // wiki：Regenerate 10（{{Asc|19|15}}）、Curiosity 1（{{Asc|19|2}}）—— Boss，A19 是 hard 档
    ascStartBuffs: { hard: { regen: 15, curiosity: 2 } },
    moves: [
      {
        id: 'slash',
        name: '斩击',
        intent: { type: 'attack', damage: 20, description: '造成 20 点伤害。' },
        asc: {},
      },
      {
        id: 'soul_strike',
        name: '灵魂打击',
        intent: { type: 'attack', damage: 6, hits: 4, multiplier: 4, description: '造成 6×4 伤害。' },
        asc: {},
      },
      {
        id: 'rebirth',
        name: '重生',
        intent: { type: 'unknown', description: '回满生命并清除所有负面状态，进入第二阶段。' },
        asc: {},
        custom: 'awakened_one_rebirth',
      },
      {
        id: 'dark_echo',
        name: '黑暗回响',
        intent: { type: 'attack', damage: 40, description: '造成 40 点伤害。' },
        asc: {},
      },
      {
        id: 'sludge',
        name: '淤泥',
        intent: { type: 'debuff_attack', damage: 18, description: '造成 18 点伤害，将 1 张「虚空」洗入抽牌堆。' },
        asc: {},
        custom: 'awakened_one_sludge',
      },
      {
        id: 'tackle',
        name: '冲击',
        intent: { type: 'attack', damage: 10, hits: 3, multiplier: 3, description: '造成 10×3 伤害。' },
        asc: {},
      },
    ],
  },

  // 时间吞噬者 — 456（A9+ 480）。时空扭曲已实现：
  // 打出 12 张牌强制结束你的回合并给它 +2 力量（TIME_WARP_TRIGGER / TIME_WARP_STRENGTH）。
  {
    id: 'time_eater',
    name: '时间吞噬者',
    acts: [3],
    maxHp: [456, 456],
    hpRange: [480, 480],
    color: '#c8b060',
    isBoss: true,
    aiType: 'custom',
    customAi: 'time_eater',
    // 时空扭曲（wiki Time Warp）：开局带上计数器；玩家每打出 12 张牌，
    // 强制结束其回合并给持有者 +2 力量。
    startBuffs: { timeWarp: 0 },
    moves: [
      {
        id: 'reverberate',
        name: '回响',
        intent: { type: 'attack', damage: 7, hits: 3, multiplier: 3, description: '造成 7×3 伤害。' },
        // wiki: 7×3，A4+ 为 8×3
        asc: { normal: { damage: 8 } },
      },
      {
        id: 'head_slam',
        name: '头槌',
        intent: { type: 'attack', damage: 26, description: '造成 26 点伤害。' },
        // wiki: 26，A4+ 为 32（增幅远大于「按类型 +1」的近似）
        asc: { normal: { damage: 32 } },
      },
      {
        id: 'ripple',
        name: '波纹',
        intent: { type: 'defend_debuff', block: 20, vulnerable: 1, weak: 1, description: '获得 20 点格挡，给予 1 层易伤和 1 层虚弱。' },
        asc: { hard: { frail: 1 } },
      },
      {
        id: 'haste',
        name: '加速',
        intent: { type: 'buff', description: '清除自身负面状态并回复至 50% 生命（每场限一次）。' },
        asc: { hard: { block: 32 } },
        custom: 'time_eater_haste',
      },
    ],
  },

  // 多努 — 250（A9+ 265），与德卡同时出现（bossParty）
  {
    id: 'donu',
    name: '多努',
    acts: [3],
    maxHp: [250, 250],
    hpRange: [265, 265],
    color: '#d09030',
    isBoss: true,
    bossParty: ['deca'],
    aiType: 'pattern',
    movePattern: ['circle_of_power', 'beam'],
    startBuffs: { artifact: 2 },
    // wiki：Artifact 2（{{Asc|19|3}}）—— Boss，A19 是 hard 档
    ascStartBuffs: { hard: { artifact: 3 } },
    moves: [
      {
        id: 'circle_of_power',
        name: '力量之环',
        intent: { type: 'buff', description: '所有敌人获得 3 点力量。' },
        asc: {},
        custom: 'donu_circle_of_power',
      },
      {
        id: 'beam',
        name: '光束',
        intent: { type: 'attack', damage: 10, hits: 2, multiplier: 2, description: '造成 10×2 伤害。' },
        asc: { normal: { damage: 12 } },
      },
    ],
  },

  // 德卡 — 250（A9+ 265）。acts 为空：只能由多努的 bossParty 带出，不单独进 BOSS 池。
  {
    id: 'deca',
    name: '德卡',
    acts: [],
    maxHp: [250, 250],
    hpRange: [265, 265],
    ascTier: 'boss',   // 多努的同伴，与 Boss 同档
    color: '#90a0d0',
    aiType: 'pattern',
    movePattern: ['beam', 'square_of_protection'],
    startBuffs: { artifact: 2 },
    // wiki：Artifact 2（{{Asc|19|3}}）—— Boss，A19 是 hard 档
    ascStartBuffs: { hard: { artifact: 3 } },
    moves: [
      {
        id: 'beam',
        name: '光束',
        intent: { type: 'debuff_attack', damage: 10, hits: 2, multiplier: 2, description: '造成 10×2 伤害，将 2 张「茫然」洗入弃牌堆。' },
        asc: { normal: { damage: 12 } },
        custom: 'deca_beam',
      },
      {
        id: 'square_of_protection',
        name: '守护之方',
        intent: { type: 'defend', description: '所有敌人获得 16 点格挡。' },
        asc: {},
        custom: 'deca_square_of_protection',
      },
    ],
  },

  // ============================================================
  // 小鬼 — 小鬼头目「集结」的召唤物（acts: [] → 不进随机池）
  // 数值经 slaythespire.wiki.gg/wiki/Gremlins 核实：
  //   HP 为 A0 档，hpRange 为 A7+ 档；招式伤害为 A2+ 基准，
  //   A2 的 +1 加成由 engine/ascension.ts 按类型统一施加（不动数据）
  // ============================================================
  {
    id: 'fat_gremlin',
    name: '肥仔小鬼',
    acts: [],
    maxHp: [13, 17],
    hpRange: [14, 18],          // A7+
    color: '#a08a4a',
    aiType: 'random',
    moves: [
      {
        id: 'smash',
        name: '重击',
        intent: { type: 'debuff_attack', damage: 4, weak: 1, description: '造成 4 点伤害并施加 1 层虚弱。' },
        asc: { normal: { damage: 5 }, hard: { damage: 5, frail: 1 } },
      },
    ],
  },
  {
    id: 'mad_gremlin',
    name: '疯狂小鬼',
    acts: [],
    maxHp: [20, 24],
    hpRange: [21, 25],          // A7+
    color: '#b8543a',
    aiType: 'random',
    startBuffs: { angry: 1 },
    // wiki：Angry 1（{{Asc|17|2}}）—— 普通怪，A17 是 hard 档
    ascStartBuffs: { hard: { angry: 2 } },
    moves: [
      {
        id: 'scratch',
        name: '抓挠',
        intent: { type: 'attack', damage: 4, description: '造成 4 点伤害。' },
        asc: { normal: { damage: 5 } },
      },
    ],
  },
  {
    id: 'shield_gremlin',
    name: '盾牌小鬼',
    acts: [],
    maxHp: [12, 15],
    hpRange: [13, 17],          // A7+
    color: '#7a86a8',
    aiType: 'custom',
    customAi: 'shield_gremlin',
    moves: [
      {
        id: 'protect',
        name: '保护',
        // 格挡由 custom 结算，这里刻意不写 block：通用防御分支会按 intent.block 加格挡，
        // 写了就会重复加一次
        intent: { type: 'defend', description: '随机一名敌人获得 7 点格挡。' },
        custom: 'shield_gremlin_protect',
        // wiki: 7 格挡，A2+ 为 8，A17+ 为 11
        asc: { normal: { block: 8 }, hard: { block: 11 } },
      },
      {
        id: 'shield_bash',
        name: '盾击',
        intent: { type: 'attack', damage: 6, description: '造成 6 点伤害。' },
        asc: { normal: { damage: 8 } },
      },
    ],
  },
  {
    id: 'sneaky_gremlin',
    name: '狡猾小鬼',
    acts: [],
    maxHp: [10, 14],
    hpRange: [11, 15],          // A7+
    color: '#3f8a5a',
    aiType: 'random',
    moves: [
      {
        id: 'puncture',
        name: '穿刺',
        intent: { type: 'attack', damage: 9, description: '造成 9 点伤害。' },
        asc: { normal: { damage: 10 } },
      },
    ],
  },
  {
    id: 'gremlin_wizard',
    name: '小鬼巫师',
    acts: [],
    maxHp: [21, 25],
    hpRange: [22, 26],          // A7+
    color: '#7a5ab8',
    aiType: 'custom',
    customAi: 'gremlin_wizard',
    moves: [
      {
        id: 'charging',
        name: '蓄能',
        intent: { type: 'unknown', description: '蓄积能量（本回合无效果）。' },
        asc: {},
      },
      {
        id: 'ultimate_blast',
        name: '终极爆破',
        intent: { type: 'attack', damage: 25, description: '造成 25 点伤害。' },
        asc: { normal: { damage: 30 } },
      },
    ],
  },
];
