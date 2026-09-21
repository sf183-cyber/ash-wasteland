// Buff/Debuff 描述数据库
// 提供每个状态效果的中文名称、效果描述
import type { BuffId } from '../types';

export interface BuffInfo {
  name: string;       // 中文名称
  desc: string;       // 效果描述
  isDebuff: boolean;  // 是否为负面状态（用于颜色区分）
}

const BUFF_INFO: Record<string, BuffInfo> = {
  // ===== 基础属性 =====
  strength: {
    name: '力量',
    desc: '每层使你造成的攻击伤害 +1。',
    isDebuff: false,
  },
  strength_down: {
    name: '力量流失',
    desc: '回合结束时失去相应层数的力量。',
    isDebuff: true,
  },
  dexterity: {
    name: '敏捷',
    desc: '每层使你获得的格挡 +1。',
    isDebuff: false,
  },
  dexterity_down: {
    name: '敏捷流失',
    desc: '回合结束时失去相应层数的敏捷。',
    isDebuff: true,
  },
  focus: {
    name: '专注',
    desc: '每层使能量球的被动效果 +1（缺陷机器人专用）。',
    isDebuff: false,
  },
  focus_down: {
    name: '专注流失',
    desc: '回合结束时失去相应层数的专注。',
    isDebuff: true,
  },

  // ===== 负面状态 =====
  vulnerable: {
    name: '易伤',
    desc: '受到的攻击伤害增加50%。每回合层数 -1。',
    isDebuff: true,
  },
  vulnerable_player: {
    name: '易伤',
    desc: '受到的攻击伤害增加50%。每回合层数 -1。',
    isDebuff: true,
  },
  weak: {
    name: '虚弱',
    desc: '造成的攻击伤害减少25%。每回合层数 -1。',
    isDebuff: true,
  },
  frail: {
    name: '脆弱',
    desc: '获得的格挡减少25%。每回合层数 -1。',
    isDebuff: true,
  },
  poison: {
    name: '中毒',
    desc: '回合开始时受到等于层数的伤害，然后层数 -1。',
    isDebuff: true,
  },
  bruise: {
    name: '淤伤',
    desc: '受到的攻击伤害增加25%，且该效果不会自然消退。',
    isDebuff: true,
  },
  entangled: {
    name: '缠绕',
    desc: '本回合不能打出攻击牌。回合结束时移除。',
    isDebuff: true,
  },
  no_draw: {
    name: '禁抽',
    desc: '本回合不能抽牌。',
    isDebuff: true,
  },
  no_block: {
    name: '无格挡',
    desc: '本回合不能获得格挡。',
    isDebuff: true,
  },
  shackled: {
    name: '束缚',
    desc: '本回合不能打出攻击牌。',
    isDebuff: true,
  },
  shackled_enemy: {
    name: '束缚',
    desc: '不能行动。',
    isDebuff: true,
  },
  constricted: {
    name: '绞缠',
    desc: '回合结束时受到伤害。',
    isDebuff: true,
  },
  marked: {
    name: '标记',
    desc: '受到的攻击伤害额外 +1。',
    isDebuff: true,
  },
  painful_stabs: {
    name: '痛苦刺击',
    desc: '每次受到攻击时受到额外伤害。',
    isDebuff: true,
  },
  slow: {
    name: '迟缓',
    desc: '每打出一张牌，受到的伤害增加25%（本回合）。',
    isDebuff: true,
  },
  locked_on: {
    name: '锁定',
    desc: '受到的闪电伤害翻倍。',
    isDebuff: true,
  },

  // ===== 正面状态 =====
  artifact: {
    name: '神器',
    desc: '下一次受到负面状态时，抵消该状态并消耗1层。',
    isDebuff: false,
  },
  buffer: {
    name: '缓冲',
    desc: '防止下一次受到的伤害，然后消耗1层。',
    isDebuff: false,
  },
  intangible: {
    name: '无形',
    desc: '受到的所有伤害降为1。每回合层数 -1。',
    isDebuff: false,
  },
  intangible_player: {
    name: '无形',
    desc: '受到的所有伤害降为1。每回合层数 -1。',
    isDebuff: false,
  },
  regen: {
    name: '再生',
    desc: '回合结束时恢复一定生命值，然后层数 -1。',
    isDebuff: false,
  },
  regen_player: {
    name: '再生',
    desc: '回合结束时恢复一定生命值，然后层数 -1。',
    isDebuff: false,
  },
  thorns: {
    name: '荆棘',
    desc: '受到攻击时，对攻击者造成等于层数的伤害。',
    isDebuff: false,
  },
  flying: {
    name: '飞行',
    desc: '受到的**攻击**伤害减半；一回合内被打够层数就落地（间接伤害不计数也不减半）。',
    isDebuff: false,
  },
  metallicize: {
    name: '金属化',
    desc: '回合结束时获得等于层数的格挡。',
    isDebuff: false,
  },
  plated_armor: {
    name: '板甲',
    desc: '回合结束时获得等于层数的格挡。受到伤害时若格挡被击破，层数 -1。',
    isDebuff: false,
  },
  barricade: {
    name: '壁垒',
    desc: '回合结束时不再清除格挡。',
    isDebuff: false,
  },
  rage: {
    name: '愤怒',
    desc: '本回合每打出一张攻击牌，获得等于层数的格挡。',
    isDebuff: false,
  },
  rage_v2: {
    name: '愤怒',
    desc: '本回合每打出一张攻击牌，获得等于层数的格挡。',
    isDebuff: false,
  },
  combust: {
    name: '燃烧',
    desc: '回合结束时失去HP，对所有敌人造成伤害。',
    isDebuff: false,
  },
  dark_embrace: {
    name: '黑暗拥抱',
    desc: '每消耗一张牌时抽1张牌。',
    isDebuff: false,
  },
  evolve: {
    name: '进化',
    desc: '每抽到一张状态或诅咒牌时，额外抽等于层数的牌。',
    isDebuff: false,
  },
  feel_no_pain: {
    name: '无痛',
    desc: '每消耗一张牌时获得等于层数的格挡。',
    isDebuff: false,
  },
  fire_breathing: {
    name: '火焰呼吸',
    desc: '每抽到一张状态或诅咒牌时，对所有敌人造成伤害。',
    isDebuff: false,
  },
  demon_form: {
    name: '恶魔形态',
    desc: '回合开始时获得等于层数的力量。',
    isDebuff: false,
  },
  brutality: {
    name: '残暴',
    desc: '回合开始时失去HP，抽1张牌。',
    isDebuff: false,
  },
  corruption: {
    name: '腐化',
    desc: '技能牌费用变为0。打出的技能牌被消耗。',
    isDebuff: false,
  },
  juggernaut: {
    name: '主宰',
    desc: '每次获得格挡时，对随机敌人造成伤害。',
    isDebuff: false,
  },
  after_image: {
    name: '残影',
    desc: '每打出一张牌，获得1层格挡。',
    isDebuff: false,
  },
  flame_barrier: {
    name: '火焰屏障',
    desc: '本回合受到攻击时，对攻击者造成伤害。',
    isDebuff: false,
  },
  ghost_armor: {
    name: '幽灵护甲',
    desc: '本回合每打出一张牌，获得1层无实体。',
    isDebuff: false,
  },
  mastery: {
    name: '精通',
    desc: '每层使姿态切换造成的伤害增加。',
    isDebuff: false,
  },
  mantra: {
    name: '诵经',
    desc: '累积到一定层数时进入神格姿态。',
    isDebuff: false,
  },
  energized: {
    name: '充能',
    desc: '本回合获得等于层数的能量。',
    isDebuff: false,
  },
  equilibrium: {
    name: '平衡',
    desc: '回合结束时不弃置等于层数的手牌。',
    isDebuff: false,
  },
  might: {
    name: '伟力',
    desc: '每层使力量 +1，回合结束时层数 -1。',
    isDebuff: false,
  },
  precision: {
    name: '精准',
    desc: '每层使飞镖伤害 +1。',
    isDebuff: false,
  },
  anger: {
    name: '愤怒',
    desc: '每层使受到的攻击伤害减少。',
    isDebuff: false,
  },
  encourage: {
    name: '鼓舞',
    desc: '力量增加，回合结束时消失。',
    isDebuff: false,
  },
  flight: {
    name: '飞行',
    desc: '每层减少受到的伤害1点。受到攻击时层数 -1。',
    isDebuff: false,
  },
  charged: {
    name: '充能',
    desc: '获得额外效果。',
    isDebuff: false,
  },

  hex: {
    name: '六芒诅咒',
    desc: '每打出一张非攻击牌，就将 1 张「虚无」洗入抽牌堆。',
    isDebuff: true,
  },
  confused: {
    name: '困惑',
    desc: '抽到的牌费用随机化（0–3）。',
    isDebuff: true,
  },
  // ===== 敌人专用 =====
  angry: {
    name: '愤怒',
    desc: '每次受到攻击时层数 +1，达到阈值后触发效果。',
    isDebuff: false,
  },
  curl_up: {
    name: '蜷缩',
    desc: '第一次受到攻击伤害时获得格挡。',
    isDebuff: false,
  },
  curiosity: {
    name: '好奇',
    desc: '你每打出一张牌，获得力量。',
    isDebuff: false,
  },
  cursed: {
    name: '诅咒',
    desc: '回合结束时将一张诅咒牌放入你的牌组。',
    isDebuff: true,
  },
  explosive: {
    name: '爆炸',
    desc: '倒计时归零时造成大量伤害。',
    isDebuff: true,
  },
  invincible: {
    name: '无敌',
    desc: '受到的单次伤害不超过上限。',
    isDebuff: false,
  },
  minion: {
    name: '仆从',
    desc: '首领被击杀时，仆从也会死亡。',
    isDebuff: false,
  },
  mode_shift: {
    name: '模式切换',
    desc: '累积受到一定伤害后切换模式。',
    isDebuff: false,
  },
  monster_regen: {
    name: '再生',
    desc: '回合结束时恢复生命值。',
    isDebuff: false,
  },
  malleable: {
    name: '柔韧',
    desc: '受到攻击时先获得等量格挡，每次触发后本回合内层数 -1，回合开始时回满。',
    isDebuff: false,
  },
  pawns: {
    name: '棋子',
    desc: '受到的伤害减少。',
    isDebuff: false,
  },
  plated_armor_enemy: {
    name: '板甲',
    desc: '回合结束时获得格挡。',
    isDebuff: false,
  },
  stasis: {
    name: '停滞',
    desc: '受到攻击时触发效果。',
    isDebuff: false,
  },
  thief: {
    name: '盗贼',
    desc: '偷取你的金币。',
    isDebuff: true,
  },
  time_warp: {
    name: '时间扭曲',
    desc: '你每打出一定数量的牌，触发效果。',
    isDebuff: true,
  },
  unawakened: {
    name: '未觉醒',
    desc: '受到伤害后觉醒。',
    isDebuff: false,
  },
  back_attack: {
    name: '背刺',
    desc: '战斗开始时你受到额外伤害。',
    isDebuff: true,
  },
  life_link: {
    name: '生命连接',
    desc: '连接的友方存活时不会死亡。',
    isDebuff: false,
  },
  reactive: {
    name: '反应',
    desc: '受到攻击时触发效果。',
    isDebuff: false,
  },
  surrendered: {
    name: '投降',
    desc: '不再行动。',
    isDebuff: false,
  },
  golden: {
    name: '黄金',
    desc: '死亡时掉落更多金币。',
    isDebuff: false,
  },
  fading: {
    name: '消逝',
    desc: '回合结束时若层数归零则死亡。',
    isDebuff: true,
  },
  explosive_alt: {
    name: '爆炸倒计时',
    desc: '倒计时归零时爆炸。',
    isDebuff: true,
  },
  scrape: {
    name: '刮擦',
    desc: '受到攻击伤害增加。',
    isDebuff: true,
  },
  no_skips: {
    name: '不可跳过',
    desc: '不能跳过出牌。',
    isDebuff: true,
  },
  loss_of_str: {
    name: '力量流失',
    desc: '回合结束时失去力量。',
    isDebuff: true,
  },
  gain_str_at_turn_end: {
    name: '回合末增力',
    desc: '回合结束时获得力量。',
    isDebuff: false,
  },
  corruption_v2: {
    name: '腐化',
    desc: '技能牌费用变为0，打出的技能牌被消耗。',
    isDebuff: false,
  },
};

// 获取 buff 信息（未收录的返回通用描述）
export function getBuffInfo(id: BuffId): BuffInfo {
  return BUFF_INFO[id] ?? {
    name: id,
    desc: '未知效果。',
    isDebuff: false,
  };
}
