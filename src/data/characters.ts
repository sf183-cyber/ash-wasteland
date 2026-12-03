import type { CharacterDef, CharacterId, RunMode } from '../types';

// ============================================================
// 杀戮尖塔 4 角色定义 — 简单难度（HP+20%，能量 4，抽牌 6）
// 起手牌组：每角色 11 张，减少打击/防御，加入体现角色机制的技能牌
// ============================================================

export const CHARACTERS: CharacterDef[] = [
  // -------------------- 铁甲战士 --------------------
  {
    id: 'ironclad',
    name: '铁甲战士',
    title: 'The Ironclad',
    maxHp: 96, // 80 × 1.2
    startGold: 99,
    startDeck: [
      // 4 打击 + 3 防御 + 痛击（核心攻击/防御）
      'strike_r', 'strike_r', 'strike_r', 'strike_r',
      'defend_r', 'defend_r', 'defend_r',
      'bash',
      // 体现铁甲特色：力量/格挡/抽牌
      'shrug_it_off', // 摆脱：格挡+抽牌
      'armaments',    // 武装：格挡+升级手牌
      'anger',        // 愤怒：0费攻击，复制入弃牌堆
    ],
    startRelic: 'burning_blood',
    color: '#a32633',
    cardColor: '#8b0000',
    description: '一位曾出卖灵魂给恶魔的战士。每场战斗结束时回复 6 点生命。',
    energyPerTurn: 4,
    drawPerTurn: 6,
  },
  // -------------------- 静默猎手 --------------------
  {
    id: 'silent',
    name: '静默猎手',
    title: 'The Silent',
    maxHp: 84, // 70 × 1.2
    startGold: 99,
    startDeck: [
      // 4 打击 + 3 防御 + 幸存者 + 中和攻击（基础）
      'strike_g', 'strike_g', 'strike_g', 'strike_g',
      'defend_g', 'defend_g', 'defend_g',
      'survivor', 'neutralize',
      // 体现静默特色：毒/弃牌/抽牌
      'deadly_poison', // 致命毒药：5 层中毒
      'backflip',      // 后空翻：格挡+抽 2 张
      'prepared',      // 有备而来：0 费抽 1 弃 1
    ],
    startRelic: 'ring_of_the_snake',
    color: '#1d6f42',
    cardColor: '#0a4d2a',
    description: '来自暗杀者公会的猎人。精通毒药与刀刃。',
    energyPerTurn: 4,
    drawPerTurn: 6,
  },
  // -------------------- 缺陷机器人 --------------------
  {
    id: 'defect',
    name: '缺陷机器人',
    title: 'The Defect',
    maxHp: 90, // 75 × 1.2
    startGold: 99,
    startDeck: [
      // 3 打击 + 3 防御 + 电击 + 双重施放（基础能量球）
      'strike_defect', 'strike_defect', 'strike_defect',
      'defend_defect', 'defend_defect', 'defend_defect',
      'zap', 'dualcast',
      // 体现机器人特色：能量球/集中/能量
      'coolheaded',     // 冷静：引导冰霜+抽牌
      'charge_battery', // 充电电池：格挡+下回合能量
      'ball_lightning', // 球状闪电：伤害+引导闪电
    ],
    startRelic: 'cracked_core',
    color: '#5b6fb8',
    cardColor: '#3a4a8a',
    description: '被遗忘的战斗机器人，能引导能量球作战。',
    energyPerTurn: 4,
    drawPerTurn: 6,
  },
  // -------------------- 观者 --------------------
  {
    id: 'watcher',
    name: '观者',
    title: 'The Watcher',
    maxHp: 86, // 72 × 1.2
    startGold: 99,
    startDeck: [
      // 4 打击 + 3 防御 + 喷发 + 警觉（基础姿态）
      'strike_w', 'strike_w', 'strike_w', 'strike_w',
      'defend_w', 'defend_w', 'defend_w',
      'eruption', 'vigilance',
      // 体现观者特色：姿态切换/预知/保留
      'empty_body',      // 空体：格挡+退出姿态
      'just_lucky',      // 侥幸：0 费预知+格挡+伤害
      'cut_through_fate',// 斩断命运：伤害+预知+抽牌
    ],
    startRelic: 'pure_water',
    color: '#6b3a8a',
    cardColor: '#4a1d6a',
    description: '来自高塔之巅的盲眼僧侣。通过切换姿态释放神圣之力。',
    energyPerTurn: 4,
    drawPerTurn: 6,
  },
];

export function getCharacter(id: string): CharacterDef {
  return CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
}

export function getCharacterById(id: CharacterId): CharacterDef {
  return CHARACTERS.find(c => c.id === id)!;
}

export function getExpeditionDeck(character: CharacterDef): string[] {
  const cut = character.startDeck.findIndex(id => character.id === 'defect' ? id === 'defend_defect' : id.startsWith('strike_'));
  return character.startDeck.filter((_, index) => index !== cut);
}

export function getRunResources(character: CharacterDef, mode: RunMode) {
  return mode === 'standard'
    ? { maxHp: Math.round(character.maxHp / 1.2), energy: 3, draw: 5 }
    : { maxHp: character.maxHp, energy: character.energyPerTurn, draw: character.drawPerTurn };
}
