# 灰烬荒原 — 血誓者之途

纯前端单机爬塔卡牌构筑游戏。第一幕可以选择余烬炉区或盐雾水渠，四个角色分别拥有两种早期构筑方向。

## 技术栈

React 19 · TypeScript 6 · Vite 8 · Zustand 5 · Tailwind 4

## 本地运行

```bash
npm run dev        # 开发服务器
npm run build      # 生产构建（tsc -b && vite build）
npm run lint       # oxlint
```

## 验证工具

三层验证，**零额外依赖**——打包用项目自带的 `rolldown`（vite 8 的依赖），
浏览器用本机已装的 Chromium。

```bash
npm run sim        # 无头逻辑验证器：把 src/engine 与 src/store 直接拉到 Node 里驱动
npm run sim:act1   # 四角色 × 24 个固定种子的第一幕完整跑局
npm run ui:smoke   # 浏览器随机试玩（真人操作路径，收集运行时错误 + 截图）
npm run ui:scenes  # 确定性场景验证（逐个面板/流程定点断言）
npm run ui:act1    # 四种横屏视口的开局、续玩和战斗动作验证
```

测试产物（编译缓存、截图）**不落在项目内**，统一写到工作区级的
`<工作区根>/.workbuddy/<项目名>/` 下（`build/` 与 `shots/`）。

`sim` 覆盖：全卡逐张实打、自动对战、敌人招式逐招实调、药水逐瓶实调、事件逐条选项实调、
卡牌数值逐张核对、遗物覆盖率 + 行为断言、地图连通性与完整流程推进。

## 目录结构

```
src/
  engine/          纯逻辑，无 React 依赖
    combat/        战斗：cards（出牌结算）· enemies（AI 与招式）· buffs · damage
                   potion（药水结算）· orbs · stances · state（回合流程）
    relics.ts      遗物派发层（见下）
    mapgen.ts      地图生成
  data/            内容数据：cards/ · enemies(+enemies_acts) · relics · potions · events
  components/      React 视图层
  store.ts         Zustand 全局状态与流程编排
tools/             验证脚本（sim.ts / run-sim.mjs / ui-smoke.mjs / ui-scenes.mjs）
```

## 架构约定

**遗物只有一个入口**：`src/engine/relics.ts`。新增遗物的标准做法是
① 在 `src/data/relics.ts` 里声明 `trigger` 与 `custom`；
② 到 `RELIC_CUSTOM` 注册一个 handler。
不要在 `state.ts` / `cards.ts` / `store.ts` 里写 `relic.id === 'xxx'` 这类硬编码。

三类特殊情况：

- **钩子点遗物**（`HOOK_POINT_RELIC_IDS`）——效果是「每次结算时读取的修正」而非「某时机触发一次」，
  写在调用点而不是 handler 里，塞进 `RELIC_CUSTOM` 只会多一次空调用。
- **流程层遗物**（`FLOW_HANDLED_RELIC_IDS`）——需要 store 配合（拾取 UI、地图、篝火额外动作）。
- **`MetaRelicRequest` 管线**——handler 只声明请求，由 `store.settleRelicPickups` 兑现。

`isRelicImplemented` 会校验 handler 的 `timing` 与数据 `trigger` 是否一致——
只写 handler 不匹配时机等于永不触发（历史上踩过 4 次）。

## 已知未做

见项目记忆（`<工作区根>/.workbuddy/memory/`）中的「仍未做」清单：
飞升模式、动画延迟硬编码、部分敌人招式属「本回合无效果」的有意设计等。
