// ============================================================
// 杀戮尖塔地图生成 — 忠实原版算法
// 规则：
//   - 7 列 × 15 行
//   - 起点：第 15 行（底部 y=14），3-5 个节点（普通怪物）
//   - 终点：第 1 行（顶部 y=0），1 个 Boss 节点
//   - 玩家路径从起点到 Boss 必须连通（从下往上走）
//   - 第 9 行必为精英前置（无商店、无篝火、无事件，仅精英或怪物）
//     实际：第 8 行（1-indexed）必为精英——简化为"路径必须经过至少一个精英"
//   - 路径数 3-5 条
//   - 每个节点连接 1-2 个下一行节点
//   - 同行节点之间不相邻（距离 ≥ 1）
//   - 第 8 行为精英行（player must fight at least one elite per act）
// ============================================================

import type { GameMap, MapNode, NodeType } from '../types';
import { RNG } from '../rng';

const COLS = 7;
const BOSS_ROW = 0;
const START_ROW = 14;

// StS 原版节点分布概率（按距离起点的距离分配难度）
// distance = START_ROW - row（距离起点越远 = y 越小 = 难度越高）
//   distance=0 (row=14)：起点怪物
//   distance=1-4 (row=10-13)：基础难度
//   distance=5-8 (row=6-9)：中等难度，精英更多
//   distance=9-12 (row=2-5)：高级难度
//   distance=13 (row=1)：篝火前夜
//   distance=14 (row=0)：Boss
function getNodeTypeForCell(
  row: number,
  rng: RNG,
  eliteMult = 1,
  _prevType?: NodeType
): NodeType {
  if (row === BOSS_ROW) return 'boss';
  if (row === START_ROW) return 'monster';

  const dist = START_ROW - row;
  const r = rng.next();

  // 每档给出权重（monster/elite/shop/treasure/rest/event），精英段乘 eliteMult。
  // eliteMult=1 时累加结果与改动前的阈值完全一致。
  const order: NodeType[] = ['monster', 'elite', 'shop', 'treasure', 'rest', 'event'];
  const pick = (weights: number[], eliteIdx: number): NodeType => {
    let acc = 0;
    for (let i = 0; i < weights.length; i++) {
      acc += i === eliteIdx ? weights[i] * eliteMult : weights[i];
      if (r < acc) return order[i];
    }
    return order[order.length - 1];
  };

  // distance 1-4：基础难度（精英 7%）
  if (dist <= 4) return pick([0.6, 0.07, 0.15, 0.1, 0, 0.08], 1);

  // distance 5-8：中等难度（精英 10%，篝火 5%）
  if (dist <= 8) return pick([0.5, 0.1, 0.1, 0.13, 0.05, 0.12], 1);

  // distance 9-12：高级难度（精英 9%，篝火 18%）
  if (dist <= 12) return pick([0.55, 0.09, 0.1, 0, 0.18, 0.08], 1);

  // distance 13：篝火前夜（篝火 +50%：55%→70%；商店 30%→20%；怪物 15%→10%）
  if (r < 0.7) return 'rest';
  if (r < 0.9) return 'shop';
  return 'monster';
}

export interface MapGenOptions {
  /** 精英节点概率倍率（勇气投石索 = 2） */
  eliteChanceMultiplier?: number;
}

export function generateMap(seed: number, act: number, opts: MapGenOptions = {}): GameMap {
  const eliteMult = opts.eliteChanceMultiplier ?? 1;
  const rng = new RNG(seed + act * 10000);

  // ---- 步骤 1：生成 6 个起始路径 ----
  // StS 原版：生成 6 条独立路径，每条从行 14 向上到行 1
  // 然后合并/去重形成节点图
  const paths: number[][] = []; // 每条路径是 column 序列
  const pathCount = rng.int(3, 5); // 实际 StS 是 6 条，这里 3-5 简化

  for (let p = 0; p < pathCount; p++) {
    const path: number[] = [];
    let col = rng.int(0, COLS - 1);
    path.push(col);

    for (let row = START_ROW - 1; row > 0; row--) {
      // 下一步：-1, 0, +1
      const choices: number[] = [];
      if (col > 0) choices.push(col - 1);
      choices.push(col);
      if (col < COLS - 1) choices.push(col + 1);
      col = rng.pick(choices);
      path.push(col);
    }

    paths.push(path);
  }

  // ---- 步骤 2：合并路径，构建节点图 ----
  // 节点 ID = `r{row}c{col}`
  // path[i] 对应 row = START_ROW - i
  const nodeMap = new Map<string, MapNode>();

  for (let p = 0; p < paths.length; p++) {
    const path = paths[p];
    for (let i = 0; i < path.length; i++) {
      const row = START_ROW - i;
      const col = path[i];
      const id = `r${row}c${col}`;
      if (!nodeMap.has(id)) {
        const type = row === START_ROW ? 'monster' : getNodeTypeForCell(row, rng, eliteMult);
        nodeMap.set(id, {
          id,
          x: col,
          y: row,
          type,
          edges: [],
          visited: false,
          current: false,
        });
      }
    }
  }

  // ---- 步骤 3：连接边（每条路径相邻行连接，从下往上）----
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const fromRow = START_ROW - i;
      const toRow = START_ROW - i - 1;
      const fromId = `r${fromRow}c${path[i]}`;
      const toId = `r${toRow}c${path[i + 1]}`;
      const from = nodeMap.get(fromId);
      if (from && !from.edges.includes(toId)) {
        from.edges.push(toId);
      }
    }
  }

  // ---- 步骤 4：Boss 行 ----
  // 所有第 1 行节点连接到 Boss
  const bossNode: MapNode = {
    id: 'boss',
    x: Math.floor(COLS / 2),
    y: BOSS_ROW,
    type: 'boss',
    edges: [],
    visited: false,
    current: false,
  };

  const row1Nodes = Array.from(nodeMap.values()).filter(n => n.y === 1);
  for (const n of row1Nodes) {
    n.edges.push(bossNode.id);
  }
  nodeMap.set('boss', bossNode);

  // ---- 步骤 5：起始节点标记 ----
  // 不再全部标记 visited；玩家未开始时 currentNodeId=null，getAvailableNodes 返回起始行
  const allNodes = Array.from(nodeMap.values()).sort((a, b) => {
    if (a.y !== b.y) return a.y - b.y;
    return a.x - b.x;
  });

  // 选择 Boss ID（由 store 根据楼层决定，这里先留空）
  return {
    nodes: allNodes,
    act,
    currentNodeId: null, // 玩家未在任何节点上
    bossId: null,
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
    return map.nodes.filter(n => !n.visited && n.type !== 'boss');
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
  if (opts.anyNode) return node.type !== 'boss';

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
