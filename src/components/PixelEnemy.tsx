// 怪物立绘组件 —— 立绘坐标表见 src/data/sprites.ts（纯数据，验证器也会读它）
//
// 两张素材表都是 2048x2048，因此裁切逻辑完全一致：
// 外层容器 = 原图单元尺寸 + overflow:hidden，background 用原始尺寸定位，
// 再用 transform: scale 把裁切块缩放到目标宽度。
import { SHEET_SIZE, SHEET_FILE, getSprite } from '../data/sprites';

const BASE = import.meta.env.BASE_URL;

interface PixelEnemyProps {
  type: string;
  size?: number;
  isHit?: boolean;
}

export function PixelEnemy({ type, size = 120, isHit }: PixelEnemyProps) {
  const sprite = getSprite(type);
  const [srcX, srcY, srcW, srcH] = sprite.box;

  // 体型倍率：同族不同体型共用一张立绘时（小/中/大史莱姆）靠它区分大小
  const targetW = Math.round(size * (sprite.scale ?? 1));

  // 缩放比例：使显示宽度等于目标宽度
  const zoom = targetW / srcW;
  const displayH = srcH * zoom;

  return (
    // 外层占位容器：使用缩放后的尺寸，保证父级布局正确
    <div
      className="relative"
      style={{
        width: targetW,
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
          transform: `scale(${zoom})`,
        }}
      >
        {/* 怪物精灵 - 原始尺寸，用 background-position 偏移到目标单元 */}
        <div
          style={{
            width: SHEET_SIZE,
            height: SHEET_SIZE,
            backgroundImage: `url(${BASE}img/${SHEET_FILE[sprite.sheet]})`,
            backgroundSize: `${SHEET_SIZE}px ${SHEET_SIZE}px`,
            backgroundPosition: `${-srcX}px ${-srcY}px`,
            backgroundRepeat: 'no-repeat',
            imageRendering: 'auto',
            // 色调区分（同一张立绘给多只怪用时，见 SpriteRef.filter）
            ...(sprite.filter ? { filter: sprite.filter } : {}),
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
