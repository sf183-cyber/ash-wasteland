import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const executablePath = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';
const url = 'http://127.0.0.1:4197/sl/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--port', '4197', '--strictPort'], { stdio: 'ignore' });

async function placeBattle(page, character) {
  await page.evaluate(async role => {
    const [{ getEnemy }, { createEnemy, initCombat }, { getCard }, { RNG }] = await Promise.all([
      import('/sl/src/data/enemies.ts'), import('/sl/src/engine/combat/index.ts'),
      import('/sl/src/data/cards.ts'), import('/sl/src/rng.ts'),
    ]);
    const game = window.__game;
    game.getState().startGame(role, 0, 'COMBATSTATUS');
    const { player } = game.getState();
    const rng = new RNG(771);
    const enemy = createEnemy(getEnemy('jaw_worm'), 0, rng);
    const other = createEnemy(getEnemy('cultist'), 0, rng);
    const combat = initCombat(player, [enemy, other], rng, 0);
    game.setState({ phase: 'combat', rng, combat: {
      ...combat,
      hand: [{ ...getCard('strike_r'), uid: 'status-test-strike', upgraded: false, upgradeCount: 0 }],
      playerBlock: 42,
      playerBuffs: [{id:'strength',amount:3},{id:'dexterity',amount:-2},{id:'envenom',amount:1}],
      stance: role === 'watcher' ? 'calm' : 'none', mantra: role === 'watcher' ? 6 : 0,
      enemies: [{...combat.enemies[0], currentHp: 30, maxHp: 30, block: 4, intent: {
        type:'attack_defend',damage:7,hits:2,block:5,description:'攻击并格挡。',
      }, buffs:[{id:'weak',amount:2},{id:'poison',amount:12},{id:'artifact',amount:1},{id:'time_warp',amount:0}]}, combat.enemies[1]],
    } });
  }, character);
  await page.locator('.ash-combat').waitFor();
}

async function bounds(page) {
  assert.ok(await page.getByRole('tooltip').evaluate(element => {
    const {left,right,top,bottom}=element.getBoundingClientRect();
    return left >= 7 && right <= innerWidth - 7 && top >= 7 && bottom <= innerHeight - 7;
  }), 'Tooltip extends outside viewport');
}

async function state(page) {
  return page.evaluate(() => {
    const combat = window.__game.getState().combat;
    return [combat.turn, combat.hand.length, combat.energy, combat.enemies[0].currentHp];
  });
}

let browser;
try {
  for (let i=0;i<55;i++) {
    try { if ((await fetch(url,{signal:AbortSignal.timeout(1000)})).ok) break; } catch {}
    if (i===54) throw new Error('Vite not ready');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  browser=await chromium.launch({executablePath});
  for (const [width,height] of [[1280,800],[1024,768],[844,390],[667,375]]) {
    const touch = width < 1280;
    const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch});
    try {
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const activate = locator => touch ? locator.tap({timeout:4000}) : locator.click({timeout:4000});
      await page.goto(url,{waitUntil:'networkidle'});
      await placeBattle(page,'defect');
      const debuff = page.locator('.ash-combat-enemy [data-status-id="poison"]').first();
      const boon=page.locator('[data-status-id="strength"]');
      assert.equal(await debuff.getAttribute('data-tone'),'hazard');
      assert.equal(await boon.getAttribute('data-tone'),'boon');
      const glyphs = await page.locator('.ash-combat [data-status-id] .ash-status-badge-mark svg').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-glyph')));
      assert.ok(new Set(glyphs).size>=8);
      assert.equal(await page.locator('[data-status-id="time_warp"] .ash-status-badge-value').textContent(),'0');
      assert.equal(await page.locator('[data-status-id="artifact"] .ash-status-badge-value').textContent(),'1');
      if (!touch) {
        await debuff.hover();
        await page.getByRole('tooltip').getByText('中毒',{exact:true}).waitFor();
        await bounds(page);
        await page.mouse.move(3,3);
        await page.getByRole('tooltip').waitFor({state:'hidden'});
      }

      await activate(page.locator('.ash-combat-hand button').first());
      await page.locator('.ash-combat-enemy.is-targetable').first().waitFor();
      const before = await state(page);
      await activate(debuff);
      await page.getByRole('tooltip').getByText('中毒',{exact:true}).waitFor();
      await bounds(page);
      assert.deepEqual(await state(page),before,'Pressing a status played the selected card');
      await activate(debuff);
      await page.getByRole('tooltip').waitFor({state:'hidden'});
      await activate(page.locator('[data-status-id="intent-attack_defend"]').first());
      await page.getByRole('tooltip').getByText('攻击与防御',{exact:true}).waitFor();
      assert.ok((await page.getByRole('tooltip').innerText()).includes('5×2'));
      assert.ok(await page.locator('[data-status-id="intent-attack_defend"] .ash-status-badge-secondary svg').count() > 0);
      await bounds(page);
      await page.keyboard.press('Escape');
      await page.getByRole('tooltip').waitFor({state:'hidden'});
      assert.equal(await page.locator('.ash-combat-enemy.is-targetable').count(),2);
      if (!touch) {
        const artifact=page.locator('[data-status-id="artifact"]');
        await artifact.focus();
        await artifact.press('Enter');
        await page.getByRole('tooltip').getByText('神器',{exact:true}).waitFor();
        assert.deepEqual(await state(page),before);
        await page.keyboard.press('Escape');
        await page.getByRole('tooltip').waitFor({state:'hidden'});
      }
      await activate(page.locator('.ash-enemy-select').first());
      assert.equal((await state(page))[1],0);
      const orb = page.locator('[data-status-id="orb-lightning"]');
      await activate(orb);
      await page.getByRole('tooltip').getByText('闪电球',{exact:true}).waitFor();
      assert.match(await page.getByRole('tooltip').innerText(),/被动.*2[\s\S]*引发.*8/);
      await bounds(page);

      await placeBattle(page,'watcher');
      await activate(page.locator('[data-status-id="mantra-meter"]'));
      await page.getByRole('tooltip').getByText('诵经',{exact:true}).waitFor();
      assert.match(await page.getByRole('tooltip').innerText(),/6\/10/);
      await bounds(page);
      if (width === 667) {
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.locator('.sts-seed-input').fill('2');
        await activate(page.locator('[data-character="defect"] .ash-character-name'));
        await activate(page.getByRole('button', { name: '直接出发' }));
        await activate(page.locator('.route-node:not([disabled])').first());
        await activate(page.locator('.ash-route-confirm'));
        await activate(page.getByRole('button', { name: '结束回合' }));
        const might = page.locator('.ash-combat-enemy [data-status-id="strength"]').first();
        await might.waitFor();
        await page.waitForFunction(() => window.__game.getState().combat?.isPlayerTurn);
        assert.equal(await page.locator('.ash-combat-hand button').count(), 5);
        await activate(might);
        await page.getByRole('tooltip').getByText('力量', { exact: true }).waitFor();
        await activate(might);
        await page.evaluate(async () => {
          const { POTIONS } = await import('/sl/src/data/potions.ts');
          const store = window.__game;
          const { player } = store.getState();
          store.setState({ player: { ...player, potions: POTIONS.slice(0, 3) } });
        });
        await activate(might);
        await page.getByRole('tooltip').getByText('力量', { exact: true }).waitFor();
        await bounds(page);
      }
      assert.deepEqual(errors,[]);
      console.log(width+'x'+height,'正负状态、状态层数、意图、能量球、姿态、说明和选敌通过');
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  server.kill();
}
