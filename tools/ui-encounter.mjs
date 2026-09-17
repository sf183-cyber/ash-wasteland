// 一次性验证：确认遭遇组在真实页面里生效（截图 + 多次开局对比）
// 产物落项目外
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
const shotDir = path.join(path.resolve(root, '..'), '.workbuddy', path.basename(root), 'shots');
fs.mkdirSync(shotDir, { recursive: true });

const PORT = 5201;
const URL = `http://localhost:${PORT}/sl/`;

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

let server;
async function main() {
  console.log('启动 vite dev...');
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], {
    cwd: root, stdio: 'ignore',
  });
  if (!await waitForServer(URL)) { console.log('dev server 未就绪'); return; }

  const { chromium } = require(PLAYWRIGHT_CORE);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });

  // 反复开局 → 进第 1 场战斗，记录敌人组合，验证 Easy Pool 生效
  const runs = await page.evaluate(async () => {
    const g = window.__game;
    const out = [];
    for (let i = 0; i < 8; i++) {
      g.getState().startGame('ironclad', 0, 'ENC' + i);
      await new Promise(r => setTimeout(r, 120));
      const map = g.getState().map;
      const startY = Math.max(...map.nodes.map(n => n.y));
      const first = map.nodes.find(n => n.y === startY);
      g.getState().visitNode(first.id);
      await new Promise(r => setTimeout(r, 260));
      const s = g.getState();
      out.push({
        seed: 'ENC' + i,
        phase: s.phase,
        combatsThisAct: s.combatsThisAct,
        tag: s.lastEncounterTag,
        enemies: (s.combat?.enemies ?? []).map(e => e.def.name),
      });
    }
    return out;
  });

  console.log('\n前 8 局的首场遭遇（Act1 前 3 场应来自 Easy Pool）：');
  for (const r of runs) {
    console.log(`  ${r.seed}: ${r.enemies.join(' + ')}  [combats=${r.combatsThisAct} tag=${r.tag}]`);
  }

  // 截图第一场
  await page.evaluate(async () => {
    const g = window.__game;
    g.getState().startGame('ironclad', 0, 'SHOT1');
    await new Promise(r => setTimeout(r, 150));
    const map = g.getState().map;
    const startY = Math.max(...map.nodes.map(n => n.y));
    g.getState().visitNode(map.nodes.find(n => n.y === startY).id);
    await new Promise(r => setTimeout(r, 500));
  });
  const shot = path.join(shotDir, 'encounter-act1-easy.png');
  await page.screenshot({ path: shot });
  console.log('\n截图 →', shot);
  console.log('页面错误:', errs.length ? errs.slice(0, 3).join(' | ') : '无');

  await browser.close();
}

main().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(() => { if (server) server.kill(); });
