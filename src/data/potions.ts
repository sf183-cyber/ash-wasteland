import type { PotionDef } from '../types';

// ============================================================
// 杀戮尖塔药水池 — 1:1 对齐原版
// 数据来源：https://slay-the-spire.fandom.com/wiki/Potions
// 共 42 种药水：Common 20 / Uncommon 12 / Rare 10
// ============================================================

export const POTIONS: PotionDef[] = [
  // ==================== Common（20 种） ====================
  {
    id: 'attack_potion',
    name: '攻击药水',
    rarity: 'common',
    description: '随机将 3 张攻击牌中的 1 张加入手牌，本回合其费用为 0。',
    effect: { custom: 'attack_potion', targetable: 'self' },
  },
  {
    id: 'blessing_of_the_forge',
    name: '锻造祝福',
    rarity: 'common',
    description: '升级手牌中的所有牌。',
    effect: { custom: 'upgrade_hand', targetable: 'self' },
  },
  {
    id: 'block_potion',
    name: '格挡药水',
    rarity: 'common',
    description: '获得 12 点格挡。',
    effect: { block: 12, targetable: 'self' },
  },
  {
    id: 'blood_potion',
    name: '鲜血药水',
    rarity: 'common',
    description: '回复最大生命值 20% 的生命。',
    effect: { custom: 'heal_percent_20', targetable: 'self' },
    character: 'ironclad',
  },
  {
    id: 'bottled_miracle',
    name: '瓶装奇迹',
    rarity: 'common',
    description: '将 2 张奇迹加入手牌。',
    effect: { custom: 'add_miracle_2', targetable: 'self' },
    character: 'watcher',
  },
  {
    id: 'colorless_potion',
    name: '无色药水',
    rarity: 'common',
    description: '从 3 张随机无色牌中选择 1 张加入手牌，本回合其费用为 0。',
    effect: { custom: 'colorless_potion', targetable: 'self' },
  },
  {
    id: 'dexterity_potion',
    name: '敏捷药水',
    rarity: 'common',
    description: '获得 2 点敏捷。',
    effect: { dexterity: 2, targetable: 'self' },
  },
  {
    id: 'energy_potion',
    name: '能量药水',
    rarity: 'common',
    description: '获得 2 点能量。',
    effect: { energy: 2, targetable: 'self' },
  },
  {
    id: 'explosive_potion',
    name: '爆炸药水',
    rarity: 'common',
    description: '对所有敌人造成 10 点伤害。',
    effect: { damage: 10, targetable: 'all_enemies' },
  },
  {
    id: 'fear_potion',
    name: '恐惧药水',
    rarity: 'common',
    description: '给予目标 3 层易伤。',
    effect: { vulnerable: 3, targetable: 'enemy' },
  },
  {
    id: 'fire_potion',
    name: '火焰药水',
    rarity: 'common',
    description: '对目标敌人造成 20 点伤害。',
    effect: { damage: 20, targetable: 'enemy' },
  },
  {
    id: 'flex_potion',
    name: '舒展药水',
    rarity: 'common',
    description: '获得 5 点力量。回合结束时，失去 5 点力量。',
    effect: { strength: 5, strengthDown: 5, targetable: 'self' },
  },
  {
    id: 'focus_potion',
    name: '集中药水',
    rarity: 'common',
    description: '获得 2 点集中。',
    effect: { focus: 2, targetable: 'self' },
    character: 'defect',
  },
  {
    id: 'poison_potion',
    name: '毒药',
    rarity: 'common',
    description: '给予目标敌人 6 层中毒。',
    effect: { poison: 6, targetable: 'enemy' },
    character: 'silent',
  },
  {
    id: 'power_potion',
    name: '能力药水',
    rarity: 'common',
    description: '随机将 3 张能力牌中的 1 张加入手牌，本回合其费用为 0。',
    effect: { custom: 'power_potion', targetable: 'self' },
  },
  {
    id: 'skill_potion',
    name: '技能药水',
    rarity: 'common',
    description: '随机将 3 张技能牌中的 1 张加入手牌，本回合其费用为 0。',
    effect: { custom: 'skill_potion', targetable: 'self' },
  },
  {
    id: 'speed_potion',
    name: '速度药水',
    rarity: 'common',
    description: '获得 5 点敏捷。回合结束时，失去 5 点敏捷。',
    effect: { dexterity: 5, dexterityDown: 5, targetable: 'self' },
  },
  {
    id: 'strength_potion',
    name: '力量药水',
    rarity: 'common',
    description: '获得 2 点力量。',
    effect: { strength: 2, targetable: 'self' },
  },
  {
    id: 'swift_potion',
    name: '迅捷药水',
    rarity: 'common',
    description: '抽 3 张牌。',
    effect: { draw: 3, targetable: 'self' },
  },
  {
    id: 'weak_potion',
    name: '虚弱药水',
    rarity: 'common',
    description: '给予所有敌人 3 层虚弱。',
    effect: { weak: 3, targetable: 'all_enemies' },
  },

  // ==================== Uncommon（12 种） ====================
  {
    id: 'ancient_potion',
    name: '远古药水',
    rarity: 'uncommon',
    description: '获得 1 层人工制品。',
    effect: { custom: 'artifact_1', targetable: 'self' },
  },
  {
    id: 'cunning_potion',
    name: '狡诈药水',
    rarity: 'uncommon',
    description: '将 3 张已升级的飞刀加入手牌。',
    effect: { custom: 'add_shiv_3_upgraded', targetable: 'self' },
    character: 'silent',
  },
  {
    id: 'distilled_chaos',
    name: '蒸馏混沌',
    rarity: 'uncommon',
    description: '打出抽牌堆顶的 3 张牌。',
    effect: { custom: 'play_top_3', targetable: 'self' },
  },
  {
    id: 'duplication_potion',
    name: '复制药水',
    rarity: 'uncommon',
    description: '本回合下张打出的牌打出两次。',
    effect: { custom: 'duplicate_next_1', targetable: 'self' },
  },
  {
    id: 'elixir',
    name: '圣水',
    rarity: 'uncommon',
    description: '消耗手牌中任意数量的牌。',
    effect: { custom: 'exhaust_hand_any', targetable: 'self' },
    character: 'ironclad',
  },
  {
    id: 'essence_of_steel',
    name: '钢铁精华',
    rarity: 'uncommon',
    description: '获得 4 层板甲。',
    effect: { custom: 'plated_armor_4', targetable: 'self' },
  },
  {
    id: 'gamblers_brew',
    name: '赌徒之酿',
    rarity: 'uncommon',
    description: '弃任意数量的牌，然后抽等量的牌。',
    effect: { custom: 'gamblers_brew', targetable: 'self' },
  },
  {
    id: 'liquid_bronze',
    name: '液态青铜',
    rarity: 'uncommon',
    description: '获得 3 层荆棘。',
    effect: { custom: 'thorns_3', targetable: 'self' },
  },
  {
    id: 'liquid_memories',
    name: '液体记忆',
    rarity: 'uncommon',
    description: '从弃牌堆中选择 1 张牌返回手牌，本回合其费用为 0。',
    effect: { custom: 'liquid_memories', targetable: 'self' },
  },
  {
    id: 'potion_of_capacity',
    name: '容量药水',
    rarity: 'uncommon',
    description: '获得 2 个能量球槽位。',
    effect: { custom: 'orb_slots_2', targetable: 'self' },
    character: 'defect',
  },
  {
    id: 'regen_potion',
    name: '再生药水',
    rarity: 'uncommon',
    description: '获得 5 层再生。',
    effect: { custom: 'regen_5', targetable: 'self' },
  },
  {
    id: 'stance_potion',
    name: '姿态药水',
    rarity: 'uncommon',
    description: '进入平静或怒火姿态。',
    effect: { custom: 'stance_potion', targetable: 'self' },
    character: 'watcher',
  },

  // ==================== Rare（10 种） ====================
  {
    id: 'ambrosia',
    name: '神食',
    rarity: 'rare',
    description: '进入神格姿态。',
    effect: { enterStance: 'divinity', targetable: 'self' },
    character: 'watcher',
  },
  {
    id: 'cultist_potion',
    name: '邪教徒药水',
    rarity: 'rare',
    description: '获得 1 层仪式。',
    effect: { custom: 'ritual_1', targetable: 'self' },
  },
  {
    id: 'entropic_brew',
    name: '熵变之酿',
    rarity: 'rare',
    description: '将所有空的药水槽填满随机药水。',
    effect: { custom: 'entropic_brew', targetable: 'self' },
  },
  {
    id: 'essence_of_darkness',
    name: '暗影精华',
    rarity: 'rare',
    description: '为每个能量球槽引导 1 个暗影球。',
    effect: { custom: 'channel_dark_per_slot', targetable: 'self' },
    character: 'defect',
  },
  {
    id: 'fairy_in_a_bottle',
    name: '瓶中仙子',
    rarity: 'rare',
    description: '当你即将死亡时，改为回复至最大生命值的 30%，并消耗此药水。',
    // ⚠️ custom 名必须与引擎 case 完全一致（`potion.ts` 的 switch 按它分派）；
    //    这里曾经写成 'fairy_in_bottle'（少一个 a）→ case 永不命中，
    //    手动饮用会打 [未实现] 且药水白喝。
    // 原版这瓶药水**不能手动喝**，只能濒死自动触发 → auto: true
    effect: { custom: 'fairy_in_a_bottle', targetable: 'none' },
    auto: true,
  },
  {
    id: 'fruit_juice',
    name: '果汁',
    rarity: 'rare',
    description: '最大生命值 +5。',
    effect: { custom: 'max_hp_gain_5', targetable: 'self' },
  },
  {
    id: 'ghost_in_a_jar',
    name: '罐中幽灵',
    rarity: 'rare',
    description: '获得 1 层无形。',
    effect: { custom: 'intangible_1', targetable: 'self' },
    character: 'silent',
  },
  {
    id: 'heart_of_iron',
    name: '钢铁之心',
    rarity: 'rare',
    description: '获得 6 层金属化。',
    effect: { custom: 'metallicize_6', targetable: 'self' },
    character: 'ironclad',
  },
  {
    id: 'smoke_bomb',
    name: '烟雾弹',
    rarity: 'rare',
    description: '逃离非 Boss 战斗，无法获得奖励。',
    effect: { custom: 'escape', targetable: 'none' },
  },
  {
    id: 'snecko_oil',
    name: '蛇油',
    rarity: 'rare',
    description: '抽 5 张牌。本场战斗剩余时间内，手牌费用随机化。',
    effect: { draw: 5, custom: 'snecko_oil', targetable: 'self' },
  },
];

const POTION_MAP = new Map<string, PotionDef>(POTIONS.map(p => [p.id, p]));

export function getPotion(id: string): PotionDef | undefined {
  return POTION_MAP.get(id);
}
