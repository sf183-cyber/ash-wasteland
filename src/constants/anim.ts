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
  /** 敌人被选中攻击时的前冲动作时长 */
  attackerLunge: 300,
  /** 长按判定阈值（移动端长按丢弃药水） */
  longPressMs: 500,
  /** 敌方斩击特效时长 */
  enemySlashMs: 450,
  /** 敌人被击败后的淡出消散时长 */
  enemyDeathFadeMs: ENEMY_DEATH_FADE_MS,
  /** 玩家护盾特效时长 */
  playerShieldMs: 700,
  /** Buff 提示隐藏延时（避免鼠标移出的瞬间闪烁） */
  buffTooltipHideMs: 100,

  /**
   * 战斗结束后、切换结算界面前的停顿。
   * 必须晚于敌人淡出消散，否则最后一击的消散动画会被切界面打断
   *（击杀全部敌人时所有残影同一帧出现，切界面就在淡出中途）。
   */
  postCombatEndMs: ENEMY_DEATH_FADE_MS + 280,
  /** 敌人行动前的高亮停顿 */
  enemyActionLeadMs: 450,
  /** 敌人行动后的受击停顿 */
  enemyActionRecoverMs: 600,

  /** 跑局存档的节流间隔（同阶段内的连续变化合并写入） */
  runSaveThrottleMs: 400,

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
