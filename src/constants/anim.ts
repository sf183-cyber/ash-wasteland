/**
 * 动画 / 延时统一常量（毫秒）。
 *
 * 这些数字原先散落在 store 与各组件的 setTimeout 里，调整手感要满仓库找；
 * 统一收口到这里，改一处即可（也让「哪些是节奏、哪些是业务时长」一眼可辨）。
 */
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
  /** 玩家护盾特效时长 */
  playerShieldMs: 700,
  /** Buff 提示隐藏延时（避免鼠标移出的瞬间闪烁） */
  buffTooltipHideMs: 100,

  /** 战斗结束后、切换结算界面前的停顿（让玩家看清最后一击） */
  postCombatEndMs: 500,
  /** 敌人行动前的高亮停顿 */
  enemyActionLeadMs: 450,
  /** 敌人行动后的受击停顿 */
  enemyActionRecoverMs: 600,

  /** 跑局存档的节流间隔（同阶段内的连续变化合并写入） */
  runSaveThrottleMs: 400,
} as const;
