import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useGame } from '../store';
import { getAvailableNodes, MAP_DIMENSIONS, rowToFloor } from '../engine/mapgen';
import { computeRelicFlags } from '../engine/relics';
import { ACT_ONE_REGIONS, CONTRACT_REWARD } from '../data/actOne';
import { getEnemy } from '../data/enemies';
import type { MapNode, NodeType } from '../types';
import { DeckViewer } from './DeckViewer';
import { RelicViewer } from './RelicViewer';
import { PixelEnemy } from './PixelEnemy';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { CoinIcon, DiamondIcon, HeartIcon, ScrollIcon } from './Icons';
import roomIcons from '../assets/route-room-icons.webp';
import '../route-map.css';

const rooms = {
  monster: { label: '普通战', tile: 0, color: '#e3aca0', description: '胜利后获得金币，并可选取一张卡牌。' },
  elite: { label: '精英', tile: 1, color: '#edd7b3', description: '击败精英可获得遗物，并完成尚未结算的精英委托。' },
  event: { label: '事件', tile: 2, color: '#d4b8e4', description: '进入后揭晓遭遇。选项可能消耗金币或生命。' },
  rest: { label: '篝火', tile: 3, color: '#f5b06c', description: '回复生命，或升级一张卡牌。' },
  shop: { label: '商店', tile: 4, color: '#8ed3c1', description: '购买卡牌、遗物和药水，或付费移除卡牌。' },
  treasure: { label: '宝箱', tile: 5, color: '#eccd84', description: '打开宝箱，领取本层战利品。' },
  boss: { label: '首领', tile: 6, color: '#f9aa89', description: '击败本幕首领，领取幕末奖励。' },
} satisfies Record<NodeType, { label: string; tile: number; color: string; description: string }>;

const roomTypes = Object.keys(rooms) as NodeType[];
const roomArt = { '--route-room-art': `url("${roomIcons}")` } as CSSProperties;

function RoomGlyph({ room }: { room: NodeType }) {
  const tile = rooms[room].tile;
  return <i className="route-room-icon" data-room-icon={room} aria-hidden="true"
    style={{ backgroundPosition: `${tile % 4 / 3 * 100}% ${Math.floor(tile / 4) * 100}%` }} />;
}

const { cols, rows } = MAP_DIMENSIONS;
const STEP = 100;
const xAt = (row: number) => (rowToFloor(row) - .5) * STEP;
const yAt = (lane: number) => (lane + .5) * STEP;
const floors = Array.from({ length: rows }, (_, row) => row);
const edgeOrder = { distant: 0, route: 1, traveled: 2, next: 3, preview: 4 };
const actNames = ['灰烬边境', '破碎城垣', '空寂深处'];

export function MapScene() {
  const map = useGame(s => s.map);
  const visitNode = useGame(s => s.visitNode);
  const act = useGame(s => s.act);
  const seedLabel = useGame(s => s.seedLabel);
  const player = useGame(s => s.player);
  const contract = useGame(s => s.firstActContract);
  const [showDeck, setShowDeck] = useState(false);
  const [showRelics, setShowRelics] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [showFullMap, setShowFullMap] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useKeyboardShortcuts(!!map, {
    onKey: (key) => {
      if (key === 'd') setShowDeck(v => !v);
      else if (key === 'r') setShowRelics(v => !v);
    },
    onEscape: () => {
      if (showDeck) setShowDeck(false);
      else if (showRelics) setShowRelics(false);
    },
    captureEscape: showDeck || showRelics,
  });

  const available = getAvailableNodes(map, { anyNode: computeRelicFlags(player.relics).freeMapTravel });
  const byId = new Map(map.nodes.map(node => [node.id, node]));
  const availableIds = new Set(available.map(node => node.id));
  const current = map.nodes.find(node => node.current);
  const anchorRow = current?.y ?? rows - 1;
  const focusNode = selectedId && availableIds.has(selectedId) ? byId.get(selectedId) : undefined;
  const namedBoss = map.bossId ? getEnemy(map.bossId) : undefined;
  const successors = (node: MapNode) => node.edges.flatMap(id => {
    const next = byId.get(id);
    return next ? [next] : [];
  });
  const branches = focusNode ? successors(focusNode) : [];
  const reachable = new Set(availableIds);
  const preview = new Set(focusNode ? [focusNode.id] : []);
  for (const roomsOnPath of [reachable, preview]) {
    for (const id of roomsOnPath) {
      const node = byId.get(id);
      if (node) for (const next of node.edges) roomsOnPath.add(next);
    }
  }
  const edges = map.nodes.flatMap(from => successors(from).map(to => {
    const state: keyof typeof edgeOrder = preview.has(from.id) && preview.has(to.id) ? 'preview'
      : from.current && availableIds.has(to.id) ? 'next'
      : from.visited && to.visited ? 'traveled'
      : reachable.has(from.id) && reachable.has(to.id) ? 'route' : 'distant';
    return { from, to, state };
  })).sort((a, b) => edgeOrder[a.state] - edgeOrder[b.state]);

  const jumpTo = (row: number) => {
    const scroll = scrollRef.current;
    if (scroll) scroll.scrollLeft = xAt(row) / (rows * STEP) * scroll.scrollWidth - scroll.clientWidth * .32;
  };

  useLayoutEffect(() => {
    jumpTo(anchorRow);
  }, [act, anchorRow, seedLabel, showFullMap]);

  const destination = focusNode?.type === 'boss' ? namedBoss?.name ?? rooms.boss.label : focusNode ? rooms[focusNode.type].label : undefined;
  return (
    <div className="route-map" data-region={map.region} data-act={act} style={roomArt}>
      <header className="route-map-header">
        <div className="route-map-title">
          <span>第 {act} 幕</span>
          <h2>{map.region ? ACT_ONE_REGIONS[map.region].title : actNames[act - 1] ?? '远征路线'}</h2>
        </div>
        <div className="route-map-resources">
          {contract && <span className="route-map-contract" title="击败一名精英后结算">精英委托 +{CONTRACT_REWARD}</span>}
          <span title="生命"><HeartIcon color="#e29482" />{player.hp}/{player.maxHp}</span>
          <span title="金币"><CoinIcon color="#e7c27b" />{player.gold}</span>
          <button className="route-tool" onClick={() => setShowDeck(true)}><ScrollIcon size={16} />牌组 {player.deck.length}</button>
          <button className="route-tool" onClick={() => setShowRelics(true)}><DiamondIcon size={16} />遗物 {player.relics.length}</button>
        </div>
      </header>

      <main className="route-layout">
        <section className="route-board" aria-label="远征路线">
          <div className="route-toolbar">
            <div className="route-position">{current ? '当前位置 · 第 ' + rowToFloor(current.y) + ' 层' : '远征起点'}</div>
            <div className="route-tools">
              <button className="route-tool" onClick={() => jumpTo(anchorRow)}>回到当前位置</button>
              <button className="route-tool" onClick={() => jumpTo(0)}>查看首领</button>
              <button className="route-tool" aria-pressed={showFullMap} onClick={() => setShowFullMap(value => !value)}>全幕总览</button>
            </div>
          </div>
          <div className="route-map-scroll" ref={scrollRef} data-overview={showFullMap || undefined} role="region" tabIndex={0} aria-label="横向滚动查看路线">
            <div className="route-map-canvas">
              <div className="route-routes">
                <div className="route-grid" aria-hidden="true" />
                <svg aria-hidden="true" className="route-map-lines" viewBox={'0 0 ' + rows * STEP + ' ' + cols * STEP} preserveAspectRatio="none">
                  {edges.map(({ from, to, state }) => {
                    const start = xAt(from.y);
                    const end = xAt(to.y);
                    const bend = (end - start) * .52;
                    return <path key={from.id + '/' + to.id} data-path={state}
                      d={'M ' + start + ' ' + yAt(from.x) + ' C ' + (start + bend) + ' ' + yAt(from.x) + ' ' + (end - bend) + ' ' + yAt(to.x) + ' ' + end + ' ' + yAt(to.x)}
                      vectorEffect="non-scaling-stroke" />;
                  })}
                </svg>
                {map.nodes.map(node => {
                  const { color, label } = rooms[node.type];
                  const canVisit = availableIds.has(node.id);
                  const state = node.current ? 'current' : canVisit ? 'next' : node.visited ? 'visited' : preview.has(node.id) ? 'preview' : reachable.has(node.id) ? 'route' : 'distant';
                  const name = node.type === 'boss' ? namedBoss?.name ?? label : '第 ' + rowToFloor(node.y) + ' 层 · ' + label;
                  return (
                    <button key={node.id} className="route-node" data-route-state={state} data-room={node.type}
                      style={{ left: xAt(node.y) / (rows * STEP) * 100 + '%', top: yAt(node.x) / (cols * STEP) * 100 + '%', color }}
                      disabled={!canVisit} aria-current={node.current ? 'step' : undefined} aria-label={name} title={name}
                      aria-pressed={canVisit ? node.id === focusNode?.id : undefined} onClick={() => setSelectedId(node.id)}>
                      <span className="route-node-marker"><RoomGlyph room={node.type} /></span>
                    </button>
                  );
                })}
              </div>
              <div className="route-floors" aria-hidden="true">
                {floors.map(row => <span key={row} data-anchor={row === anchorRow || undefined} style={{ left: xAt(row) / (rows * STEP) * 100 + '%' }}>
                  {row === 0 ? '首领' : rowToFloor(row)}
                </span>)}
              </div>
            </div>
          </div>
          <div className="route-map-legend" aria-label="房间图例">
            {roomTypes.map(type => <span key={type}><RoomGlyph room={type} />{rooms[type].label}</span>)}
          </div>
        </section>

        <aside className="route-inspector" aria-label="房间和路线详情">
          <div className="route-inspector-copy" aria-live="polite">
            {focusNode ? (
              <>
                <div className="route-room-heading" style={{ color: rooms[focusNode.type].color }}>
                  <RoomGlyph room={focusNode.type} />
                  <div><small>第 {rowToFloor(focusNode.y)} 层</small><h3>{destination}</h3></div>
                </div>
                <p>{rooms[focusNode.type].description}</p>
                {branches.length > 0 && <div className="route-branches">
                  <h4>后续分支</h4>
                  <div>{roomTypes.flatMap(type => {
                    const count = branches.filter(node => node.type === type).length;
                    return count ? [<span key={type}><RoomGlyph room={type} />{rooms[type].label}{count > 1 && ' ×' + count}</span>] : [];
                  })}</div>
                </div>}
              </>
            ) : <><h3>选择下一站</h3><p>点选高亮房间预览分支。当前有 {available.length} 个房间可前往。</p></>}
          </div>

          <div className="route-destination">
            <div><small>本幕首领</small><strong>{namedBoss?.name ?? '首领房'}</strong></div>
            {map.bossId && <div className="route-boss-portrait" aria-hidden="true"><PixelEnemy type={map.bossId} size={105} /></div>}
          </div>
          <button className="route-confirm ash-route-confirm" disabled={!focusNode}
            onClick={() => { if (focusNode) { visitNode(focusNode.id); setSelectedId(undefined); } }}>
            {destination ? '前往' + destination : '前往选中房间'}<span aria-hidden="true">→</span>
          </button>
        </aside>
      </main>
      <footer className="route-map-footer"><span title="用于复现本局">种子 {seedLabel}</span></footer>
      {showDeck && <DeckViewer deck={player.deck} onClose={() => setShowDeck(false)} />}
      {showRelics && <RelicViewer relics={player.relics} onClose={() => setShowRelics(false)} />}
    </div>
  );
}
