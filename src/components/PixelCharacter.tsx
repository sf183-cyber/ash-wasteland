// 角色立绘组件 - 使用精灵图素材表
// 素材表：Player.png 1024x1024，2列×2行网格，每个单元 512x512（正方形）
// 布局：
//   行0: ironclad, silent
//   行1: defect, watcher
import type { CharacterId } from '../types';

// 使用 import.meta.env.BASE_URL 拼接路径，确保 Vite base 配置生效
const BASE = import.meta.env.BASE_URL; // 值为 '/rg/'
const PLAYER_SHEET = `${BASE}img/Player.png`;

interface PixelCharacterProps {
  type: CharacterId;
  size?: number;
  isAttacking?: boolean;
}

// 角色在精灵图中的行列位置 [row, col]
const SPRITE_MAP: Record<CharacterId, [number, number]> = {
  ironclad: [0, 0],
  silent:   [0, 1],
  defect:   [1, 0],
  watcher:  [1, 1],
};

// 精灵图网格规格
const SHEET_COLS = 2;
const SHEET_ROWS = 2;

export function PixelCharacter({ type, size = 120, isAttacking }: PixelCharacterProps) {
  const [row, col] = SPRITE_MAP[type];

  // 用像素值精确定位，避免百分比在比例不匹配时错位
  // Player.png 单元为 512x512 正方形，容器也用正方形
  const unitW = size;
  const unitH = size;
  const sheetW = unitW * SHEET_COLS;
  const sheetH = unitH * SHEET_ROWS;
  const posX = -col * unitW;
  const posY = -row * unitH;

  return (
    <div
      className="relative"
      style={{
        width: unitW,
        height: unitH,
      }}
    >
      {/* 角色精灵 */}
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundImage: `url(${PLAYER_SHEET})`,
          backgroundSize: `${sheetW}px ${sheetH}px`,
          backgroundPosition: `${posX}px ${posY}px`,
          backgroundRepeat: 'no-repeat',
          imageRendering: 'auto',
        }}
      />

      {/* 攻击动画效果 */}
      {isAttacking && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ animation: 'attack-flash 0.3s ease-out' }}
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full bg-ember/30 blur-xl" />
        </div>
      )}
    </div>
  );
}
