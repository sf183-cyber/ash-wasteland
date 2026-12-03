// 确定性场景验证（dev 模式）：驱动 store 直接进入指定场景，检查 UI 是否正确渲染与交互。
// 覆盖本轮新增/重写、随机试玩不易命中的界面：事件选牌面板、事件结果面板、商店、篝火、奖励。
// 运行：node tools/ui-scenes.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(toolsDir, '..');
// 过程性产物（截图）写到工作区 .workbuddy 下，项目目录保持干净
const shotDir = path.join(path.resolve(root, '..'), '.workbuddy', path.basename(root), 'shots');
fs.mkdirSync(shotDir, { recursive: true });

const PORT = 4175;
// base 从 vite.config.ts 读，避免与配置脱钩（改 base 不用再改脚本）
const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const baseMatch = viteCfg.match(/base:\s*'([^']*)'/);
const BASE = baseMatch ? baseMatch[1] : '/';
const URL = `http://localhost:${PORT}${BASE}`;
const findings = [];
const fail = (m) => findings.push(['FAIL', m]);
const warn = (m) => findings.push(['WARN', m]);

function capture(page, options) {
  if (process.env.SL_NO_SCREENSHOTS !== '1') return page.screenshot(options);
}

async function waitForServer(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* 等待 */ }
    await new Promise(r => setTimeout(r, 400));
  }
  return false;
}

const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
// 记录失败的资源请求（含 URL），否则只能看到 "Failed to load resource" 这种无线索的报错
page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`));

try {
  if (!(await waitForServer(URL))) throw new Error('vite dev 服务未启动');
  await page.goto(URL, { waitUntil: 'networkidle' });

  const hasHook = await page.evaluate(() => !!window.__game);
  if (!hasHook) { fail('dev 模式下没有暴露 window.__game，无法做确定性场景验证'); throw new Error('no hook'); }

  // ---------- 场景 1：事件选牌面板 ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.getState().startGame('ironclad', 0);
    const player = G.getState().player;
    G.setState({
      phase: 'event',
      currentEvent: null,
      eventResult: null,
      eventSelect: {
        mode: 'remove',
        count: 2,
        selected: [],
        prompt: '选择 2 张牌移除',
        resultText: '你完成了净化。',
      },
      player,
    });
  });
  await page.waitForTimeout(400);

  const pickerCards = await page.locator('button.ash-pick-card').count();
  if (pickerCards === 0) fail('事件选牌面板没有渲染卡牌');
  const confirmBtn = page.locator('button', { hasText: /^确认/ });
  if (await confirmBtn.count() === 0) fail('事件选牌面板没有确认按钮');
  const confirmDisabled = await confirmBtn.first().isDisabled();
  if (!confirmDisabled) warn('未选满时确认按钮仍可点击（应禁用）');
  await capture(page, { path: path.join(shotDir, '4-event-picker.png') });

  // 选 2 张 → 确认
  const deckLenBefore = await page.evaluate(() => window.__game.getState().player.deck.length);
  const cardBtns = page.locator('button.ash-pick-card');
  await cardBtns.nth(0).click();
  await cardBtns.nth(1).click();
  await page.waitForTimeout(150);
  await confirmBtn.first().click();
  await page.waitForTimeout(400);

  const st = await page.evaluate(() => ({
    deckLen: window.__game.getState().player.deck.length,
    hasResult: !!window.__game.getState().eventResult,
    phase: window.__game.getState().phase,
  }));
  if (st.deckLen !== deckLenBefore - 2) fail(`选牌移除后牌组 ${deckLenBefore} → ${st.deckLen}，期望 -2`);
  if (!st.hasResult) fail('确认选牌后没有出现事件结果面板');

  // ---------- 场景 2：事件结果面板 ----------
  const bodyText = await page.locator('body').innerText();
  if (!bodyText.includes('你完成了净化。')) fail('结果面板没有展示 outcome 描述');
  await capture(page, { path: path.join(shotDir, '5-event-result.png') });
  const cont = page.locator('button', { hasText: '继续' });
  if (await cont.count() === 0) fail('结果面板没有「继续」按钮');
  else {
    await cont.first().click();
    await page.waitForTimeout(400);
    const phase = await page.evaluate(() => window.__game.getState().phase);
    if (phase !== 'map') fail(`点击继续后 phase=${phase}，期望 map`);
  }

  // ---------- 场景 3：事件选项 + 条件锁定 ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.setState({
      phase: 'event',
      eventResult: null,
      eventSelect: null,
      currentEvent: {
        id: 'probe_locked', name: '探针事件', description: '测试选项锁定',
        choices: [
          { text: '需要 999 金币', outcome: { description: 'x' }, requires: { gold: 999 } },
          { text: '免费选项', outcome: { description: '免费选项的结果' } },
        ],
      },
      player: { ...G.getState().player, gold: 10 },
    });
  });
  await page.waitForTimeout(300);
  const lockedBtn = page.locator('button', { hasText: '需要 999 金币' });
  if (await lockedBtn.count() === 0) fail('事件选项未渲染');
  else if (!(await lockedBtn.first().isDisabled())) fail('金币不足的选项没有被禁用');

  // 点免费选项 → 结果面板
  await page.locator('button', { hasText: '免费选项' }).first().click();
  await page.waitForTimeout(300);
  const result2 = await page.evaluate(() => window.__game.getState().eventResult);
  if (!result2 || !result2.text.includes('免费选项的结果')) fail('事件选项没有产出结果面板');

  // ---------- 场景 4：药水目标校验 + 战斗内选牌 ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.getState().startGame('ironclad', 0);
  });
  await page.waitForTimeout(200);
  // 直接进入战斗
  await page.evaluate(() => {
    const G = window.__game;
    const map = G.getState().map;
    const start = map.nodes.filter(n => n.y === 15);
    G.getState().visitNode(start[0].id);
  });
  await page.waitForTimeout(500);
  const inCombat = await page.locator('.sts-end-turn-btn').count() > 0;
  if (!inCombat) {
    warn('起始节点不是战斗，跳过战斗内 UI 检查');
  } else {
    // 战斗内选牌遮罩（圣水/赌徒之酿走的就是这条路径）
    await page.evaluate(() => {
      const G = window.__game;
      const c = G.getState().combat;
      G.setState({
        combat: {
          ...c,
          cardSelect: {
            reason: 'exhaust', count: -1, allowCancel: true,
            prompt: '选择要消耗的牌（任意数量）', selected: [],
          },
        },
      });
    });
    await page.waitForTimeout(300);
    const overlayText = await page.locator('body').innerText();
    if (!overlayText.includes('任意数量')) fail('战斗内选牌遮罩没有显示「任意数量」提示');
    const ok = page.locator('button', { hasText: /^确认/ }).first();
    if (await ok.count() === 0) fail('战斗内选牌遮罩没有确认按钮');
    else if (await ok.isDisabled()) fail('任意数量模式下确认按钮应可直接点击');
    await capture(page, { path: path.join(shotDir, '6-combat-card-select.png') });

    // 点一张牌再确认 → 遮罩关闭
    // 注意：遮罩自己也是用 Card 渲染的，必须限定在遮罩内点，否则点到背后的手牌
    const overlayHand = page.locator('.fixed.inset-0.z-50 .card-frame');
    if (await overlayHand.count() > 0) await overlayHand.first().click();
    else warn('战斗内选牌遮罩里没有可点的卡牌');
    await page.waitForTimeout(150);
    await ok.click();
    await page.waitForTimeout(400);
    const stillOpen = await page.evaluate(() => !!window.__game.getState().combat?.cardSelect);
    if (stillOpen) fail('确认后战斗内选牌状态没有清除');
  }

  // ---------- 场景 5：键盘操作（数字键出牌 / 空格结束回合） ----------
  if (inCombat) {
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    const kbBefore = await page.evaluate(() => {
      const c = window.__game.getState().combat;
      return { played: c.cardsPlayedThisTurn, turn: c.turn };
    });

    // 数字键 1 → 打出第 1 张手牌
    await page.keyboard.press('1');
    await page.waitForTimeout(500);
    const kbAfter = await page.evaluate(() => {
      const s = window.__game.getState();
      return s.combat ? { played: s.combat.cardsPlayedThisTurn, turn: s.combat.turn } : null;
    });
    if (!kbAfter) {
      warn('按数字键后已离开战斗，键盘出牌断言未覆盖');
    } else if (kbAfter.played === kbBefore.played) {
      fail('按数字键 1 没有打出任何牌（键盘操作未生效）');
    }

    // 空格 → 结束回合（敌人回合是异步分步播放，等它走完）
    await page.keyboard.press('Space');
    await page.waitForTimeout(2200);
    const kbTurn = await page.evaluate(() => {
      const s = window.__game.getState();
      return { phase: s.phase, turn: s.combat?.turn ?? -1 };
    });
    if (kbTurn.phase === 'combat' && kbTurn.turn <= kbBefore.turn) {
      fail(`按空格后回合数没有推进（${kbBefore.turn} → ${kbTurn.turn}）`);
    }
  }

  // ---------- 场景 7：牌堆查看器（抽牌堆顺序只有「冰冻之眼」可见） ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.getState().startGame('ironclad', 0);
    const start = G.getState().map.nodes.filter(n => n.y === 15);
    G.getState().visitNode(start[0].id);
  });
  await page.waitForTimeout(500);

  if (await page.locator('.sts-end-turn-btn').count() > 0) {
    await page.keyboard.press('v');
    await page.waitForTimeout(350);
    let pileText = await page.locator('body').innerText();
    if (!pileText.includes('未持有')) {
      fail('未持冰冻之眼时，抽牌堆查看器没有给出「牌序未知」的提示');
    }
    await capture(page, { path: path.join(shotDir, '8-pile-viewer-locked.png') });

    // 装备冰冻之眼 → 应按真实顺序显示（#1 为下一张）
    await page.evaluate(() => {
      const G = window.__game;
      const relic = {
        id: 'frozen_eye', name: '冰冻之眼', rarity: 'shop', trigger: 'passive',
        description: '查看抽牌堆时，卡牌按顺序显示。',
        effect: { custom: 'frozen_eye' }, counter: 0, enabled: true,
      };
      G.setState({ player: { ...G.getState().player, relics: [...G.getState().player.relics, relic] } });
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.keyboard.press('v');
    await page.waitForTimeout(350);
    pileText = await page.locator('body').innerText();
    if (!pileText.includes('#1')) {
      fail('装备冰冻之眼后仍看不到抽牌堆的牌序（应显示 #1、#2…）');
    }
    await capture(page, { path: path.join(shotDir, '9-pile-viewer-ordered.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // ---------- 场景 8：药水三选一 ----------
    await page.evaluate(() => {
      const G = window.__game;
      const c = G.getState().combat;
      G.setState({ combat: { ...c, potionChoices: G.getState().player.deck.slice(0, 3) } });
    });
    await page.waitForTimeout(350);
    const choiceText = await page.locator('body').innerText();
    if (!choiceText.includes('选择一张牌')) fail('药水三选一面板没有渲染');
    const handBefore = await page.evaluate(() => window.__game.getState().combat.hand.length);
    // 药水面板里只有 3 张候选卡（没有别的按钮），直接按容器取
    const choiceCards = page.locator('.fixed.inset-0.z-50 button');
    if (await choiceCards.count() === 0) fail('药水三选一面板里没有候选卡牌');
    else {
      await choiceCards.first().click();
      await page.waitForTimeout(350);
      const after = await page.evaluate(() => {
        const s = window.__game.getState();
        const last = s.combat.hand[s.combat.hand.length - 1];
        return {
          hand: s.combat.hand.length,
          choices: s.combat.potionChoices,
          lastCost: last?.costThisTurn,
        };
      });
      if (after.hand !== handBefore + 1) fail(`药水三选一：手牌 ${handBefore} → ${after.hand}，期望 +1`);
      if (after.choices !== null) fail('药水三选一：选完后候选没有清空');
      if (after.lastCost !== 0) fail(`药水三选一：加入的牌费用应为 0，实际 ${after.lastCost}`);
    }
    if (await page.locator('.fixed.inset-0.z-50 button').count() > 0) {
      fail('药水三选一面板选择后没有关闭');
    }

    // ---------- 场景 9：遗物拾取选牌面板（空笼：移除 2 张） ----------
    await page.evaluate(() => {
      const G = window.__game;
      G.setState({
        phase: 'map',
        combat: null,
        pendingRelicPickup: {
          relicId: 'empty_cage', relicName: '空笼', mode: 'remove', count: 2,
          choices: [], title: '空笼', prompt: '选择要移除的卡牌', selected: [],
        },
      });
    });
    await page.waitForTimeout(350);
    const pickupText = await page.locator('body').innerText();
    if (!pickupText.includes('空笼')) fail('遗物拾取面板没有渲染标题');
    const deckBefore = await page.evaluate(() => window.__game.getState().player.deck.length);
    // 牌组网格在面板内的 .grid 里，避免把「确认」按钮也选中
    const pickupCards = page.locator('.fixed.inset-0.z-50 .grid button');
    if (await pickupCards.count() < 2) {
      fail('遗物拾取面板里的可选卡牌少于 2 张');
    } else {
      await pickupCards.nth(0).click();
      await pickupCards.nth(1).click();
      await page.waitForTimeout(200);
      await capture(page, { path: path.join(shotDir, '10-relic-pickup.png') });
      const okBtn = page.locator('.fixed.inset-0.z-50 button').filter({ hasText: /^确认/ }).first();
      if (await okBtn.count() === 0) fail('遗物拾取面板没有确认按钮');
      else {
        await okBtn.click();
        await page.waitForTimeout(350);
        const after = await page.evaluate(() => ({
          deck: window.__game.getState().player.deck.length,
          pending: window.__game.getState().pendingRelicPickup,
        }));
        if (after.deck !== deckBefore - 2) fail(`空笼移除后牌组 ${deckBefore} → ${after.deck}，期望 -2`);
        if (after.pending !== null) fail('遗物拾取：确认后面板没有关闭');
      }
    }
  } else {
    warn('未进入战斗，跳过牌堆查看器 / 药水三选一 / 遗物拾取场景');
  }

  // ---------- 场景 10：飞升等级选择（解锁后出现，开局带上所选等级） ----------
  await page.evaluate(() => {
    const G = window.__game;
    // 默认 meta.ascension 全为 0，选择器不渲染；这里注入「铁甲已解锁 A5」
    G.setState({
      meta: { ...G.getState().meta, ascension: { ironclad: 5, silent: 0, defect: 0, watcher: 0 } },
      phase: 'character_select',
      combat: null,
    });
  });
  await page.waitForTimeout(300);

  const ascCount = await page.locator('.sts-asc-inc').count();
  if (ascCount === 0) {
    fail('飞升：解锁后角色选择页没有出现飞升选择器');
  } else {
    const card = page.locator('.sts-char-card').first();
    await card.locator('.sts-asc-inc').click();
    await page.waitForTimeout(120);
    await card.locator('.sts-asc-inc').click();
    await page.waitForTimeout(200);

    const label = (await card.innerText()).replace(/\s+/g, ' ');
    if (!/飞升 2/.test(label)) {
      fail(`飞升：点两次 ▶ 后等级显示异常（${label.slice(0, 90)}）`);
    }
    await capture(page, { path: path.join(shotDir, '11-ascension-select.png') });

    // 点卡片开局，store 应记录 ascension=2
    await card.click();
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => {
      const s = window.__game.getState();
      return { asc: s.ascension, slots: s.player.potionSlots, hp: s.player.hp, maxHp: s.player.maxHp, phase: s.phase };
    });
    if (after.asc !== 2) fail(`飞升：开局没有带上所选等级（ascension=${after.asc}）`);
    if (after.phase === 'character_select') fail('飞升：点卡片没有开始游戏');
    console.log(`  [飞升] 选择器可用 → 开局 ascension=${after.asc}，药水槽 ${after.slots}，HP ${after.hp}/${after.maxHp}`);
  }

  // ---------- 场景 11：资料页（统计 / 卡牌图鉴） ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.setState({
      phase: 'character_select',
      combat: null,
      meta: {
        ...G.getState().meta,
        totalWins: 3, totalDeaths: 7, highestFloor: 42, bestScore: 1234,
        ascension: { ironclad: 5, silent: 2, defect: 0, watcher: 1 },
      },
    });
  });
  await page.waitForTimeout(300);

  {
    const btn = page.locator('.sts-compendium-btn');
    if (await btn.count() === 0) {
      fail('资料页：角色选择页没有「统计 / 卡牌图鉴」入口');
    } else {
      await btn.click();
      await page.waitForTimeout(300);

      // 统计页：注入的数值必须真的展示出来
      const statsText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      for (const [label, val] of [['胜利', '3'], ['死亡', '7'], ['最深到达层数', '42'], ['最佳分数', '1234']]) {
        if (!statsText.includes(label)) fail(`资料页统计：没有「${label}」这一项`);
        else if (!statsText.includes(val)) fail(`资料页统计：「${label}」没有显示 ${val}（文案：${statsText.slice(0, 120)}）`);
      }
      await capture(page, { path: path.join(shotDir, '12-compendium-stats.png') });

      // 切到卡牌图鉴
      await page.locator('.sts-compendium-tab-cards').click();
      await page.waitForTimeout(300);
      const cardCount = await page.locator('.sts-compendium-tab-cards').count();
      if (cardCount === 0) fail('资料页：没有卡牌图鉴分页按钮');

      const allText = await page.locator('body').innerText();
      const totalMatch = allText.match(/共 (\d+) 张/);
      if (!totalMatch) fail('资料页图鉴：没有显示卡牌总数');
      else {
        const shown = Number(totalMatch[1]);
        if (shown < 200) fail(`资料页图鉴：只列出 ${shown} 张卡，明显少于卡池规模`);
        console.log(`  [资料页] 卡牌图鉴列出 ${shown} 张`);
        const displayed = new Set();
        const next = page.getByRole('button', { name: '下一页' });
        for (;;) {
          const ids = await page.locator('.ash-catalog-grid [data-card-id]').evaluateAll(elements =>
            elements.map(element => [element.getAttribute('data-card-id'), !!element.querySelector('[data-artwork]')]));
          for (const [id, illustrated] of ids) {
            if (!illustrated || displayed.has(id)) fail('图鉴插画或分页异常 ' + id);
            displayed.add(id);
          }
          if (!await next.isEnabled()) break;
          await next.click();
        }
        if (displayed.size !== shown) fail('图鉴全量遍历只看到 ' + displayed.size + '/' + shown + ' 张');
        await page.locator('.ash-catalog-search input').fill('bash');
        await page.locator('.ash-catalog-grid [data-card-id="bash"]').click();
        await page.locator('.ash-catalog-upgrade .sts-filter-upgraded').click();
        if (!await page.locator('.ash-catalog-detail [data-card-id="bash"][data-card-upgraded]').count()) fail('图鉴未显示升级版卡面');
        await page.locator('.ash-catalog-search input').clear();

      }

      // 按类型筛选：选「能力」后总数必须变小，且页面仍渲染出卡牌
      await page.locator('.ash-catalog-type').selectOption('power');
      await page.waitForTimeout(250);
      const powerText = await page.locator('body').innerText();
      const powerMatch = powerText.match(/共 (\d+) 张/);
      if (!powerMatch) fail('资料页图鉴：筛选后没有显示总数');
      else if (Number(powerMatch[1]) === Number(totalMatch[1])) {
        fail('资料页图鉴：按「能力」筛选后总数没有变化');
      }

      // 搜索框：搜一个必然存在的卡名
      await page.locator('.ash-catalog-type').selectOption('all');
      await page.waitForTimeout(150);
      const search = page.locator('input[placeholder="卡名、编号或效果"]');
      if (await search.count() === 0) fail('资料页图鉴：没有搜索框');
      else {
        await search.fill('打击');
        await page.waitForTimeout(250);
        const searchText = await page.locator('body').innerText();
        const m = searchText.match(/共 (\d+) 张/);
        if (!m) fail('资料页图鉴：搜索后没有显示总数');
        else if (Number(m[1]) === Number(totalMatch[1])) fail('资料页图鉴：搜索「打击」后总数没有变化');
        else if (Number(m[1]) === 0) fail('资料页图鉴：搜索「打击」没有任何结果');
        await capture(page, { path: path.join(shotDir, '13-compendium-cards.png') });
      }

      // 返回主菜单
      await page.locator('.sts-compendium-close').click();
      await page.waitForTimeout(300);
      if (await page.locator('.sts-char-card').count() === 0) {
        fail('资料页：关闭后没有回到角色选择页');
      }
    }
  }

  // ---------- 场景 12：自定义种子（同一字符串 → 同一张地图） ----------
  {
    const seedInput = page.locator('.sts-seed-input');
    if (await seedInput.count() === 0) {
      fail('种子：角色选择页没有种子输入框');
    } else {
      await seedInput.fill('SPIRE2026');
      await page.waitForTimeout(150);
      await page.locator('.sts-char-card').first().click();
      await page.getByRole('button', { name: '直接出发' }).click();
      await page.waitForTimeout(400);

      const first = await page.evaluate(() => {
        const s = window.__game.getState();
        return {
          seed: s.seed,
          label: s.seedLabel,
          phase: s.phase,
          map: s.map.nodes.map(n => `${n.id}:${n.type}`).join(','),
        };
      });
      if (first.label !== 'SPIRE2026') fail(`种子：开局后 seedLabel=${first.label}，期望 SPIRE2026`);
      if (first.phase !== 'map') fail(`种子：没有进入地图（phase=${first.phase}）`);

      // 地图页顶部应显示种子
      const mapText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      if (!mapText.includes('SPIRE2026')) fail('种子：地图页顶部没有显示种子');
      await capture(page, { path: path.join(shotDir, '14-seed-map.png') });

      // 回主页，用同一个种子再开一局：地图必须完全一致
      await page.evaluate(() => window.__game.getState().goToCharacterSelect());
      await page.waitForTimeout(250);
      await page.locator('.sts-seed-input').fill('SPIRE2026');
      await page.waitForTimeout(150);
      await page.locator('.sts-char-card').first().click();
      await page.getByRole('button', { name: '直接出发' }).click();
      await page.waitForTimeout(400);
      const second = await page.evaluate(() => {
        const s = window.__game.getState();
        return { seed: s.seed, map: s.map.nodes.map(n => `${n.id}:${n.type}`).join(',') };
      });
      if (second.seed !== first.seed) {
        fail(`种子：同一字符串得到不同数值种子（${first.seed} vs ${second.seed}）`);
      }
      if (second.map !== first.map) fail('种子：同一字符串的地图不一致（Seed RNG 不成立）');
      console.log(`  [种子] SPIRE2026 → ${first.seed}，地图一致（${first.map.split(',').length} 个节点）`);
    }
  }

  // ---------- 首领奖励和药水槽替换 ----------
  {
    const { relicId, potionName, expectedPotions } = await page.evaluate(async base => {
      const { RELICS } = await import(`${base}src/data/relics.ts`);
      const { POTIONS } = await import(`${base}src/data/potions.ts`);
      const G = window.__game;
      G.getState().startGame('ironclad', 0, 'REWARDUI');
      const relics = RELICS.filter(relic => relic.rarity === 'boss' && !relic.onPickup).slice(0, 3);
      const [block, energy, fire] = ['block_potion', 'energy_potion', 'fire_potion']
        .map(id => POTIONS.find(potion => potion.id === id));
      G.setState({
        phase: 'reward',
        rewardRelicChoices: relics,
        rewardPotion: fire,
        rewardGold: 20,
        player: { ...G.getState().player, potions: [block, energy], potionSlots: 2 },
      });
      return { relicId: relics[1].id, potionName: energy.name, expectedPotions: [block.id, fire.id] };
    }, BASE);

    const offers = page.getByLabel('首领遗物', { exact: true }).locator('button.ash-loot-row');
    const confirm = page.getByRole('button', { name: '领取选中的遗物' });
    if (await offers.count() !== 3 || !await confirm.isDisabled()) fail('首领奖励未显示三个可选遗物或默认允许确认');
    await offers.nth(1).click();
    if (await offers.nth(1).getAttribute('aria-pressed') !== 'true') fail('选中的首领遗物缺少状态');
    await confirm.click();
    const actualRelic = await page.evaluate(() => window.__game.getState().player.relics.at(-1).id);
    if (actualRelic !== relicId || await offers.count() !== 0) fail('未正确领取并清空首领遗物选项');

    const openReplacements = page.locator('button.ash-loot-row[aria-expanded]');
    await openReplacements.click();
    const replacements = page.getByLabel('选择要替换的药水');
    if (await replacements.locator('button').count() !== 2) fail('满槽药水未显示两个替换选项');
    await replacements.getByRole('button', { name: `替换 ${potionName}` }).click();
    const actualPotions = await page.evaluate(() => window.__game.getState().player.potions.map(potion => potion.id));
    if (String(actualPotions) !== String(expectedPotions) || await openReplacements.count() !== 0) fail('药水没有替换到指定槽位');
    console.log('  [战利品] 首领遗物三选一和满槽药水替换已验证');
  }

  // ---------- 场景 6：刷新后能从存档继续跑局 ----------
  await page.evaluate(() => {
    const G = window.__game;
    G.getState().startGame('defect', 0);
    const start = G.getState().map.nodes.filter(n => n.y === 15);
    G.getState().visitNode(start[0].id);
  });
  await page.waitForTimeout(800);   // 等 400ms 节流落盘
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const banner = page.locator('.sts-resume-run');
  if (await banner.count() === 0) {
    fail('刷新后没有出现「继续上次跑局」入口（存档没落盘或首页没渲染）');
  } else {
    const bannerText = (await banner.first().innerText()).replace(/\s+/g, ' ');
    await capture(page, { path: path.join(shotDir, '7-resume-run.png') });
    await page.locator('.sts-resume-btn').first().click();
    await page.waitForTimeout(600);
    const resumed = await page.evaluate(() => {
      const s = window.__game.getState();
      return { phase: s.phase, floor: s.floor, char: s.player.character, relics: s.player.relics.length };
    });
    if (resumed.char !== 'defect' || resumed.phase === 'character_select') {
      fail(`点击「继续」后没有恢复跑局：${JSON.stringify(resumed)}（入口文案：${bannerText}）`);
    } else {
      console.log(`  [跑局存档] 刷新后恢复成功：${resumed.char} / ${resumed.phase} / 第 ${resumed.floor} 层`);
    }
  }

  // 页面外链了 Google Fonts；其不可达属网络环境问题（非项目缺陷），单列 WARN 而不判 FAIL。
  // 无 URL 的 "Failed to load resource" 会与 requestfailed 成对出现，按「有无本地失败」决定归属。
  const LOCAL = /requestfailed: https?:\/\/(localhost|127\.0\.0\.1)/;
  const EXT = /requestfailed: https?:\/\/(?!localhost|127\.0\.0\.1)/;
  const localFail = errors.filter(e => LOCAL.test(e));
  const extFail = errors.filter(e => EXT.test(e));
  const bare = errors.filter(e => /Failed to load resource/.test(e) && !/https?:\/\//.test(e));
  const rest = errors.filter(e => !localFail.includes(e) && !extFail.includes(e) && !bare.includes(e));
  const internal = localFail.length ? [...localFail, ...bare, ...rest] : rest;
  const external = localFail.length ? extFail : [...extFail, ...bare];
  if (internal.length > 0) fail(`控制台/运行时错误 ${internal.length} 条：${internal.slice(0, 5).join(' | ')}`);
  if (external.length > 0) warn(`外部资源不可达（网络环境相关，非项目缺陷）${external.length} 条：${external.slice(0, 2).join(' | ')}`);
} catch (e) {
  fail(`场景验证脚本异常：${e?.message ?? e}`);
} finally {
  console.log('=== 确定性场景验证 ===');
  if (findings.length === 0) console.log('  全部通过（事件选牌 / 结果面板 / 选项锁定 / 战斗内选牌 / 键盘操作 / 牌堆查看器 / 药水三选一 / 遗物拾取 / 飞升等级选择 / 资料页统计+图鉴 / 自定义种子 / 跑局存档）');
  for (const [l, m] of findings) console.log(`  [${l}] ${m}`);
  await browser.close();
  dev.kill();
  process.exit(findings.some(([level]) => level === 'FAIL') ? 1 : 0);
}
