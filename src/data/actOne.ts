import type { ActOneRegion, EnemyDef, EnemyMove, GameEvent } from '../types';

function strike(id: string, name: string, damage: number, hits = 1, weak = 0): EnemyMove {
  return {
    id,
    name,
    intent: {
      type: weak ? 'attack_debuff' : 'attack', damage, hits, weak,
      description: '造成 ' + damage + (hits > 1 ? '×' + hits : '') + ' 伤害。' + (weak ? '施加 ' + weak + ' 层虚弱。' : ''),
    },
    asc: { normal: { damage: damage + 1 }, hard: { damage: damage + 2 } },
  };
}

function brace(id: string, name: string, block: number, strength = 0): EnemyMove {
  return {
    id,
    name,
    intent: {
      type: strength ? 'defend_buff' : 'defend', block, strength,
      description: '获得 ' + block + ' 格挡。' + (strength ? '获得 ' + strength + ' 层力量。' : ''),
    },
    asc: { hard: { block: block + 2 } },
  };
}

export const ORIGINAL_ACT_ONE_ENEMIES: EnemyDef[] = [
  {
    id: 'ash_slag_guard', name: '炉渣看守', maxHp: [29, 34], hpRange: [33, 37], acts: [],
    color: '#be714c', aiType: 'sequential', firstMove: 'shovel',
    moves: [strike('shovel', '扫铲', 8), brace('rake', '拨回余烬', 5, 1), strike('sparks', '迸火', 5, 2)],
  },
  {
    id: 'ash_rivet_warden', name: '铆钉监工', maxHp: [65, 71], hpRange: [70, 76], acts: [], isElite: true,
    color: '#d99a65', aiType: 'sequential', firstMove: 'charge',
    moves: [brace('charge', '抬升重锤', 10, 2), strike('hammer', '落锤', 15), strike('rivet', '散射铆钉', 5, 2, 1)],
  },
  {
    id: 'ash_furnace_core', name: '炉心督造', maxHp: [115, 121], hpRange: [124, 130], acts: [], isBoss: true,
    color: '#c87b5f', aiType: 'sequential', firstMove: 'probe',
    moves: [strike('probe', '炉门试压', 11), brace('stoke', '加煤封炉', 14, 1), strike('blast', '三股热流', 6, 3), strike('clamp', '钳锁', 12, 1, 1)],
  },
  {
    id: 'ash_salt_larva', name: '盐晶螨', maxHp: [26, 31], hpRange: [30, 34], acts: [],
    color: '#70b6ae', aiType: 'sequential', firstMove: 'scrape',
    moves: [strike('scrape', '刮盐', 6, 1, 1), strike('crack', '贴地冲撞', 10), brace('crust', '结壳', 7)],
  },
  {
    id: 'ash_backwater_shell', name: '洄水重甲', maxHp: [62, 68], hpRange: [67, 73], acts: [], isElite: true,
    color: '#9ca98a', aiType: 'sequential', firstMove: 'pincer', startBuffs: { platedArmor: 3 },
    ascStartBuffs: { hard: { platedArmor: 4 } },
    moves: [strike('pincer', '铜钳', 12), strike('wash', '浊浪', 5, 2, 1), brace('shell', '蜷壳', 13)],
  },
  {
    id: 'ash_sluice_keeper', name: '沉闸守望者', maxHp: [108, 114], hpRange: [116, 123], acts: [], isBoss: true,
    color: '#79b5ae', aiType: 'sequential', firstMove: 'seal', startBuffs: { artifact: 1 },
    ascStartBuffs: { hard: { artifact: 2 } },
    moves: [brace('seal', '合拢闸门', 12), strike('rush', '分水洪流', 7, 2, 1), brace('reel', '绞紧锁链', 8, 2), strike('crush', '闸压', 18)],
  },
];

interface RegionDefinition {
  title: string;
  description: string;
  boss: string;
  elites: string[];
  early: string[][];
  late: string[][];
  roomWeights: number[];
  events: GameEvent[];
}

export const ACT_ONE_REGIONS = {
  foundry: {
    title: '余烬炉区',
    description: '普通战和精英较多。可更快累积卡牌与遗物，先衡量自己扛不扛得住连战。',
    boss: 'ash_furnace_core',
    elites: ['ash_rivet_warden', 'sentry'],
    early: [['ash_slag_guard'], ['jaw_worm'], ['cultist']],
    late: [['ash_slag_guard', 'spike_slime_s'], ['ash_slag_guard', 'green_louse'], ['jaw_worm', 'red_louse']],
    roomWeights: [0.54, 0.13, 0.05, 0.12, 0.16],
    events: [
      {
        id: 'ash_foundry_coal', name: '余温未散', description: '停转的炉子还能进行一次淬火。有人把药剂放在槽边，标签已经烤焦。',
        choices: [
          { text: '支付 24 金币，选择一张牌升级', requires: { gold: 24 }, outcome: { goldChange: -24, upgradeChosenCard: true, description: '你付了钱，将一张牌送进淬火槽。' } },
          { text: '失去 5 生命，取得一瓶随机药水', requires: { hp: 6 }, outcome: { hpChange: -5, addRandomPotion: true, description: '你冒着炉火取走药剂。' } },
          { text: '离开炉边', outcome: { description: '你沿着冷却管道继续走。' } },
        ],
      },
      {
        id: 'ash_foundry_lockers', name: '夜班储物柜', description: '锈锁底下藏着散钱，柜门缝里卡着一张迟迟没有寄出的病假单。',
        choices: [
          { text: '取走 40 金币，获得一张悔恨', outcome: { goldChange: 40, becomeCurse: 'regret', description: '钱袋沉了下去，字条仍留在你脑海里。' } },
          { text: '原样关上柜门', outcome: { description: '锁舌咔嗒一声弹回去。' } },
        ],
      },
      {
        id: 'ash_foundry_machine', name: '巡检机', description: '路线图边有一台旧巡检机。它把你的脚步声听成了交班信号。',
        choices: [
          { text: '拆下零件，开始战斗', outcome: { combatEnemy: 'ash_slag_guard', enterCombat: true, description: '巡检机举起长铲。' } },
          { text: '绕开巡检机', outcome: { description: '巡检机继续等待下一班。' } },
        ],
      },
    ],
  },
  saltworks: {
    title: '盐雾水渠',
    description: '事件和商店较多，适合修整牌组。精英更少，错过机会也更难补回。',
    boss: 'ash_sluice_keeper',
    elites: ['ash_backwater_shell', 'lagavulin'],
    early: [['ash_salt_larva'], ['acid_slime_m'], ['green_louse', 'red_louse']],
    late: [['ash_salt_larva', 'acid_slime_s'], ['ash_salt_larva', 'red_louse'], ['acid_slime_m', 'ash_salt_larva']],
    roomWeights: [0.41, 0.075, 0.10, 0.12, 0.295],
    events: [
      {
        id: 'ash_salt_exchange', name: '渡口换票', description: '售票人只收硬币，却愿意把你手里的一张旧牌当作船票退回。',
        choices: [
          { text: '支付 32 金币，移除一张牌', requires: { gold: 32 }, outcome: { goldChange: -32, removeCard: true, description: '你挑出一张牌，留在售票窗前。' } },
          { text: '领一瓶药水，获得一张受伤', outcome: { addRandomPotion: true, becomeCurse: 'injury', description: '你伸手接过药剂时被闸链擦伤。' } },
          { text: '沿岸步行', outcome: { description: '你沿着比道路更窄的水线前进。' } },
        ],
      },
      {
        id: 'ash_salt_visor', name: '潮线刻度', description: '水位尺背面刻着旧巡渠人的记号，盐晶从仍在滴水的刻痕里长了出来。',
        choices: [
          { text: '失去 6 生命，增加 4 最大生命', requires: { hp: 7 }, outcome: { hpChange: -6, maxHpChange: 4, description: '盐霜咬住你的手，也让你习惯了水渠里的寒意。' } },
          { text: '清理高处的刻痕，获得 22 金币', outcome: { goldChange: 22, description: '两枚夹在水位尺后面的银币掉了下来。' } },
        ],
      },
      {
        id: 'ash_salt_trap', name: '空鱼篓', description: '鱼篓里空空如也，水面下却不断响起碎贝壳相撞的声音。',
        choices: [
          { text: '把鱼篓拉上岸，开始战斗', outcome: { combatEnemy: 'ash_salt_larva', enterCombat: true, description: '盐晶螨顺着细绳爬上了石岸。' } },
          { text: '解开系绳', outcome: { description: '鱼篓随水沉了下去。' } },
        ],
      },
    ],
  },
} satisfies Record<ActOneRegion, RegionDefinition>;

export const DEPARTURE_BARGAINS = [
  { id: 'supplies', title: '领取补给', description: '获得 30 金币，失去 8 生命。' },
  { id: 'temper', title: '先期淬火', description: '支付 22 金币，升级一张角色起始招牌牌。' },
  { id: 'contract', title: '精英委托', description: '支付 15 金币，击败第一幕首个精英后额外获得 48 金币。' },
] as const;

export type DepartureBargain = typeof DEPARTURE_BARGAINS[number]['id'];
export const CONTRACT_REWARD = 48;
