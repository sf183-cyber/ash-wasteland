// ============================================================
// 怪物立绘坐标表（纯数据，不含 Vite 环境依赖 —— 验证器可直接 import）
//
// 两张素材表，都是 2048x2048，因此坐标可互换：
//   · Monster.png  —— 15 只，第一幕为主（首领/精英/普通 + 第二幕的哨卫）
//   · Monster2.png —— 12 只，**高等级怪物**：第二、三幕的全部精英与首领
//
// 边界框由像素分析得出（对 alpha>8 的前景做连通域，见 .workbuddy 下的分析脚本），
// 不等宽不等高。
// ============================================================

export const SHEET_SIZE = 2048;

export type SheetKey = 'm1' | 'm2';

/** 每张表的文件名（组件拼 BASE_URL，验证器可用来核对文件存在） */
export const SHEET_FILE: Record<SheetKey, string> = {
  m1: 'Monster.png',
  m2: 'Monster2.png',
};

export interface SpriteRef {
  sheet: SheetKey;
  /** 原图像素坐标 [x, y, w, h] */
  box: [number, number, number, number];
}

/** 未配置立绘时的兜底（邪教徒） */
export const FALLBACK_SPRITE: SpriteRef = { sheet: 'm1', box: [27, 1116, 474, 404] };

// ------------------------------------------------------------
// Monster.png 布局（行 0–3）
//   行0 Boss (3):  slime_boss, hexaghost, the_guardian
//   行1 精英 (3):  gremlin_nob, lagavulin, sentry
//   行2 普通 (4):  cultist, jaw_worm, acid_slime_m, spike_slime_m
//   行3 普通 (5):  green_louse, red_louse, fungi_beast, blue_slaver, red_slaver
// ------------------------------------------------------------
const M1: Record<string, [number, number, number, number]> = {
  slime_boss:    [47,   24,  553, 476],
  hexaghost:     [774,  24,  482, 476],
  the_guardian:  [1415, 24,  613, 476],
  gremlin_nob:   [102,  568, 462, 456],
  lagavulin:     [790,  568, 460, 456],
  sentry:        [1557, 568, 406, 456],
  cultist:       [27,   1116, 474, 404],
  jaw_worm:      [601,  1116, 362, 404],
  acid_slime_m:  [1068, 1116, 445, 404],
  spike_slime_m: [1577, 1116, 421, 404],
  green_louse:   [65,   1612, 314, 372],
  red_louse:     [454,  1612, 313, 372],
  fungi_beast:   [858,  1612, 329, 372],
  blue_slaver:   [1262, 1612, 312, 372],
  red_slaver:    [1656, 1612, 362, 372],
};

// ------------------------------------------------------------
// Monster2.png 布局（4 列 × 3 行）
//   行0: 熔岩魔像  冰霜巫妖  冰晶雪怪  黄铜机械蜘蛛
//   行1: 树精      红魔      水龙      紫晶石魔
//   行2: 巨型黄蜂  骷髅骑士  毒菇      红龙
//
// 立绘与原版敌人的对应是**视觉近似**：原版怪物形象很具体（刺书是一本书、
// 巨首是一颗石头脑袋），这批素材是通用高魔怪，因此按「气质 / 体量最接近」挑选，
// 而非形状一一对应；匹配最紧的几处标了 ★。
// ------------------------------------------------------------
const M2: Record<string, [number, number, number, number]> = {
  lavaGolem:      [14,   20,   518, 616],   // 熔岩魔像
  frostLich:      [542,  20,   465, 616],   // 冰霜巫妖
  iceBeast:       [1002, 121,  510, 523],   // 冰晶雪怪
  brassSpider:    [1544, 163,  489, 475],   // 黄铜机械蜘蛛
  treant:         [12,   666,  505, 656],   // 树精
  hornedDemon:    [532,  701,  486, 623],   // 红魔
  seaDragon:      [1048, 695,  454, 656],   // 水龙
  crystalGolem:   [1534, 721,  500, 598],   // 紫晶石魔
  giantWasp:      [21,   1367, 481, 582],   // 巨型黄蜂
  skeletonKnight: [480,  1380, 480, 606],   // 骷髅骑士
  toxicShroom:    [976,  1450, 469, 538],   // 毒菇
  redDragon:      [1488, 1400, 546, 585],   // 红龙
};

/** Monster2 的具名框 → SpriteRef */
export const M2_KEYS = Object.keys(M2) as (keyof typeof M2)[];
const m2 = (key: keyof typeof M2): SpriteRef => ({
  sheet: 'm2',
  box: [...M2[key]] as [number, number, number, number],
});

// ============================================================
// 敌人 id → 立绘
// ============================================================
export const SPRITE_BOX: Record<string, SpriteRef> = {
  // ---- Monster.png ----
  ...Object.fromEntries(Object.entries(M1).map(([id, box]) => [
    id, { sheet: 'm1' as SheetKey, box } as SpriteRef,
  ])),

  // ---- Monster2.png：第二 / 第三幕的精英与首领 ----
  // 第二幕精英
  gremlin_leader:  m2('giantWasp'),      // 虫群头目 ↔ 蜂群首领（同为召唤系）
  book_of_stabbing: m2('toxicShroom'),   // ★ 无生命却会反击的造物 ↔ 原地生长的毒菇
  taskmaster:      m2('hornedDemon'),    // 残暴监工
  // 第二幕首领
  bronze_automaton: m2('brassSpider'),   // ★ 黄铜机械体，最贴的一组
  the_champ:        m2('skeletonKnight'),// ★ 重甲持械的战士
  the_collector:    m2('frostLich'),     // ★ 长袍施法者 + 召唤仆从
  // 第三幕精英
  giant_head:      m2('lavaGolem'),      // 体量最大的素材给血量最高的精英
  nemesis:         m2('iceBeast'),       // 苍白幽冷、非人的形态
  reptomancer:     m2('seaDragon'),      // ★ 爬虫法师 ↔ 龙蛇
  // 第三幕首领
  awakened_one:    m2('redDragon'),      // ★ 死后重生蜕变的巨龙
  time_eater:      m2('treant'),         // 古老恒久的存在
  donu:            m2('crystalGolem'),   // ★ 几何结晶形体 + 光束

  // ---- 同伴 / 召唤物：复用召唤者的立绘，保持场上视觉一致 ----
  deca:            m2('crystalGolem'),   // 多努的同伴（原版两者同形）
  bronze_orb:      m2('brassSpider'),    // 青铜自动机的召唤物
  torch_head:      m2('hornedDemon'),    // 收藏家的召唤物（火）
  dagger:          m2('giantWasp'),      // 爬虫法师的召唤物（小而凶）
};

/** 已配置专属立绘的敌人 id */
export const SPRITE_IDS: string[] = Object.keys(SPRITE_BOX);

/** 取某个敌人的立绘（未配置则回退） */
export function getSprite(id: string): SpriteRef {
  return SPRITE_BOX[id] ?? FALLBACK_SPRITE;
}
