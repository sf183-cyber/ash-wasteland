// 战斗构成验证（dev 模式）：用**真实的生成路径**（store.spawnEnemiesWithMeta）
// 摆出三场「开局同场」战斗，数渲染出来的敌人立绘层数并截图留证。
//   · 第一幕哨兵精英 → 3 只同场（中间那只起手相反）
//   · 第三幕爬虫法师 → 法师 + 2 匕首
//   · 第三幕觉醒者   → 觉醒者 + 2 邪教徒
// 运行：node tools/ui-fight.mjs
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

const PORT = 4178;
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

// 三场战斗：[标题, 节点类型, 幕, 目标敌人 id, 期望全队 id, 截图名]
const SCENES = [
  ['第一幕 · 哨兵（精英）', 'elite', 1, 'sentry', ['sentry', 'sentry', 'sentry'], 'fight-sentries.png'],
  ['第三幕 · 爬虫法师（精英）', 'elite', 3, 'reptomancer', ['reptomancer', 'dagger', 'dagger'], 'fight-reptomancer.png'],
  ['第三幕 · 觉醒者（首领）', 'boss', 3, 'awakened_one', ['awakened_one', 'cultist', 'cultist'], 'fight-awakened.png'],
];

const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`));

try {
  if (!(await waitForServer(URL))) throw new Error('vite dev 服务未启动');
  await page.goto(URL, { waitUntil: 'networkidle' });
  if (!(await page.evaluate(() => !!window.__game))) throw new Error('dev 模式下没有 window.__game');

  console.log('\n=== 战斗构成：真实生成路径 + 页面渲染核对 ===');

  for (const [title, nodeType, act, wantFirst, wantIds, shotName] of SCENES) {
    const placed = await page.evaluate(async ({ src, nodeType, act, wantFirst }) => {
      const G = window.__game;
      const S = await import(`${src}/store.ts`);
      const { RNG } = await import(`${src}/rng.ts`);
      const { initCombat } = await import(`${src}/engine/combat/index.ts`);
      const rng = new RNG(31337);
      // 反复抽样直到抽到目标敌人（精英/首领池是随机的）
      let enemies = null;
      for (let i = 0; i < 600 && !enemies; i++) {
        const s = S.spawnEnemiesWithMeta(nodeType, act, rng, 0, {});
        if (s.enemies[0]?.def.id === wantFirst) enemies = s.enemies;
      }
      if (!enemies) return null;
      G.setState({
        combat: initCombat(G.getState().player, enemies, rng, 0),
        phase: 'combat',
      });
      return {
        ids: G.getState().combat.enemies.map(e => e.def.id),
        firstMoves: G.getState().combat.enemies.map(e => e.nextMoveId),
      };
    }, { src: SRC, nodeType, act, wantFirst });

    if (!placed) { fail(`${title}：600 次抽样都没抽到 ${wantFirst}`); continue; }
    await page.waitForTimeout(500);

    const rendered = await page.evaluate(() => {
      // 立绘层 = 内联 width=2048 的 div（素材原尺寸）；排除击败淡出的残影
      return [...document.querySelectorAll('div')]
        .filter(d => d.style?.backgroundImage && d.offsetWidth === 2048
          && !d.closest('.enemy-dying'))
        .length;
    });

    const line = `${title}：引擎 ${placed.ids.join(' + ')} ／ 页面渲染 ${rendered} 只`;
    const idsOk = placed.ids.join('+') === wantIds.join('+');
    const renderOk = rendered === wantIds.length;
    // 哨兵精英战额外核对起手顺序：中间那只必须不一样
    const orderOk = wantFirst !== 'sentry'
      || (placed.firstMoves[0] === 'bolt' && placed.firstMoves[1] === 'beam' && placed.firstMoves[2] === 'bolt');

    if (idsOk && renderOk && orderOk) ok(line);
    else fail(`${line}（期望 ${wantIds.join(' + ')}，起手 ${placed.firstMoves.join('/')}）`);

    const shot = path.join(shotDir, shotName);
    await page.screenshot({ path: shot });
    console.log(`    截图 → ${path.basename(shot)}`);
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
