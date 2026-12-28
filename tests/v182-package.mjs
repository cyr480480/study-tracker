// 生成 V18.4 独立部署包 report.tar.gz（与 V18 交付结构一致：dist/.openai + dist/server/index.js）。
// 用法：node tests/v182-package.mjs <输出路径>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve('.');
const out = path.resolve(process.argv[2] || '../report.tar.gz');
fs.mkdirSync(path.dirname(out), { recursive: true });
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'v182-package-'));
try {
const dist = path.join(staging, 'dist');
fs.mkdirSync(path.join(dist, '.openai/drizzle'), { recursive: true });
fs.mkdirSync(path.join(dist, 'server'), { recursive: true });
fs.copyFileSync(path.join(ROOT, '.openai/hosting.json'), path.join(dist, '.openai/hosting.json'));
const migrations = fs.readdirSync(path.join(ROOT, 'drizzle')).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
for (const f of migrations) fs.copyFileSync(path.join(ROOT, 'drizzle', f), path.join(dist, '.openai/drizzle', f));
const worker = path.join(ROOT, 'dist/server/index.js');
if (!fs.existsSync(worker)) throw new Error('请先执行 npm run build');
fs.copyFileSync(worker, path.join(dist, 'server/index.js'));
// Windows tar 会把 "D:\..." 当成远程主机语法，因此用相对文件名 + cwd，再复制到目标路径。
const tar = spawnSync('tar', ['-czf', 'report.tar.gz', 'dist'], { cwd: staging, encoding: 'utf8' });
if (tar.status !== 0) throw new Error('打包失败：' + tar.stderr);
fs.copyFileSync(path.join(staging, 'report.tar.gz'), out);
const bytes = fs.readFileSync(out);
const list = spawnSync('tar', ['-tzf', 'report.tar.gz'], { cwd: staging, encoding: 'utf8' }).stdout.trim().split('\n');
console.log(JSON.stringify({ out, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), migrations, entries: list }, null, 2));
} finally {
fs.rmSync(staging, { recursive: true, force: true });

}
