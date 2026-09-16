// ============================================================
// 卡牌数据聚合
// 汇总所有角色的卡牌池，提供查询接口
// ============================================================

import type { CardDef, CharacterId } from '../../types';
import { IRONCLAD_CARDS } from './ironclad';
import { SILENT_CARDS } from './silent';
import { DEFECT_CARDS } from './defect';
import { WATCHER_CARDS } from './watcher';
import { COLORLESS_CARDS, STATUS_CARDS, CURSE_CARDS } from './colorless';

export const ALL_CARDS: CardDef[] = [
  ...IRONCLAD_CARDS,
  ...SILENT_CARDS,
  ...DEFECT_CARDS,
  ...WATCHER_CARDS,
  ...COLORLESS_CARDS,
  ...STATUS_CARDS,
  ...CURSE_CARDS,
];

const CARD_MAP = new Map<string, CardDef>(ALL_CARDS.map(c => [c.id, c]));

export function getCard(id: string): CardDef | undefined {
  return CARD_MAP.get(id);
}

export function getCardOrThrow(id: string): CardDef {
  const card = CARD_MAP.get(id);
  if (!card) throw new Error(`Card not found: ${id}`);
  return card;
}

// 获取角色卡池（含基础牌、common、uncommon、rare，不含 status/curse）
export function getCardsForCharacter(charId: CharacterId): CardDef[] {
  return ALL_CARDS.filter(c => c.character === charId);
}

// 获取奖励卡池（排除 basic 和 special）
export function getRewardPool(charId: CharacterId): CardDef[] {
  return ALL_CARDS.filter(c =>
    c.character === charId &&
    c.rarity !== 'basic' &&
    c.rarity !== 'special'
  );
}

// 获取无色奖励卡池
export function getColorlessRewardPool(): CardDef[] {
  return COLORLESS_CARDS.filter(c => c.rarity !== 'special');
}

// 按稀有度过滤
export function getCardsByRarity(cards: CardDef[], rarity: CardDef['rarity']): CardDef[] {
  return cards.filter(c => c.rarity === rarity);
}

// 角色卡池导出（供 UI 库使用）
export {
  IRONCLAD_CARDS,
  SILENT_CARDS,
  DEFECT_CARDS,
  WATCHER_CARDS,
  COLORLESS_CARDS,
  STATUS_CARDS,
  CURSE_CARDS,
};
