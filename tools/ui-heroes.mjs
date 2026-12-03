import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const executablePath = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';
const suppliedUrl = process.argv[2];
const url = suppliedUrl || 'http://127.0.0.1:4195/sl/';
const server = suppliedUrl ? null : spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4195', '--strictPort'], { stdio: 'ignore' });

const cases = [
  { width: 1280, height: 800, hero: 'ironclad', strike: 'strike_r', pose: 'heroes-longsword' },
  { width: 1024, height: 768, hero: 'silent', strike: 'strike_g', pose: 'heroes-daggers' },
  { width: 844, height: 390, hero: 'defect', strike: 'strike_defect', pose: 'heroes-casting', form: 'lightning' },
  { width: 667, height: 375, hero: 'watcher', strike: 'strike_w', pose: 'heroes-casting', form: 'fireball' },
];

async function waitForServer() {
  for (let attempt = 0; attempt < 45; attempt++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 225));
  }
  throw new Error('无法打开 ' + url);
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ executablePath });
  for (const { width, height, hero, strike, pose, form } of cases) {
    const touch = width < 1280;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const failures = [];
      page.on('pageerror', error => failures.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400 && response.url().includes('/sl/')) failures.push(response.url());
      });
      const activate = locator => touch ? locator.tap() : locator.click();
      await page.goto(url, { waitUntil: 'networkidle' });
      const sprites = page.locator('.ash-roster-portrait [data-hero-sprite]');
      assert.deepEqual(await sprites.evaluateAll(elements => elements.map(element => element.dataset.heroSprite)), cases.map(entry => entry.hero));
      const art = await sprites.evaluateAll(elements => Promise.all(elements.map(async element => {
        const { backgroundImage, backgroundPosition } = getComputedStyle(element);
        const image = new Image();
        image.src = backgroundImage.match(/url\(["']?(.*?)["']?\)$/)[1];
        await image.decode();
        return { id: element.dataset.heroSprite, src: image.src, width: image.naturalWidth, height: image.naturalHeight, backgroundPosition };
      })));
      assert.match(art[0].src, /heroes-longsword/);
      for (const portrait of art) assert.deepEqual([portrait.width, portrait.height], [1024, 1024]);
      assert.equal(new Set(art.map(({ src, backgroundPosition }) => src + ' ' + backgroundPosition)).size, 4);

      await page.locator('.sts-seed-input').fill('HEROART7');
      await activate(page.locator('[data-character="' + hero + '"] .ash-character-name'));
      await activate(page.getByRole('button', { name: '直接出发' }));
      await activate(page.locator('.route-node:not([disabled])').first());
      await activate(page.locator('.ash-route-confirm'));
      const combatSprite = page.locator('.ash-combat-player [data-hero-sprite="' + hero + '"]');
      await combatSprite.waitFor();
      const battleSource = await combatSprite.evaluate(element => getComputedStyle(element).backgroundImage);
      assert.ok(battleSource.includes(art.find(entry => entry.id === hero).src));

      const strikeCard = page.locator('.ash-combat-hand button').filter({ has: page.locator('[data-card-id="' + strike + '"]') }).first();
      const endTurn = page.getByRole('button', { name: '结束回合' });
      for (let turn = 0; !await strikeCard.count() && turn < 3; turn++) {
        await activate(endTurn);
        await page.waitForFunction(() => !document.querySelector('.sts-end-turn-btn')?.disabled);
      }
      await activate(strikeCard);
      const target = page.locator('.ash-enemy-select').first();
      const targetUid = await target.evaluate(button => button.closest('[data-enemy-uid]').dataset.enemyUid);
      const hpBefore = await target.evaluate(button => button.closest('.ash-combat-enemy').querySelector('.sts-hp-text').textContent);
      if (form) await target.evaluate((button, kind) => {
        const victim = button.closest('[data-enemy-uid]');
        window.__castContact = null;
        const observer = new MutationObserver(() => {
          const impact = victim.querySelector('.ash-impact-flare[data-form="' + kind + '"]');
          if (!impact) return;
          const hp = victim.closest('.ash-combat-enemy')?.querySelector('.sts-hp-text')?.textContent;
          const flash = impact.getBoundingClientRect();
          window.__castContact = { hp, visible: flash.width > 0 && flash.height > 0 };
          observer.disconnect();
        });
        observer.observe(victim, { childList: true, subtree: true });
      }, form);
      await activate(target);
      await page.locator('.ash-hero-visual[data-motion="attack"]').waitFor();
      if (form) {
        const flight = page.locator('.ash-battle-travel[data-form="' + form + '"][data-flight-target="' + targetUid + '"][data-traced]');
        const path = await flight.evaluate(async element => {
          const stage = element.closest('.ash-combat-stage');
          const source = stage.querySelector('.ash-hero-visual').getBoundingClientRect();
          const enemy = stage.querySelector('[data-enemy-uid="' + element.dataset.flightTarget + '"]');
          const destination = enemy.getBoundingClientRect();
          const box = element.getBoundingClientRect();
          const dx = parseFloat(element.style.getPropertyValue('--fight-dx'));
          const dy = parseFloat(element.style.getPropertyValue('--fight-dy'));
          const endX = box.x + dx;
          const endY = box.y + dy;
          const projectile = element.querySelector('.ash-fireball-projectile');
          const segment = projectile ?? element.querySelector('.ash-lightning-bolt');
          const animation = segment.getAnimations()[0];
          const frames = animation.effect.getKeyframes();
          const hp = enemy.closest('.ash-combat-enemy').querySelector('.sts-hp-text').textContent;
          const sample = projectile && await new Promise(resolve => {
            const waitForFlight = () => {
              const progress = animation.effect.getComputedTiming().progress;
              if (!element.isConnected || progress === null || progress > .95) { resolve(null); return; }
              if (progress < .48) { requestAnimationFrame(waitForFlight); return; }
              const center = projectile.getBoundingClientRect();
              const fraction = (progress - .24) / .76;
              resolve({
                error: Math.hypot(center.x - box.x - dx * fraction, center.y - box.y - dy * fraction),
                rise: Math.abs(dy),
              });
            };
            requestAnimationFrame(waitForFlight);
          });
          return {
            startsAtHero: box.x > source.x + source.width / 2 && box.x < source.right && box.y > source.top && box.y < source.bottom,
            endsAtEnemy: endX > destination.left && endX < destination.right && endY > destination.top && endY < destination.bottom,
            duration: animation.effect.getTiming().duration,
            states: frames.map(frame => frame.transform ?? frame.clipPath),
            hp, sample,
            forks: element.querySelectorAll('.ash-lightning-forks').length,
            projectiles: element.querySelectorAll('.ash-fireball-projectile').length,
          };
        });
        assert.ok(path.startsAtHero && path.endsAtEnemy, '轨迹从角色出手处准确连到受击者');
        assert.ok(path.duration >= 390);
        assert.ok(new Set(path.states.filter(Boolean)).size > 1, '轨迹沿正确方向展开');
        assert.equal(path.hp, hpBefore, '轨迹飞行过程中保持受击前血量');
        if (form === 'fireball') {
          assert.equal(path.projectiles, 1);
          assert.ok(path.sample?.rise > 10 && path.sample.error < 2, '火球在斜线轨迹上准确对齐火尾与目标');
        } else {
          assert.equal(path.forks, 1);
        }
        assert.equal(await page.locator('.ash-hero-actor .ash-lunge-trail').count(), 0);
      }
      const action = form ? 'cast' : 'swing';
      const poseNames = form ? ['charge', 'release'] : ['windup', 'follow-through'];
      const frames = await page.locator('.ash-hero-frames[data-action="' + action + '"] [data-hero-pose]').evaluateAll((elements, names) => elements
        .filter(element => names.includes(element.dataset.heroPose))
        .map(element => {
          const css = getComputedStyle(element);
          return [css.backgroundImage, css.backgroundPosition, css.animationName];
        }), poseNames);
      assert.equal(frames.length, 2);
      assert.notEqual(frames[0][1], frames[1][1]);
      for (const [src, , animation] of frames) {
        assert.ok(src.includes(pose));
        assert.match(animation, form ? /^ash-caster-/ : /^ash-swing-/);
      }
      if (form) {
        await page.waitForFunction(() => window.__castContact !== null);
        const contact = await page.evaluate(() => window.__castContact);
        assert.ok(contact.visible, '目标位置渲染了受击效果');
        assert.notEqual(contact.hp, hpBefore, '命中后显示扣血');
      }
      assert.ok(await combatSprite.isVisible());
      assert.deepEqual(failures, []);
      console.log(width + 'x' + height, hero, '四个选角立绘解码、战斗立绘及攻击动作通过');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server?.kill();
}
