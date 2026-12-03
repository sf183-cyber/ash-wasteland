import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const executablePath = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';
const suppliedUrl = process.argv[2];
const url = suppliedUrl || 'http://127.0.0.1:4186/sl/';
const server = suppliedUrl ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--port', '4186', '--strictPort'], { stdio: 'ignore' });

async function waitForServer() {
  for (let count = 0; count < 45; count++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('无法访问 ' + url);
}

async function cueFor(page, name) {
  await page.locator('.ash-hero-visual[data-motion="' + name + '"]').waitFor({ timeout: 2500 });
  if (!suppliedUrl) {
    await page.waitForFunction(motion => window.__motionRecords.some(value => value.kind === motion && value.duration > 0), name, { timeout: 2500 });
  }
}

async function motionFixtures(page, activate) {
  let fixtureId = 0;
  const setTurn = async (kind, forceBlock, opts = {}) => {
    await page.evaluate(async ([kind, forceBlock, opts, fixtureId]) => {
      const { getCard } = await import('/sl/src/data/cards.ts');
      const store = window.__game;
      const { combat, player } = store.getState();
      const card = getCard(kind);
      const enemy = combat.enemies[0];
      const move = enemy.def.moves.find(entry => entry.intent.type === 'attack' || entry.intent.type === 'attack_debuff');
      const first = { ...enemy, currentHp: opts.hp ?? 40, maxHp: 40, block: 0, nextMoveId: move.id, intent: move.intent };
      const character = opts.character ?? 'ironclad';
      store.setState({ player: { ...player, character }, combat: {
        ...combat, isPlayerTurn: true, animating: false, cardSelect: null, playerHp: 70, playerBlock: forceBlock ?? 0,
        playerBuffs: [], energy: 3, characterId: character, hand: [{ ...card, uid: 'fixture-' + fixtureId, upgraded: false, upgradeCount: 0 }],
        enemies: opts.two ? [first, { ...first, uid: 'fixture-second', currentHp: 40 }] : [first],
      }, enemyTurn: null });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, [kind, forceBlock, opts, ++fixtureId]);
    await page.waitForFunction(kind => {
      const cards = document.querySelectorAll('.ash-combat-hand [data-card-id]');
      return cards.length === 1 && cards[0].dataset.cardId === kind;
    }, kind, { timeout: 1800 });
  };

  const hand = page.locator('.ash-combat-hand button').first();
  const end = page.getByRole('button', { name: '结束回合' });
  await setTurn('inflame');
  await activate(hand);
  await cueFor(page, 'cast');

  await setTurn('defend_r');
  await activate(hand);
  await cueFor(page, 'guard');

  await setTurn('beam_cell', 0, { two: true, character: 'defect' });
  await activate(hand);
  await activate(page.locator('.ash-combat-enemy.is-targetable').last());
  await page.locator('.ash-hero-visual[data-style="projectile"]').waitFor();
  const bolt = page.locator('.ash-battle-travel[data-form="lightning"][data-flight-target="fixture-second"] > i');
  await bolt.waitFor({ timeout: 1800 });
  assert.ok(await bolt.evaluate(element => getComputedStyle(element.querySelector('b')).clipPath.startsWith('polygon(')));
  assert.equal(await bolt.locator('.ash-lightning-forks').count(), 1);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-hero-pose="release"]')).opacity === '1');
  await page.locator('[data-enemy-uid="fixture-second"] .ash-impact-flare[data-form="lightning"] .ash-electric-ring').waitFor();
  assert.equal(await page.locator('.ash-enemy-art:not([data-enemy-uid="fixture-second"]) .ash-impact-flare[data-form="lightning"]').count(), 0);
  assert.equal(await page.locator('.ash-hero-actor .ash-lunge-trail').count(), 0);

  await setTurn('hyperbeam', 0, { two: true, character: 'defect' });
  await activate(hand);
  await page.waitForFunction(() => document.querySelectorAll('.ash-battle-travel[data-form="lightning"][data-style="wave"]').length === 2);
  await page.waitForFunction(() => document.querySelectorAll('.ash-impact-flare[data-form="lightning"]').length === 2);

  await setTurn('eruption', 0, { character: 'watcher' });
  await page.evaluate(() => {
    const stage = document.querySelector('.ash-combat-stage');
    window.__fireballImpact = false;
    const observer = new MutationObserver(() => {
      if (!stage.querySelector('.ash-impact-flare[data-form="fireball"]')) return;
      window.__fireballImpact = true;
      observer.disconnect();
    });
    observer.observe(stage, { childList: true, subtree: true });
  });
  await activate(hand);
  await activate(page.locator('.ash-combat-enemy.is-targetable').first());
  await page.locator('.ash-battle-travel[data-form="fireball"][data-tone="ember"] > i').waitFor();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-hero-pose="release"]')).opacity === '1');
  assert.equal(await page.locator('.ash-hero-actor .ash-lunge-trail').count(), 0, '观者的喷发原地放出火球');
  await page.waitForFunction(() => window.__fireballImpact, undefined, { timeout: 1800 }).catch(async error => {
    const result = await page.evaluate(() => window.__game.getState().combat.enemies.map(enemy => [enemy.currentHp, enemy.block, enemy.isDead]));
    throw Error('火球未显示命中，目标状态 ' + JSON.stringify(result), { cause: error });
  });

  await setTurn('consecrate', 0, { two: true, character: 'watcher' });
  await activate(hand);
  await page.waitForFunction(() => document.querySelectorAll('.ash-battle-travel[data-form="fireball"][data-style="wave"]').length === 2);
  const fireballs = await page.locator('.ash-battle-travel[data-form="fireball"]').evaluateAll(elements => elements.map(element =>
    [element.dataset.flightTarget, element.querySelectorAll('.ash-fireball-projectile').length]));
  assert.equal(new Set(fireballs.map(([target]) => target)).size, 2);
  assert.ok(fireballs.every(([, count]) => count === 1));
  await page.waitForFunction(() => document.querySelectorAll('.ash-impact-flare[data-form="fireball"]').length === 2);

  await setTurn('dagger_spray', 0, { two: true, character: 'silent' });
  await activate(hand);
  await page.locator('.ash-battle-travel[data-style="wave"][data-form="blade"] > i').first().waitFor({ timeout: 1800 });
  await page.waitForFunction(() => document.querySelectorAll('.ash-enemy-art .ash-impact-flare[data-style="wave"]').length === 2);

  await setTurn('strike_r', 0, { hp: 1, two: true });
  await activate(hand);
  await activate(page.locator('.ash-combat-enemy.is-targetable').first());
  await page.locator('.ash-combat-enemy[data-dying="true"] .ash-impact-flare[data-style="melee"]').waitFor();
  assert.equal(await page.locator('.ash-combat-enemy').first().getAttribute('data-dying'), 'true');
  assert.equal(await page.locator('.ash-combat-enemy').last().locator('.sts-hp-text').innerText(), '40 / 40');
  await page.locator('.ash-combat-enemy[data-dying="true"]').waitFor({ state: 'detached' });

  await setTurn('defend_r', 99);
  await page.evaluate(() => {
    const hero = document.querySelector('.ash-hero-visual');
    window.__shieldSample = false;
    const observer = new MutationObserver(() => {
      if (!hero.querySelector('.ash-impact-flare[data-impact="block"]')) return;
      window.__shieldSample = true;
      observer.disconnect();
    });
    observer.observe(hero, { childList: true, subtree: true });
  });
  await activate(end);
  await page.locator('.ash-enemy-art[data-acting="attack"][data-action-style="melee"]').waitFor();
  const enemyDash = await page.locator('.ash-enemy-actor').first().evaluate(actor => actor.getAnimations()
    .flatMap(animation => animation.effect.getKeyframes()).some(frame => /translate\(-[1-9]\d*\./.test(frame.transform ?? '') || /translate\(-[1-9]\d*px/.test(frame.transform ?? '')));
  assert.ok(enemyDash);
  await cueFor(page, 'parry');
  await page.waitForFunction(() => window.__shieldSample, undefined, { timeout: 1800 });
  await page.waitForFunction(() => window.__game.getState().combat?.isPlayerTurn);

  await setTurn('defend_r', 0);
  await activate(end);
  await cueFor(page, 'hit');
  await page.waitForFunction(() => window.__game.getState().combat?.isPlayerTurn);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setTurn('strike_r');
  await activate(hand);
  await activate(page.locator('.ash-combat-enemy.is-targetable').first());
  await page.locator('.ash-enemy-art .ash-impact-flare[data-style="melee"]').waitFor();
  assert.equal(await page.locator('.ash-combat-stage[data-beat], .ash-hero-actor .ash-lunge-trail').count(), 0);
  assert.equal(await page.locator('.ash-hero-pose').evaluateAll(frames => frames.filter(frame => getComputedStyle(frame).opacity !== '0').length), 0);
  assert.equal(await page.locator('.ash-hero-actor').evaluate(actor => actor.getAnimations().length), 0);
  console.log('近战击杀原位消散、远程、群攻、敌方冲刺、格挡和减弱动态通过');
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ executablePath });
  for (const [width, height, region] of [[1280, 800, 'foundry'], [1024, 768, 'saltworks'], [844, 390, 'saltworks'], [667, 375, 'foundry']]) {
    const touch = width < 1280;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
    try {
      const page = await context.newPage();
      if (!suppliedUrl) await page.addInitScript(() => {
        window.__motionRecords = [];
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          const animation = animate.apply(this, args);
          if (this.classList.contains('ash-hero-actor')) {
            const kind = this.parentElement?.getAttribute('data-motion');
            window.__motionRecords.push({ kind, duration: animation.effect?.getTiming().duration });
          }
          return animation;
        };
      });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => { if (response.status() >= 400 && response.url().includes('/sl/')) errors.push(response.url()); });
      const activate = locator => touch ? locator.tap({ timeout: 5000 }) : locator.click({ timeout: 5000 });
      await page.goto(url, { waitUntil: 'networkidle' });
      assert.match(await page.locator('[data-hero-sprite="ironclad"]').evaluate(el => getComputedStyle(el).backgroundImage), /heroes-longsword/);
      if (width === 1280) {
        await activate(page.locator('.sts-compendium-btn'));
        await activate(page.locator('.sts-compendium-tab-cards'));
        assert.match(await page.locator('.ash-catalog-count').textContent(), /共 363 张/);
        const paints = [];
        const nextPage = page.getByRole('button', { name: '下一页' });
        while (true) {
          paints.push(...await page.locator('.ash-catalog-grid [data-dedicated-art]').evaluateAll(elements => elements.map(element => element.dataset.artwork)));
          if (!await nextPage.isEnabled()) break;
          await activate(nextPage);
        }
        assert.equal(paints.length, 128, '图鉴列出 128 张独立新画作');
        assert.equal(new Set(paints).size, 128);
        await page.locator('.ash-catalog-search input').fill('strike_r');
        assert.equal(await page.locator('.ash-catalog-grid [data-card-id="strike_r"] [data-artwork]').getAttribute('data-artwork'), 'ironclad/0');
        await page.locator('.ash-catalog-search input').fill('bash');
        await activate(page.locator('.ash-catalog-grid [data-card-id="bash"]'));
        await activate(page.locator('.ash-catalog-upgrade .sts-filter-upgraded'));
        assert.ok(await page.locator('.ash-catalog-detail [data-card-upgraded] [data-artwork]').count() > 0);
        await activate(page.locator('.sts-compendium-close'));
      }
      await page.locator('.sts-seed-input').fill('ASHACT1UIPROBE');
      await activate(page.locator('.ash-character-name').first());
      await activate(page.locator('.ash-departure-route[data-region="' + region + '"]'));
      await activate(page.getByRole('button', { name: /精英委托/ }));
      await activate(page.getByRole('button', { name: '确认交易并出发' }));
      assert.equal(await page.locator('.route-map').getAttribute('data-region'), region);
      await page.locator('.route-map-contract').waitFor();

      const glyphs = await page.locator('.route-map-legend [data-room-icon]').evaluateAll(async elements => {
        const styles = elements.map(element => getComputedStyle(element));
        const sources = new Set(styles.map(style => style.backgroundImage));
        const image = new Image();
        image.src = [...sources][0].slice(5, -2);
        await image.decode();
        return {
          types: elements.map(element => element.dataset.roomIcon),
          distinct: new Set(styles.map(style => style.backgroundPosition)).size,
          sourceCount: sources.size,
          ratio: image.naturalWidth / image.naturalHeight,
        };
      });
      assert.deepEqual(glyphs.types, ['monster', 'elite', 'event', 'rest', 'shop', 'treasure', 'boss']);
      assert.deepEqual([glyphs.distinct, glyphs.sourceCount, glyphs.ratio], [7, 1, 2]);

      const chart = page.locator('.route-map-scroll');
      assert.equal(await chart.evaluate(el => el.scrollLeft), 0);
      await activate(page.getByRole('button', { name: '查看首领' }));
      assert.ok(await chart.evaluate(el => el.scrollLeft) > 0);
      const boss = page.locator('.route-node[data-room="boss"]');
      const chartBox = await chart.boundingBox();
      const bossBox = await boss.boundingBox();
      assert.ok(bossBox.x >= chartBox.x && bossBox.x < chartBox.x + chartBox.width);
      const overview = page.getByRole('button', { name: '全幕总览' });
      await activate(overview);
      assert.equal(await overview.getAttribute('aria-pressed'), 'true');
      assert.equal(await chart.evaluate(el => el.scrollWidth), await chart.evaluate(el => el.clientWidth));
      const glyphRects = await chart.locator('.route-node-marker [data-room-icon]').evaluateAll(elements =>
        elements.map(element => {
          const button = element.closest('.route-node');
          const rect = element.getBoundingClientRect();
          return [element.dataset.roomIcon, button.dataset.room, rect.width, rect.height];
        }));
      assert.ok(glyphRects.length && glyphRects.every(([icon, room, width, height]) => icon === room && width >= 20 && width === height));
      await activate(overview);
      await activate(page.getByRole('button', { name: '回到当前位置' }));
      assert.equal(await chart.evaluate(el => el.scrollLeft), 0);
      assert.equal(await page.locator('.route-map').evaluate(el => el.scrollWidth), width);

      const room = page.locator('.route-node:not([disabled])').first();
      assert.ok(await page.locator('.ash-route-confirm').isDisabled());
      await activate(room);
      assert.equal(await room.getAttribute('aria-pressed'), 'true');
      assert.ok(await page.locator('.route-branches').isVisible());
      assert.equal(await page.locator('.route-room-heading [data-room-icon]').getAttribute('data-room-icon'), await room.getAttribute('data-room'));
      assert.ok(await page.locator('.route-map-lines [data-path="preview"]').count() > 3);
      assert.equal(await page.locator('.ash-combat').count(), 0);
      await activate(page.locator('.ash-route-confirm'));
      const end = page.getByRole('button', { name: '结束回合' });
      await end.waitFor();
      assert.equal(await page.locator('.ash-combat-energy span').innerText(), '3');
      assert.equal(await page.locator('.ash-combat-hand button').count(), 5);
      assert.equal(await page.locator('.ash-combat-hand [data-artwork]').count(), 5);
      assert.ok(await page.locator('.ash-enemy-art [data-sprite]').count() > 0);
      await page.reload({ waitUntil: 'networkidle' });
      await activate(page.locator('.sts-resume-btn'));
      await end.waitFor();
      assert.equal(await page.locator('.ash-combat').getAttribute('data-region'), region);

      const attack = page.locator('.ash-combat-hand button').filter({ has: page.locator('[data-card-type="attack"] .card-name', { hasText: /^打击$/ }) }).first();
      if (!await attack.count()) {
        await activate(end);
        await attack.waitFor({ timeout: 6000 });
      }
      await activate(attack);
      const enemy = page.locator('.ash-combat-enemy.is-targetable').first();
      const health = enemy.locator('.sts-hp-text');
      const before = parseInt(await health.textContent(), 10);
      const estimate = parseInt((await enemy.locator('.ash-target-forecast').innerText()).match(/\d+/)[0], 10);
      await enemy.evaluate(target => {
        const stage = target.closest('.ash-combat-stage');
        const hero = stage.querySelector('.ash-hero-visual');
        const art = target.querySelector('.ash-enemy-art');
        const heroBox = hero.getBoundingClientRect();
        const enemyBox = art.getBoundingClientRect();
        const uid = art.dataset.enemyUid;
        const observer = new MutationObserver(() => {
          if (stage.dataset.beat !== 'approach') return;
          const frames = hero.querySelector('.ash-hero-actor').getAnimations().flatMap(animation => animation.effect.getKeyframes());
          const translations = frames.map(frame => Number((frame.transform ?? '').match(/translate\(([\d.]+)px,/)?.[1] ?? 0));
          const snap = JSON.parse(localStorage.getItem('sts_run')).state.combat;
          const pose = name => hero.querySelector('[data-hero-pose="' + name + '"]');
          const windup = pose('windup').getAnimations().flatMap(animation => animation.effect.getKeyframes());
          const follow = pose('follow-through').getAnimations().flatMap(animation => animation.effect.getKeyframes());
          window.__meleeSample = {
            shownHp: parseInt(target.querySelector('.sts-hp-text').textContent, 10),
            savedHp: snap.enemies.find(enemy => enemy.uid === uid)?.currentHp ?? 0,
            distance: Math.max(...translations),
            gap: enemyBox.left + enemyBox.width / 2 - (heroBox.left + heroBox.width / 2),
            armedWindup: windup.some(frame => frame.opacity === '1' && frame.offset < .4),
            armedFollow: follow.some(frame => frame.opacity === '1' && frame.offset > .5),
            poseArt: getComputedStyle(pose('follow-through')).backgroundImage,
          };
          observer.disconnect();
        });
        observer.observe(stage, { attributes: true, attributeFilter: ['data-beat'] });
      });
      await activate(enemy);
      await cueFor(page, 'attack');
      await page.locator('.ash-enemy-art .ash-impact-flare[data-style="melee"]').first().waitFor({ timeout: 1800 });
      const sample = await page.evaluate(() => window.__meleeSample);
      assert.equal(sample?.shownHp, before, '冲刺中先显示接触前血量');
      assert.equal(sample.savedHp, before - estimate, '出牌时立即保存伤害结算');
      assert.ok(sample.distance > sample.gap * .43 && sample.distance < sample.gap, '位移抵达实际目标前方');
      assert.ok(sample.armedWindup && sample.armedFollow, '长剑有独立蓄势和下劈姿势');
      assert.match(sample.poseArt, /heroes-longsword/);
      assert.equal(before - parseInt(await page.locator('.ash-combat-enemy .sts-hp-text').first().textContent(), 10), estimate);
      await page.waitForFunction(() => document.querySelector('.ash-combat-stage').dataset.beat === undefined
        && getComputedStyle(document.querySelector('.ash-hero-actor')).transform === 'none');

      if (!suppliedUrl && width === 1280) await motionFixtures(page, activate);
      else {
        await activate(end);
        await page.locator('.ash-enemy-art[data-acting]').first().waitFor({ timeout: 2800 });
      }
      assert.deepEqual(errors, []);
      console.log(width + 'x' + height, region, '开局、委托、续玩、出牌、敌人动作通过');
    } finally {
      await context.close();
    }
  }
  console.log(suppliedUrl ? '线上操作验证通过' : '四视口与攻击、技能、格挡、挡住、受击动画通过');
} finally {
  await browser?.close();
  server?.kill();
}
