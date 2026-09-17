/**
 * 飞升（Ascension）A0–A20 效果表。
 *
 * 效果列表经 slaythespire.wiki.gg/wiki/Ascension 核实（2026-09-16），逐条对应：
 *   A1  精英出现更频繁（约 +60%）
 *   A2  普通敌人伤害更高
 *   A3  精英伤害更高
 *   A4  Boss 伤害更高
 *   A5  Boss 战后只恢复 75% 缺失生命（原为 100%）
 *   A6  开局损失 10% 生命
 *   A7  普通敌人血量更高（有时更多格挡）
 *   A8  精英血量更高
 *   A9  Boss 血量更高
 *   A10 开局带一张「飞升之祸」诅咒
 *   A11 药水槽 -1
 *   A12 升级卡出现率减半（第二、三幕）
 *   A13 Boss 掉落金币 -25%
 *   A14 最大生命降低（铁甲 -5，其余 -4）
 *   A15 事件更不利
 *   A16 商店价格 +10%
 *   A17 普通敌人招式更强
 *   A18 精英招式更强
 *   A19 Boss 招式更强
 *   A20 第三幕 Boss 战变成双 Boss
 *
 * ⚠️ 关于「伤害提升」（A2/A3/A4）与「招式更强」（A17/A18/A19）：
 * 原版中这两组效果是**逐个敌人、逐个招式**定义的（同一个 A2 下，有的招式 +1、有的 +2、
 * 有的完全不变）。本项目的数据层没有为 142 个招式逐一记录升档数值，因此这里用
 * **按敌人类型统一的近似加成**：A2/A3/A4 给对应类型的所有攻击 +DAMAGE_BONUS，
 * A17/A18/A19 让对应类型更偏向选择攻击型招式（模拟「更难缠的招式组合」）。
 * 若要 100% 还原，需要给每个招式补 ascension 数值（数据侧可覆盖，见
 * `EnemyDef.ascDamageBonus`）。
 */

export type EnemyKind = 'monster' | 'elite' | 'boss';

/** A2/A3/A4 的类型伤害加成（近似值，原版因招式而异，多为 +1~+2） */
const DAMAGE_BONUS: Record<EnemyKind, number> = {
  monster: 1,
  elite: 2,
  boss: 1,
};

/** A14 各角色的最大生命惩罚 */
const MAX_HP_PENALTY: Record<string, number> = {
  ironclad: 5,
  silent: 4,
  defect: 4,
  watcher: 4,
};

export interface AscensionMods {
  level: number;
  /** A1：精英出现概率倍率 */
  eliteChanceMultiplier: number;
  /** A2/A3/A4：按类型的伤害加成 */
  damageBonus: Record<EnemyKind, number>;
  /** A5：Boss 战后恢复缺失生命的比例（A0–A4 为 1） */
  bossHealMissing: number;
  /** A6：开局损失的最大生命比例 */
  startHpLossPercent: number;
  /** A7/A8/A9：是否对该类型敌人使用 hpRange（更高的血量档） */
  useHpRange: Record<EnemyKind, boolean>;
  /** A10：开局诅咒的卡 id（无则 null） */
  startCurse: string | null;
  /** A11：药水槽位 */
  potionSlots: number;
  /** A12：升级卡出现率倍率 */
  upgradedCardRateMult: number;
  /** A2：普通敌人金币倍率 */
  normalGoldMult: number;
  /** A3：精英金币倍率 */
  eliteGoldMult: number;
  /** A13：Boss 金币倍率 */
  bossGoldMult: number;
  /** A14：最大生命惩罚（减法） */
  maxHpPenalty: number;
  /** A15：事件负面效果加重倍率 */
  eventPenaltyMult: number;
  /** A16：商店价格倍率 */
  shopPriceMult: number;
  /** A17/A18/A19：该类型敌人是否更偏向攻击型招式 */
  harderMoves: Record<EnemyKind, boolean>;
  /** A20：第三幕双 Boss */
  doubleBoss: boolean;
}

const NEUTRAL: AscensionMods = {
  level: 0,
  eliteChanceMultiplier: 1,
  damageBonus: { monster: 0, elite: 0, boss: 0 },
  bossHealMissing: 1,
  startHpLossPercent: 0,
  useHpRange: { monster: false, elite: false, boss: false },
  startCurse: null,
  potionSlots: 3,
  upgradedCardRateMult: 1,
  normalGoldMult: 1,
  eliteGoldMult: 1,
  bossGoldMult: 1,
  maxHpPenalty: 0,
  eventPenaltyMult: 1,
  shopPriceMult: 1,
  harderMoves: { monster: false, elite: false, boss: false },
  doubleBoss: false,
};

/** 按等级解析飞升效果（0–20，超出范围自动夹紧） */
export function getAscensionMods(level: number, characterId?: string): AscensionMods {
  const a = Math.max(0, Math.min(20, Math.floor(level || 0)));
  if (a === 0) return NEUTRAL;

  return {
    level: a,
    eliteChanceMultiplier: a >= 1 ? 1.6 : 1,
    damageBonus: {
      monster: a >= 2 ? DAMAGE_BONUS.monster : 0,
      elite: a >= 3 ? DAMAGE_BONUS.elite : 0,
      boss: a >= 4 ? DAMAGE_BONUS.boss : 0,
    },
    bossHealMissing: a >= 5 ? 0.75 : 1,
    startHpLossPercent: a >= 6 ? 0.1 : 0,
    useHpRange: {
      monster: a >= 7,
      elite: a >= 8,
      boss: a >= 9,
    },
    startCurse: a >= 10 ? 'ascenders_bane' : null,
    potionSlots: a >= 11 ? 2 : 3,
    upgradedCardRateMult: a >= 12 ? 0.5 : 1,
    normalGoldMult: a >= 2 ? 0.75 : 1,
    eliteGoldMult: a >= 3 ? 0.75 : 1,
    bossGoldMult: a >= 13 ? 0.75 : 1,
    maxHpPenalty: a >= 14 ? (MAX_HP_PENALTY[characterId ?? ''] ?? 4) : 0,
    eventPenaltyMult: a >= 15 ? 1.5 : 1,
    shopPriceMult: a >= 16 ? 1.1 : 1,
    harderMoves: {
      monster: a >= 17,
      elite: a >= 18,
      boss: a >= 19,
    },
    doubleBoss: a >= 20,
  };
}

/** 判断某敌人属于哪一类（决定 A2/A3/A4、A7/A8/A9 用哪一档） */
export function enemyKindOf(def: {
  isBoss?: boolean;
  isElite?: boolean;
  ascTier?: EnemyKind;
}): EnemyKind {
  if (def.ascTier) return def.ascTier;
  if (def.isBoss) return 'boss';
  if (def.isElite) return 'elite';
  return 'monster';
}

/**
 * A15「事件更不利」。
 *
 * ⚠️ 原版是**逐个事件、逐个选项**定义的（同一个 A15 下，有的选项惩罚加重、有的不变），
 * 本项目的数据层没有为 44 个事件的 146 个选项逐一记录升档数值，因此这里用
 * **只放大负面数值**的近似：负的 hpChange / goldChange / maxHpChange 乘 eventPenaltyMult，
 * 正向收益（回血、给钱、给上限）保持不变。A0–A14 时倍率为 1，行为与改动前完全一致。
 */
export function scaleEventPenalty<
  T extends { hpChange?: number; goldChange?: number; maxHpChange?: number }
>(outcome: T, level: number): T {
  const mult = getAscensionMods(level).eventPenaltyMult;
  if (mult === 1) return outcome;
  const harsher = (v?: number) => (v !== undefined && v < 0 ? Math.round(v * mult) : v);
  return {
    ...outcome,
    hpChange: harsher(outcome.hpChange),
    goldChange: harsher(outcome.goldChange),
    maxHpChange: harsher(outcome.maxHpChange),
  };
}

/** 供 UI 展示的每级说明（A1–A20） */
export const ASCENSION_DESCRIPTIONS: { level: number; text: string }[] = [
  { level: 1, text: '精英敌人出现更频繁' },
  { level: 2, text: '普通敌人伤害更高' },
  { level: 3, text: '精英敌人伤害更高' },
  { level: 4, text: 'Boss 伤害更高' },
  { level: 5, text: 'Boss 战后只恢复 75% 缺失生命' },
  { level: 6, text: '开局损失 10% 生命' },
  { level: 7, text: '普通敌人血量更高' },
  { level: 8, text: '精英敌人血量更高' },
  { level: 9, text: 'Boss 血量更高' },
  { level: 10, text: '开局带一张「飞升之祸」' },
  { level: 11, text: '药水槽 -1' },
  { level: 12, text: '升级卡出现率减半' },
  { level: 13, text: 'Boss 掉落金币 -25%' },
  { level: 14, text: '最大生命降低' },
  { level: 15, text: '事件更不利' },
  { level: 16, text: '商店价格 +10%' },
  { level: 17, text: '普通敌人招式更强' },
  { level: 18, text: '精英敌人招式更强' },
  { level: 19, text: 'Boss 招式更强' },
  { level: 20, text: '第三幕双 Boss' },
];

export const MAX_ASCENSION = 20;
