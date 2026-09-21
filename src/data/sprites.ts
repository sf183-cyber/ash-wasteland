// ============================================================
// 怪物立绘坐标表（纯数据，不含 Vite 环境依赖 —— 验证器可直接 import）
//
// 三张素材表，都是 2048x2048，因此坐标可互换：
//   · Monster.png  —— 15 只（第一幕的普通怪 + 6 张精英/首领立绘）
//   · Monster2.png —— 12 只高等级怪物（第二/三幕的精英与首领）
//   · Monster3.png —— 12 只（第二/三幕的**普通怪**，见 M3 段注释）
//
// 高等级素材**分布在三幕**，不是只在第二/三幕：
//   第一幕 3 张（the_guardian / lagavulin / sentry 三个位置）
//   第二幕 4 张、第三幕 5 张
// 第一幕腾出来的 3 张 m1 立绘（机械装甲人形 / 灰胖巨怪 / 紫水晶星体）
// 反过来补到第二、三幕，两边都不落兜底。理由见下方 M2 段的注释。
//
// 边界框由像素分析得出（对 alpha>8 的前景做连通域，见技能 sprite-sheet-intake），
// 不等宽不等高。
// 三张表的具名框都导出（M1_BOX / M2_BOX / M3_BOX），验证器逐表核对「有没有漏用」。
// ============================================================

export const SHEET_SIZE = 2048;

export type SheetKey = 'm1' | 'm2' | 'm3';

/** 每张表的文件名（组件拼 BASE_URL，验证器可用来核对文件存在） */
export const SHEET_FILE: Record<SheetKey, string> = {
  m1: 'Monster.png',
  m2: 'Monster2.png',
  m3: 'Monster3.png',
};

export interface SpriteRef {
  sheet: SheetKey;
  /** 原图像素坐标 [x, y, w, h] */
  box: [number, number, number, number];
  /**
   * 附加的 CSS filter（色调区分用）。
   * 用于「多只怪共用同一张立绘」时把它们区分开 —— 例：小鬼帮 5 只共用大颚虫的图，
   * 原版这 5 只本来就是不同颜色（肥仔蓝 / 狡猾绿 / 疯狂红 / 盾牌灰 / 巫师紫），
   * 用 hue-rotate 近似还原，比 5 只一模一样强。
   */
  filter?: string;
  /**
   * 显示尺寸倍率（默认 1）。
   * 用于「同一族不同体型共用一张立绘」—— 小/中/大史莱姆原版体型差异明显，
   * 而 PixelEnemy 是按固定宽度缩放的，不额外给倍率的话三档会一样大。
   */
  scale?: number;
}

/** 未配置立绘时的兜底（邪教徒） */
export const FALLBACK_SPRITE: SpriteRef = { sheet: 'm1', box: [27, 1116, 474, 404] };

// ------------------------------------------------------------
// Monster.png 布局（行 0–3）
//   行0 Boss (3):  slime_boss, hexaghost, the_guardian
//   行1 精英 (3):  gremlin_nob, lagavulin, sentry
//   行2 普通 (4):  cultist, jaw_worm, acid_slime_m, spike_slime_m
//   行3 普通 (5):  green_louse, red_louse, fungi_beast, blue_slaver, red_slaver
//
// 外观备注（定对调方案时用得上）：
//   the_guardian = 灰蓝机械装甲人形   lagavulin = 灰胖巨怪持杖
//   sentry       = 紫色水晶星体       gremlin_nob = 红角巨怪持骨棒
// ------------------------------------------------------------
export const M1_BOX: Record<string, [number, number, number, number]> = {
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
//
// 为什么第一幕也分到 3 张：这批素材全是高等级怪，但第一幕的
// the_guardian / sentry / lagavulin 三张立绘恰好与
// brassSpider（机械）/ crystalGolem（紫水晶）/ iceBeast（重甲巨兽）气质吻合，
// 于是做**成对对调** —— 把 m1 的这三张换到第二、三幕去接更合适的位置：
//   the_guardian（机械装甲人形）→ bronze_automaton（同为机械装甲人形）★★★
//   sentry      （紫水晶星体）  → donu（几何水晶造物，同伴 deca 同图）  ★★★
//   lagavulin   （灰胖巨怪持杖）→ taskmaster（残暴监工，同为壮硕蛮怪）  ★★
// 两边都不落兜底，且第一幕不再是清一色 m1。
// ------------------------------------------------------------
export const M2_BOX: Record<string, [number, number, number, number]> = {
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

/** Monster.png 的具名框 → SpriteRef（用于把某只怪的立绘借给别的怪） */
const m1 = (key: keyof typeof M1_BOX): SpriteRef => ({
  sheet: 'm1',
  box: [...M1_BOX[key]] as [number, number, number, number],
});

/** Monster2 的具名框 → SpriteRef */
export const M2_KEYS = Object.keys(M2_BOX) as (keyof typeof M2_BOX)[];
const m2 = (key: keyof typeof M2_BOX): SpriteRef => ({
  sheet: 'm2',
  box: [...M2_BOX[key]] as [number, number, number, number],
});
// ------------------------------------------------------------
// Monster3.png 布局（4 列 × 3 行）
//   行0: 食人花     白肉虫      亡灵法师    蓝绿甲虫
//   行1: 岩石魔像   黑袍幽魂    野猪人      紫色眼球怪
// ⚠️ 连通域分析的输出是**按 y 再按 x 排序**的，不是行优先阅读顺序 ——
//    照「第 1 行第 1 个、第 2 个…」去对名字会整行错位（第一次就这么错过）。
//    对名字时请按上表的 x 顺序核对，不要按输出编号。
//    ✅ 定稿办法：跑 tools/sprite-contact-sheet.mjs 出一张**带 key 标签的裁切对照图**，
//       逐格核对「名字 vs 画面」。纯文本断言（框在图内 / 不重叠 / 全部用上）在这件事上
//       全是绿的 —— 名字配错坐标不会让任何一条失败。
//   行2: 橙色火凤   绿色触手团  蓝白冰晶兽  金甲阿努比斯
//
// 这一批**专补第二/三幕的普通怪** —— 此前它们全部落邪教徒兜底，而一局里绝大多数
// 战斗是普通战（精英/首领只占少数），所以这才是玩家最常看到的画面。
// 坐标来自连通域分析（12 个框），非等宽等高。
//
// ⚠️ 立绘与原版是**视觉近似**，不是形状一一对应：原版怪物形象很具体
//（排斥者是漂浮的单眼、自爆者是尖刺球），这批素材是通用奇幻怪，按「气质 / 体量」挑。
// 匹配紧的标 ★★★，把握不大的标 ?（可以一行改掉）。
// 剩下 5 只仍无素材，继续留在 ART_DEBT：
//   神选者 chosen / 蛇蜥 snecko / 排斥者 repulsor / 自爆者 exploder / 巨口 the_maw
// ------------------------------------------------------------
export const M3_BOX: Record<string, [number, number, number, number]> = {
  venusTrap:    [15,   54,   479, 623],   // 食人花（绿藤 + 大小嘴）
  paleGrub:     [544,  85,   456, 570],   // 白肉虫（圆齿大嘴，从土里钻出）
  necromancer:  [1030, 76,   461, 601],   // 亡灵法师（紫袍 + 灵魂火）
  blueBeetle:   [1539, 177,  485, 500],   // 蓝绿甲虫（甲壳 + 橙眼）
  stoneGolem:   [9,    737,  505, 569],   // 岩石魔像（石块人形 + 水晶）
  wraith:       [528,  714,  495, 610],   // 黑袍幽魂（青绿鬼火）
  boarBrute:    [1029, 737,  509, 596],   // 野猪人（紫皮 + 木棒 + 兽骨）
  eyeHorror:    [1566, 721,  471, 584],   // 紫色眼球怪（触须 + 发光球）
  firePhoenix:  [0,    1336, 528, 630],   // 橙色火凤
  tentacleMass: [529,  1390, 501, 578],   // 绿色触手团（紫眼 + 大嘴）
  frostBeast:   [1045, 1383, 504, 605],   // 蓝白冰晶兽
  anubis:       [1577, 1370, 459, 624],   // 金甲阿努比斯（镰刀）
};

/** Monster3 的具名框 → SpriteRef */
export const M3_KEYS = Object.keys(M3_BOX) as (keyof typeof M3_BOX)[];
const m3 = (key: keyof typeof M3_BOX): SpriteRef => ({
  sheet: 'm3',
  box: [...M3_BOX[key]] as [number, number, number, number],
});

// ============================================================
// 敌人 id → 立绘
// ============================================================
export const SPRITE_BOX: Record<string, SpriteRef> = {
  // ---- Monster.png：15 张按同名 id 直接挂上（第一幕普通怪 + 未参与对调的精英/首领）----
  ...Object.fromEntries(Object.entries(M1_BOX).map(([id, box]) => [
    id, { sheet: 'm1' as SheetKey, box } as SpriteRef,
  ])),

  // ---- 第一幕：借用 3 张高等级素材（与第二/三幕成对对调，见文件头注释）----
  the_guardian:    m2('brassSpider'),    // ★ 机械装甲人形 ↔ 黄铜机械蜘蛛
  sentry:          m2('crystalGolem'),  // ★★ 紫色水晶星体 ↔ 紫晶石魔
  lagavulin:       m2('iceBeast'),      // ★ 重甲巨兽 ↔ 冰晶雪怪

  // ---- 借调：暂无专属素材，但**不落兜底**（借现有立绘，第二参数写明借的是谁）----
  // 第一幕的史莱姆家族：原版小/中/大史莱姆**体型差异明显**，三档共用中史莱姆一张图，
  // 用 scale 还原体型差（小 0.72 / 中 1.0 / 大 1.45）。
  // ⚠️ 这是「借调」的已知妥协：形状仍是中史莱姆，只是大小不同。
  acid_slime_s:    { ...m1('acid_slime_m'), scale: 0.72 },
  acid_slime_l:    { ...m1('acid_slime_m'), scale: 1.45 },
  spike_slime_s:   { ...m1('spike_slime_m'), scale: 0.72 },
  spike_slime_l:   { ...m1('spike_slime_m'), scale: 1.45 },
  // 劫掠者 / 劫匪与奴隶主同为「盗贼」族（遭遇组 tag: 'thief'），都是人形匪徒。
  // 两者在第二幕 Easy Pool 的「两个盗贼」里**同场同框**，所以借两个不同色的奴隶主，
  // 免得那场战斗里两只长得一模一样。
  looter:          m1('blue_slaver'),
  mugger:          m1('red_slaver'),
  // 小鬼帮 5 只共用大颚虫（本身就是同族小鬼）的立绘，用色调还原原版的五色差异。
  // 大颚虫的立绘是**红色**，所以「疯狂小鬼」（原版就是红的）不加 filter。
  fat_gremlin:     { ...m1('gremlin_nob'), filter: 'hue-rotate(205deg) saturate(0.9)' },   // 蓝
  sneaky_gremlin:  { ...m1('gremlin_nob'), filter: 'hue-rotate(110deg) saturate(0.85)' },  // 绿
  mad_gremlin:     m1('gremlin_nob'),                                                      // 红（原色）
  shield_gremlin:  { ...m1('gremlin_nob'), filter: 'saturate(0.2) brightness(1.2)' },      // 灰
  gremlin_wizard:  { ...m1('gremlin_nob'), filter: 'hue-rotate(265deg) saturate(1.1)' },   // 紫

  // ---- 第二幕精英 ----
  gremlin_leader:  m2('giantWasp'),      // 虫群头目 ↔ 蜂群首领（同为召唤系）
  book_of_stabbing: m2('toxicShroom'),   // ★ 无生命却会反击的造物 ↔ 原地生长的毒菇
  taskmaster:      m1('lagavulin'),      // ★ 残暴监工 ↔ 灰胖巨怪持杖（换到 m1 空出的位）

  // ---- 第二幕首领 ----
  bronze_automaton: m1('the_guardian'),  // ★★ 机械装甲人形，两边同形
  the_champ:        m2('skeletonKnight'),// ★ 重甲持械的战士
  the_collector:    m2('frostLich'),     // ★ 长袍施法者 + 召唤仆从

  // ---- 第三幕精英 ----
  giant_head:      m2('lavaGolem'),      // 体量最大的素材给血量最高的精英
  nemesis:         m2('hornedDemon'),    // 红角恶魔（接 iceBeast 让位给第一幕）
  reptomancer:     m2('seaDragon'),      // ★ 爬虫法师 ↔ 龙蛇

  // ---- 第三幕首领 ----
  awakened_one:    m2('redDragon'),      // ★ 死后重生蜕变的巨龙
  time_eater:      m2('treant'),         // 古老恒久的存在
  donu:            m1('sentry'),         // ★★ 几何水晶造物，两边同形

  // ---- 第二/三幕普通怪（Monster3.png，专补此前落兜底的那批）----
  // 第二幕
  snake_plant:      m3('venusTrap'),     // ★★★ 有嘴的植物
  mystic:           m3('necromancer'),   // ★★★ 长袍施法者
  shelled_parasite: m3('blueBeetle'),    // ★★★ 带甲壳的寄生体
  spheric_guardian: m3('stoneGolem'),    // ★★ 构装体（石人 + 水晶）
  byrd:             m3('firePhoenix'),   // ★★★ 鸟
  centurion:        m3('anubis'),        // ★★ 金甲持械的士兵
  // 第三幕
  spire_growth:     m3('paleGrub'),      // ?  从土里钻出的圆形大嘴（备选：巨口）
  darkling:         m3('wraith'),        // ★★★ 幽魂
  orb_walker:       m3('eyeHorror'),     // ★★★ 大眼球怪
  spiker:           m3('boarBrute'),     // ?  蛮力近战（备选：巨口）
  transient:        m3('frostBeast'),    // ?  只剩它最接近（冰晶兽）
  writhing_mass:    m3('tentacleMass'),  // ★★★ 触手 + 眼

  // ---- 同伴 / 召唤物：复用召唤者的立绘，保持场上视觉一致 ----
  deca:            m1('sentry'),         // 多努的同伴（原版两者同形）
  bronze_orb:      m1('the_guardian'),   // 青铜自动机的召唤物（与其召唤者同图）
  torch_head:      m2('frostLich'),      // 收藏家的召唤物（与其召唤者同图）
  dagger:          m2('seaDragon'),      // 爬虫法师的召唤物（与其召唤者同图）
};

/** 已配置专属立绘的敌人 id */
export const SPRITE_IDS: string[] = Object.keys(SPRITE_BOX);

/**
 * 仍然使用兜底立绘（邪教徒）的敌人 —— **显式记账，不是默认行为**。
 *
 * 这份名单存在的理由：兜底是**静默**的（不报错、日志干净），
 * 曾经就这样漏过一次 —— 新增小史莱姆后，第一幕的「小型史莱姆」遭遇
 * 直接显示成蓝色邪教徒，而验证器只把兜底记成「信息项」，
 * 949 项全绿里完全看不出来。
 *
 * 规则（由 tools/sim.ts 的 checkSprites 强制）：
 *   · 每个敌人要么有专属立绘、要么写在这张名单里，否则 FAIL
 *   · 名单里已有立绘的条目必须删掉（防过期）
 *   · **第一幕遭遇组引用的敌人不许在这张名单里**（第一幕是玩家的第一印象）
 *
 * 想让名单变短只有两条路：补专属素材，或像上面那样「借调」现有立绘。
 */
export const ART_DEBT: string[] = [
  // 第二幕：神选者（长袍信徒）与蛇蜥（蛇）没有对应素材
  'chosen', 'snecko',
  // 第三幕：排斥者（漂浮单眼）、自爆者（尖刺球）、巨口（大嘴）没有对应素材
  'repulsor', 'exploder', 'the_maw',
];

/** 取某个敌人的立绘（未配置则回退） */
export function getSprite(id: string): SpriteRef {
  return SPRITE_BOX[id] ?? FALLBACK_SPRITE;
}
