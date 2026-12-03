import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('E:/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const executablePath = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';
const url = 'http://127.0.0.1:4193/sl/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--port', '4193', '--strictPort'], { stdio: 'ignore' });

let browser;
try {
  for (let i = 0; i < 45; i++) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) break; } catch {}
    if (i === 44) throw new Error('Vite 没有就绪');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({ executablePath });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/sl/')) failures.push(response.url());
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  const manifest = await page.evaluate(async () => {
    const { SPRITE_BOX, SHEET_FILE, SHEET_SIZE } = await import('/sl/src/data/sprites.ts');
    const { CARD_ART_FILES } = await import('/sl/src/data/cardArt.ts');
    await Promise.all([...Object.values(SHEET_FILE), ...Object.values(CARD_ART_FILES).map(file => 'ash-visual/' + file)].map(async file => {
      const image = new Image();
      image.src = '/sl/img/' + file;
      await image.decode();
      if (image.naturalWidth <= 0 || image.naturalHeight <= 0) throw new Error('资源无法解码 ' + file);
    }));
    return { sprites: SPRITE_BOX, files: SHEET_FILE, size: SHEET_SIZE };
  });

  const ids = Object.keys(manifest.sprites);
  for (let start = 0; start < ids.length; start += 3) {
    const group = ids.slice(start, start + 3);
    await page.evaluate(async group => {
      const [{ getEnemy }, { createEnemy, initCombat }, { RNG }] = await Promise.all([
        import('/sl/src/data/enemies.ts'), import('/sl/src/engine/combat/index.ts'), import('/sl/src/rng.ts'),
      ]);
      const game = window.__game;
      game.getState().startGame('ironclad', 0, 'VISUAL-GROUP');
      const { player } = game.getState();
      const rng = new RNG(818);
      game.setState({ combat: initCombat(player, group.map(id => createEnemy(getEnemy(id), 0, rng)), rng), rng, phase: 'combat' });
    }, group);
    await page.waitForFunction(expected => [...document.querySelectorAll('.ash-combat-enemy [data-sprite-layer]')]
      .map(layer => layer.getAttribute('data-sprite-layer')).join(',') === expected.join(','), group);
    const positions = await page.locator('.ash-combat-enemy [data-sprite-layer]').evaluateAll(elements =>
      elements.map(el => ({ id: el.getAttribute('data-sprite-layer'), url: el.style.backgroundImage, pos: el.style.backgroundPosition,
        width: el.parentElement.clientWidth, height: el.parentElement.clientHeight, displayed: el.closest('[data-sprite]').clientHeight > 0 })));
    for (const position of positions) {
      const sprite = manifest.sprites[position.id];
      const [x, y, w, h] = sprite.box;
      assert.deepEqual([position.width, position.height], [w, h], position.id + ' crop');
      assert.deepEqual(position.pos.match(/-?\d+/g).map(Number), [0-x, 0-y], position.id + ' offset');
      assert.ok(position.url.includes(manifest.files[sprite.sheet]), position.id + ' source');
      assert.ok(position.displayed, position.id + ' visible');
    }
  }
  assert.deepEqual(failures, []);
  console.log(ids.length + ' 张怪物立绘均在实际战斗组件中加载，所有怪物和卡牌图集解码成功。');
} finally {
  await browser?.close();
  server.kill();
}
