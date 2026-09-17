// 地图场景 - 杀戮尖塔原版风格
// 绝对定位节点 + SVG 路径线（已走金色 / 可达白色发光 / 未走暗灰）
import { useState, useEffect, useRef } from 'react';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { getAvailableNodes, MAP_DIMENSIONS, rowToFloor } from '../engine/mapgen';
import { computeRelicFlags } from '../engine/relics';
import type { NodeType, MapNode } from '../types';
import { DeckViewer } from './DeckViewer';
import { RelicViewer } from './RelicViewer';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';

const NODE_ICONS: Record<NodeType, string> = {
  monster: '⚔️',
  elite: '💀',
  event: '❓',
  rest: '🏕️',
  shop: '💰',
  treasure: '🎁',
  boss: '👑',
};

const NODE_COLORS: Record<NodeType, string> = {
  monster: '#e74c3c',
  elite: '#8e44ad',
  event: '#f39c12',
  rest: '#27ae60',
  shop: '#f1c40f',
  treasure: '#e67e22',
  boss: '#c0392b',
};

// 地图布局常量（尺寸与引擎保持一致，避免两处各写一份）
const COLS = MAP_DIMENSIONS.cols;
const ROWS = MAP_DIMENSIONS.rows;

export function MapScene() {
  const map = useGame(s => s.map);
  const visitNode = useGame(s => s.visitNode);
  const act = useGame(s => s.act);
  const seedLabel = useGame(s => s.seedLabel);
  const player = useGame(s => s.player);
  const isMobile = useIsMobile();

  const [showDeck, setShowDeck] = useState(false);
  const [showRelics, setShowRelics] = useState(false);

  // 键盘：D 看牌组 / R 看遗物 / Esc 关闭浮层
  useKeyboardShortcuts(!!map, {
    onKey: (key) => {
      if (key === 'd') setShowDeck(v => !v);
      else if (key === 'r') setShowRelics(v => !v);
    },
    onEscape: () => {
      if (showDeck) { setShowDeck(false); return; }
      if (showRelics) { setShowRelics(false); }
    },
    captureEscape: showDeck || showRelics,
  });

  // 移动端缩小布局（节点点击区域增大到 28px 方便触摸）
  const CELL_W = isMobile ? 48 : 90;
  const CELL_H = isMobile ? 36 : 70;
  const NODE_R = isMobile ? 28 : 22;
  const BOSS_R = isMobile ? 32 : 30;
  const MAP_W = COLS * CELL_W;
  const MAP_H = ROWS * CELL_H;

  // 飞翼之靴：可前往任意未访问节点
  const availableNodes = getAvailableNodes(map, {
    anyNode: computeRelicFlags(player.relics).freeMapTravel,
  });
  const availableIds = new Set(availableNodes.map(n => n.id));

  // 自动滚动到当前节点（让玩家立即可见）
  const currentNode = map.nodes.find(n => n.current);
  const currentNodeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (currentNodeRef.current) {
      currentNodeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }
  }, [currentNode?.id]);

  // 节点位置（像素坐标）
  const nodePos = (node: MapNode) => {
    const cx = (node.x + 0.5) * CELL_W;
    const cy = (node.y + 0.5) * CELL_H;
    return { cx, cy };
  };

  return (
    <div
      className="w-screen h-screen overflow-auto flex flex-col items-center"
      style={{
        background: 'radial-gradient(ellipse at top, #2a1a3e 0%, #1a1a2e 50%, #0a0a1e 100%)',
      }}
    >
      {/* 顶部状态栏 */}
      <div className={`sticky top-0 z-10 w-full bg-black/60 backdrop-blur flex justify-between items-center ${isMobile ? 'px-2 py-1 pr-12' : 'px-4 py-2'}`}>
        <div className="text-white">
          <span className="text-lg font-bold">Act {act}</span>
          <span className="ml-3 text-sm text-gray-400">第 {act} 幕</span>
          <span className="ml-3 text-xs text-gray-500" title="跑局种子：分享它可以让别人跑到同一张地图">
            种子 {seedLabel}
          </span>
        </div>
        <div className="flex gap-4 text-white text-sm">
          <span>❤️ {player.hp}/{player.maxHp}</span>
          <span>💰 {player.gold}</span>
          <span>🃏 {player.deck.length}</span>
          <span>🏺 {player.relics.length}</span>
        </div>
      </div>

      {/* 标题 */}
      <div className="text-center my-4">
        <h2 className="text-2xl text-white font-bold" style={{ textShadow: '0 2px 4px black' }}>
          选择路径
        </h2>
        <p className="text-xs text-gray-400 mt-1">点击发光节点前进 · 每层只能走一个节点</p>
      </div>

      {/* 地图容器 - 绝对定位 */}
      <div className="relative pb-8" style={{ width: MAP_W + 80, height: MAP_H + 60 }}>
        {/* SVG 路径线层 */}
        <svg
          className="absolute"
          style={{ left: 40, top: 20, width: MAP_W, height: MAP_H }}
        >
          {map.nodes.map(from => {
            const fromPos = nodePos(from);
            return from.edges.map(toId => {
              const to = map.nodes.find(n => n.id === toId);
              if (!to) return null;
              const toPos = nodePos(to);

              // 路径状态判断
              const isVisited = from.visited && to.visited;
              const isAvailable = from.current && availableIds.has(to.id);

              let strokeColor: string;
              let strokeWidth: number;
              let opacity: number;
              let dashArray: string | undefined;

              if (isVisited) {
                // 已走过的路径 - 金色实线
                strokeColor = '#c9a45c';
                strokeWidth = 3;
                opacity = 0.9;
              } else if (isAvailable) {
                // 可达路径 - 白色发光虚线
                strokeColor = '#ffffff';
                strokeWidth = 3;
                opacity = 1;
                dashArray = '6 4';
              } else {
                // 未走的路径 - 暗灰细线
                strokeColor = '#5a5550';
                strokeWidth = 1.5;
                opacity = 0.4;
              }

              return (
                <line
                  key={`${from.id}-${toId}`}
                  x1={fromPos.cx}
                  y1={fromPos.cy}
                  x2={toPos.cx}
                  y2={toPos.cy}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeOpacity={opacity}
                  strokeDasharray={dashArray}
                  strokeLinecap="round"
                  style={isAvailable ? {
                    filter: 'drop-shadow(0 0 4px rgba(255, 255, 255, 0.8))',
                  } : isVisited ? {
                    filter: 'drop-shadow(0 0 3px rgba(201, 164, 92, 0.6))',
                  } : undefined}
                />
              );
            });
          })}
        </svg>

        {/* 节点层 */}
        <div className="absolute" style={{ left: 40, top: 20, width: MAP_W, height: MAP_H }}>
          {map.nodes.map(node => {
            const pos = nodePos(node);
            const canVisit = availableIds.has(node.id);
            const isCurrent = node.current;
            const isVisited = node.visited;
            const isBoss = node.type === 'boss';
            const r = isBoss ? BOSS_R : NODE_R;
            // 移动端扩大点击区域到至少 44px（Apple HIG 推荐最小触摸目标）
            const touchR = isMobile ? Math.max(r, 22) : r;

            return (
              <button
                key={node.id}
                ref={isCurrent ? currentNodeRef : undefined}
                className="absolute transition-all"
                style={{
                  left: pos.cx - touchR,
                  top: pos.cy - touchR,
                  width: touchR * 2,
                  height: touchR * 2,
                  opacity: isVisited && !isCurrent ? 0.55 : 1,
                  transform: isCurrent ? 'scale(1.25)' : canVisit ? 'scale(1.1)' : 'scale(1)',
                  cursor: canVisit ? 'pointer' : 'default',
                  zIndex: isCurrent ? 5 : canVisit ? 4 : 1,
                  padding: 0,
                  background: 'transparent',
                  border: 'none',
                }}
                disabled={!canVisit}
                onClick={() => visitNode(node.id)}
              >
                {/* 视觉圆形居中 */}
                <div
                  className="rounded-full flex items-center justify-center border-2 absolute"
                  style={{
                    width: r * 2,
                    height: r * 2,
                    left: touchR - r,
                    top: touchR - r,
                    borderColor: NODE_COLORS[node.type],
                    backgroundColor: NODE_COLORS[node.type] + (canVisit ? '70' : isVisited ? '50' : '25'),
                    boxShadow: canVisit
                      ? `0 0 18px ${NODE_COLORS[node.type]}, 0 0 8px #fff`
                      : isCurrent
                        ? `0 0 14px ${NODE_COLORS[node.type]}`
                        : 'none',
                  }}
                >
                  <span style={{ fontSize: isBoss ? 24 : 18 }}>{NODE_ICONS[node.type]}</span>
                </div>

                {/* 已访问标记 */}
                {isVisited && !isCurrent && (
                  <div
                    className="absolute w-4 h-4 bg-green-500 rounded-full border-2 border-white"
                    style={{ top: touchR - r - 2, right: touchR - r - 2 }}
                  />
                )}
                {isCurrent && (
                  <div
                    className="absolute text-[9px] text-yellow-400 font-bold"
                    style={{ bottom: -16, left: '50%', transform: 'translateX(-50%)', textShadow: '0 1px 2px black' }}
                  >
                    YOU
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 每层层号（第 1 层在底部，第 15 层紧邻 Boss，与原版一致） */}
      <div className="absolute inset-0 pointer-events-none">
        {Array.from(new Set(map.nodes.map(n => n.y))).map(row => (
          <div
            key={`floor-${row}`}
            className="absolute text-[10px] text-gray-500 select-none"
            style={{
              left: 0,
              top: 20 + row * CELL_H + CELL_H / 2 - 7,
              width: 34,
              textAlign: 'right',
            }}
          >
            {row === 0 ? 'Boss' : rowToFloor(row)}
          </div>
        ))}
      </div>

      {/* 图例 */}
      <div className="fixed bottom-4 left-4 bg-black/60 backdrop-blur rounded p-2 text-xs text-white">
        <div className="font-bold mb-1">图例</div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          {Object.entries(NODE_ICONS).map(([type, icon]) => (
            <div key={type} className="flex items-center gap-1">
              <span>{icon}</span>
              <span>{typeName(type)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 牌组/遗物查看按钮 */}
      <div className={`fixed flex gap-2 ${isMobile ? 'bottom-2 left-2' : 'bottom-4 right-4'}`}>
        <button
          className={`bg-blue-900/60 backdrop-blur border border-blue-500 rounded text-white ${isMobile ? 'sts-mobile-btn px-3 py-2 text-[11px]' : 'px-3 py-2 text-xs'}`}
          style={isMobile ? { minHeight: 44 } : undefined}
          onClick={() => setShowDeck(true)}
        >
          📜 牌组
        </button>
        <button
          className={`bg-purple-900/60 backdrop-blur border border-purple-500 rounded text-white ${isMobile ? 'sts-mobile-btn px-3 py-2 text-[11px]' : 'px-3 py-2 text-xs'}`}
          style={isMobile ? { minHeight: 44 } : undefined}
          onClick={() => setShowRelics(true)}
        >
          🏺 遗物
        </button>
      </div>

      {/* 牌组查看模态面板 */}
      {showDeck && (
        <DeckViewer deck={player.deck} onClose={() => setShowDeck(false)} />
      )}

      {/* 遗物查看模态面板 */}
      {showRelics && (
        <RelicViewer relics={player.relics} onClose={() => setShowRelics(false)} />
      )}
    </div>
  );
}

function typeName(type: string): string {
  const map: Record<string, string> = {
    monster: '普通战',
    elite: '精英',
    event: '事件',
    rest: '篝火',
    shop: '商店',
    treasure: '宝箱',
    boss: 'Boss',
  };
  return map[type] || type;
}
