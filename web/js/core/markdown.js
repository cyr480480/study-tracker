/* =========================================================
 * 轻量 Markdown 渲染：给算法题的「题目描述」「解析」排版用
 * 支持：标题（含「一、」式中文小标题）、加粗、行内代码、围栏代码块、
 *       无序/有序列表、引用、表格、分隔线、http(s) 链接；
 * 普通缩进的代码行（以 ; { } 结尾或常见关键字开头）也会折叠成代码块。
 * 所有文本先转义再生成标签，不执行任何 HTML / 脚本。
 * =======================================================*/
import { esc } from './util.js';

function inlineMd(text,videoUrl='') {
  var s = esc(text).replaceAll('\u0000','');
  var codes = [];
  // 行内代码先抽出来，里面的 ** / 链接不再二次解析
  s = s.replace(/`([^`\n]+)`/g, function (_, code) {
    codes.push('<code>' + code + '</code>');
    return '\u0000' + (codes.length - 1) + '\u0000';
  });
  s=s.replace(/(\${1,2})([^$\n\u0000]+?)\1/g,(full,delimiter,tex)=>{
    const kind=delimiter.length===2?'md-math-block':'md-math';
    codes.push('<span class="'+kind+'" data-tex="'+tex+'">'+full+'</span>');
    return '\u0000'+(codes.length-1)+'\u0000';
  });
  const protect=html=>{codes.push(html);return '\u0000'+(codes.length-1)+'\u0000';};
  const restore=value=>value.replace(/\u0000(\d+)\u0000/g,(_,i)=>codes[Number(i)]||'');
  s=s.replace(/!\[([^\]\n\u0000]*)\]\(att:\/\/(att_[a-zA-Z0-9_-]{8,80})\)/g,(_,alt,id)=>
    protect('<img class="md-attachment" data-attachment="'+id+'" alt="'+alt+'">'));
  let group=0;
  s=s.replace(/\{\{(c[1-9]\d*)::([^{}\n]+?)\}\}|==([^=\n]+)==/g,(_,key,value,short)=>{
    const [answer,hint]=(value||short).split('::');
    return protect('<button type="button" class="cloze" data-cloze-group="'+(key||'auto'+(++group))+'" data-cloze-hint="'+(hint||'')+'" aria-expanded="false"><span class="cloze-mask">['+(hint||'…')+']</span><span class="cloze-ans">'+restore(answer)+'</span></button>');
  });
  if(/^https:\/\/www\.bilibili\.com\/video\/(?:BV\w{10}|av\d+)(?:\?|$)/.test(videoUrl)){
    s=s.replace(/(^|[^\d:/])\[?((?:\d{1,2}:)?\d{1,3}:[0-5]\d)\]?(?![\d:])/g,(_,prefix,stamp)=>{
      const link=new URL(videoUrl);
      link.searchParams.set('t',String(stamp.split(':').reduce((v,n)=>v*60+Number(n),0)));
      return prefix+protect('<a class="ts-link" href="'+esc(link.href)+'" target="_blank" rel="noopener">▶ '+stamp+'</a>');
    });
  }
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)\u0000]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s=s.replace(/~~([^~\n]+)~~/g,'<del>$1</del>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return codes[Number(i)] || ''; });
  return s;
}

function splitTableRow(line) {
  var t = line.trim();
  if (t.charAt(0) === '|') t = t.slice(1);
  if (t.charAt(t.length - 1) === '|') t = t.slice(0, -1);
  return t.split('|').map(function (c) { return c.trim(); });
}

function isCodeLine(line) {
  var t = line.trim();
  if (!t||/\{\{c\d+::/.test(t)) return false;
  if (/^(?:\}|\{|\/\/|\/\*|\*\/)/.test(t)) return true;
  if (/[;{}]\s*$/.test(t)) return true;
  if (/^(?:public|private|protected|class|interface|enum|static|final|void|int|long|short|double|float|char|byte|boolean|String|ListNode|TreeNode|var|let|const|function|def|return|if|else|for|while|switch|case|try|catch|new|break|continue)\b/.test(t)) return true;
  return false;
}

function renderMarkdown(src,videoUrl='') {
  var lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  var out = [];
  var para = [];
  var i = 0;

  function flushPara() {
    if (!para.length) return;
    out.push('<p>' + para.map(line=>inlineMd(line,videoUrl)).join('<br>') + '</p>');
    para = [];
  }

  while (i < lines.length) {
    var line = lines[i];

    const detail=line.match(/^:::details\s+(.+)$/);
    if(detail){
      const end=lines.indexOf(':::',i+1);
      if(end>i){
        flushPara();out.push('<details><summary>'+esc(detail[1])+'</summary>'+renderMarkdown(lines.slice(i+1,end).join('\n'),videoUrl)+'</details>');
        i=end+1;continue;
      }
    }
    if (!line.trim()) { flushPara(); i++; continue; }

    if(line.trim()==='$$'){
      const end=lines.findIndex((l,k)=>k>i&&l.trim()==='$$');
      if(end>i){
        flushPara();
        const tex=esc(lines.slice(i+1,end).join('\n'));
        out.push('<div class="md-math-block" data-tex="'+tex+'">$$'+tex+'$$</div>');
        i=end+1;continue;
      }
    }
    // 围栏代码块 ```java ... ```
    var fence = line.match(/^\s*(`{3,})([\w.+-]*)\s*$/);
    if (fence) {
      flushPara();
      var lang = fence[2] || '';
      var buf = [];
      i++;
      while (i < lines.length && lines[i].trim()!==fence[1]) { buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push('<pre><button type="button" class="md-copy" data-act="copy-code">复制</button>' + (lang ? '<span class="md-lang">' + esc(lang) + '</span>' : '') +
        '<code>' + highlightCode(buf.join('\n'),lang) + '</code></pre>');
      continue;
    }

    // Markdown 标题 # ## ### ...
    var h = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) {
      flushPara();
      var lv = h[1].length;
      out.push('<h' + lv + '>' + inlineMd(h[2]) + '</h' + lv + '>');
      i++;
      continue;
    }

    // 「一、」「（一）」式中文小标题（短行才当标题，避免误伤正文）
    if (/^\s*(?:[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)/.test(line) && line.trim().length <= 42) {
      flushPara();
      out.push('<h4>' + inlineMd(line.trim()) + '</h4>');
      i++;
      continue;
    }

    // 分隔线
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushPara();
      out.push('<hr>');
      i++;
      continue;
    }

    // Markdown 表格：| a | b | 下一行 | --- | --- |
    if (/\|/.test(line) && i + 1 < lines.length &&
        /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      flushPara();
      var head = splitTableRow(line);
      var aligns = splitTableRow(lines[i + 1]).map(function (c) {
        if (/^:.*:$/.test(c)) return 'center';
        if (/:$/.test(c)) return 'right';
        return 'left';
      });
      i += 2;
      var rows = [];
      while (i < lines.length && lines[i].trim() && /\|/.test(lines[i])) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      var table = '<div class="md-table-wrap"><table><thead><tr>' +
        head.map(function (c, k) {
          return '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inlineMd(c) + '</th>';
        }).join('') + '</tr></thead>';
      if (rows.length) {
        table += '<tbody>' + rows.map(function (r) {
          return '<tr>' + head.map(function (_, k) {
            return '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inlineMd(r[k] || '') + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';
      }
      table += '</table></div>';
      out.push(table);
      continue;
    }

    // 引用块（可嵌套 Markdown）
    if (/^\s*>\s?/.test(line)) {
      flushPara();
      var q = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        q.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + renderMarkdown(q.join('\n')) + '</blockquote>');
      continue;
    }

    // 无序列表
    if (/^\s*[-*+•]\s+/.test(line)) {
      flushPara();
      var uitems = [];
      while (i < lines.length && /^\s*[-*+•]\s+/.test(lines[i])) {
        uitems.push(lines[i].replace(/^\s*[-*+•]\s+/, ''));
        i++;
      }
      out.push('<ul>' + uitems.map(function (t) {
        const task=t.match(/^\[([ xX])\]\s+(.*)$/);
        if(task)return '<li><input type="checkbox" disabled '+(task[1]===' '?'':'checked')+'>'+inlineMd(task[2],videoUrl)+'</li>';
        return '<li>' + inlineMd(t,videoUrl) + '</li>'; }).join('') + '</ul>');
      continue;
    }

    // 有序列表
    if (/^\s*\d+[\.、)]\s+/.test(line)) {
      flushPara();
      var oitems = [];
      while (i < lines.length && /^\s*\d+[\.、)]\s+/.test(lines[i])) {
        oitems.push(lines[i].replace(/^\s*\d+[\.、)]\s+/, ''));
        i++;
      }
      out.push('<ol>' + oitems.map(function (t) { return '<li>' + inlineMd(t) + '</li>'; }).join('') + '</ol>');
      continue;
    }

    // 没有围栏的代码行：连续的代码行合并成代码块
    if (isCodeLine(line)) {
      var codeLines = [];
      while (i < lines.length && isCodeLine(lines[i])) { codeLines.push(lines[i]); i++; }
      out.push('<pre><code>' + esc(codeLines.join('\n')) + '</code></pre>');
      continue;
    }

    para.push(line);
    i++;
  }

  flushPara();
  return out.join('\n');
}

export {
  renderMarkdown
};

const keywords=new Set('class public private protected static final void new return if else try catch while for switch case const let var function import export from as def pass in and or not true false null none select distinct where order by group having join on left inner insert into values create table update set delete limit count int float double long boolean char string bool struct include namespace using auto throw throws extends implements this async await break continue'.split(' '));
function highlightCode(src,lang){
  if(!/^(java|js|ts|python|py|c|cpp|c\+\+|sql)$/i.test(lang))return esc(src);
  const comment=/^sql$/i.test(lang)?'--':/^py/i.test(lang)?'#':'//';
  const token=new RegExp(comment+'.*|/\\*[\\s\\S]*?\\*/|"(?:\\\\.|[^"\\\\\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\n])*\\x27|\\b\\d+(?:\\.\\d+)?\\b|[a-zA-Z_]\\w*','g');
  let out='',pos=0;
  for(const match of src.matchAll(token)){
    const word=match[0],type=word.startsWith(comment)||word.startsWith('/*')?'comment':
      /^["']/.test(word)?'string':/^\d/.test(word)?'number':keywords.has(word.toLowerCase())?'keyword':/^[A-Z]/.test(word)?'type':'';
    out+=esc(src.slice(pos,match.index))+(type?'<span class="tok-'+type+'">'+esc(word)+'</span>':esc(word));
    pos=match.index+word.length;
  }
  return out+esc(src.slice(pos));
}
