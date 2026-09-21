// 立绘「名字 ↔ 画面」对照图（dev 工具，不是断言）
//
// 用途：把 sprites.ts 里某个坐标表的每个具名框**裁出来并标上 key**，拼成一张对照图，
//       逐格核对「名字对应的到底是不是那张画」。
//
// 为什么需要它：这件事纯文本断言查不出来 —— 「框在图内」「框不重叠」「具名框全部用上」
// 在名字配错坐标时**全是绿的**。第一版 M3_BOX 就把行 0/1/2 各错位了一圈，单元断言
// 全过、页面截图也"看着有图"，只有把裁切结果按 key 标出来才看得出来。
// 另外连通域分析的输出是**按 y 再按 x 排序**的，不是行优先阅读顺序，照编号对名字必错。
//
// 运行：node tools/sprite-contact-sheet.mjs [导出名] [输出png]
//   默认导出名 M3_BOX、输出到工作区 .workbuddy/<项目>/shots/sprite-contact-<导出名>.png
import { createRequire } from 'node:module';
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

const exportName = process.argv[2] ?? 'M3_BOX';
const out = process.argv[3] ?? path.join(shotDir, `sprite-contact-${exportName}.png`);

const spritesTs = path.join(root, 'src', 'data', 'sprites.ts');
const src = fs.readFileSync(spritesTs, 'utf8');

// 该导出名所在表用哪张图：M1_BOX→Monster.png、M2_BOX→Monster2.png、M3_BOX→Monster3.png
const sheetOf = { M1_BOX: 'Monster.png', M2_BOX: 'Monster2.png', M3_BOX: 'Monster3.png' };
const sheetName = sheetOf[exportName];
if (!sheetName) throw new Error(`未知的导出名 ${exportName}（可选：${Object.keys(sheetOf).join(' / ')}）`);
const sheetPath = path.join(root, 'public', 'img', sheetName);

const seg = src.match(new RegExp(`export const ${exportName}[\\s\\S]*?\\n\\};`))?.[0];
if (!seg) throw new Error(`sprites.ts 里找不到 export const ${exportName}`);
const entries = [...seg.matchAll(/^\s+(\w+):\s+\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]/gm)]
  .map(m => ({ key: m[1], box: [+m[2], +m[3], +m[4], +m[5]] }));
console.log(`${exportName}: ${entries.length} 个框（素材 ${sheetName}）`);

const b64 = fs.readFileSync(sheetPath).toString('base64');

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1500, height: 1200 } });
await page.setContent('<html><body style="margin:0;background:#101820"></body></html>');

const dataUrl = await page.evaluate(async ({ b64, entries }) => {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = `data:image/png;base64,${b64}`; });

  const CELL = 330, PAD = 8, LABEL = 34;
  const cols = 4, rows = Math.ceil(entries.length / cols);
  const cv = document.createElement('canvas');
  cv.width = cols * (CELL + PAD) + PAD;
  cv.height = rows * (CELL + PAD + LABEL) + PAD;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#101820';
  ctx.fillRect(0, 0, cv.width, cv.height);

  entries.forEach((e, i) => {
    const cx = PAD + (i % cols) * (CELL + PAD);
    const cy = PAD + Math.floor(i / cols) * (CELL + PAD + LABEL);
    const [x, y, w, h] = e.box;
    const s = Math.min(CELL / w, CELL / h);
    const dw = w * s, dh = h * s;
    // 棋盘底，方便看透明区
    for (let yy = 0; yy < CELL; yy += 16) for (let xx = 0; xx < CELL; xx += 16) {
      ctx.fillStyle = ((xx / 16 + yy / 16) % 2 === 0) ? '#2a3440' : '#1d2530';
      ctx.fillRect(cx + xx, cy + yy, 16, 16);
    }
    ctx.drawImage(img, x, y, w, h, cx + (CELL - dw) / 2, cy + (CELL - dh) / 2, dw, dh);
    ctx.fillStyle = '#ffe08a';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(e.key, cx + 4, cy + CELL + 24);
    ctx.fillStyle = '#8fa8c0';
    ctx.font = '15px monospace';
    ctx.fillText(`x=${x} y=${y}`, cx + 4, cy + CELL + LABEL - 4);
  });
  return cv.toDataURL('image/png');
}, { b64, entries });

fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
console.log('对照图 → ' + out);
console.log('提示：逐格核对「标签 vs 画面」。连通域分析的输出按 y 再按 x 排序，' +
  '不要按输出编号去对名字。');
await browser.close();
