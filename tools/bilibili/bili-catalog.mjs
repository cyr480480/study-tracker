// 可选的 Windows 目录工具。仅请求公开视频元数据，不需要登录或启动本地服务。
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

async function readVideo() {
  if (process.argv[2]) return process.argv[2];
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try { return await input.question('粘贴 B 站完整视频链接、BV 号或 av 号，按回车：'); }
  finally { input.close(); }
}

function loadVideo(text) {
  const bv = text.match(/BV([0-9a-z]{10})(?![0-9a-z])/i);
  const av = text.match(/av([0-9]{1,18})(?![0-9])/i);
  if (!bv && !av) throw new Error('未找到视频编号。短链请先在浏览器中打开，再复制完整链接。');
  const key = bv ? 'bvid=BV' + bv[1] : 'aid=' + av[1];
  console.log('正在获取公开目录…');
  const url = 'https://api.bilibili.com/x/web-interface/view?' + key;
  const raw = execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl',
    ['-q', '--silent', '--show-error', '--fail', '--max-time', '20', '--compressed', url],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  const { code, message, data } = JSON.parse(raw);
  if (code !== 0 || !Array.isArray(data?.pages) || !data.pages.length) throw new Error(message || '未取得选集');
  if (!/^BV[0-9A-Za-z]{10}$/.test(data.bvid) || (bv ? data.bvid !== 'BV' + bv[1] : String(data.aid) !== av[1])) {
    throw new Error('返回的视频编号不匹配，已取消保存。');
  }
  const pages = data.pages.map(({page, part, duration}) => ({page, part, durationSec: Number.isInteger(duration) && duration>0 && duration<=86400 ? duration : 0}));
  if (pages.some((p, i) => p.page !== i + 1 || typeof p.part !== 'string' || !p.part.trim()) ||
      (data.videos && pages.length !== data.videos)) throw new Error('返回的课时不完整，请稍后重试。');
  return { bvid: data.bvid, aid: String(data.aid), title: data.title, pages };
}

function writeCatalog(data) {
  const dir = fileURLToPath(new URL('../local-bili/', import.meta.url));
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, data.bvid + '.json');
  fs.writeFileSync(out, JSON.stringify(data, null, 2), 'utf8');
  const catalogs = [data];
  for (const file of fs.readdirSync(dir)) {
    if (!/^BV[0-9A-Za-z]{10}\.json$/.test(file) || file === data.bvid + '.json') continue;
    try {
      const item = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (item.bvid + '.json' === file && item.pages?.length) catalogs.push(item);
    } catch { console.warn('已跳过无效目录', file); }
  }
  // file:// 无法 fetch 本地 JSON。缓存只写入编码后的数据，不执行接口返回内容。
  const encoded = Buffer.from(JSON.stringify(catalogs)).toString('base64');
  fs.writeFileSync(path.join(dir, 'catalog.js'), "window.__studyCatalogs = '" + encoded + "';\n");
  console.log(data.title, '· 共', data.pages.length, '节');
  console.log('已保存到', out);
  console.log('打开云端学习打卡，在课程库的 B 站导入窗口选择上面的 JSON 文件。');
}

try { writeCatalog(loadVideo(await readVideo())); }
catch (err) {
  console.error(err.status ? 'B 站目录请求失败，请稍后重试或手动粘贴目录。' : err.message);
  process.exitCode = 1;
}
