// ============================================================
// Slay the Spire 1:1 — Core Type System
// ============================================================
// 完整建模杀戮尖塔机制：能力牌/状态牌/诅咒/能量球/姿态/
// 关键词（消耗/保留/虚无/固有/消耗时/Retain/Ethereal/Innate 等）
// ============================================================

// -------------------- 角色 --------------------
export type CharacterId = 'ironclad' | 'silent' | 'defect' | 'watcher';
export type RunMode = 'standard' | 'relaxed';

export interface CharacterDef {
  id: CharacterId;
  name: string;        // 中文名
  title: string;       // 副标题
  maxHp: number;
  startGold: number;
  startDeck: string[]; // card ids
  startRelic: string;
  color: string;       // 主题色
  cardColor: string;   // 卡牌边框色
  description: string;
  energyPerTurn: number;
  drawPerTurn: number;
}

// -------------------- 卡牌类型与稀有度 --------------------
export type CardType = 'attack' | 'skill' | 'power' | 'status' | 'curse';
export type CardRarity = 'basic' | 'common' | 'uncommon' | 'rare' | 'special';
export type CardTarget =
  | 'none'          // 不可指定目标（自身/全局）
  | 'self'
  | 'enemy'         // 单体敌人
  | 'all_enemies'   // 全体敌人
  | 'random_enemy'; // 随机敌人

// 关键词标志
export interface CardKeywords {
  exhaust?: boolean;     // 消耗：打出后从游戏移除
  retain?: boolean;      // 保留：回合结束不弃牌
  ethereal?: boolean;    // 虚无：回合结束若仍在手牌则消耗
  innate?: boolean;      // 固有：战斗开始必在手牌
  unplayable?: boolean;  // 不可打出（诅咒/状态）
  rebound?: boolean;     // 反弹：本回合再次回到手牌
  purgeOnUse?: boolean;  // 使用时净化（不进弃牌堆）
}

// 卡牌效果——通用类型，自定义逻辑用 custom 字段标识
export interface CardEffect {
  damage?: number;
  block?: number;
  draw?: number;
  energyGain?: number;
  energyLoss?: number;        // 失去能量（如 Pommel Strike 无）
  // 属性施加
  strength?: number;
  strengthDown?: number;      // 临时力量（回合结束扣除）
  dexterity?: number;
  dexterityDown?: number;
  focus?: number;             // 集中（缺陷）
  // 状态效果
  vulnerable?: number;
  weak?: number;
  frail?: number;
  poison?: number;            // 别名
  artifact?: number;
  buffer?: number;
  intangible?: number;
  regen?: number;
  thorns?: number;
  metallicize?: number;
  plasma?: number;
  // 自身伤害
  selfDamage?: number;
  heal?: number;
  maxHpGain?: number;
  maxHpLoss?: number;
  // 抽牌堆/弃牌堆操作
  discardAndDraw?: number;    // 弃手牌后抽等量
  discard?: number;           // 弃 N 张牌
  exhaustFromHand?: number;   // 消耗手牌中 N 张（选择）
  putOnTop?: number;          // 把抽牌堆顶 N 张放到手牌顶
  returnToHand?: number;      // 回收手牌中 N 张
  // 能量球（缺陷）
  channelLightning?: number;
  channelFrost?: number;
  channelDark?: number;
  channelPlasma?: number;
  evoke?: boolean;             // 立即引发最右侧能量球
  // 姿态（观者）
  enterStance?: StanceId;
  // 全局
  applyToAll?: boolean;
  hits?: number;               // 多段攻击
  randomHits?: number;         // 随机敌人多段
  // 自定义机制（在 engine/cards.ts 中 switch 处理）
  custom?: string;
  customValue?: number;
  // 力量倍率（Heavy Blade 等）
  strengthMultiplier?: number;
  // 升级后是否改变目标
}

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  rarity: CardRarity;
  cost: number;
  costOverrideOnUpgrade?: number; // 升级后费用变更
  target: CardTarget;
  keywords?: CardKeywords;
  effects: CardEffect;
  upgradedEffects?: CardEffect;
  upgradedKeywords?: CardKeywords;
  description: string;
  upgradedDescription?: string;
  character: CharacterId | 'colorless' | 'status' | 'curse' | 'special';
  // 部分卡牌可多次升级（Searing Blow）
  infiniteUpgrades?: boolean;
}

export interface CardInstance extends CardDef {
  uid: string;
  upgraded: boolean;
  upgradeCount: number;       // 多次升级用
  costOverride?: number;      // 本回合临时费用变更
  costThisTurn?: number;      // 本回合费用
}

// -------------------- Buff/Debuff --------------------
// 玩家与敌人共享的 buff/debuff 系统
export type BuffId =
  | 'strength'
  | 'strength_down'
  | 'dexterity'
  | 'dexterity_down'
  | 'focus'
  | 'electrodynamics'
  | 'vulnerable'
  | 'weak'
  | 'frail'
  | 'artifact'
  | 'buffer'
  | 'intangible'
  | 'intangible_player'
  | 'regen'
  | 'poison'
  | 'thorns'
  | 'flying'
  | 'metallicize'
  | 'plated_armor'
  | 'barricade'
  | 'rage'
  | 'combust'
  | 'dark_embrace'
  | 'evolve'
  | 'feel_no_pain'
  | 'fire_breathing'
  | 'bruise'
  | 'rage_v2'
  | 'demon_form'
  | 'brutality'
  | 'corruption'
  | 'juggernaut'
  | 'after_image'
  | 'flame_barrier'
  | 'ghost_armor'
  | 'mastery'
  | 'mantra'           // 观者诵经
  | 'scrape'
  | 'no_skips'
  | 'loss_of_str'
  | 'gain_str_at_turn_end'
  | 'shackled'
  | 'encourage'
  | 'regen_player'
  | 'vulnerable_player'
  | 'anger'
  | 'precision'
  | 'no_draw'
  | 'entangled'        // 缠绕：本回合不能打出攻击牌
  | 'energized'        // 本回合+能量
  | 'equilibrium'      // 保留：回合结束保留手牌 N 张
  | 'might'
  | 'focus_down'
  | 'no_block'
  | 'hex'              // 六芒诅咒：打出非攻击牌时把「虚无」洗入抽牌堆
  | 'confused'         // 困惑：抽到的牌费用随机化为 0-3
  // 敌人专用
  | 'angry'
  | 'curl_up'
  | 'curiosity'
  | 'cursed'
  | 'explosive'
  | 'invincible'
  | 'minion'
  | 'mode_shift'
  | 'monster_regen'
  | 'locked_on'
  | 'pawns'
  | 'plated_armor_enemy'
  | 'shackled_enemy'
  | 'slow'
  | 'stasis'
  | 'thief'
  | 'malleable'       // 柔韧：受击时获得等量格挡，本回合内每次触发递减 1
  | 'time_warp'
  | 'unawakened'
  | 'back_attack'
  | 'life_link'
  | 'reactive'
  | 'surrendered'
  | 'painful_stabs'
  | 'golden'
  | 'flight'
  | 'constricted'
  | 'charged'
  | 'fading'
  // 自定义
  | 'marked'
  | 'corruption_v2'
  | string; // 允许扩展

export interface BuffStack {
  id: BuffId;
  amount: number;
  justApplied?: boolean;
}

// -------------------- 能量球（缺陷） --------------------
export type OrbType = 'lightning' | 'frost' | 'dark' | 'plasma';

export interface Orb {
  uid: string;
  type: OrbType;
  passiveAmount: number;   // 回合开始/结束被动效果量
  evokeAmount: number;     // 引发时效果量
}

// -------------------- 姿态（观者） --------------------
export type StanceId = 'none' | 'calm' | 'wrath' | 'divinity' | 'empty';

// -------------------- 敌人 --------------------
export type IntentType =
  | 'attack'
  | 'attack_defend'
  | 'attack_buff'
  | 'attack_debuff'
  | 'defend'
  | 'defend_buff'
  | 'defend_debuff'
  | 'buff'
  | 'debuff'
  | 'debuff_attack'
  | 'buff_attack'
  | 'unknown'
  | 'sleep'
  | 'stun'
  | 'escape'
  | 'summon';

export interface EnemyIntent {
  ritual?: number;
  type: IntentType;
  damage?: number;
  hits?: number;
  multiplier?: number;       // 显示用（multi-hit）
  block?: number;
  vulnerable?: number;
  weak?: number;
  frail?: number;
  strength?: number;
  dexterity?: number;
  poison?: number;
  artifact?: number;
  regen?: number;
  /** 敌人获得荆棘（尖刺：玩家攻击时反噬） */
  thorns?: number;
  /** 敌人获得板甲（受击后 -1 层，回合结束获得等量格挡） */
  platedArmor?: number;
  description: string;
}

// 敌人 AI 移动模式
/** 逐招在某一飞升档下的**绝对值**（不是增量）。空对象 = 登记过但该档不改数值。 */
export interface AscMoveValues {
  damage?: number;
  /** 格挡（守护者·充能 / 百夫长·保护 / 时间吞噬者·涟漪…） */
  block?: number;
  /** 自身获得的力量（啼叫 / 咆哮 / 嘟囔…；负数 = 吸取玩家的力量） */
  strength?: number;
  /** 敏捷（拉加瓦林·吸魂：A18 由 -1 变 -2） */
  dexterity?: number;
  /** 「往牌堆塞 N 张状态牌」的 N（茫然 / 黏糊 / 伤口 / 燃烧…） */
  count?: number;
  /** 攻击段数（鸟的啄击 A2+ 由 5 段变 6 段） */
  hits?: number;
  /** 给玩家的负面状态层数 */
  weak?: number;
  vulnerable?: number;
  frail?: number;
}

export interface EnemyMove {
  id: string;
  name: string;             // 招式名
  intent: EnemyIntent;
  // 自定义执行逻辑（在 engine/enemies.ts 中 switch）
  custom?: string;
  /**
   * 该招式在飞升档下的**逐招覆盖值**。
   *
   * 原版 A2/A3/A4（伤害更高）与 A17/A18/A19（招式更强）是**逐个敌人、逐个招式**定义的：
   * 同一个 A2 下，有的招式 +1、有的 +2、有的完全不变（例：复仇女神的镰刀 45 → 45，
   * 而时间吞噬者的头槌 26 → 32）。没写 asc 的招式仍走
   * `engine/ascension.ts` 里「按敌人类型统一」的近似加成。
   *   · normal = A2/A3/A4 档（按敌人类型分别生效）
   *   · hard   = A17/A18/A19 档（覆盖 normal）
   * 数值来源：slaythespire.wiki.gg 对应敌人页的 `{{Asc|N}}` 标注。
   */
  asc?: {
    normal?: AscMoveValues;
    hard?: AscMoveValues;
  };
  /**
   * 开局随机伤害（暗灵·啃咬）：N 在**战斗开始时**抽一次，整场不变。
   * 写法与 `maxHp` / `hpRange` 同一套 —— 这里给 A0 的范围，升档范围走 ascRandomDamage。
   */
  randomDamage?: [number, number];
  /**
   * 开局随机伤害的飞升范围：normal = A2/A3/A4 档、hard = A17/A18/A19 档
   * （档位判定与 `asc` 完全一致，hard 覆盖 normal）。
   * ⚠️ 用了它之后该招**不再吃「按敌人类型 +N」的伤害加成** —— 范围本身已按档选取。
   */
  ascRandomDamage?: { normal?: [number, number]; hard?: [number, number] };
}

/** 开局自带的常驻 buff 字段集（EnemyDef.startBuffs 与其飞升覆盖共用同一结构） */
export interface EnemyStartBuffs {
  strength?: number;
  dexterity?: number;
  artifact?: number;
  /** 再生（觉醒者）：每个己方回合回复 N 点生命 */
  regen?: number;
  /** 尖锐外皮（尖刺体）：被攻击时对攻击者反弹 N 点伤害 */
  thorns?: number;
  /**
   * 飞行（鸟）：受到的**攻击**伤害减半。层数 = 充能次数 —— 一回合内被攻击够这么多次就落地；
   * 没被扣光的话在自己回合开始时回满。间接伤害既不减半也不扣充能（wiki Byrd）。
   */
  flying?: number;
  /** 板甲（甲壳寄生虫）：回合结束获得 N 点格挡，受到攻击后 -1 层 */
  platedArmor?: number;
  /** 愤怒（疯狂小鬼）：每次受到伤害时获得等量力量 */
  angry?: number;
  /** 壁垒（球形守卫）：格挡不再随回合结束清零 */
  barricade?: number;
  /** 柔韧（蛇草/蠕动团）：受到攻击伤害时获得等量格挡，随后本次交锋中递减 1 */
  malleable?: number;
  /** 反应（蠕动团）：受到攻击伤害时重掷自身意图 */
  reactive?: number;
  /**
   * 时空扭曲（时间吞噬者）：开局带上「计数 0」的时空扭曲。
   * 玩家每打出 12 张牌就强制结束其回合，并给持有者 +2 力量（wiki Time Warp）。
   */
  timeWarp?: number;
  /**
   * 生命链接（暗灵）：死亡时若同类还有存活，2 个己方回合后以 50% 生命复活（wiki Life Link）。
   * 1 = 拥有该能力。
   */
  lifeLink?: number;
  /** 好奇（觉醒者）：玩家每打出一张能力牌，持有者获得等量力量（wiki Curiosity） */
  curiosity?: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  maxHp: [number, number];     // StS HP 范围
  hpRange?: [number, number];  // ascension 调整（A7+/A8+/A9+ 生效，见 engine/ascension.ts）
  /**
   * 覆盖飞升档位判定。默认按 isBoss/isElite 推断，但 Boss 战的同伴与召唤物
   * （多努的德卡、收藏家的火炬头、青铜自动机的青铜球、爬虫法师的匕首）血量是按
   * Boss 档写的，必须显式声明 'boss'，否则会在 A7 就提前启用。
   */
  ascTier?: 'monster' | 'elite' | 'boss';
  /**
   * 该敌人在对应飞升档（普通怪 A2+/精英 A3+/Boss A4+）下的伤害加成覆盖值。
   * 不填则用 engine/ascension.ts 的类型默认值（原版是逐招式定义的，这里是可覆盖的近似）。
   */
  ascDamageBonus?: number;
  moves: EnemyMove[];
  // AI 模式
  aiType?: 'random' | 'sequential' | 'pattern' | 'custom';
  firstMove?: string;
  movePattern?: string[];      // 顺序模式
  /** 出现于第几幕（1/2/3）。缺省视为仅第一幕。同名敌人可在多幕回归。 */
  acts?: number[];
  /**
   * 作为**精英**出现于第几幕（缺省 = acts）。
   * 哨兵是唯一特例：第一幕以「三只一组」的精英登场，第二幕只在困难池里当普通怪
   * （wiki Sentry: "In Act 2, a Sentry can be fought as a common Enemy."）。
   */
  eliteActs?: number[];
  /** 死亡时触发的被动（custom 名，见 engine/combat/enemies.ts 的 applyEnemyOnDeath） */
  onDeath?: string;
  /** 自定义 AI 脚本名（aiType === 'custom' 时由 pickNextMove 分派） */
  customAi?: string;
  isBoss?: boolean;
  isElite?: boolean;
  color: string;
  /** Boss 战同时出现的同伴（如多努与德卡），由 generateEncounter 一起生成 */
  bossParty?: string[];
  /**
   * 这场战斗**开局就带**的随机随从（wiki 里的「alongside N random X」）：
   *   · 小鬼头目 → 2 只随机小鬼（且带「爪牙」标记：主人死了它们会逃跑）
   *   · 工头     → 2 个随机奴隶主（蓝/红）
   * minion = true 时随从会被打上 Minion 标记，主人不在场就退出战斗。
   */
  party?: { from: string[]; count: number; minion?: boolean };
  /** 开局自带的常驻 buff（板甲/工件/荆棘/再生/力量…），由 createEnemy 施加 */
  startBuffs?: EnemyStartBuffs;
  /**
   * 开局 buff 的**飞升覆盖值**（原版里「开局能力」与「招式」是分开定义的，各有各的升档）。
   *
   * 档位判定与 `EnemyMove.asc` 完全同构（同一套 A2/A3/A4 与 A17/A18/A19 判定）：
   *   · normal = A2/A3/A4 档（按敌人类型分别生效）
   *   · hard   = A17/A18/A19 档；写了 hard 就用 hard，否则回退 normal
   * 没写 `ascStartBuffs` 的敌人开局 buff **不随飞升变化** —— 这在原版里是多数情况
   * （甲壳寄生虫的板甲恒 14、球形守卫的工件恒 3、蛇草的柔韧恒 3、青铜自动机的工件恒 3）。
   * 数值来源：slaythespire.wiki.gg 敌人页 infobox 的 `{{Asc|N}}` 标注，已逐条核对。
   */
  ascStartBuffs?: { normal?: EnemyStartBuffs; hard?: EnemyStartBuffs };
  /** 开局自带的格挡（球形守卫 40） */
  startBlock?: number;
  /**
   * 半血分裂：当前生命 ≤ maxHp * atHpPercent / 100 时，自身消失并生成 into 里的敌人
   * （生成物携带自身当前生命作为最大生命，原版规则）。
   * 史莱姆首领 → 2 只大史莱姆；大史莱姆 → 2 只中史莱姆；中/小史莱姆不分裂。
   */
  split?: { atHpPercent: number; into: string[] };
  /**
   * 消退：存活 N 个回合后自动消亡（瞬逝）。A17+ 为 N+1 回合。
   * 计数由 createEnemy 写进 aiState.turnsLeft。
   */
  fadingTurns?: number;
  /** 开局自带的 aiState（自定义 AI 的初始内部状态） */
  startAiState?: Record<string, number | string | boolean>;
  // Boss 专属
  phase2HpThreshold?: number;  // 第二阶段触发血量
  phase2FirstMove?: string;   // 第二阶段首招（进入 phase2 后第一招强制出这招）
  phase2MovePattern?: string[]; // 第二阶段专属招式顺序
}

export interface EnemyInstance {
  uid: string;
  def: EnemyDef;
  currentHp: number;
  maxHp: number;
  block: number;
  buffs: BuffStack[];
  intent: EnemyIntent;
  nextMoveId?: string;
  moveHistory: string[];
  isDead: boolean;
  isEscaped: boolean;
  // Boss 专属
  phase: number;
  /**
   * 该实例是在哪一档飞升下创建的。意图文案里有些数值要看飞升档
   * （如鸟的啄击 A2+ 从 1×5 变 1×6），而 setIntentFromNextMove 只拿得到实例，
   * 所以把档位记在实例上，而不是给它加参数。
   */
  ascension: number;
  // 自定义状态（用于 AI）
  aiState?: Record<string, number | string | boolean>;
  /**
   * 开局随机确定的招式伤害（键 = moveId；目前只有暗灵的「啃咬」）。
   * 由 createEnemy 抽一次、整场不变；setIntentFromNextMove 会把它写进意图数值。
   */
  rolledDamage?: Record<string, number>;
  /** 青铜球「停滞」夺走的牌：该敌人死亡时归还到玩家弃牌堆 */
  stasisCard?: CardInstance;
  /**
   * 暗灵「生命链接」：死亡但同类还有存活时，不真正离场，
   * 而是记下「还需几个己方回合复活」（wiki: revives in 2 turns）。
   * 期间 isDead 仍为 true，因此不可被选为目标、也不参与行动。
   */
  reviveIn?: number;
}

// -------------------- 遗物 --------------------
export type RelicRarity = 'common' | 'uncommon' | 'rare' | 'boss' | 'shop' | 'special' | 'starter';

export type RelicTrigger =
  | 'passive'           // 被动常驻
  | 'combat_start'
  | 'combat_end'
  | 'turn_start'
  | 'turn_end'
  | 'on_play_card'
  | 'on_attack'
  | 'on_take_damage'
  | 'on_kill'
  | 'on_heal'
  | 'on_enter_shop'
  | 'on_enter_rest'
  | 'on_card_exhausted'
  | 'on_card_drawn'
  | 'on_potion_used'
  | 'on_discard'         // 玩家主动弃置手牌（悬浮风筝）
  | 'on_boss_victory'
  | 'on_elite_victory'
  | 'on_room_victory'
  | 'at_battle_start'
  | 'manual_use';      // 主动使用（如 Yin/Yang、Old Coin）

export interface RelicEffect {
  // 战斗中常驻
  energyPerTurn?: number;
  drawPerTurn?: number;
  strength?: number;
  dexterity?: number;
  focus?: number;
  thorns?: number;
  // 触发式
  blockPerTurn?: number;
  healPerTurn?: number;
  poisonOnAttack?: number;
  // 数值类（由 RelicFlags / applyRelicOnAcquire 消费）
  maxHpBonus?: number;
  hpPerRest?: number;
  potionSlotsBonus?: number;
  // 自定义
  custom?: string;
  counter?: number;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: RelicRarity;
  trigger: RelicTrigger;
  description: string;
  flavor?: string;
  effect: RelicEffect;
  character?: CharacterId;     // 角色专属
  counterMax?: number;         // 计数器上限
}

export interface RelicInstance extends RelicDef {
  counter: number;
  enabled: boolean;
}

// -------------------- 药水 --------------------
export type PotionRarity = 'common' | 'uncommon' | 'rare';

export interface PotionEffect {
  heal?: number;
  energy?: number;
  block?: number;
  strength?: number;
  dexterity?: number;
  focus?: number;
  vulnerable?: number;
  weak?: number;
  frail?: number;
  poison?: number;
  damage?: number;            // 直伤（如爆炸药水）
  draw?: number;
  cure?: boolean;              // 移除自身所有 debuff
  strengthDown?: number;
  dexterityDown?: number;
  // 能量球
  channelLightning?: number;
  channelFrost?: number;
  // 姿态
  enterStance?: StanceId;
  // 自定义
  custom?: string;
  // 目标
  targetable: 'self' | 'enemy' | 'all_enemies' | 'none';
}

export interface PotionDef {
  id: string;
  name: string;
  rarity: PotionRarity;
  description: string;
  effect: PotionEffect;
  character?: CharacterId;
  /**
   * 只能自动触发、**不能手动饮用**（原版的瓶中仙子：濒死时自动生效）。
   * 手动使用不消耗、也无效果，只在战斗日志里说明原因。
   */
  auto?: boolean;
}

// -------------------- 地图 --------------------
export type NodeType =
  | 'monster'
  | 'elite'
  | 'event'
  | 'rest'
  | 'shop'
  | 'treasure'
  | 'boss';

export interface MapNode {
  id: string;
  x: number;          // 列 0-6（共 7 列）
  y: number;          // 行 0-14（共 15 行）
  type: NodeType;
  edges: string[];    // 后继节点 id
  visited: boolean;
  current: boolean;
}

export type ActOneRegion = 'foundry' | 'saltworks';

export interface GameMap {
  nodes: MapNode[];
  act: number;             // 1-3
  currentNodeId: string | null;
  bossId: string | null;
  region?: ActOneRegion;
}

// -------------------- 事件 --------------------
export interface EventOutcome {
  description: string;
  hpChange?: number;
  hpChangePercent?: number;       // 按最大生命百分比
  goldChange?: number;
  addCard?: string;               // 加入特定卡
  addRandomCard?: boolean;        // 加入随机卡（如付出代价后给牌）
  transformCard?: boolean;        // 升级一张牌
  upgradeRandomCard?: boolean;
  upgradeChosenCard?: boolean;    // 由玩家自行选择升级一张牌
  removeCard?: boolean;           // 删除一张牌（由玩家选择）
  removeCards?: number;           // 删除 N 张牌（由玩家选择）
  addRelic?: string;
  addRandomRelic?: boolean;
  addPotion?: string;
  addRandomPotion?: boolean;
  maxHpChange?: number;
  obtainPotion?: boolean;
  enterCombat?: boolean;
  combatEnemy?: string;
  becomeCurse?: string;           // 获得一张诅咒
  becomeStatus?: string;
  damageEquipment?: boolean;
  // 自定义（如 Tomb of Lord/Grave Robber/Living Wall 等特殊事件）
  custom?: string;
}

export interface EventChoice {
  text: string;
  outcome: EventOutcome;
  requires?: { gold?: number; hp?: number; relic?: string; card?: boolean };
}

export interface GameEvent {
  id: string;
  name: string;
  description: string;
  flavor?: string;
  choices: EventChoice[];
  // 部分事件有图像/选择展示
  character?: CharacterId;
  act?: number;
}

// -------------------- 战斗状态 --------------------
export interface CombatState {
  playerHp: number;
  playerMaxHp: number;
  playerBlock: number;
  playerBuffs: BuffStack[];
  energy: number;
  maxEnergy: number;
  drawPile: CardInstance[];
  hand: CardInstance[];
  discardPile: CardInstance[];
  exhaustPile: CardInstance[];
  limboPile: CardInstance[];     // 暂存（如正在选择目标）
  enemies: EnemyInstance[];
  turn: number;
  isPlayerTurn: boolean;
  combatLog: LogEntry[];
  // 缺陷能量球
  orbs: Orb[];
  maxOrbs: number;
  focus: number;
  // 本场战斗中各类能量球的引导次数（暴风雪等卡牌按此结算）
  orbsChanneled: Record<OrbType, number>;
  // 观者姿态
  stance: StanceId;
  mantra: number;                // 诵经层数
  // 角色信息（用于回合开始时获取角色参数）
  characterId: CharacterId;
  /** 本场战斗的飞升等级（A0–A20）。伤害升档等规则由 engine/ascension.ts 统一解析 */
  ascension: number;
  // 每回合抽牌加成（遗物如巨蛇之戒：常驻 +N）
  drawPerTurnBonus: number;
  baseDrawPerTurn?: number;
  // 仅第一回合生效的额外抽牌（蛇戒/准备袋：原版是「战斗开始额外抽 2 张」）
  firstTurnDrawBonus: number;
  // 遗物要求补抽的牌数（哥布林之角、百年谜题），由 store/调用方兑现
  pendingRelicDraw: number;
  // 每回合最多可打出的牌数（天鹅绒项圈=6；Infinity 表示不限）
  maxCardsPerTurn: number;
  // 需要调用方补抽牌时，记录「抽牌动机」用于日志
  // 视觉/动画状态
  animating: boolean;
  pendingAction: PendingAction | null;
  // 卡牌选择状态（如选择消耗/弃牌/升级）
  cardSelect: CardSelectState | null;
  // 元数据
  cardsPlayedThisTurn: number;
  cardsPlayedThisCombat: number;
  attacksPlayedThisTurn: number;
  skillsPlayedThisTurn: number;
  powersPlayedThisCombat: number;
  damageDealtThisCombat: number;
  damageTakenThisCombat: number;
  goldGainedThisCombat: number;
  /**
   * 本场被「小偷」类敌人偷走且尚未夺回的金币。
   * 敌人逃跑则永久失去；敌人在战斗中死亡则归还（见 sweepDeadEnemies）。
   */
  goldStolen: number;
  // 回合开始的"上一回合手牌保留"等
  retainedHand: CardInstance[];
  // 玩家遗物快照（用于战斗中触发 on_play_card/on_kill/on_take_damage/turn_start 等）
  relics: RelicInstance[];
  // 战斗中产生的「待发放药水」数量（炼金等卡牌），由 store 结算到玩家身上后清零
  potionGrants: number;
  // 药水快照（瓶中仙子需要「濒死时自动消耗」才能判定）
  potions: (PotionDef | null)[];
  // 引擎已自动消耗掉的药水 id，由 store 同步到玩家身上后清空
  autoPotionUsed: string | null;
  // 「攻击/技能/能力/无色药水」的三选一候选，由 UI 选完才加入手牌
  potionChoices: CardDef[] | null;
  /**
   * 战斗中产生的「永久加入牌组」的卡（蠕动团的「寄生」）。
   * 由 store 订阅统一落盘到 player.deck 后清空 —— 与 potionGrants / autoPotionUsed 同一套交接模式。
   */
  pendingDeckAdds: string[];
  /**
   * 时空扭曲（时间吞噬者）触发时置位：第 12 张牌打完后**立即结束玩家回合**。
   * 引擎层没法自己跑「敌人回合」，所以按 pendingDeckAdds 那套交接模式交给 store 处理，
   * store 跑完 endPlayerTurn 后清空。
   */
  endTurnRequested?: boolean;
  discardedThisTurn?: number;
  pendingEcho?: CardReplay;
}

export interface CardReplay {
  card: CardInstance;
  targetUid: string | null;
  cost: number;
  xValue: number;
}

export interface LogEntry {
  text: string;
  type?: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit';
  turn?: number;
}

export interface PendingAction {
  type: 'damage' | 'block' | 'heal' | 'buff' | 'draw';
  amount: number;
  target?: string;
  source?: string;
}

export interface CardSelectState {
  reason: 'exhaust' | 'discard' | 'upgrade' | 'transform' | 'remove' | 'put_on_top' | 'return_to_hand';
  /** 需要选择的数量；-1 表示「任意数量」（如圣水、赌徒之酿） */
  count: number;
  allowCancel: boolean;
  prompt: string;
  // 已选中的卡 uid
  selected: string[];
  source?: 'hand' | 'discard';
  // 来源（哪个卡牌/事件触发的）
  sourceCardUid?: string;
  // 选牌后追加减的后续效果（如弃牌后抽等量）
  pendingEffects?: {
    discardAndDraw?: boolean;
    draw?: number;
  };
}

// -------------------- 事件选牌与结果展示 --------------------
// 事件需要玩家指定卡牌时（移除 N 张 / 指定升级）使用
export interface EventSelectState {
  mode: 'remove' | 'upgrade';
  count: number;
  selected: string[];
  prompt: string;
  /** 选完之后结果面板要展示的正文（即 outcome.description） */
  resultText: string;
}

// 事件结算完的结果面板（原先 outcome.description 从未展示给玩家）
/** 遗物「拾取时」需要玩家做选择的流程 */
export interface RelicPickupState {
  relicId: string;
  relicName: string;
  mode: 'transform_upgrade' | 'remove' | 'duplicate' | 'upgrade' | 'addCardChoice';
  /** 需要选中的牌数（addCardChoice 为要加入的牌数） */
  count: number;
  /** addCardChoice 的候选卡（已按角色卡池抽好） */
  choices: CardDef[];
  title: string;
  prompt: string;
  /** 已选中的卡 uid */
  selected: string[];
}

export interface EventResult {
  title: string;
  text: string;
  changes: string[];
}

// -------------------- 玩家与游戏状态 --------------------
export interface PlayerState {
  character: CharacterId;
  runMode?: RunMode;
  hp: number;
  maxHp: number;
  gold: number;
  deck: CardInstance[];
  relics: RelicInstance[];
  potions: (PotionDef | null)[];
  potionSlots: number;
}

export interface MetaProgress {
  highestFloor: number;
  totalWins: number;
  totalDeaths: number;
  unlockedCharacters: CharacterId[];
  ascension: Record<CharacterId, number>;
  bestScore: number;
  unlocks: string[];
}

export type GamePhase =
  | 'character_select'
  | 'departure'
  | 'map'
  | 'combat'
  | 'reward'
  | 'rest'
  | 'shop'
  | 'event'
  | 'treasure'
  | 'card_library'
  | 'victory'
  | 'defeat'
  | 'boss_victory';

export interface GameState {
  /** 跑局种子的展示形态：玩家输入的字符串，或自动生成时的数字字符串 */
  seedLabel: string;
  phase: GamePhase;
  seed: number;
  act: number;            // 1-3
  floor: number;          // 当前总楼层（1-50）
  map: GameMap;
  player: PlayerState;
  combat: CombatState | null;
  meta: MetaProgress;
  score: number;
  currentEvent: GameEvent | null;
  // 事件：选牌流程与结算结果展示
  eventSelect: EventSelectState | null;
  eventResult: EventResult | null;
  // 奖励
  /** 卡牌奖励：用实例而非定义，因为需要携带「已是升级版」的标记（A12 影响升级卡出现率） */
  rewardCards: CardInstance[];
  rewardRelic: RelicDef | null;
  rewardRelicChoices: RelicDef[];
  rewardGold: number;
  rewardPotion: PotionDef | null;
  /** 篝火「捕梦网」的三选一卡牌（留空表示不处于该模式） */
  restCardChoices: CardDef[];
  /** 拾取遗物时需要玩家选牌的流程（星盘/空笼/多莉的镜子/星象仪/小房子） */
  pendingRelicPickup: RelicPickupState | null;
  pickedRewards: RewardPickState;
  ascension: number;
  /**
   * 本幕已进入的普通战斗次数。原版规则：每幕前 N 场从 Easy Pool 抽，
   * 其余从 Hard Pool 抽（N = 1 幕 3 场 / 2、3 幕各 2 场）。
   * 只统计普通战（monster 节点），精英与 Boss 不计入。
   */
  combatsThisAct: number;
  /**
   * 本幕最近若干场（最多 3 场）普通战的**遭遇组 id**，最新在最后。
   * 驱动原版两条规则：
   *   ① 第一幕互斥（如「2 只虱子」之后不接「3 只虱子」）
   *   ② 同一场遭遇不能在紧接着的 2 场里重复
   */
  encounterHistory: string[];
  visitedRegionalEvents: string[];
  firstActContract: boolean;
  // 商店
  shopState: ShopState | null;
  // 战斗结果
  lastCombatResult: 'victory' | 'defeat' | null;
  lastCombatStats: {
    turns: number;
    damageDealt: number;
    damageTaken: number;
  } | null;
  /** Remaining enemies after the player commits the turn. An empty list still needs turn-end effects. */
  enemyTurn: { remaining: string[] } | null;
  // 敌人回合动画状态
  actingEnemyUid: string | null;   // 当前正在行动的敌人UID
  playerHitFlash: boolean;         // 玩家受击闪屏
  /**
   * 屏幕震动（受创反馈）。token 每次触发自增 —— 用它当 effect 依赖来**重播**动画，
   * 而不是给容器加 key（加 key 会把整棵场景树重挂载，清掉场景内部状态）。
   * 纯动画态，不进存档。
   */
  screenShake: { token: number; heavy: boolean } | null;
}

export interface RewardPickState {
  cardTaken: boolean;
  relicTaken: boolean;
  potionTaken: boolean;
  goldTaken: boolean;
  removedCard: boolean;
}

export interface ShopState {
  cards: CardDef[];
  cardPrices: number[];
  relics: RelicDef[];
  relicPrices: number[];
  potions: PotionDef[];
  potionPrices: number[];
  removeCardPrice: number;
  removeCardUsed: boolean;
}
