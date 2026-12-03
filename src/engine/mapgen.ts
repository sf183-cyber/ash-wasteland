// ============================================================
// 杀戮尖塔地图生成
//
// 结构规则经 slaythespire.wiki.gg/wiki/Map_Generation 核实（2026-09-17）：
//   - 每幕 15 层房间 + 第 16 层 Boss（第 17 层 Boss 宝箱在本实现里走 boss_victory 流程）
//   - 每层最多 6 个房间（列宽 7，但一层不会放满 7 个）
//   - 第 1 层：全部为普通战斗（简单池），玩家可任选其一进场
//   - 第 9 层：全部为宝箱房（保证前半幕至少一个遗物）
//   - 第 15 层：全部为篝火（Boss 前必有篝火，与路线无关）
//   - 其余层按权重随机：普通 53% / 精英 8% / 篝火 12% / 商店 5% / 未知 22%
//     （宝箱不在随机表里 —— 只出现在固定的第 9 层，以及「未知」房与「小箱子」的结果）
//   - 从 A1 起精英概率约 +60%（倍率来自 engine/ascension.ts）
//   - 除最低与最高层外，每个房间有 1–3 条从下层进入、1–3 条通向上层
//
// 坐标系：y = 距 Boss 的行数（0 = Boss，1 = 第 15 层，15 = 第 1 层）
//         floor = 16 - y
// ============================================================

import type { ActOneRegion, GameMap, MapNode, NodeType } from '../types';
import { RNG } from '../rng';
import { ACT_ONE_REGIONS } from '../data/actOne';

const COLS = 7;
const BOSS_ROW = 0;
/** 第 15 层（Boss 前一层）：全部篝火 */
const TOP_ROW = 1;
/** 第 1 层：全部普通战斗 */
const START_ROW = 15;
/** 每层最多房间数（原版 7 列但每层最多 6 个房间） */
const MAX_ROOMS_PER_ROW = 6;
/** 原版固定生成 6 条起始路径 */
const PATH_COUNT = 6;
/** 每个房间最多 1–3 条从下层进入 */
const MAX_INCOMING = 3;
/** 第 9 层：宝箱层 */
const TREASURE_ROW = 16 - 9; // = 7

/** 行 → 层数（第 1 层在底部） */
export function rowToFloor(row: number): number {
  return 16 - row;
}

// 原版权重表（wiki 的 Probabilities 一节）。treasure 不在其中：它只出现在固定层。
const TYPE_ORDER: NodeType[] = ['monster', 'elite', 'shop', 'rest', 'event'];
const TYPE_WEIGHTS: number[] = [0.53, 0.08, 0.05, 0.12, 0.22];

function pickNodeType(rng: RNG, eliteMult = 1, weights = TYPE_WEIGHTS): NodeType {
  const total = weights.reduce((s, w, i) => s + (i === 1 ? w * eliteMult : w), 0);
  let r = rng.next() * total;
  for (let i = 0; i < TYPE_ORDER.length; i++) {
    r -= i === 1 ? weights[i] * eliteMult : weights[i];
    if (r <= 0) return TYPE_ORDER[i];
  }
  return TYPE_ORDER[TYPE_ORDER.length - 1];
}

/** 固定层类型：第 1 层战斗 / 第 9 层宝箱 / 第 15 层篝火 / Boss 行 */
function fixedTypeForRow(row: number): NodeType | null {
  if (row === BOSS_ROW) return 'boss';
  if (row === START_ROW) return 'monster';
  if (row === TREASURE_ROW) return 'treasure';
  if (row === TOP_ROW) return 'rest';
  return null;
}

export interface MapGenOptions {
  /** 精英节点概率倍率（A1+ = 1.6，勇气投石索再 ×2） */
  eliteChanceMultiplier?: number;
  region?: ActOneRegion;
}

export function generateMap(seed: number, act: number, opts: MapGenOptions = {}): GameMap {
  const eliteMult = opts.eliteChanceMultiplier ?? 1;
  const region = act === 1 ? opts.region : undefined;
  const rules = region ? ACT_ONE_REGIONS[region] : undefined;
  const rng = new RNG(seed + act * 10000 + (region === 'saltworks' ? 48017 : 0));

  const nodeMap = new Map<string, MapNode>();
  const nodeId = (row: number, col: number) => `r${row}c${col}`;
  /** 已建立的边（去重，避免同一条边被多条路径重复计数） */
  const edgeSet = new Set<string>();
  /** 每个节点的入边数（用于强制 ≤ MAX_INCOMING） */
  const incoming = new Map<string, number>();
  /** 每行已放置的房间列 */
  const rowCols = new Map<number, number[]>();

  const colsOf = (row: number) => rowCols.get(row) ?? [];
  const edgeCount = (id: string) => incoming.get(id) ?? 0;

  const ensureNode = (row: number, col: number): MapNode => {
    const id = nodeId(row, col);
    let n = nodeMap.get(id);
    if (!n) {
      let type = fixedTypeForRow(row) ?? pickNodeType(rng, eliteMult, rules?.roomWeights);
      if (rules && rowToFloor(row) < 6 && (type === 'elite' || type === 'rest')) type = type === 'elite' ? 'monster' : 'event';
      n = { id, x: col, y: row, type, edges: [], visited: false, current: false };
      nodeMap.set(id, n);
      rowCols.set(row, [...colsOf(row), col]);
    }
    return n;
  };

  const addEdge = (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
    const key = `${fromRow},${fromCol}->${toRow},${toCol}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    const from = nodeMap.get(nodeId(fromRow, fromCol));
    const to = nodeMap.get(nodeId(toRow, toCol));
    if (!from || !to) return;
    from.edges.push(to.id);
    incoming.set(to.id, edgeCount(to.id) + 1);
  };

  // ---- 步骤 1：生成 6 条起始路径（从第 1 层向上走到第 15 层）----
  // 逐行走 -1/0/+1；若目标位置会违反约束（本层已满 6 房 / 入边已达 3 条），
  // 换一个满足约束的列（路径合并），实在没有就退回原列。
  for (let p = 0; p < PATH_COUNT; p++) {
    let col = rng.int(0, COLS - 1);
    // 起始层：允许合并（同列即同一个出生点）
    ensureNode(START_ROW, col);

    for (let row = START_ROW - 1; row >= TOP_ROW; row--) {
      const options = [col - 1, col, col + 1].filter(c => c >= 0 && c < COLS);
      // 打乱候选顺序，避免总是优先往左
      for (let i = options.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [options[i], options[j]] = [options[j], options[i]];
      }

      const fits = (c: number) => {
        const id = nodeId(row, c);
        const exists = nodeMap.has(id);
        if (exists) return edgeCount(id) < MAX_INCOMING;
        return colsOf(row).length < MAX_ROOMS_PER_ROW;
      };

      const chosen = options.find(fits) ?? options[0];
      ensureNode(row, chosen);
      addEdge(row + 1, col, row, chosen);
      col = chosen;
    }
  }

  // ---- 步骤 2：Boss 行 ----
  const bossNode: MapNode = {
    id: 'boss',
    x: Math.floor(COLS / 2),
    y: BOSS_ROW,
    type: 'boss',
    edges: [],
    visited: false,
    current: false,
  };
  for (const n of nodeMap.values()) {
    if (n.y === TOP_ROW) n.edges.push(bossNode.id);
  }
  nodeMap.set('boss', bossNode);

  // ---- 步骤 3：裁剪不可达节点（起点到不了 = 玩家永远看不到）----
  // 正常情况下不会发生（路径合并保证连通），作为保险。
  const startIds = new Set(
    Array.from(nodeMap.values()).filter(n => n.y === START_ROW).map(n => n.id)
  );
  const reachable = new Set<string>(startIds);
  const queue = [...startIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = nodeMap.get(id);
    if (!node) continue;
    for (const to of node.edges) {
      if (!reachable.has(to)) {
        reachable.add(to);
        queue.push(to);
      }
    }
  }
  const pruned: string[] = [];
  for (const [id] of nodeMap) {
    if (id === 'boss' || reachable.has(id)) continue;
    pruned.push(id);
    // 其下层节点指向它的边也要一并去掉，避免死端
    for (const other of nodeMap.values()) {
      if (other.edges.includes(id)) other.edges = other.edges.filter(e => e !== id);
    }
  }
  for (const id of pruned) nodeMap.delete(id);

  const allNodes = Array.from(nodeMap.values()).sort((a, b) => {
    if (a.y !== b.y) return a.y - b.y;
    return a.x - b.x;
  });
  if (rules && !allNodes.some(node => node.type === 'elite')) {
    const candidate = allNodes.find(node => node.y === 8);
    if (candidate) candidate.type = 'elite';
  }

  return {
    nodes: allNodes,
    act,
    currentNodeId: null, // 玩家未在任何节点上
    bossId: rules?.boss ?? null,
    ...(region ? { region } : {}),
  };
}

// 获取当前可达的节点（玩家可访问的下一层）
// 规则：每一层只能走一个节点
//   - 未开始（currentNodeId === null）：返回起始行所有节点
//   - 已开始：返回当前节点的后继（且未访问）
export interface MapTravelOptions {
  /** 飞翼之靴：除 Boss 外可前往任意未访问节点 */
  anyNode?: boolean;
}

export function getAvailableNodes(map: GameMap, opts: MapTravelOptions = {}): MapNode[] {
  // 飞翼之靴：无视连线。Boss 仍不可跳过，否则可以直接通关。
  if (opts.anyNode) {
    return map.nodes.filter(n => canVisitNode(map, n.id, opts));
  }
  if (map.currentNodeId === null) {
    // 未开始：返回起始行所有节点
    return map.nodes.filter(n => n.y === START_ROW);
  }

  // 已开始：返回当前节点的后继（未访问的）
  const current = map.nodes.find(n => n.id === map.currentNodeId);
  if (!current) return [];

  return current.edges
    .map(id => map.nodes.find(n => n.id === id))
    .filter((n): n is MapNode => !!n && !n.visited);
}

export function getNode(map: GameMap, id: string): MapNode | undefined {
  return map.nodes.find(n => n.id === id);
}

export function canVisitNode(map: GameMap, nodeId: string, opts: MapTravelOptions = {}): boolean {
  const node = getNode(map, nodeId);
  if (!node || node.visited) return false;

  // 飞翼之靴：无视连线（Boss 除外）
  if (opts.anyNode && node.type !== 'boss') return true;

  // 未开始：只允许访问起始行
  if (map.currentNodeId === null) {
    return node.y === START_ROW;
  }

  // 已开始：只允许访问当前节点的后继
  const current = map.nodes.find(n => n.id === map.currentNodeId);
  if (!current) return false;
  return current.edges.includes(nodeId);
}

// 玩家访问节点
// 清除其他节点的 current，只保留新节点为 current + visited
export function visitMapNode(map: GameMap, nodeId: string): GameMap {
  const node = getNode(map, nodeId);
  if (!node) return map;

  return {
    ...map,
    nodes: map.nodes.map(n => ({
      ...n,
      // 新节点：visited=true, current=true
      // 其他节点：current=false（保留已访问状态）
      visited: n.id === nodeId ? true : n.visited,
      current: n.id === nodeId,
    })),
    currentNodeId: nodeId,
  };
}

/** 地图结构常量（UI 计算画布、验证器断言都用它，避免两处各写一份） */
export const MAP_DIMENSIONS = {
  cols: COLS,
  /** y 取值范围 0..15（0 = Boss 行） */
  rows: 16,
  bossRow: BOSS_ROW,
  /** 第 15 层（Boss 前一层，全是篝火） */
  topRow: TOP_ROW,
  /** 第 1 层（全是普通战斗） */
  startRow: START_ROW,
  /** 第 9 层（全是宝箱） */
  treasureRow: TREASURE_ROW,
  maxRoomsPerRow: MAX_ROOMS_PER_ROW,
  maxIncoming: MAX_INCOMING,
  pathCount: PATH_COUNT,
} as const;
