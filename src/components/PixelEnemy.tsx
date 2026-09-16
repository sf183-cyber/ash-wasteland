// 怪物立绘组件 - 使用精灵图素材表
// 素材表：Monster.png 2048x2048，4行不规则布局，共15个怪物
// 每个怪物的边界框通过像素分析得出（不等宽不等高）
// 方案：外层容器为原图单元尺寸 + overflow:hidden 裁切，
//       background 用原始尺寸定位，再用 transform: scale 缩放外层容器
const BASE = import.meta.env.BASE_URL; // '/rg/'
const MONSTER_SHEET = `${BASE}img/Monster.png`;

interface PixelEnemyProps {
  type: string;
  size?: number;
  isHit?: boolean;
}

// 每个怪物的边界框 [x, y, w, h]（原图像素坐标）
// 布局：
//   行0 - Boss (3个):    slime_boss, hexaghost, the_guardian
//   行1 - 精英 (3个):    gremlin_nob, lagavulin, sentry
//   行2 - 普通 (4个):    cultist, jaw_worm, acid_slime_m, spike_slime_m
//   行3 - 普通 (5个):    green_louse, red_louse, fungi_beast, blue_slaver, red_slaver
const SPRITE_BOX: Record<string, [number, number, number, number]> = {
  // Boss (行0, Y: 24-499)
  slime_boss:    [47,   24,  553, 476],
  hexaghost:     [774,  24,  482, 476],
  the_guardian:  [1415, 24,  613, 476],
  // 精英 (行1, Y: 568-1023)
  gremlin_nob:   [102,  568, 462, 456],
  lagavulin:     [790,  568, 460, 456],
  sentry:        [1557, 568, 406, 456],
  // 普通 (行2, Y: 1116-1519)
  cultist:       [27,   1116, 474, 404],
  jaw_worm:      [601,  1116, 362, 404],
  acid_slime_m:  [1068, 1116, 445, 404],
  spike_slime_m: [1577, 1116, 421, 404],
  // 普通 (行3, Y: 1612-1983)
  green_louse:   [65,   1612, 314, 372],
  red_louse:     [454,  1612, 313, 372],
  fungi_beast:   [858,  1612, 329, 372],
  blue_slaver:   [1262, 1612, 312, 372],
  red_slaver:    [1656, 1612, 362, 372],
};

export function PixelEnemy({ type, size = 120, isHit }: PixelEnemyProps) {
  const box = SPRITE_BOX[type] ?? SPRITE_BOX.cultist; // 默认邪教徒
  const [srcX, srcY, srcW, srcH] = box;

  // 缩放比例：使显示宽度等于 size
  const scale = size / srcW;
  const displayH = srcH * scale;

  return (
    // 外层占位容器：使用缩放后的尺寸，保证父级布局正确
    <div
      className="relative"
      style={{
        width: size,
        height: displayH,
      }}
    >
      {/* 内层裁切容器：原始尺寸 + overflow:hidden + transform:scale */}
      <div
        className="absolute overflow-hidden"
        style={{
          width: srcW,
          height: srcH,
          top: 0,
          left: 0,
          transformOrigin: 'top left',
          transform: `scale(${scale})`,
        }}
      >
        {/* 怪物精灵 - 原始尺寸，用 background-position 偏移到目标单元 */}
        <div
          style={{
            width: 2048,
            height: 2048,
            backgroundImage: `url(${MONSTER_SHEET})`,
            backgroundSize: '2048px 2048px',
            backgroundPosition: `${-srcX}px ${-srcY}px`,
            backgroundRepeat: 'no-repeat',
            imageRendering: 'auto',
          }}
        />
      </div>

      {/* 受击闪白效果 */}
      {isHit && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            animation: 'damage-flash 0.3s ease-out',
          }}
        />
      )}
    </div>
  );
}
