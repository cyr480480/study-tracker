import {attachmentBlob} from '../attachments.js';
import { download } from '../backup.js';
/* =========================================================
 * Obsidian 同步 · ZIP 打包下载
 *   store 模式手写 ZIP（无第三方库），给不支持直接写目录的浏览器兜底
 * =======================================================*/
import { toast, todayStr, nowMs } from '../../core/util.js';
import { obs, saveObs } from './state.js';
import { obsModuleRoot } from './format.js';
import { obsBuild } from './build.js';
import { obsWrapGenerated } from './conflict.js';
import { renderObsidian } from './view.js';

var obsCrcTable = null;
function obsCrc32(bytes) {
  if (!obsCrcTable) {
    obsCrcTable = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      obsCrcTable[i] = c >>> 0;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var n = 0; n < bytes.length; n++) crc = (obsCrcTable[(crc ^ bytes[n]) & 0xFF] ^ (crc >>> 8)) >>> 0;
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function obsZip(entries) {
  var enc = new TextEncoder();
  var chunks = [], central = [], offset = 0;
  entries.forEach(function (e) {
    var nameBytes = enc.encode(e.name);
    var data = e.content instanceof Uint8Array ? e.content : enc.encode(e.content);
    var crc = obsCrc32(data);
    var local = new Uint8Array(30 + nameBytes.length);
    var dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true);
    dv.setUint16(8, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    chunks.push(local, data);

    var cd = new Uint8Array(46 + nameBytes.length);
    var cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);

    offset += local.length + data.length;
  });
  var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
  var eocd = new Uint8Array(22);
  var ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob(chunks.concat(central, [eocd]), { type: 'application/zip' });
}

async function obsDownloadZip() {
  var root = obsModuleRoot();
  // 压缩包同样带生成区标记，解压后继续手写也能被下次同步保护。
  var entries = obsBuild().map(function (f) { return { name: root + '/' + f.path, content: obsWrapGenerated(f.content) }; });
  const images=new Set();
  for(const entry of entries)entry.content=entry.content.replace(/!\[[^\]]*\]\(att:\/\/(att_[a-f0-9]{64})\)/g,(_,id)=>{
    images.add(id);return '![[附件/'+id+'.webp]]';
  });
  if(images.size){

    try{
      for(const id of images)entries.push({name:root+'/附件/'+id+'.webp',content:new Uint8Array(await (await attachmentBlob(id)).arrayBuffer())});
    }catch{toast('附件缺失，未导出，请联网重试','err');return;}
  }
  var blob = obsZip(entries);
  var name = root + '-obsidian-' + todayStr() + '.zip';
  if (!download(name, blob)) return;
  obs.lastSync = nowMs();
  saveObs();
  toast('已生成 ' + entries.length + ' 篇笔记的压缩包，解压到仓库即可', 'ok');
  renderObsidian();
}

export { obsCrc32, obsZip, obsDownloadZip };
