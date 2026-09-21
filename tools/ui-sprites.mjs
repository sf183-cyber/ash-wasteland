// 立绘渲染验证（dev 模式）：把每个高等级敌人摆进真实战斗界面，
// 读 computedStyle 确认它取自 Monster2.png 且裁切坐标与数据一致，并截图留证。
// 运行：node tools/ui-sprites.mjs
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

const PORT = 4177;
const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const baseMatch = viteCfg.match(/base:\s*'([^']*)'/);
const BASE = baseMatch ? baseMatch[1] : '/';
const URL = `http://localhost:${PORT}${BASE}`;
// 页面里 import 源码模块要带 base 前缀（如 /sl/src/data/sprites.ts）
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

  // 立绘数据由页面自己 import（与组件同源），脚本里不再抄一份坐标
  const spec = await page.evaluate(async (src) => {
    const m = await import(`${src}/data/sprites.ts`);
    return {
      entries: Object.entries(m.SPRITE_BOX).map(([id, r]) => ({
        id, sheet: r.sheet, box: r.box,
        filter: r.filter ?? '',
        scale: r.scale ?? 1,
      })),
      sheetFile: m.SHEET_FILE,
    };
  }, SRC);

  // 核对**全部**立绘条目，不只 m2：
  // 立绘会在两张表之间「借调」（如第一幕借 Monster2 的机械蜘蛛、第二幕首领借
  // Monster.png 的机械装甲人形），只测一张表会漏掉借调出去的那一半。
  const all = spec.entries;
  console.log(`\n=== 立绘渲染验证：共 ${all.length} 个框（Monster.png + Monster2.png）===`);

  const batches = [];
  for (let i = 0; i < all.length; i += 3) batches.push(all.slice(i, i + 3));

  let checked = 0;
  const observed = {};
  for (const [bi, batch] of batches.entries()) {
    const ids = batch.map(e => e.id);
    const placed = await page.evaluate(async ({ src, ids }) => {
      const G = window.__game;
      const { RNG } = await import(`${src}/rng.ts`);
      const { getEnemy } = await import(`${src}/data/enemies.ts`);
      const { createEnemy, initCombat } = await import(`${src}/engine/combat/index.ts`);
      const rng = new RNG(2026);
      const st = G.getState();
      const enemies = ids.map(id => {
        const def = getEnemy(id);
        if (!def) throw new Error(`找不到敌人 ${id}`);
        return createEnemy(def, 0, rng);
      });
      G.setState({ combat: initCombat(st.player, enemies, rng, 0), phase: 'combat' });
      return ids.length;
    }, { src: SRC, ids });

    if (placed !== batch.length) fail(`摆场失败：只放进去 ${placed} 只`);
    // 等 React 渲染 + 等上一批的「击败残影」淡出消失
    // （CombatScene 会把消失的敌人保留成 .enemy-dying 残影约 620ms，不过滤会把它们数进来）
    await page.waitForTimeout(900);

    const rendered = await page.evaluate(() => {
      // 立绘层是唯一「内联 width=2048」的 div（素材原尺寸），据此定位；
      // 排除 .enemy-dying 残影节点
      return [...document.querySelectorAll('div')]
        .filter(d => d.style?.backgroundImage && d.offsetWidth === 2048
          && !d.closest('.enemy-dying'))
        .map(d => {
          const crop = d.parentElement;
          const outer = crop?.parentElement;
          return {
            bg: d.style.backgroundImage,
            pos: d.style.backgroundPosition,
            filter: d.style.filter ?? '',
            cropW: crop ? crop.offsetWidth : 0,
            cropH: crop ? crop.offsetHeight : 0,
            outW: outer ? Math.round(outer.offsetWidth) : 0,
            outH: outer ? Math.round(outer.offsetHeight) : 0,
          };
        });
    });

    if (rendered.length !== batch.length) {
      fail(`第 ${bi + 1} 批渲染出 ${rendered.length} 个立绘层，期望 ${batch.length}`);
    }
    for (let k = 0; k < Math.min(rendered.length, batch.length); k++) {
      const got = rendered[k], want = batch[k];
      const [x, y, w, h] = want.box;
      const wantFile = spec.sheetFile[want.sheet];
      if (!got.bg.includes(wantFile)) fail(`${want.id} 的立绘应取自 ${wantFile}，实测 ${got.bg}`);
      if (got.cropW !== w || got.cropH !== h) fail(`${want.id} 裁切尺寸应为 ${w}×${h}，实测 ${got.cropW}×${got.cropH}`);
      // ⚠️ 按**数值**比，不要比字符串：CSS 会把 -0px 规范化成 0px，
      //    而贴在画布左/上边缘的框（如 byrd 的 x=0）就会读出 "0px -1336px"。
      const posNums = String(got.pos).match(/-?\d+/g)?.map(Number) ?? [];
      if (posNums.length < 2 || posNums[0] !== -x || posNums[1] !== -y) {
        fail(`${want.id} background-position 应为 -${x}px -${y}px，实测 ${got.pos}`);
      }
      if (got.outW <= 0 || got.outH <= 0) fail(`${want.id} 占位尺寸为 0，立绘不可见`);
      if (got.filter !== want.filter) fail(`${want.id} 的色调应为「${want.filter}」，实测「${got.filter}」`);
      observed[want.id] = { outW: got.outW, filter: got.filter };
      checked++;
    }

    const shot = path.join(shotDir, `sprites-batch${bi + 1}.png`);
    await page.screenshot({ path: shot });
    console.log(`  批次 ${bi + 1}：${ids.join(' + ')} → ${path.basename(shot)}`);
  }

  // 跨批次复核：同族复用一张立绘时，页面上渲染出来的色调 / 体型必须真的不一样
  // （只比对数据不够 —— filter/scale 有没有被组件用上，只有渲染出来才知道）
  {
    const gang = ['fat_gremlin', 'sneaky_gremlin', 'mad_gremlin', 'shield_gremlin', 'gremlin_wizard'];
    const filters = gang.map(id => observed[id]?.filter ?? '(缺失)');
    if (new Set(filters).size !== filters.length) {
      fail('小鬼帮在页面上色调不是两两不同：'
        + gang.map((id, i) => `${id}=${filters[i] || '无'}`).join('，'));
    } else {
      ok(`小鬼帮 ${gang.length} 只在页面上色调两两不同`);
    }

    for (const trio of [
      ['acid_slime_s', 'acid_slime_m', 'acid_slime_l'],
      ['spike_slime_s', 'spike_slime_m', 'spike_slime_l'],
    ]) {
      const [a, b, c] = trio.map(id => observed[id]?.outW ?? 0);
      if (!(a > 0 && a < b && b < c)) {
        fail(`史莱姆体型没体现出来：${trio.map((id, i) => `${id}=${[a, b, c][i]}px`).join(' / ')}`);
      } else {
        ok(`史莱姆体型递增：${trio.map((id, i) => `${id}=${[a, b, c][i]}px`).join(' < ')}`);
      }
    }
  }

  ok(`${checked} 个立绘的裁切尺寸 / 偏移 / 素材来源全部与 sprites.ts 一致`);

  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name));
  for (const f of Object.values(spec.sheetFile)) {
    if (!loaded.some(n => n.includes(f))) fail(`浏览器没有加载 ${f}（立绘会是空白）`);
    else ok(`${f} 已被浏览器成功加载`);
  }

  if (errors.length > 0) fail(`页面错误：${errors.slice(0, 5).join(' | ')}`);
  else ok('无页面错误');

  console.log(`\n截图 → ${shotDir}`);
  console.log(findings.length === 0 ? '\n结果：全部通过' : `\n结果：${findings.length} 项失败`);
  process.exitCode = findings.length === 0 ? 0 : 1;
} catch (err) {
  fail(`脚本异常：${err?.message ?? err}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  dev.kill();
}
