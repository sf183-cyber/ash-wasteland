/**
 * 动画 / 延时统一常量（毫秒）。
 *
 * 这些数字原先散落在 store 与各组件的 setTimeout 里，调整手感要满仓库找；
 * 统一收口到这里，改一处即可（也让「哪些是节奏、哪些是业务时长」一眼可辨）。
 */

/** 敌人被击败后的淡出消散时长（残影保留时间，须与 index.css 的 enemy-death-fade 一致） */
const ENEMY_DEATH_FADE_MS = 620;

export const ANIM = {
  /** 伤害/状态飘字的存活时间 */
  popupLifetime: 1000,
  /** 多段攻击时相邻两段飘字的间隔 */
  multiHitPopupGap: 120,
  heroActionMs: 460,
  meleeActionMs: 495,
  meleeContactMs: 255,
  projectileContactMs: 290,
  casterContactMs: 410,
  spellContactMs: 180,
  actionCueMs: 650,
  /** 长按判定阈值（移动端长按丢弃药水） */
  longPressMs: 500,
  /** 敌方斩击特效时长 */
  enemySlashMs: 450,
  /** 敌人被击败后的淡出消散时长 */
  enemyDeathFadeMs: ENEMY_DEATH_FADE_MS,

  /**
   * 战斗结束后、切换结算界面前的停顿。
   * 必须晚于敌人淡出消散，否则最后一击的消散动画会被切界面打断
   *（击杀全部敌人时所有残影同一帧出现，切界面就在淡出中途）。
   */
  postCombatEndMs: ENEMY_DEATH_FADE_MS + 280,
  /** 敌人行动前的高亮停顿 */
  enemyActionLeadMs: 310,
  /** 敌人行动后的受击停顿 */
  enemyActionRecoverMs: 440,

  /**
   * 时空扭曲触发后、真正切到敌人回合前的停顿（时间吞噬者第 12 张牌）。
   * 留一点时间让最后一张牌的特效与飘字播完，否则玩家会觉得「回合被吞了」。
   */
  timeWarpEndTurnMs: 520,

  /** 屏幕震动：受到伤害（轻） */
  screenShakeLightMs: 220,
  /** 屏幕震动：一次受创 ≥ SHAKE_HEAVY_DAMAGE（重） */
  screenShakeHeavyMs: 380,
  /** 场景切换的淡入时长 */
  sceneEnterMs: 180,
} as const;

export type HeroMotion = 'attack' | 'cast' | 'guard' | 'hit' | 'parry';
export type BattleStyle = 'melee' | 'projectile' | 'wave' | 'magic' | 'guard';
export type BattleTone = 'steel' | 'ember' | 'venom' | 'spark' | 'frost' | 'arcane' | 'ward' | 'light' | 'electric';
export type BattleForm = 'slash' | 'daggers' | 'staff' | 'claw' | 'strike' | 'blade' | 'fireball' | 'beam' | 'orb' | 'shard' | 'cloud' | 'shock' | 'lightning';
export type MotionVector = { x: number; y: number };
export type BattleCue = { kind: HeroMotion; token: number; title?: string; style?: BattleStyle; tone?: BattleTone; form?: BattleForm; approach?: MotionVector };

export function lungeFrames(approach: MotionVector, contact: number): Keyframe[] {
  const direction = Math.sign(approach.x) || 1;
  const forward = `translate(${approach.x}px, ${approach.y}px)`;
  const linger = `translate(${approach.x * .91}px, ${approach.y * .91}px)`;
  return [
    { offset: 0, transform: 'none', easing: 'ease-out' },
    { offset: .16, transform: `translateX(${-7 * direction}%) rotate(${-5 * direction}deg)`, easing: 'cubic-bezier(.48,0,.42,1)' },
    { offset: contact - .09, transform: `translate(${approach.x * .91}px, ${approach.y}px) rotate(${-4 * direction}deg)`, easing: 'cubic-bezier(.6,0,1,1)' },
    { offset: contact, transform: `${forward} rotate(${5 * direction}deg) scale(1.04,.98)`, easing: 'ease-out' },
    { offset: contact + .07, transform: `${forward} rotate(${4 * direction}deg)`, easing: 'ease-out' },
    { offset: contact + .20, transform: `${linger} rotate(${1 * direction}deg)`, easing: 'cubic-bezier(.22,.66,.24,1)' },
    { offset: 1, transform: 'none' },
  ];
}

export const HERO_RELEASE: Keyframe[] = [
  { offset: 0, transform: 'none', easing: 'ease-out' },
  { offset: .19, transform: 'translate(-3%, -3%) rotate(-4deg)', easing: 'ease-in' },
  { offset: .26, transform: 'translateX(4%) rotate(3deg)', easing: 'ease-out' },
  { offset: .54, transform: 'translateX(1%) rotate(1deg)', easing: 'ease-out' },
  { offset: 1, transform: 'none' },
];

export const HERO_POSES: Record<HeroMotion, Keyframe[]> = {
  attack: [
    { transform: 'none', offset: 0 },
    { transform: 'translateX(-7%) rotate(-3deg)', offset: .18 },
    { transform: 'translate(20%, -3%) rotate(4deg) scaleX(1.04)', offset: .39 },
    { transform: 'translate(12%, 1%) rotate(1deg)', offset: .54 },
    { transform: 'none', offset: 1 },
  ],
  cast: [
    { transform: 'none', filter: 'none' },
    { transform: 'translateY(-6%) scale(1.04)', filter: 'drop-shadow(0 0 9px #a0c9d1)' },
    { transform: 'none', filter: 'none' },
  ],
  guard: [
    { transform: 'none' }, { transform: 'translate(4%, 3%) scale(.97, 1.02)' }, { transform: 'none' },
  ],
  hit: [
    { transform: 'none' }, { transform: 'translateX(-13%) rotate(-5deg)', filter: 'brightness(1.36)' },
    { transform: 'translateX(2%)' }, { transform: 'none' },
  ],
  parry: [
    { transform: 'none' }, { transform: 'translateX(-5%) scaleX(.95)' }, { transform: 'none' },
  ],
};

export const ENEMY_ATTACK_POSE: Keyframe[] = [
  { transform: 'none', offset: 0 },
  { transform: 'translateX(6%) rotate(3deg)', offset: .28 },
  { transform: 'translate(-20%, -3%) rotate(-4deg)', offset: .67 },
  { transform: 'none', offset: 1 },
];

export const ENEMY_IMPACT_POSE: Keyframe[] = [
  { transform: 'none', offset: 0 },
  { transform: 'translateX(11%) rotate(5deg)', filter: 'brightness(1.5)', offset: .15 },
  { transform: 'translateX(-2%)', offset: .57 },
  { transform: 'none', offset: 1 },
];

/** 触发「重震」的单次受创阈值（含格挡后的实际掉血） */
export const SHAKE_HEAVY_DAMAGE = 15;

/**
 * 屏幕震动关键帧（Web Animations API 用）。
 * 放在这里而不是 index.css：震动是「代码触发的瞬时动画」，
 * 用 element.animate() 播完即弃，不需要常驻 class，也就不会和淡入等动画抢 transform。
 */
export const SHAKE_KEYFRAMES: Record<'light' | 'heavy', Keyframe[]> = {
  light: [
    { transform: 'translate(0, 0)' },
    { transform: 'translate(-3px, 2px)' },
    { transform: 'translate(3px, -2px)' },
    { transform: 'translate(-2px, -1px)' },
    { transform: 'translate(0, 0)' },
  ],
  heavy: [
    { transform: 'translate(0, 0)' },
    { transform: 'translate(-9px, 5px)' },
    { transform: 'translate(8px, -5px)' },
    { transform: 'translate(-6px, -4px)' },
    { transform: 'translate(5px, 3px)' },
    { transform: 'translate(-3px, 0)' },
    { transform: 'translate(0, 0)' },
  ],
};
