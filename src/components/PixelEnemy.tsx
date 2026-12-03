// Display a single cropped creature while keeping both axes within its battle footprint.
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

  const footprint = size * sprite.scale;
  const zoom = Math.min(footprint / srcW, footprint * 1.1 / srcH);
  const targetW = Math.round(srcW * zoom);
  const displayH = Math.round(srcH * zoom);

  return (
    // 外层占位容器：使用缩放后的尺寸，保证父级布局正确
    <div
      className="ash-creature-sprite relative"
      data-sprite={type}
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
          data-sprite-layer={type}
          style={{
            width: SHEET_SIZE,
            height: SHEET_SIZE,
            backgroundImage: `url(${BASE}img/${SHEET_FILE[sprite.sheet]})`,
            backgroundSize: `${SHEET_SIZE}px ${SHEET_SIZE}px`,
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
