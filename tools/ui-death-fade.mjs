// 视觉验证：敌人被击败时的淡出消散动画
// 用 dev server（__game 钩子只在 DEV 下暴露）+ 本机 Chromium 连拍截图。
// 运行：node tools/ui-death-fade.mjs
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

const PORT = 5199;
const BASE = '/sl/';
const URL = `http://localhost:${PORT}${BASE}`;

const findings = [];
// 立即打印：脚本中途 return 时也要能看到失败原因
const fail = (m) => { console.log('  ✗ ' + m); findings.push(['FAIL', m]); };
const ok = (m) => console.log('  ✓ ' + m);

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

let preview;
async function main() {
  if (!fs.existsSync(CHROME)) { fail(`找不到 Chromium：${CHROME}`); return; }

  console.log('启动 vite dev...');
  preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], {
    cwd: root, stdio: 'ignore',
  });
  if (!await waitForServer(URL)) { fail('dev server 未就绪'); return; }
  console.log('服务就绪：' + URL);

  const { chromium } = require(PLAYWRIGHT_CORE);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });

  await page.goto(URL, { waitUntil: 'networkidle' });

  // 开一局并直入战斗，把敌人打到 1 血
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    if (!g) return { error: '__game 钩子不可用（需 dev 模式）' };
    const st = g.getState();
    st.startGame('ironclad');
    // 等一帧让 store 生效
    await new Promise(r => setTimeout(r, 100));
    const s2 = g.getState();
    return { phase: s2.phase, hasMap: !!s2.map };
  });
  if (setup.error) { fail(setup.error); await browser.close(); return; }
  console.log('开局：phase=' + setup.phase);

  // 走到一个战斗节点并进入战斗。
  // 地图模型：node.type 是 monster/elite/boss/rest/shop/event/treasure；
  // 首层（y=START_ROW）任意节点可进，之后只能走 current.edges。
  // 这里优先挑起始行里的 monster 节点，拿不到就沿边 BFS 找最近的 monster。
  const entered = await page.evaluate(async () => {
    const g = window.__game;
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const st0 = g.getState();
    const map = st0.map;
    if (!map) return { error: 'map 为空，startGame 未生效' };

    const byId = new Map(map.nodes.map(n => [n.id, n]));
    // 起始行 = y 最大的一行（y = 距 Boss 行数，START_ROW=15 是最下面那层）
    const startY = Math.max(...map.nodes.map(n => n.y));
    const frontier = map.nodes.filter(n => n.y === startY);
    if (frontier.length === 0) return { error: `找不到起始行（y=${startY}）` };

    // BFS 找最近的 monster 节点，记录路径
    const queue = frontier.map(n => [n]);
    const seen = new Set(frontier.map(n => n.id));
    let path = null;
    while (queue.length) {
      const p = queue.shift();
      const tail = p[p.length - 1];
      if (tail.type === 'monster') { path = p; break; }
      for (const eid of tail.edges ?? []) {
        if (seen.has(eid)) continue;
        const nxt = byId.get(eid);
        if (!nxt) continue;
        seen.add(eid);
        queue.push([...p, nxt]);
      }
    }
    if (!path) return { error: 'BFS 找不到 monster 节点' };

    // 沿路径逐节点访问，中途遇到非战斗节点直接跳过它的分支继续走
    // （本局首次访问必定是起始行，之后严格按 edges，所以顺序访问即可）
    const walked = [];
    for (const n of path) {
      const cur = g.getState();
      if (cur.phase !== 'map') break;
      g.getState().visitNode(n.id);
      await sleep(280);
      const after = g.getState();
      walked.push(`${n.id}:${n.type}->${after.phase}`);
      if (after.phase === 'combat' && after.combat) {
        return {
          phase: after.phase,
          enemies: after.combat.enemies.length,
          nodeType: n.type,
          nodeId: n.id,
          walked,
        };
      }
    }
    return {
      error: `路径走完仍未进入战斗：${walked.join(', ')}（phase=${g.getState().phase}）`,
    };
  });
  if (entered.error) { fail(entered.error); await browser.close(); return; }
  console.log('进入战斗：phase=' + entered.phase + ' 敌人=' + entered.enemies
    + ` （节点 ${entered.nodeId}/${entered.nodeType}，走过 ${entered.walked.length} 步）`);
  if (entered.phase !== 'combat') { fail('未进入战斗阶段'); await browser.close(); return; }

  // 把第一个敌人血量压到 2，便于一击必杀
  const pre = await page.evaluate(() => {
    const g = window.__game;
    const st = g.getState();
    const c = st.combat;
    return { names: c.enemies.map(e => e.def.name), hp: c.enemies.map(e => e.currentHp) };
  });
  console.log('敌人：' + pre.names.join(' / ') + '  血量=' + pre.hp.join(','));

  await page.evaluate(() => {
    const g = window.__game;
    g.setState({
      combat: {
        ...g.getState().combat,
        enemies: g.getState().combat.enemies.map(e => ({ ...e, currentHp: 2 })),
      },
    });
  });
  await page.waitForTimeout(300);

  // 逐张打出攻击牌，制造击杀
  const killInfo = await page.evaluate(async () => {
    const g = window.__game;
    const before = g.getState().combat.enemies.length;
    let played = 0;
    for (let i = 0; i < 12; i++) {
      const st = g.getState();
      if (!st.combat || st.combat.enemies.length < before) break;
      const atk = st.combat.hand.find(c => c.type === 'attack' && c.target !== 'none');
      if (!atk) { st.endPlayerTurn(); await new Promise(r => setTimeout(r, 700)); continue; }
      const tgt = st.combat.enemies.find(e => e.currentHp > 0);
      st.playCardFromHand(atk.uid, tgt?.uid ?? null);
      played++;
      await new Promise(r => setTimeout(r, 60));
    }
    const after = g.getState().combat?.enemies.length ?? 0;
    return { before, after, played };
  });
  console.log(`击杀尝试：出牌 ${killInfo.played} 张，敌人 ${killInfo.before} → ${killInfo.after}`);

  // ---- 核心验证：击杀瞬间连拍，检查残影元素是否存在且带淡出动画 ----
  const probe = await page.evaluate(async () => {
    const g = window.__game;
    const sample = async (label) => {
      const ghosts = document.querySelectorAll('.enemy-dying');
      return {
        label,
        ghosts: ghosts.length,
        animation: ghosts[0] ? getComputedStyle(ghosts[0]).animationName : null,
        duration: ghosts[0] ? getComputedStyle(ghosts[0]).animationDuration : null,
        opacity: ghosts[0] ? getComputedStyle(ghosts[0]).opacity : null,
      };
    };
    const st = g.getState();
    // 若还没死人，再压血并补刀
    const samples = [];
    samples.push(await sample('当前'));

    if (document.querySelectorAll('.enemy-dying').length === 0 && st.combat) {
      // 把所有敌人压到 1 血再打一张
      g.setState({
        combat: {
          ...g.getState().combat,
          enemies: g.getState().combat.enemies.map(e => ({ ...e, currentHp: 1 })),
        },
      });
      await new Promise(r => setTimeout(r, 80));
      const s2 = g.getState();
      const atk = s2.combat.hand.find(c => c.type === 'attack');
      if (atk) {
        const tgt = s2.combat.enemies.find(e => e.currentHp > 0);
        s2.playCardFromHand(atk.uid, tgt?.uid ?? null);
        await new Promise(r => setTimeout(r, 40));
        samples.push(await sample('击杀后 40ms'));
      }
    }
    return samples;
  });

  console.log('残影探针：');
  for (const s of probe) {
    console.log(`  [${s.label}] 残影数=${s.ghosts} 动画=${s.animation} 时长=${s.duration} opacity=${s.opacity}`);
  }

  const hit = probe.find(s => s.ghosts > 0 && s.animation === 'enemy-death-fade');
  if (hit) {
    ok(`淡出残影出现，动画 enemy-death-fade，时长 ${hit.duration}`);
  } else {
    fail('未捕获到带 enemy-death-fade 动画的残影元素');
  }

  // 连拍几张，肉眼可查。
  // 关键：单敌人局里「第一次击杀＝战斗结束」，战斗会被清空，残影来不及看。
  // 所以这里用真实的 spawnEnemies 造一场多敌人遭遇战，只杀一只，另一只留着。
  const staged = await page.evaluate(async () => {
    const g = window.__game;
    const lab = window.__lab;
    if (!lab?.spawnEnemies) return { error: '__lab.spawnEnemies 不可用' };
    const s = g.getState();
    if (!s.combat) return { error: '当前不在战斗中' };

    // 反复生成直到拿到 ≥2 只的遭遇战（普通战 Act1 是 1~2 只）
    let enemies = [];
    for (let i = 0; i < 20; i++) {
      const rng = { int: (a, b) => a + Math.floor(Math.random() * (b - a + 1)),
                    pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
                    chance: (p) => Math.random() < p };
      const got = lab.spawnEnemies('monster', 1, rng, 0);
      if (got.length >= 2) { enemies = got; break; }
    }
    if (enemies.length < 2) return { error: '20 次都没生成出 ≥2 只的遭遇战' };

    const combat = { ...g.getState().combat, enemies, actingEnemyUid: null };
    g.setState({ combat, phase: 'combat' });
    await new Promise(r => setTimeout(r, 120));
    return { names: enemies.map(e => e.def.name), count: enemies.length };
  });
  if (staged.error) { fail(staged.error); await browser.close(); return; }
  ok(`已布好 ${staged.count} 只敌人：${staged.names.join(' / ')}`);

  // 只杀第一只：压到 1 血，打一张单体攻击牌
  const struck = await page.evaluate(async () => {
    const g = window.__game;
    const setHp = (uid, hp) => {
      const st = g.getState();
      g.setState({
        combat: {
          ...st.combat,
          enemies: st.combat.enemies.map(e => (e.uid === uid ? { ...e, currentHp: hp } : e)),
        },
      });
    };
    const s0 = g.getState();
    const first = s0.combat.enemies[0];
    setHp(first.uid, 1);
    await new Promise(r => setTimeout(r, 80));

    const s1 = g.getState();
    const atk = s1.combat.hand.find(c => c.type === 'attack');
    if (!atk) { s1.endPlayerTurn(); await new Promise(r => setTimeout(r, 900)); }
    const s2 = g.getState();
    const atk2 = s2.combat?.hand.find(c => c.type === 'attack');
    if (!atk2) return { error: '手上没有攻击牌，无法补刀' };
    s2.playCardFromHand(atk2.uid, first.uid);
    await new Promise(r => setTimeout(r, 30));
    const after = g.getState();
    return {
      before: s2.combat.enemies.length,
      after: after.combat?.enemies?.length ?? 0,
      ghosts: document.querySelectorAll('.enemy-dying').length,
      phase: after.phase,
    };
  });
  if (struck.error) { fail(struck.error); await browser.close(); return; }
  console.log(`  只杀一只：敌人 ${struck.before} → ${struck.after}，残影 ${struck.ghosts} 个，phase=${struck.phase}`);

  for (let i = 0; i < 6; i++) {
    const p = path.join(shotDir, `death-fade-${i}.png`);
    await page.screenshot({ path: p });
    const n = await page.evaluate(() => document.querySelectorAll('.enemy-dying').length);
    console.log(`  截图 ${i}（+${i * 110}ms）：残影 ${n} 个 → ${p}`);
    await page.waitForTimeout(110);
  }

  if (pageErrors.length) fail('页面错误：' + pageErrors.slice(0, 3).join(' | '));
  else ok('无页面错误');

  await browser.close();

  console.log('\n=== 淡出动画验证 ===');
  if (findings.length === 0) console.log('  全部通过');
  else for (const [lv, m] of findings) console.log(`  [${lv}] ${m}`);
  process.exitCode = findings.some(f => f[0] === 'FAIL') ? 1 : 0;
}

main().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(() => { if (preview) preview.kill(); });
