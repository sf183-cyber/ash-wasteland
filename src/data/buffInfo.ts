// Buff/Debuff 描述数据库
// 提供每个状态效果的中文名称、效果描述
import type { BuffId } from '../types';

export interface BuffInfo {
  name: string;       // 中文名称
  desc: string;       // 效果描述
  isDebuff: boolean;  // 是否为负面状态（用于颜色区分）
}

const BUFF_INFO: Record<string, BuffInfo> = {
  electrodynamics: { name: '电动力学', desc: '闪电球的被动和引发命中所有敌人。', isDebuff: false },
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
    name: '集中',
    desc: '每点提高能量球的被动和引发数值，等离子球除外。',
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
    desc: '部分卡牌会根据目标的标记层数造成伤害。',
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
    desc: '受到的攻击伤害减半；一回合内被打够层数就落地（间接伤害不计数也不减半）。',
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
    desc: '你每打出一张能力牌，此敌人获得力量。',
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
    desc: '每累计打出 12 张牌，强制结束你的回合，并使此敌人获得力量。',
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
  accuracy: { name: '精准', desc: '匕首伤害增加相应数值。', isDebuff: false },
  akabeko: { name: '赤牛', desc: '本场战斗的第一张攻击牌获得额外伤害。', isDebuff: false },
  amplify: { name: '增幅', desc: '接下来相应张数的能力牌结算两次。', isDebuff: false },
  art_of_war: { name: '战争艺术', desc: '本回合未打出攻击牌时，下回合获得额外能量。', isDebuff: false },
  battle_hymn: { name: '战斗赞歌', desc: '回合开始时获得一张惩戒。', isDebuff: false },
  biased_cognition: { name: '偏差认知', desc: '专注将在后续回合下降。', isDebuff: false },
  blasphemy_death: { name: '亵渎代价', desc: '下一次结束玩家回合时死亡。', isDebuff: true },
  burst: { name: '爆发', desc: '接下来相应张数的技能牌结算两次。', isDebuff: false },
  corpse_explosion: { name: '尸体爆发', desc: '这个敌人死亡时会伤害其他敌人。', isDebuff: true },
  creative_ai: { name: '创造性 AI', desc: '回合开始时获得一张随机能力牌。', isDebuff: false },
  deva_form: { name: '天人形态', desc: '回合开始时获得额外能量，随后增加后续回合获得的能量。', isDebuff: false },
  devotion: { name: '虔诚', desc: '回合开始时获得等于该数值的诵经。', isDebuff: false },
  double_tap: { name: '双发', desc: '接下来相应张数的攻击牌结算两次。', isDebuff: false },
  duplication: { name: '复制', desc: '下一张牌结算两次。', isDebuff: false },
  echo_form: { name: '回响形态', desc: '每回合第一张牌会重复结算。', isDebuff: false },
  enlightenment: { name: '开悟', desc: '本场战斗中高于 1 费的牌降为 1 费。', isDebuff: false },
  enrage: { name: '激怒', desc: '你打出技能牌时，此敌人获得等量力量。', isDebuff: false },
  envenom: { name: '毒涂层', desc: '攻击造成未被格挡的伤害时，施加中毒。', isDebuff: false },
  establishment: { name: '确立基础', desc: '保留卡牌会降低该牌在本场战斗中的费用。', isDebuff: false },
  extra_turn: { name: '额外回合', desc: '本次结束回合时跳过敌人行动。', isDebuff: false },
  foresight: { name: '先见', desc: '回合开始时触发预知。', isDebuff: false },
  heatsinks: { name: '散热片', desc: '每打出一张能力牌，抽取等于该数值的牌。', isDebuff: false },
  hello_world: { name: '你好，世界', desc: '回合开始时获得一张随机普通牌。', isDebuff: false },
  hovering_kite_used: { name: '悬浮风筝已触发', desc: '本回合首次弃牌带来的额外能量已经获得。', isDebuff: false },
  infinite_blades: { name: '无限刀刃', desc: '回合开始时获得一张匕首。', isDebuff: false },
  like_water: { name: '如水', desc: '以平静姿态结束回合时获得格挡。', isDebuff: false },
  loop: { name: '循环', desc: '回合开始时额外触发能量球的被动效果。', isDebuff: false },
  machine_learning: { name: '机器学习', desc: '每回合额外抽取等于该数值的牌。', isDebuff: false },
  magnetism: { name: '磁性', desc: '回合开始时获得一张随机无色牌。', isDebuff: false },
  master_reality: { name: '掌握现实', desc: '战斗中生成的卡牌会升级。', isDebuff: false },
  mayhem: { name: '混乱', desc: '回合开始时自动打出抽牌堆顶的牌。', isDebuff: false },
  mental_fortress: { name: '精神堡垒', desc: '切换姿态时获得等量格挡。', isDebuff: false },
  necronomicon_used: { name: '死灵之书已触发', desc: '本回合的攻击复制已经用过。', isDebuff: false },
  nirvana: { name: '涅槃', desc: '预知时获得格挡。', isDebuff: false },
  noxious_fumes: { name: '毒雾', desc: '回合开始时对所有敌人施加等量中毒。', isDebuff: false },
  omega: { name: '欧米伽', desc: '回合结束时对所有敌人造成等量伤害。', isDebuff: false },
  outmaneuver: { name: '抢占先机', desc: '下回合获得额外能量。', isDebuff: false },
  panache: { name: '华丽', desc: '单回合打出足够张牌后对所有敌人造成伤害。', isDebuff: false },
  pen_nib_charged: { name: '笔尖蓄力', desc: '这次攻击造成双倍伤害。', isDebuff: false },
  phantasmal_killer: { name: '幻影杀手', desc: '下一张攻击牌造成双倍伤害。', isDebuff: false },
  poison_bonus: { name: '中毒加成', desc: '施加中毒时增加层数。', isDebuff: false },
  red_skull_active: { name: '红骷髅已激活', desc: '低生命时获得的力量加成已生效。', isDebuff: false },
  ritual: { name: '仪式', desc: '持续获得等于该数值的力量。', isDebuff: false },
  sadistic_nature: { name: '虐待天性', desc: '施加负面状态时，额外对目标造成伤害。', isDebuff: false },
  self_repair: { name: '自我修复', desc: '战斗胜利后恢复生命。', isDebuff: false },
  static_discharge: { name: '静电释放', desc: '受到未被格挡的攻击伤害时，引导闪电。', isDebuff: false },
  storm: { name: '风暴', desc: '打出能力牌时引导闪电。', isDebuff: false },
  strike_dummy_dmg: { name: '打击木桩', desc: '攻击伤害获得额外加成。', isDebuff: false },
  study: { name: '研习', desc: '回合开始时获得洞见。', isDebuff: false },
  the_bomb: { name: '炸弹倒计时', desc: '倒计时结束时对所有敌人造成伤害。', isDebuff: false },
  the_bomb_damage: { name: '炸弹威力', desc: '倒计时结束后造成的伤害值。', isDebuff: false },
  the_boot_min_dmg: { name: '长靴保底', desc: '未被格挡的小额攻击伤害会提升至此数值。', isDebuff: false },
  thousand_cuts: { name: '千刀万剐', desc: '每打出一张牌，对所有敌人造成等量伤害。', isDebuff: false },
  tools: { name: '工具', desc: '回合开始时额外抽一张牌，再弃一张牌。', isDebuff: false },
  wraith_form: { name: '幽影形态', desc: '后续回合失去敏捷。', isDebuff: true },
  wreath_of_flame: { name: '火环', desc: '下一张攻击牌额外造成等量伤害。', isDebuff: false },
};

// 获取 buff 信息（未收录的返回通用描述）
export function getBuffInfo(id: BuffId): BuffInfo {
  return BUFF_INFO[id] ?? {
    name: '战斗状态',
    desc: '效果：' + id,
    isDebuff: false,
  };
}
