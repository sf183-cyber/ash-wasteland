// 页面级验证（dev 模式）：开局 buff 的飞升升档 + 战斗日志的伤害数字
//   · A17 尖刺体 → 荆棘徽章应显示 7（A0 为 3，用于对照）
//   · A19 觉醒者 → 再生 15 / 好奇 2
//   · 打一张「打击」到 4 格挡的敌人上 → 打开日志面板，文案必须是「造成 2 点伤害」而不是 6
// 运行：node tools/ui-ascsb.mjs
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
const shotDir = path.join(path.resolve(root, '..'), '.workbuddy', path.basename(root), 'shots');
fs.mkdirSync(shotDir, { recursive: true });

const PORT = 4179;
const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const baseMatch = viteCfg.match(/base:\s*'([^']*)'/);
const BASE = baseMatch ? baseMatch[1] : '/';
const URL = `http://localhost:${PORT}${BASE}`;
const SRC = `${BASE.replace(/\/$/, '')}/src`;

const findings = [];
const fail = (m) => { console.log('  ✗ ' + m); findings.push(['FAIL', m]); };
const ok = (m) => console.log('  ✓ ' + m);

async function waitForServer(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* 等待 */ }
    await new Promise(r => setTimeout(r, 400));
  }
  return false;
}

/** 摆一场只有指定敌人的战斗，返回渲染出来的 buff 徽章层数 */
async function buffStacksFor(defId, asc) {
  return page.evaluate(async ({ src, defId, asc }) => {
    const G = window.__game;
    const { RNG } = await import(`${src}/rng.ts`);
    const { createEnemy } = await import(`${src}/engine/combat/enemies.ts`);
    const { initCombat } = await import(`${src}/engine/combat/index.ts`);
    const { getEnemy } = await import(`${src}/data/enemies.ts`);
    const rng = new RNG(20260921);
    const enemy = createEnemy(getEnemy(defId), asc, rng);
    G.setState({
      combat: initCombat(G.getState().player, [enemy], rng, asc),
      phase: 'combat',
    });
    return G.getState().combat.enemies[0].buffs.map(b => `${b.id}=${b.amount}`);
  }, { src: SRC, defId, asc });
}

const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`));

/** 读页面上渲染出来的 buff 徽章数字（amount === 1 时不显示数字，记作 '1'） */
const readBadges = () => page.evaluate(() =>
  [...document.querySelectorAll('.sts-buff-icon')]
    .map(el => el.querySelector('.sts-buff-stack')?.textContent?.trim() ?? '1'));

try {
  if (!(await waitForServer(URL))) throw new Error('vite dev 服务未启动');
  await page.goto(URL, { waitUntil: 'networkidle' });
  if (!(await page.evaluate(() => !!window.__game))) throw new Error('dev 模式下没有 window.__game');
  await page.evaluate(() => window.__game.getState().startGame('ironclad', 0));

  console.log('\n=== 开局 buff 的飞升升档（徽章渲染核对）===');

  // ---- 1. 尖刺体：A0 荆棘 3 → A2 4 → A17 7 ----
  const spikerCases = [[0, '3'], [2, '4'], [17, '7']];
  for (const [asc, want] of spikerCases) {
    const state = await buffStacksFor('spiker', asc);
    await page.waitForTimeout(700);   // 等上一场的淡出残影播完，截图才干净
    const badges = await readBadges();
    const stateOk = state.includes(`thorns=${want}`);
    const domOk = badges.includes(want);
    const line = `尖刺体 A${asc}：引擎 ${state.join(',') || '(无)'} ／ 徽章 [${badges.join(',')}]`;
    if (stateOk && domOk) ok(`${line} → 荆棘 ${want}`);
    else fail(`${line} → 期望荆棘 ${want}`);
    if (asc === 17) await page.screenshot({ path: path.join(shotDir, 'ascsb-spiker-a17.png') });
  }

  // ---- 2. 觉醒者：A18 再生 10 / 好奇 1 → A19 再生 15 / 好奇 2 ----
  for (const [asc, regen, curiosity] of [[18, '10', '1'], [19, '15', '2']]) {
    const state = await buffStacksFor('awakened_one', asc);
    await page.waitForTimeout(700);   // 等上一场的淡出残影播完，截图才干净
    const badges = await readBadges();
    const stateOk = state.includes(`monster_regen=${regen}`) && state.includes(`curiosity=${curiosity}`);
    // ⚠️ 徽章数字只在 amount ≠ 1 时才渲染（BuffTooltip），所以好奇为 1 时读回的是标签兜底的 '1'
    const domOk = badges.includes(regen) && badges.includes(curiosity);
    const line = `觉醒者 A${asc}：引擎 ${state.join(',')} ／ 徽章 [${badges.join(',')}]`;
    if (stateOk && domOk) ok(`${line} → 再生 ${regen} / 好奇 ${curiosity}`);
    else fail(`${line} → 期望再生 ${regen} / 好奇 ${curiosity}`);
    if (asc === 19) await page.screenshot({ path: path.join(shotDir, 'ascsb-awakened-a19.png') });
  }

  // ---- 3. 战斗日志里的伤害数字：打 6 点到 4 格挡上，日志必须写 2 ----
  console.log('\n=== 战斗日志的伤害数字（真实打牌 + 面板渲染核对）===');
  const dealt = await page.evaluate(async ({ src }) => {
    const G = window.__game;
    const { RNG } = await import(`${src}/rng.ts`);
    const { createEnemy } = await import(`${src}/engine/combat/enemies.ts`);
    const { initCombat, playCard, nextCardUid } = await import(`${src}/engine/combat/index.ts`);
    const { getEnemy } = await import(`${src}/data/enemies.ts`);
    const { getCard } = await import(`${src}/data/cards.ts`);
    const rng = new RNG(20260921);
    let c = initCombat(G.getState().player, [createEnemy(getEnemy('cultist'), 0, rng)], rng, 0);
    const strike = { ...getCard('strike_r'), uid: nextCardUid(), upgraded: false, upgradeCount: 0 };
    c = {
      ...c, energy: 99, maxEnergy: 99, hand: [strike],
      enemies: c.enemies.map(e => ({ ...e, block: 4, currentHp: 100, maxHp: 100 })),
    };
    const before = c.enemies[0].currentHp;
    const out = playCard(c, strike.uid, c.enemies[0].uid, G.getState().player, c.relics, rng);
    G.setState({ combat: out, phase: 'combat' });
    return { actual: before - out.enemies[0].currentHp, log: out.combatLog.map(l => l.text) };
  }, { src: SRC });

  await page.waitForTimeout(700);   // 等上一场的淡出残影播完，截图才干净
  // 打开日志面板
  const logBtn = page.locator('[aria-label="切换战斗日志"]');
  if (await logBtn.count() === 0) fail('页面上找不到战斗日志切换按钮');
  else await logBtn.first().click();
  await page.waitForTimeout(700);   // 等上一场的淡出残影播完，截图才干净

  const logLines = await page.evaluate(() => {
    // 面板标题是 <span>战斗日志</span>（不是 div），从它往上找到面板容器再整体读文本
    const title = [...document.querySelectorAll('span')]
      .find(s => s.textContent?.trim() === '战斗日志');
    if (!title) return null;
    const panel = title.closest('div')?.parentElement;
    if (!panel) return null;
    return panel.textContent ?? '';
  });
  await page.screenshot({ path: path.join(shotDir, 'ascsb-damage-log.png') });

  if (logLines === null) fail('日志面板没有渲染出来');
  else {
    const want = '打击 对 邪教徒 造成 2 点伤害';
    const actualOk = dealt.actual === 2;
    const textOk = logLines.includes(want) && !logLines.includes('造成 6 点伤害');
    if (actualOk && textOk) ok(`实际掉血 2 ／ 面板出现「${want}」`);
    else fail(`实际掉血 ${dealt.actual}（应 2）／ 面板${logLines.includes(want) ? '有' : '没有'}「${want}」`
      + `；面板全文：${JSON.stringify(logLines.slice(0, 220))}`);
  }

  // ---- 4. 鸟的飞行：徽章层数 + 被打落后意图变「眩晕」 ----
  console.log('\n=== 鸟的飞行（徽章 + 落地意图）===');
  for (const [asc, want] of [[0, '3'], [17, '4']]) {
    const stacks = await buffStacksFor('byrd', asc);
    await page.waitForTimeout(700);
    const badges = await readBadges();
    const stateOk = stacks.includes(`flying=${want}`);
    const domOk = badges.includes(want);
    const line = `鸟 A${asc}：引擎 ${stacks.join(',')} ／ 徽章 [${badges.join(',')}]`;
    if (stateOk && domOk) ok(`${line} → 飞行 ${want}`);
    else fail(`${line} → 期望飞行 ${want}`);
  }
  {
    // 打 3 次把飞行打落，页面上的意图徽章应变成「眩晕」，飞行徽章应消失
    const dropped = await page.evaluate(async ({ src }) => {
      const G = window.__game;
      const { RNG } = await import(`${src}/rng.ts`);
      const { createEnemy, resolveAttackReactions } = await import(`${src}/engine/combat/enemies.ts`);
      const { initCombat } = await import(`${src}/engine/combat/index.ts`);
      const { getEnemy } = await import(`${src}/data/enemies.ts`);
      const { dealDamageToEnemy } = await import(`${src}/engine/combat/damage.ts`);
      const rng = new RNG(20260921);
      let c = initCombat(G.getState().player, [createEnemy(getEnemy('byrd'), 0, rng)], rng, 0);
      c = { ...c, enemies: c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };
      for (let i = 0; i < 3; i++) {
        const r = dealDamageToEnemy({ ...c.enemies[0] }, 4, { attack: true });
        c = { ...c, enemies: c.enemies.map(e => (e.uid === c.enemies[0].uid ? r.enemy : e)) };
      }
      c = resolveAttackReactions(c, rng);
      G.setState({ combat: c, phase: 'combat' });
      return {
        flying: c.enemies[0].buffs.filter(b => b.id === 'flying').length,
        nextMove: c.enemies[0].nextMoveId,
        intentType: c.enemies[0].intent.type,
      };
    }, { src: SRC });
    await page.waitForTimeout(700);
    const badges = await readBadges();
    await page.screenshot({ path: path.join(shotDir, 'ascsb-byrd-grounded.png') });
    const okAll = dropped.flying === 0 && dropped.nextMove === 'stunned'
      && dropped.intentType === 'stun' && !badges.includes('3');
    const line = `打 3 次后：飞行 buff ${dropped.flying} 个 ／ nextMove=${dropped.nextMove} ／ 意图=${dropped.intentType} ／ 剩余徽章 [${badges.join(',')}]`;
    if (okAll) ok(`${line} → 落地，页面意图已变「眩晕」且飞行徽章消失`);
    else fail(`${line} → 期望落地（无飞行 buff、nextMove=stunned）`);
  }

  if (errors.length > 0) fail(`页面错误：${errors.slice(0, 5).join(' | ')}`);
  else ok('无页面错误');

  console.log(`\n截图目录 → ${shotDir}`);
  console.log(findings.length === 0 ? '\n结果：全部通过' : `\n结果：${findings.length} 项失败`);
  process.exitCode = findings.length === 0 ? 0 : 1;
} catch (err) {
  fail(`脚本异常：${err?.message ?? err}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  dev.kill();
}
