// 受创反馈的页面级验证：屏幕震动 / 场景淡入**真的在浏览器里播了**，
// 且时长与 constants/anim.ts 一致（只比数据不够，得看 element.getAnimations()）。
// 运行：node tools/ui-fx.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(toolsDir, '..');
const PORT = 4181;
const viteCfg = (await import('node:fs')).readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const BASE = (viteCfg.match(/base:\s*'([^']*)'/) ?? ['', '/'])[1];
const URL = `http://localhost:${PORT}${BASE}`;
const SRC = `${BASE.replace(/\/$/, '')}/src`;

const findings = [];
const fail = (m) => { console.log('  ✗ ' + m); findings.push(m); };
const ok = (m) => console.log('  ✓ ' + m);

const waitForServer = async (url, ms = 25000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* 等 */ }
    await new Promise(r => setTimeout(r, 400));
  }
  return false;
};

const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

// 读某一刻根容器上正在播的动画（只取最新的那条 —— 上一条可能还没播完）
const readAnims = () => page.evaluate(() => {
  const el = document.querySelector('div[style*="safe-area-inset-left"]');
  if (!el) return null;
  return el.getAnimations()
    .slice()
    .sort((a, b) => (b.startTime ?? 0) - (a.startTime ?? 0))
    .map(a => {
      const kf = (a.effect && a.effect.getKeyframes) ? a.effect.getKeyframes() : [];
      const props = new Set();
      for (const k of kf) for (const key of Object.keys(k)) props.add(key);
      return {
        duration: a.effect?.getTiming?.().duration ?? -1,
        props: [...props].filter(p => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)),
      };
    });
});

/** 等上一条动画播完，避免读到残留（踩过：轻震读到了还在播的重震） */
const settle = (ms) => page.waitForTimeout(ms + 120);

try {
  if (!(await waitForServer(URL))) throw new Error('vite dev 服务未启动');
  await page.goto(URL, { waitUntil: 'networkidle' });
  if (!(await page.evaluate(() => !!window.__game))) throw new Error('没有 window.__game');

  const anim = await page.evaluate(async (src) => {
    const m = await import(`${src}/constants/anim.ts`);
    return { heavy: m.ANIM.screenShakeHeavyMs, light: m.ANIM.screenShakeLightMs, scene: m.ANIM.sceneEnterMs };
  }, SRC);
  console.log(`\n=== 受创反馈页面验证（anim.ts: 重震 ${anim.heavy}ms / 轻震 ${anim.light}ms / 淡入 ${anim.scene}ms）===`);

  // 锚定常量本身：脚本先钉住 anim.ts 的值，再用它比对实际渲染时长
  const expect = { heavy: 380, light: 220, scene: 180 };
  for (const k of ['heavy', 'light', 'scene']) {
    if (anim[k] !== expect[k]) fail(`anim.ts 的 ${k} 应为 ${expect[k]}ms（与脚本锚定值一致），实测 ${anim[k]}`);
  }
  if (!findings.length) ok('anim.ts 的三个时长与脚本锚定值一致');

  // ---- 重震 ----
  await page.evaluate(() => window.__game.setState({ screenShake: { token: 101, heavy: true } }));
  await page.waitForTimeout(70);
  const heavy = await readAnims();
  const h = heavy?.find(a => a.props.includes('transform'));
  if (!h) fail('重震：根容器上找不到 transform 动画（震动没播）');
  else if (h.duration !== anim.heavy) fail(`重震时长应为 ${anim.heavy}ms，实测 ${h.duration}`);
  else ok(`重震已播放，时长 ${h.duration}ms，关键帧属性 ${h.props.join('/')}`);

  // ---- 轻震 ----
  await settle(anim.heavy);
  await page.evaluate(() => window.__game.setState({ screenShake: { token: 102, heavy: false } }));
  await page.waitForTimeout(70);
  const light = await readAnims();
  const l = light?.find(a => a.props.includes('transform'));
  if (!l) fail('轻震：根容器上找不到 transform 动画');
  else if (l.duration !== anim.light) fail(`轻震时长应为 ${anim.light}ms，实测 ${l.duration}`);
  else ok(`轻震已播放，时长 ${l.duration}ms`);

  // ---- 场景淡入（用一次真实阶段切换：角色选择 → 地图）----
  await settle(anim.light);
  await page.evaluate(() => window.__game.getState().startGame('ironclad', 0, 'FX-PROBE'));
  await page.waitForTimeout(60);
  const fade = await readAnims();
  const f = fade?.find(a => a.props.includes('opacity'));
  if (!f) fail('场景淡入：切换阶段后根容器上没有 opacity 动画');
  else if (f.duration !== anim.scene) fail(`淡入时长应为 ${anim.scene}ms，实测 ${f.duration}`);
  else ok(`场景淡入已播放（角色选择 → 地图），时长 ${f.duration}ms`);

  if (errors.length) fail(`页面错误：${errors.slice(0, 3).join(' | ')}`);
  else ok('无页面错误');

  console.log(findings.length === 0 ? '\n结果：全部通过' : `\n结果：${findings.length} 项失败`);
  process.exitCode = findings.length === 0 ? 0 : 1;
} catch (err) {
  fail('脚本异常：' + (err?.message ?? err));
  process.exitCode = 1;
} finally {
  await browser.close();
  dev.kill();
}
