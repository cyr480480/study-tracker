import { createHash } from 'node:crypto';
// 将无依赖前端与同步 API 打成一个 Worker。
// 默认用 esbuild 打包并压缩（仅开发依赖）；未安装 esbuild 或传入 --raw 时退回原样拼接，保证零依赖环境也能构建。
import fs from 'node:fs';
import path from 'node:path';

const raw = process.argv.includes('--raw');
const read = name => fs.readFileSync(name, 'utf8');
const assets = {};
const add = (name, content) => { assets['/' + name] = content; };

async function loadEsbuild() {
  if (raw) return null;
  try { return await import('esbuild'); }
  catch { return null; }
}

const esbuild = await loadEsbuild();
const styles = fs.readdirSync('web/css').filter(n=>n.endsWith('.css')).sort();
if(read('web/styles.css').replaceAll('\r','').trim()!==styles.map(n=>'@import "./css/'+n+'";').join('\n')){
  throw Error('web/styles.css 与 web/css 不一致，请按文件名顺序更新导入列表');
}
const css = styles
  .map(n=>read('web/css/'+n)).join('\n');
add('index.html', read('web/index.html'));
add('sw.js', read('web/sw.js'));
add('manifest.webmanifest', read('web/manifest.webmanifest'));
for (const size of [192, 512]) add('icon-' + size + '.png', fs.readFileSync('web/icon-' + size + '.png', 'base64'));
// 浏览器按需加载的本地依赖（无 CDN）：SQLite WASM 以 gzip+base64 保存，Worker 请求时解压；其余为静态 JS。
// 公式资源作为独立私有路由打包，浏览器只在遇到公式时读取。
for(const name of ['katex.min.js','katex.min.css'])add('vendor/katex/'+name,read('web/vendor/katex/'+name));
for(const name of fs.readdirSync('web/vendor/katex/fonts').sort()){
  if(name.endsWith('.woff2'))add('vendor/katex/fonts/'+name,fs.readFileSync('web/vendor/katex/fonts/'+name).toString('base64'));
}
for (const file of fs.readdirSync('web/vendor').sort()) {
  const full = 'web/vendor/' + file;
  if (file.endsWith('.wasm.gz')) add('vendor/' + file.slice(0, -3), fs.readFileSync(full).toString('base64'));
  else if (file.endsWith('.js') || file.endsWith('.mjs')) add('vendor/' + file, fs.readFileSync(full, 'utf8'));
}

const requiredScripts=new Set();
if (esbuild) {
  // 前端：以 main.js 为入口做代码分割打包，动态 import 的题解数据仍按需加载。
  const outdir = 'dist/client';
  fs.rmSync(outdir, { recursive: true, force: true });
  const bundled=await esbuild.build({
    metafile:true,
    entryPoints: ['web/js/main.js'],
    outdir,
    bundle: true,
    splitting: true,
    format: 'esm',
    target: ['es2020'],
    charset: 'utf8',
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
    entryNames: '[name]-[hash]',
    chunkNames: 'chunk-[hash]'
  });
  // 只把主入口的静态依赖列为离线启动必需资源，动态模块允许稍后补齐。
  const outputs=bundled.metafile.outputs;
  function markStatic(file){
    const url='/js/'+path.basename(file);
    if(requiredScripts.has(url))return;
    requiredScripts.add(url);
    for(const dep of outputs[file].imports)if(dep.kind==='import-statement')markStatic(dep.path);
  }
  markStatic(Object.keys(outputs).find(file=>outputs[file].entryPoint==='web/js/main.js'));
  const files = fs.readdirSync(outdir).filter(file => file.endsWith('.js')).sort();
  for (const file of files) add('js/' + file, fs.readFileSync(path.join(outdir, file), 'utf8'));
  add('styles.css', (await esbuild.transform(css, { loader: 'css', charset: 'utf8', minify: true, legalComments: 'none' })).code);
  console.log('前端已打包压缩：' + files.length + ' 个文件（' + files.join('、') + '）');
} else {
  function include(name) {
    const file = 'web/' + name;
    if (fs.statSync(file).isDirectory()) {
      for (const child of fs.readdirSync(file)) include(name + '/' + child);
    } else if (name.endsWith('.js')) {
      add(name, read(file));
    }
  }
  include('js');
  add('shared/merge-engine.js',read('shared/merge-engine.js'));
  add('styles.css', css);
  console.log(raw ? '--raw：前端按原样拼接' : '未安装 esbuild：前端按原样拼接（npm install 后可启用打包压缩）');
}


add('js/core/search/index.js',read('web/js/core/search/index.js'));
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,16);
if(esbuild){
  const main=Object.keys(assets).find(p=>p.startsWith('/js/main-'));
  const style='/styles-'+hash(assets['/styles.css'])+'.css';
  assets[style]=assets['/styles.css'];
  assets['/js/main.js']=assets[main];
  assets['/index.html']=assets['/index.html'].replace('js/main.js',main.slice(1)).replace('styles.css',style.slice(1));
}
const boot=assets['/index.html'].match(/<script>([\s\S]*?)<\/script>/);
add('js/boot.js',boot[1]);
assets['/index.html']=assets['/index.html'].replace(boot[0],'<script src="js/boot.js"></script>');
const buildId=hash(JSON.stringify(assets));
const files=Object.keys(assets).filter(p=>!['/index.html','/sw.js'].includes(p)&&!(esbuild&&['/js/main.js','/styles.css'].includes(p)));
const core=files.filter(p=>p==='/js/boot.js'||p.startsWith('/styles')||requiredScripts.has(p)||
  (!esbuild&&(/\.(m?js)$/.test(p)&&!p.includes('/katex/')&&!/hot-lessons|hot-diagrams|anki-package/.test(p))));
add('sw-manifest.json',JSON.stringify({buildId,files,core}));
assets['/sw.js']=assets['/sw.js'].replaceAll('__BUILD_ID__',buildId);
fs.mkdirSync('dist/server',{recursive:true});
fs.writeFileSync('dist/.assets.mjs','export const assets='+JSON.stringify(assets)+';\n');
// raw 仅支持本项目的具名导入。每个模块独立作用域，递归解析相对依赖。
function rawBundle(){
  const ids=new Map(),output=[];
  function visit(file){
    if(ids.has(file))return ids.get(file);
    const id='mod'+ids.size;
    ids.set(file,id);
    const names=[];
    const code=read(file).replace(/^import \{([^}]+)\} from '([^']+)';/gm,(_,keys,src)=>
      'const {'+keys+'}='+visit(path.resolve(path.dirname(file),src))+';')
      .replace(/^export \{([^}]+)\};/gm,(_,keys)=>{names.push(keys);return '';})
      .replace(/^export ((?:async )?function|const|class) (\w+)/gm,(_,type,name)=>{names.push(name);return type+' '+name;})
      .replace(/^export default /m,'return ');
    output.push('const '+id+'=(()=>{\n'+code+'\nreturn {'+names.join(',')+'};})();');
    return id;
  }
  const entry=visit(path.resolve('worker.js'));
  return output.join('\n')+'\nexport default '+entry+';';
}
const worker=esbuild?(await esbuild.build({entryPoints:['worker.js'],bundle:true,write:false,
  format:'esm',target:'es2022',charset:'utf8',minify:true,legalComments:'none'})).outputFiles[0].text:rawBundle();
fs.writeFileSync(path.resolve('dist/server/index.js'), worker);
console.log('Worker 已构建，包含 ' + Object.keys(assets).length + ' 个前端资源，' +
  (Buffer.byteLength(worker) / 1024).toFixed(0) + ' KB' + (esbuild ? '（已压缩）' : '（未压缩）'));
