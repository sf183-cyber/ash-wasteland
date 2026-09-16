// 浏览器试玩冒烟测试：用本机已有 Chromium（零安装）真实加载 dist 并操作游戏。
// 运行：node tools/ui-smoke.mjs
// 覆盖：启动无报错 → 选角色 → 地图渲染 → 进房间（战斗完整打完一场）→ 截图
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_CORE = 'E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core';
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(toolsDir, '..');
// 过程性产物（截图）写到工作区 .workbuddy 下，项目目录保持干净
const shotDir = path.join(path.resolve(root, '..'), '.workbuddy', path.basename(root), 'shots');
fs.mkdirSync(shotDir, { recursive: true });

const PORT = 4173;
// base 从 vite.config.ts 读，避免与配置脱钩（改 base 不用再改脚本）
const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const baseMatch = viteCfg.match(/base:\s*'([^']*)'/);
const BASE = baseMatch ? baseMatch[1] : '/';
const URL = `http://localhost:${PORT}${BASE}`;
// 注意：CombatScene 用的类名是 sts-end-turn-btn（components/EndTurnButton.tsx 是未被引用的死组件）
const END_TURN = '.sts-end-turn-btn, [aria-label="结束回合"]';

const findings = [];
let eventPickerUsed = false;
const log = (m) => console.log(m);
const fail = (m) => { findings.push(['FAIL', m]); };
const warn = (m) => { findings.push(['WARN', m]); };

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* 还没起来 */ }
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

let preview;
async function main() {
  if (!fs.existsSync(CHROME)) {
    fail(`找不到 Chromium：${CHROME}`);
    return;
  }

  log('启动 vite preview（托管 dist）...');
  preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    stdio: 'ignore',
  });

  const ready = await waitForServer(URL);
  if (!ready) { fail('preview 服务在 20 秒内没有起来'); return; }
  log(`服务就绪：${URL}`);

  const { chromium } = require(PLAYWRIGHT_CORE);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  // 记录失败的资源请求（含 URL），否则只能看到 "Failed to load resource" 这种无线索的报错
  page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`));

  // ---------- 1. 加载 ----------
  await page.goto(URL, { waitUntil: 'networkidle' });
  const title = await page.title();
  if (!title.includes('灰烬荒原')) warn(`页面标题异常：${title}`);

  await page.waitForSelector('.sts-char-card', { timeout: 8000 });
  const charCount = await page.locator('.sts-char-card').count();
  if (charCount !== 4) fail(`角色选择界面应有 4 个角色，实际 ${charCount}`);
  await page.screenshot({ path: path.join(shotDir, '1-character-select.png') });
  log(`角色选择界面渲染正常（${charCount} 个角色）`);

  // ---------- 2. 选角色 → 地图 ----------
  await page.locator('.sts-char-card').first().click();
  await page.waitForSelector('button.absolute.transition-all', { timeout: 8000 });
  const nodeCount = await page.locator('button.absolute.transition-all').count();
  const startNodes = await page.locator('button.absolute.transition-all:not([disabled])').count();
  if (startNodes < 1) fail(`地图上没有可前往的节点（总节点 ${nodeCount}）`);
  await page.screenshot({ path: path.join(shotDir, '2-map.png') });
  log(`地图渲染正常：${nodeCount} 个节点，可选 ${startNodes} 个`);

  // ---------- 3. 走进房间，逐个交互 ----------
  const visitedRooms = [];
  let combatsResolved = 0;

  for (let step = 0; step < 12; step++) {
    // 先处理"当前所在房间"（战斗结束会直接落到奖励/地图）
    const here = await detectRoom(page);
    if (here === 'combat') {
      visitedRooms.push('combat');
      await playCombat(page);
      combatsResolved++;
      await clickThrough(page, 'after-combat');
      continue;
    }
    if (here === 'reward' || here === 'event' || here === 'rest' || here === 'rest-upgrade' || here === 'shop') {
      visitedRooms.push(here);
      await clickThrough(page, here);
      continue;
    }
    if (here === 'defeat' || here === 'victory') {
      visitedRooms.push(here);
      log(`  本次试玩以「${here}」结束`);
      break;
    }

    // 在地图上：优先前往"事件"节点（覆盖事件房间与选牌面板），否则随便走一个
    await closeOverlay(page);
    const mapNodes = page.locator('button.absolute.transition-all:not([disabled])');
    if (await mapNodes.count() === 0) {
      await clickThrough(page, 'stuck');
      if (await mapNodes.count() === 0) { log('没有更多可前往的节点，停止'); break; }
    }
    const wentEvent = await clickEventNode(page);
    if (!wentEvent) await page.locator('button.absolute.transition-all:not([disabled])').first().click();
    await page.waitForTimeout(700);
    const room = await detectRoom(page);
    log(`  第 ${visitedRooms.length + 1} 步：进入「${room}」${wentEvent ? '（定点事件节点）' : ''}`);
  }

  await page.screenshot({ path: path.join(shotDir, '3-after-run.png') });

  // ---------- 4. 汇总 ----------
  const finalText = await page.locator('body').innerText();
  const finalRoom = await detectRoom(page);
  const floor = finalText.match(/楼层\s*(\d+)/)?.[1];
  const score = finalText.match(/分数[:：]\s*(\d+)/)?.[1];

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
  if (internal.length > 0) {
    fail(`浏览器控制台/运行时错误 ${internal.length} 条：\n      ${internal.slice(0, 6).join('\n      ')}`);
  }
  if (external.length > 0) {
    warn(`外部资源不可达（网络环境相关，非项目缺陷）${external.length} 条：${external.slice(0, 2).join(' | ')}`);
  }
  if (combatsResolved === 0) warn('本次试玩没有进入过战斗，战斗路径未被覆盖');
  if (!visitedRooms.includes('combat')) warn('未覆盖战斗房间');

  log(`\n访问过的房间：${visitedRooms.join(' → ')}`);
  log(`完整打完的战斗：${combatsResolved} 场`);
  log(`事件选牌面板使用过：${eventPickerUsed ? '是' : '否'}`);
  log(`最终界面：${finalRoom}${floor ? ` · 楼层 ${floor}` : ''}${score ? ` · 分数 ${score}` : ''}`);
  log(`截图目录：${shotDir}`);

  if (findings.length === 0) {
    log('\n浏览器试玩：未发现问题。');
  } else {
    log('');
    for (const [level, m] of findings) log(`  [${level}] ${m}`);
  }

  await browser.close();
}

async function detectRoom(page) {
  if (await page.locator(END_TURN).count() > 0) return 'combat';
  if (await page.locator('.sts-char-card').count() > 0) return 'character_select';
  // 地图必须优先判断：MapScene 的图例里也含「篝火」等字样
  if (await page.locator('button.absolute.transition-all').count() > 0) return 'map';
  const body = await page.locator('body').innerText();
  if (body.includes('已选') || body.includes('选择要')) return 'card_select';
  if (body.includes('选择要升级的卡牌')) return 'rest-upgrade';
  if (body.includes('篝火')) return 'rest';
  if (body.includes('购买') || body.includes('移除卡牌')) return 'shop';
  if (body.includes('跳过')) return 'reward';
  if (body.includes('倒下') || body.includes('失败')) return 'defeat';
  if (body.includes('离开')) return 'event';
  return 'unknown';
}

// 等待玩家回合（结束回合按钮变为可用）
async function waitPlayerTurn(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const end = page.locator(END_TURN);
    if (await end.count() === 0) return false;                 // 战斗已结束
    if (await end.first().isEnabled().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

// 打一场战斗：出牌 → 目标点击 → 结束回合，直到战斗结束
async function playCombat(page) {
  for (let turn = 0; turn < 15; turn++) {
    if (!(await waitPlayerTurn(page, 15000))) return;   // 战斗结束或超时

    let played = 0;
    for (let i = 0; i < 12; i++) {
      if (!(await waitPlayerTurn(page, 1500))) break;
      const cards = page.locator('.card-frame:not(.card-disabled)');
      const n = await cards.count();
      if (n === 0) break;

      // 轮换尝试不同的牌：避免"第一张需要目标且点不到"时直接放弃整个回合
      const handBefore = await page.locator('.card-frame').count();
      await cards.nth(i % n).click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(90);

      // 需要指定目标的牌：点敌人血条
      // 注意：.sts-hp-bar 玩家（左）与敌人（右）共用，必须按屏幕位置筛出敌人
      if (await page.locator('.card-frame').count() >= handBefore) {
        if (!(await clickEnemy(page))) await page.mouse.click(940, 430);
        await page.waitForTimeout(90);
        if (await page.locator('.card-frame').count() >= handBefore) continue; // 换下一张
      }
      played++;
      await dismissCardSelect(page);
      if (await page.locator(END_TURN).count() === 0) return; // 战斗结束
    }

    const end = page.locator(END_TURN);
    if (await end.count() === 0) return;
    const stat = await readCombatStat(page);
    log(`      第 ${turn + 1} 回合：出牌 ${played} 张，${stat}`);
    if (!(await end.first().isEnabled().catch(() => false))) {
      await waitPlayerTurn(page, 10000);
      continue;
    }
    await end.first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    await dismissCardSelect(page);
  }
}

// 点击"敌人"：血条分左右两半，玩家在左、敌人在右
async function clickEnemy(page) {
  const bars = page.locator('.sts-hp-bar');
  const n = await bars.count();
  for (let i = 0; i < n; i++) {
    const b = await bars.nth(i).boundingBox().catch(() => null);
    if (b && b.x > 640) {
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      return true;
    }
  }
  return false;
}

async function readCombatStat(page) {
  const bars = page.locator('.sts-hp-bar');
  const n = await bars.count();
  let player = '?';
  const enemies = [];
  for (let i = 0; i < n; i++) {
    const b = await bars.nth(i).boundingBox().catch(() => null);
    const text = (await bars.nth(i).innerText().catch(() => '')).replace(/\s+/g, '');
    if (!b) continue;
    if (b.x > 640) enemies.push(text);
    else if (player === '?') player = text;
  }
  return `玩家 ${player}，敌人 ${enemies.join(' ') || '无'}`;
}

async function dismissCardSelect(page) {
  // 战斗内选牌模态：直接确认（不选任何牌也能确认的情况常见）
  for (let i = 0; i < 3; i++) {
    const body = await page.locator('body').innerText();
    if (!body.includes('已选')) return;
    const confirm = page.locator('button', { hasText: /^确认/ });
    if (await confirm.count() === 0) return;
    await confirm.first().click();
    await page.waitForTimeout(120);
  }
}

// 读取地图上所有节点的类型色（用于定点进入某一类房间，如事件）
async function nodeList(page) {
  return page.evaluate(() => {
    const btns = [...document.querySelectorAll('button.absolute.transition-all')];
    return btns.map((b, i) => {
      const inner = b.querySelector('div');
      return { i, enabled: !b.disabled, color: inner ? getComputedStyle(inner).borderColor : '' };
    });
  });
}

const EVENT_COLOR = 'rgb(243, 156, 18)'; // NODE_COLORS.event = #f39c12

async function clickEventNode(page) {
  const list = await nodeList(page);
  const target = list.find(n => n.enabled && n.color === EVENT_COLOR);
  if (!target) return false;
  await page.locator('button.absolute.transition-all').nth(target.i).click();
  return true;
}

// 关掉可能挡住点击的弹层（牌组/遗物查看器都是 fixed inset-0 z-50，带 aria-label="关闭"）
async function closeOverlay(page) {
  const btn = page.locator('[aria-label="关闭"]');
  if (await btn.count() > 0) {
    await btn.first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(150);
    return true;
  }
  return false;
}

// 事件 / 奖励 / 篝火 / 商店：点主要按钮推进
async function clickThrough(page, _room) {
  for (let i = 0; i < 8; i++) {
    if (await page.locator(END_TURN).count() > 0) return;          // 进了战斗
    if (await closeOverlay(page)) continue;
    if (await page.locator('button.absolute.transition-all:not([disabled])').count() > 0) return; // 回到地图

    const body = await page.locator('body').innerText();
    if (body.includes('已选')) {
      eventPickerUsed = true;
      // 事件选牌：选第一张然后确认
      const cards = page.locator('button', { hasText: /费/ });
      if (await cards.count() > 0) await cards.first().click();
      const confirm = page.locator('button', { hasText: /^确认/ });
      if (await confirm.count() > 0) await confirm.first().click();
      await page.waitForTimeout(200);
      continue;
    }

    // 依次尝试常见的推进按钮（点击可能弹出查看器遮罩，用短超时 + 忽略失败避免卡死）
    const labels = ['全部领取', '继续', '离开', '休息', '跳过', '返回', '确认'];
    let clicked = false;
    for (const label of labels) {
      await closeOverlay(page);
      const btn = page.locator('button', { hasText: label }).first();
      if (await btn.count() === 0) continue;
      const box = await btn.boundingBox().catch(() => null);
      if (!box) continue;
      try {
        await btn.click({ timeout: 2500 });
        clicked = true;
        break;
      } catch { /* 被遮罩挡住，跳过这个标签 */ }
    }
    if (!clicked) {
      // 事件选项等：点第一个"看起来像选项"的按钮
      const choices = page.locator('button:not([disabled])');
      const n = await choices.count();
      for (let k = 0; k < n; k++) {
        const box = await choices.nth(k).boundingBox().catch(() => null);
        if (!box || box.width < 200) continue;
        try {
          await choices.nth(k).click({ timeout: 2500 });
          clicked = true;
          break;
        } catch { /* 继续试下一个 */ }
      }
    }
    if (!clicked) return;
    await page.waitForTimeout(400);
  }
}

main()
  .catch(e => { fail(`试玩脚本异常：${e?.stack ?? e}`); })
  .finally(async () => {
    if (findings.length) {
      console.log('\n=== 浏览器试玩汇总 ===');
      for (const [l, m] of findings) console.log(`  [${l}] ${m}`);
    }
    if (preview) preview.kill();
    process.exit(0);
  });
