// 无头模拟运行器：用项目自带的 rolldown 把 TS 引擎打包成 ESM，再交给 Node 执行。
// 不依赖 ts-node/tsx/esbuild，零新增安装。
// 用法：node tools/run-sim.mjs [sim.ts 文件名]
import { rolldown } from 'rolldown';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(toolsDir, '..');
const entryName = process.argv[2] || 'sim.ts';
const entry = path.join(toolsDir, entryName);
// 编译缓存写到工作区 .workbuddy 下，项目目录保持干净
const outDir = path.join(path.resolve(projectRoot, '..'), '.workbuddy', path.basename(projectRoot), 'build');

if (!fs.existsSync(entry)) {
  console.error(`[run-sim] 找不到入口: ${entry}`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, entryName.replace(/\.ts$/, '.mjs'));

const bundle = await rolldown({
  input: entry,
  cwd: projectRoot,
  platform: 'node',
  resolve: { extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'] },
  // 引擎是纯函数，不碰 DOM；把外部依赖留空即可
  external: [],
});

await bundle.write({
  file: outFile,
  format: 'esm',
  sourcemap: false,
});

await bundle.close();

const mod = await import(pathToFileURL(outFile).href);
if (typeof mod.default === 'function') {
  await mod.default();
}
