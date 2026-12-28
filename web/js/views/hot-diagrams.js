/* Hot 100 固定样例的可视化。第 0 帧展示输入，后续帧与讲解中的核心语句对应。
 * 坐标和指针直接描述数据结构，演示不依赖中文说明文字，也不读取用户提交的代码。 */
import { esc } from '../core/util.js';

function lessonDiagram(no, step) {
  var s = step;
  var n = Number(no);
  var rowId = 0;

  function at(values) { return values[Math.min(s, values.length-1)]; }
  function tokens(a) { return Array.isArray(a) ? a : a.split(' '); }
  function marks(indices, names) {
    var map = {};
    tokens(indices).forEach(function (idx, i) {
      if (idx === '-' || idx < 0) return;
      var label = names ? tokens(names)[i] : '';
      map[idx] = map[idx] ? map[idx] + '·' + label : label;
    });
    return map;
  }
  function chips(...values) {
    return '<div class="lv-chips">' + values.map(function (v) {
      return '<span>' + esc(v) + '</span>';
    }).join('') + '</div>';
  }
  // 两个指针重合或分开时仍各自移动，标签不会因合并变成另一个对象。
  function pointers(id, names, separator) {
    if (!names) return '<em></em>';
    return '<em>' + names.split('·').map(function (name) {
      return '<span data-motion="ptr-' + id + '-' + esc(name) + '">' + esc(name) + '</span>';
    }).join(separator) + '</em>';
  }
  function strip(data, selected, names, kind, span, title) {
    var values = tokens(data);
    var mark = marks(selected == null ? [] : selected, names);
    var id = rowId++;
    var count = {};
    var label = title ? '<div class="lv-caption">' + esc(title) + '</div>' : '';
    return label + '<div class="lv-line lv-' + (kind || 'array') + '">' + values.map(function (v,i) {
      var k = id + '-' + v;
      count[k] = (count[k] || 0) + 1;
      var active = i in mark;
      var inRange = span && i >= span[0] && i <= span[1];
      var key = k + '-' + count[k];
      var pointer = mark[i] || '';
      var arrow = kind === 'chain' && i ? '<span class="lv-arrow">→</span>' : '';
      return arrow + '<div class="lv-item' + (active ? ' focus' : '') + (inRange ? ' range' : '') + '">' +
        (kind === 'chain' || kind === 'plain' || kind === 'stack' ? '' : '<small>' + i + '</small>') +
        '<b data-motion="' + esc(key) + '">' + esc(v) + '</b>' +
        (names ? pointers(id, pointer, '·') : '') + '</div>';
    }).join('') + '</div>';
  }
  function row(values, positions, names) {
    return strip(values, at(positions), names);
  }
  function windowRow(data, positions, names) {
    var p = at(positions);
    return strip(data, p, names || 'l r', 'array', p);
  }
  function chain(data, indices, labels) {
    return strip(data, indices, labels, 'chain');
  }
  function pile(data, title) {
    var a = tokens(data);
    return strip(a, [a.length-1], '', 'stack', null, title);
  }
  function board(data, select, cols, trail) {
    var list = tokens(data);
    var cur = marks(select);
    var past = marks(trail || []);
    return '<div class="lv-grid' + (cols>=4?' compact':'') + '" style="--cols:' + cols + '">' + list.map(function (v,i) {
      return '<b class="' + (i in cur ? 'focus' : i in past ? 'range' : '') + '" data-motion="grid-' + i + '">' + esc(v) + '</b>';
    }).join('') + '</div>';
  }
  function bars(values, marked, levels) {
    var a = tokens(values);
    var high = Math.max.apply(null, a);
    var m = marks(marked);
    return '<div class="lv-bars">' + a.map(function (v,i) {
      var h = Number(v) * 84 / high;
      var water = levels ? levels[i] * 84 / high : 0;
      return '<div class="lv-col' + (i in m ? ' focus' : '') + '"><div style="height:' + water + 'px"></div>' +
        '<b style="height:' + h + 'px" data-motion="bar-' + i + '">' + v + '</b><small>' + i + '</small></div>';
    }).join('') + '</div>';
  }
  function tree(data, selected, visited) {
    var active = marks(selected);
    var done = marks(visited || []);
    var edges = '', nodes = '', coords = [];
    var values = tokens(data);
    values.forEach(function (v,i) {
      if (v === '_') return;
      var depth = Math.floor(Math.log2(i+1));
      var width = 320 / Math.pow(2,depth);
      var x = (i + 1.5 - Math.pow(2,depth)) * width, y = 21 + depth * 53;
      coords[i] = [x,y];
      if (i) {
        var parent = coords[Math.floor((i-1)/2)];
        edges += '<path d="M' + parent.join(' ') + ' L' + x + ' ' + y + '"/>';
      }
      nodes += '<g class="' + (i in active ? 'focus' : i in done ? 'range' : '') + '">' +
        '<circle cx="' + x + '" cy="' + y + '" r="17"/><text x="' + x + '" y="' + (y+5) + '">' + esc(v) + '</text></g>';
    });
    return '<svg class="lv-tree" viewBox="0 0 320 ' + (42+53*Math.floor(Math.log2(values.length))) + '">' + edges + nodes + '</svg>';
  }
  function dp(data, frames, active) {
    return row(data, active) + strip(at(frames), [], '', 'plain', null, '当前状态');
  }
  function draw() {
    switch (n) {
      case 1:
        return row('2 7 11 15',[[],[0],[0],[0],[1],[1,0],[1,0]],'i 搭档') +
          chips('target = 9', 'need = '+ at(['—',7,7,7,2,2,2]), 'seen  '+(s<3?'∅':'2 → 0'));
      case 49:
        return row('eat tea tan',[[],[0],[0],[0],[0],[1],[1],[2]],'s') +
          strip(at(['· · ·','e a t','a e t','a e t','a e t','a e t','a e t','a n t']),[], '', 'plain') +
          chips('aet → '+(s<4?'∅':s<6?'eat':'eat, tea'), 'ant → '+(s<7?'∅':'tan'));
      case 128:
        return strip(s?'1 2 3 9':'9 3 1 2 2',at([[],[],[0],[0,2],[0,1,2]]),'','plain',s>=3?[0,2]:null) +
          chips('x = '+(s>=2?1:'—'),'y = '+(s>=3?4:'—'),'最长 '+(s===4?3:0));
      case 283:
        return strip(at(['0 1 0 3','0 1 0 3','1 1 0 3','1 3 0 3','1 3 0 0']),at([[],[0],[1],[2],[]]),'w','array',[0,at([-1,-1,0,1,3])]);
      case 11:
        return bars('1 4 2 3',at([[],[0,3],[0,3],[1,3],[1,3],[1,3],[1,2]])) +
          chips('l = '+(s<3?0:1),'r = '+(s<6?3:2),'最大面积 '+at([0,0,3,3,3,6,6]));
      case 15:
        return row(s?'-1 -1 0 1 2':'-1 0 1 2 -1',[[],[],[0],[0,1,4],[0,1,4],[0,2,4],[0,2,3]],'i l r') +
          chips(s<3?'目标和 0':s<6?'−1 − 1 + 2 = 0':'−1 + 0 + 1 = 0');
      case 42:
        return bars('3 0 2 0 4',at([[],[0],[0],[4],[4],[1],[1],[2],[3]]),[0,s>=6?3:0,s>=7?1:0,s>=8?3:0,0]) +
          chips('左墙 '+(s<2?0:3),'右墙 '+(s<3?0:4),'积水 '+at([0,0,0,0,0,0,3,4,7]));
      case 3: {
        var left = s >= 8 ? 2 : 0;
        var right = at([-1,0,0,0,1,1,1,2,2,2,2,3,3,3,3]);
        var lastA = s < 2 ? '—' : s >= 13 ? 3 : 0;
        var lastB = s < 5 ? '—' : s >= 9 ? 2 : 1;
        return '<div class="lv-window' + (s===7?' conflict':'') + '">' +
          strip('a b b a',s?[left,right]:[], 'l r','array',[left,right]) + '</div>' +
          chips('last[a] = '+lastA,'last[b] = '+lastB,'best = '+(s<3?0:s<6?1:2));
      }
      case 438:
        return windowRow('a b a c',[[],[],[0,1],[0,1],[1,2],[2,3]]) +
          chips('目标 ab','窗口 '+at(['—','—','ab','ab','ba','ac']),'起点 '+at(['∅','∅','∅','0','0, 1','0, 1']));
      case 560:
        return row('1 -1 1',[[],[],[0],[0],[1],[2],[2]],'i') +
          strip('0 1 0 1',at([[],[0],[1],[0,1],[2],[3],[0,2,3]]),'','plain',null,'前缀和（含空前缀）') +
          chips('k = 1','累计 '+at([0,0,0,1,1,1,3]));
      case 239:
        return windowRow('4 2 3 1',[[],[0,0],[0,1],[0,2],[0,2],[1,3]]) +
          strip(at(['∅','∅','4 2','4 3','4 3','3 1']),s>1?[0]:[], '最大','plain',null,'单调队列 · 队首在左');
      case 76:
        return windowRow('D A A B B C',[[],[0,4],[0,5],[0,5],[2,5],[3,5]]) +
          chips('需要 ABC','缺 '+at([3,1,0,0,0,1]),'最短 '+at(['—','—','—','DAABBC','ABBC','ABBC']));
      case 53:
        return strip('-2 3 -1 4 -5',at([[],[0],[1],[2],[3],[3],[4]]),'i','array',s>1?[1,Math.min(3,s-1)]:null) +
          chips('end = '+at(['—',-2,3,2,6,6,1]),'best = '+at(['—',-2,3,3,6,6,6]));
      case 56:
        return strip(at(['[5,7] [1,3] [3,4]','[1,3] [3,4] [5,7]','[1,3] [3,4] [5,7]','[1,4] [5,7]','[1,4] [5,7]']),at([[],[],[0],[0],[1]]),'','plain') + chips('已合并 '+at(['∅','∅','[1,3]','[1,4]','[1,4] [5,7]']));
      case 189:
        return strip(at(['1 2 3 4 5','1 2 3 4 5','5 4 3 2 1','4 5 3 2 1','4 5 1 2 3']),at([[],[3,4],[0,4],[0,1],[2,4]]),'l r');
      case 238:
        return dp('2 0 3',['· · ·','1 · ·','1 2 0','1 2 0','1 6 0','0 6 0'],[[],[0],[1,2],[2],[1],[0]]) + chips('右积 '+at(['—','—','—',1,3,0]));
      case 41:
        return strip(at(['3 4 -1 1','3 4 -1 1','3 4 -1 1','-1 4 3 1','-1 1 3 4','1 -1 3 4','1 -1 3 4']),at([[],[0],[0,2],[0,2],[1,3],[0,1],[1]]),'i j') + chips('期望位置　1　2　3　4');
      case 73:
        return board(at(['1 2 3 4 0 6 7 8 9','1 2 3 4 0 6 7 8 9','1 0 3 0 0 6 7 8 9','1 0 3 0 0 0 7 0 9']),at([[],[0,1,2,3,6],[1,3],[5,7],[1,3,4,5,7]]),3);
      case 54:
        return board('1 2 3 4 5 6',at([[],[0,1,2],[5],[3,4],[4,3],[]]),3,at([[],[],[0,1,2],[0,1,2,5],[0,1,2,5],[0,1,2,3,4,5]])) +
          chips('读出 '+at(['∅','1 → 2 → 3','1 → 2 → 3 → 6','1 → 2 → 3 → 6','1 → 2 → 3 → 6 → 5 → 4']));
      case 48:
        return board(at(['1 2 3 4','1 2 3 4','1 3 2 4','3 1 2 4','3 1 4 2']),at([[],[1,2],[1,2],[0,1],[2,3]]),2);
      case 240:
        return board('1 4 7 2 5 8',at([[],[2],[1],[4]]),3,at([[],[],[2,5],[0,1,2,5]])) + chips('目标 5');
      case 160:
        return chain('1 2 8 9',at([[],[0],[1],[1],[2]]),'a') +
          chain('3 8 9',at([[],[0],[0],[1],[1]]),'b') + chips('共享尾链 8 → 9',s===4?'同一节点 8':'换头对齐');
      case 206: {
        var round = Math.floor((s-1)/4);
        var phase = s ? (s-1)%4+1 : 0;
        var cur = !s ? 1 : round+(phase===4?2:1);
        var pre = !s ? 0 : round+(phase>=3?1:0);
        var flipped = !s ? 0 : round+(phase>=2?1:0);
        var temp = s ? round+2 : -1;
        var idx = marks([pre,cur,temp],'pre cur temp');
        var out = '<div class="lv-reverse">';
        for (var j=0;j<=5;j++) {
          if (j) out += '<span class="lv-arrow">'+(j<=flipped?'←':j===flipped+1?'　':'→')+'</span>';
          var label = idx[j] || '';
          out += '<div class="lv-item'+ (j===cur?' focus':j<=flipped?' range':'') +'"><b>' +
            (j===0||j===5?'∅':j) + '</b>' + pointers('ref', label, '<br>') + '</div>';
        }
        return out + '</div>' + chips('已翻转 ' + flipped + ' / 4','∅ 表示 null');
      }
      case 234:
        return s===0 || s===1 || s===4 ? chain('1 2 3 2 1',at([[],[2,4],[],[],[2]]),'slow fast') :
          chain('1 2 3',[s===2?0:1],'p') + chain('1 2',[s===2?0:1],'q');
      case 141:
      case 142:
        return chain('1 2 3 4',n===141?at([[],[0,0],[1,0],[1,2],[3,3]]):at([[],[3,3],[0,3],[1,1]]),n===142&&s>=2?'p slow':'slow fast') +
          '<div class="lv-loop">↑──── 4 回到 2 ────┘</div>';
      case 21:
        return chain(at(['1 4','1 4','4','4','∅']),[], '') + chain(at(['2 3','2 3','2 3','∅','∅']),[],'') +
          chain(at(['∅','头','头 1','头 1 2 3','头 1 2 3 4']),[at([0,0,1,3,4])],'tail');
      case 2:
        return chips('99 + 1','carry = '+at([0,0,0,1,1,0])) + chain(at(['∅','∅','0','0','0 0','0 0 1']),[at([0,0,0,0,1,2])],'tail');
      case 19:
        return chain(s===3?'头 1 2 4':'头 1 2 3 4',at([[],[0,2],[2,4],[2,3]]),'slow fast');
      case 24:
        return s===1 ? chain('头 1 3',[1],'a') + chain('2 3',[0],'b') :
          chain(s<2?'头 1 2 3':s===2?'2 1 3':'头 2 1 3',at([[],[],[0,1],[1,2],[2]]),s===4?'pre':'b a');
      case 25:
        return chain(at(['1 2 3 4 5','1 2 3 4 5','1 2 3 4 5','2 1 3 4 5','2 1 3 4 5','2 1 4 3 5']),at([[],[0,1],[0,2],[0,1],[0,1],[2,3,4]]),s===2?'cur pre':s===5?'首 尾 余':'首 尾');
      case 138:
        return chain('A B',[], '') + (s<1?'':s===1?strip('A′ B′',[], '', 'plain'):chain('A′ B′',s>2?[1]:[0], '副本')) +
          chips('random',s<3?'A ↝ B':'A′ ↝ B′',s<4?'B ↝ B':'B′ ↝ B′');
      case 148:
        return s===1||s===2? chain(s===1?'4 1':'1 4',[0],'a')+chain(s===1?'3 2':'2 3',[0],'b') :
          chain(at(['4 1 3 2','','','1 2 3','1 2 3 4']),s?[s-1]:[], 'tail');
      case 23:
        return s===0?chain('1 4',[], '')+chain('2 3',[], ''):
          tree(at(['','1 2','2','2 4','∅']),[0])+chain(at(['','∅','1','1','1 2 3 4']),[], '');
      case 146:
        return strip(at(['∅','∅','1 2','2 1','2 1 3','2 1 3','1 3','1 3']),s>=2?[0,s===4||s===5?2:1]:[],'最旧 最新','plain') + chips('容量 2',at(['准备写入','空缓存','put 1、2','get(1) → 10','put 3','淘汰 2','已删除 2','get(2) → −1']));
      case 94:
        return tree('1 _ 2 _ _ 3',at([[],[0],[0],[2],[5,2]])) + chips('中序 '+at(['∅','∅','1','1','1 → 3 → 2']));
      case 104:
        return tree('1 2 3 4',at([[],[3],[1],[2],[0]]),at([[],[],[3],[1,3],[1,2,3]])) + chips('高度 '+at(['—',1,2,1,3]));
      case 226:
        return tree(at(['1 2 3 4 5','1 2 3 5 4','1 3 _','1 3 2 _ _ 5 4']),at([[],[3,4],[1],[2,5,6]])) + (s===2?chips('暂存 left　2 → (5,4)'):'');
      case 101:
        return tree('1 2 2 3 4 4 3',at([[],[0],[1,2],[3,6]]),s===3?[4,5]:[]) + chips(at(['镜像轴经过根节点','检查左右','2 = 2','外 3 = 3　内 4 = 4']));
      case 543:
        return tree('1 2 3 4 5',at([[],[3,4],[3,1,4],[1,2],[3,1,0,2]])) + chips('最长边数 '+at([0,0,2,2,3]));
      case 102:
        return tree('1 2 3 _ 4',at([[],[0],[0],[1,2],[4]]),at([[],[],[],[0],[0,1,2]])) + chips('队列 '+at(['1','1','∅','2 → 3','∅']));
      case 108:
        return s<2 ? row('-2 0 5',[[],[1]],'mid') : tree(at(['','','0','0 -2','0 -2 5']),[s-2]);
      case 98:
        return tree('5 1 7 _ _ 4 8',at([[],[0],[1],[2],[5]])) + chips(at(['严格界限','−∞ < 5 < ∞','1 < 5','7 > 5','4 不在 (5,7) 中']));
      case 230:
        return tree('3 1 4 _ 2',at([[],[0,1],[1],[1],[4]])) + chips('栈 '+at(['∅','3 → 1','3','3','3']),'k = '+at([2,2,2,1,0]));
      case 199:
        return tree('1 2 3 4',at([[],[0],[2],[3]]),s===3?[0,2]:[]) + chips('右视图 '+at(['∅','1','1, 3','1, 3, 4']));
      case 114:
        return s===4?chain('1 2 3 4 5',[0],'next'):tree('1 2 5 3 4',at([[],[2],[1,3,4],[0]])) +
          (s?chain(s===1?'5':'2 3 4 5',[0],'next'):'');
      case 105:
        return strip('1 2 3 5',at([[],[2],[2],[0,1],[3]]),'','array',null,'中序') +
          (s?tree(at(['','3','3','3 1 _ _ 2','3 1 5 _ 2']),at([[],[0],[0],[1,4],[2]])):chips('前序 3 → 1 → 2 → 5'));
      case 437:
        return tree('1 1 1',at([[],[0],[0,1],[0,2]])) + chips('目标 2','路径数 '+at([0,0,1,2]));
      case 236:
        return tree('3 5 1 6 2',at([[],[3],[1],[2],[0]]),at([[],[],[3],[3,1],[3,1,2]])) + chips('p = 6','q = 1',s===4?'祖先 3':'向上查找');
      case 124:
        return tree('-10 9 20 _ _ 15 7',at([[],[5],[6],[2,5,6],[0,1,2,5]]),s===4?[6]:[]) + chips('两侧贡献 '+at(['—','15','15, 7','15 + 7','9 + 35']),'最优 '+at(['—',15,15,42,42]));
      case 200:
        return board('1 1 0 0 1 0 0 0 1',at([[],[0],[0],[1,4],[8]]),3,at([[],[],[],[0],[0,1,4]])) +
          chips('岛屿 '+at([0,1,1,1,2]),'浅色为已访问');
      case 994:
        return board(at(['2 1 1 0 1 2','2 1 1 0 1 2','2 1 1 0 1 2','2 2 1 0 1 2','2 2 2 0 2 2']),at([[],[0,5],[0,5],[1],[2,4]]),3) +
          chips('第 '+(s<2?0:1)+' 分钟','新鲜 '+at([3,3,3,2,0]));
      case 207:
        return chain('0 1 2',at([[],[],[0],[1],[2]]),'课程') +
          strip(at(['· · ·','0 1 1','0 1 1','0 0 0','0 0 0']),[], '', 'plain',null,'剩余入度') + chips('修完 '+at([0,0,0,2,3]));
      case 208:
        return chain('a p p l e',at([[],[0,1,2,3,4],[4],[2],[0,1,2]]),'') +
          chips('app '+(s===4?'前缀 ✓':'end = false'),'apple '+(s<2?'待标记':'end = true'));
      case 46:
        return tree('∅ 1 2 _ 2 1 _',at([[0],[0,1,4],[0],[0,2,5]]),s>=2?[1,4]:[]) +
          chips('path '+at(['[]','[1,2]','[]','[2,1]']));
      case 78:
        return tree('∅ 1 2 1,2',at([[],[0],[1,3],[2]]),at([[],[],[0],[0,1,3]])) + chips('子集数 '+at([0,1,3,4]));
      case 17:
        return strip('a b c',at([[],[0,1,2],[0],[2]]),'','plain',null,'按键 2') +
          strip('d e f',at([[],[],[0,1,2],[2]]),'','plain',null,'按键 3') + chips(at(['23','3 种前缀','ad　ae　af','3 × 3 = 9']));
      case 39:
        return chain(at(['5','5 3','5 3 1','5 3 0','5 0']),at([[],[1],[2],[2],[1]]),'剩余') +
          chips('选择 '+at(['∅','2','2 + 2','2 + 3','5']));
      case 22:
        return strip(at(['· · · ·','( ( · ·','( ( ) )','( ) ( )']),at([[],[0,1],[2,3],[1,2,3]]),'','plain') +
          chips('左括号 '+at([0,2,2,2]),'右括号 '+at([0,0,2,2]));
      case 79:
        return board('A B D C',at([[],[0],[3],[]]),2,s===2?[0,1]:[]) + chips(at(['目标 ABC','A','A → B ↓ C','已恢复原网格']));
      case 131:
        return strip('a a b',at([[],[0],[1,2],[0,1]]),'','array') + chain(at(['aab','a ab','a a b','aa b']),[], '');
      case 51:
        return board(at(['· · · · · · · · · · · · · · · ·','· Q · · · · · · · · · · · · · ·','· Q · · × × × · · · · · · · · ·','· Q · · · · · Q Q · · · · · Q ·','· · Q · Q · · · · · · Q · Q · ·']),at([[],[1],[7],[1,7,8,14],[2,4,11,13]]),4);
      case 35:
        return windowRow('1 3 5 6 ∅',[[0,4],[0,4],[0,2],[0,1],[1,1]],'l r')+chips('目标 2','右端不包含');
      case 74:
        return board('1 3 5 7 9 11',at([[],[2],[3,4,5],[4]]),3) + chips('目标 9','一维下标 '+at(['—',2,'3 … 5',4]));
      case 34:
        return windowRow('1 2 2 2 5',[[],[1,1],[1,1],[1,3]]) + chips('目标 2',s===3?'首个大于 2 的位置为 4':'查左边界');
      case 33:
        return windowRow('4 5 6 7 0 1 2',[[0,6],[0,6],[0,3],[4,6],[4,5],[4,4]]) + chips('目标 0','中点 '+at(['—',3,3,5,5,4]));
      case 153:
        return windowRow('4 5 1 2 3',[[0,4],[0,4],[0,2],[2,2]]) + chips('中点值 '+at(['—',1,5,1]));
      case 4:
        return strip('2',s>=4?[0]:[], '', 'plain',s>=4?[0,0]:null,'短数组') +
          strip('1 3',s>=4?[0]:s>=2?[0,1]:[], '', 'plain',null,'长数组') + chips('左侧取数 '+at(['—','—','0 + 2','0 + 2','1 + 1','1 + 1']));
      case 20:
        return row('( [ ] )',[[],[0],[1],[3],[3]],'c') + pile(at(['∅',')',') ]','∅','∅']),'期待的右括号 · 栈顶在上');
      case 155:
        return pile(at(['∅','3|3','3|3 1|1 1|1','3|3 1|1','3|3']),'值 | 当前最小值') + chips('min = '+at(['—',3,1,1,3]));
      case 394:
        return row('2 [ a 3 [ b ] ]',[[],[0],[4],[6],[7]],'c') +
          pile(at(['∅','∅','2× a+3×','2×','∅']),'待合并的外层') + chips('cur = '+at(['∅','∅','∅','abbb','abbbabbb']));
      case 739:
        return row('73 74 74 76 71',[[],[0,1],[0],[1,2],[3],[3,4]]) +
          strip(at(['· · · · ·','· · · · ·','1 · · · ·','1 · · · ·','1 2 1 · ·','1 2 1 0 0']),[],'','plain',null,'等待天数');
      case 84:
        return bars('2 1 5 6 2 3',at([[],[4],[3],[3],[2,3],[2,3]])) + chips('高度 '+at(['—',2,6,6,5,5]),'宽度 '+at(['—','—','—',1,2,2]),'面积 '+at(['—','—','—',6,10,10]));
      case 215:
        return tree(at(['∅','2 3 3','2 3 3','3 3 5','3 3 5']),at([[],[],[0],[2],[0]])) + chips('保留 3 项',at(['3 2 3 1 5','建堆','淘汰 1','淘汰 2','第 3 大 = 3']));
      case 347:
        return row('2 2 2 5 5 8',[[],[0,1,2],[3,4],[0,3]]) + strip(at(['· · ·','8 5 2','8 5 2','8 5 2']),s===3?[1,2]:[], '', 'plain',null,'频次桶　1 / 2 / 3');
      case 295:
        return '<div class="lv-pair">' + pile(at(['∅','2','∅','2','2','1 2','1 2']),'较小半 · 大根堆') +
          pile(at(['∅','∅','2','5','5','5','5']),'较大半 · 小根堆') + '</div>' + chips('中位数 '+at(['—','—','—','—','3.5','—','2']));
      case 121:
        return bars('7 1 5 3 6 4',at([[],[0],[1],[1,2],[1,4]])) + chips('最低 '+(s>=2?1:7),'利润 '+at([0,0,0,4,5]));
      case 55:
        return strip('3 2 1 0 4',at([[],[0],[0],[3],[4]]),'i','array',[0,s<2?0:3]) + chips('最远下标 '+(s<2?0:3),s===4?'无法到达 4':'目标下标 4');
      case 45:
        return strip('2 3 1 1 4',at([[],[0],[0],[0,2],[1,4]]),'起 跳','array',[0,at([0,0,0,2,4])]) + chips('跳数 '+at([0,0,1,1,2]),'最远 '+at([0,2,2,2,4]));
      case 763:
        return windowRow('a b a c c d',[[],[0,0],[0,2],[0,2],[5,5]],'始 末') + chips('已切 '+at(['—','—','—','aba','aba | cc | d']));
      case 70:
        return strip(at(['· · · · ·','1 1 · · ·','1 1 2 · ·','1 1 2 3 ·','1 1 2 3 5']),at([[],[0,1],[0,1,2],[1,2,3],[2,3,4]]),'a b 和');
      case 118:
        return ['1','1 1','1 2 1','1 3 3 1'].slice(0,Math.max(1,s)).map(function (line,i) {
          return strip(line,i===s-1?Array.from({length:s},function (_,j) { return j; }):[],'','plain');
        }).join('') + chips('构建行数 '+s);
      case 198:
        return dp('2 7 9 3 1',['· · · · ·','· · · · ·','2 7 · · ·','2 7 11 · ·','2 7 11 11 12'],[[],[0],[1],[0,2],[0,2,4]]);
      case 279:
        return strip(at(['0 4 8 12','1 1 1 1','1 4 9','4 4','4 4 4']),at([[],[],[1],[0,1],[0,1,2]]),'','plain') + chips(at(['目标 12','4 = 1+1+1+1','候选平方数','8 = 4+4','12 = 4+4+4']));
      case 322:
        return strip(at(['· · · · · · ·','7 7 7 7 7 7 7','0 7 7 7 7 7 7','0 1 2 1 1 2 7','0 1 2 1 1 2 2']),at([[],[],[0],[1,2,3,4,5],[3,6]]),'','array')+chips('面额 1、3、4','目标 6');
      case 139:
        return chain('0 5 8 13',at([[],[0],[0],[0,1,2],[0,1,2,3]]),'') + strip('apple pen apple',at([[],[],[0],[0,1],[0,1,2]]),'','plain');
      case 300:
        return dp('3 5 2 4 6',['∅','3 5','2 5','2 4','2 4 6'],[[],[0,1],[2],[3],[4]]);
      case 152:
        return row('-2 3 -4',[[],[0],[1],[1],[2]],'x') + chips('hi '+at(['—',-2,-2,3,24]),'lo '+at(['—',-2,-2,-6,-12]),'best '+at(['—',-2,-2,3,24]));
      case 416:
        return strip('0 1 2 3 4 5 6',at([[],[6],[0],[0,1,2,3],[0,1,2,3,4,5,6]]),'','plain',null,'可达容量') + chips('目标 6','已选 '+at(['∅','∅','∅','1 + 2','1 + 2 + 3']));
      case 32:
        return dp('( ) ( ( ) )',['0 0 0 0 0 0','0 2 0 0 0 0','0 2 0 0 2 0','0 2 0 0 2 0','0 2 0 0 2 6'],[[],[0,1],[3,4],[2,5],[0,1,2,3,4,5]]);
      case 62:
        return board(at(['始 · · · · · · · 终','1 1 1 · · · · · ·','1 1 1 1 · · · · ·','1 1 1 1 2 3 · · ·','1 1 1 1 2 3 1 3 6']),at([[],[0,1,2],[3],[4,5],[6,7,8]]),3);
      case 64:
        return board(at(['1 3 1 1 5 1 4 2 1','∞ ∞ ∞ · · · · · ·','1 · · 2 · · 6 · ·','1 4 5 2 7 6 6 · ·','1 4 5 2 7 6 6 8 7']),at([[],[0,1,2],[0,3,6],[1,2,4,5],[0,1,2,5,8]]),3);
      case 5:
        return windowRow('c b b d',[[],[2,3],[1,2],[1,2]]) + chips(at(['枚举区间','b ≠ d','b = b','最长 bb']));
      case 1143:
        return board(at(['· a c e a · · · b · · · c · · · d · · · e · · ·','· a c e a · · · b · · · c · · · d · · · e · · ·','· a c e a 1 1 1 b · · · c · · · d · · · e · · ·','· a c e a 1 1 1 b 1 1 1 c 1 2 2 d · · · e · · ·','· a c e a 1 1 1 b 1 1 1 c 1 2 2 d 1 2 2 e 1 2 3']),at([[],[0,1,2,3],[5],[5,14],[5,14,23]]),4) + chips('公共序列 '+at(['∅','∅','a','ac','ace']));
      case 72:
        return board('· ε r o s ε 0 1 2 3 h 1 1 2 3 o 2 2 1 2 r 3 2 2 2 s 4 3 3 2 e 5 4 4 3',at([[],[6,11,16,21,26,31],[6,7,8,9],[12,18],[23,29],[34]]),5) + chips('ε 为空串',at(['编辑距离','删除','插入','替换 h','删除 r','删除 e']));
      case 136:
        return row('4 1 2 1 2',[[],[],[0],[1,2],[3,4],[0]]) + chips('异或值 '+at([0,0,4,7,4,4]),'二进制 '+at(['000','000','100','111','100','100']));
      case 169:
        return row('2 1 1 2 2',[[],[0],[0,1],[2,3],[4],[4]]) + chips('候选 '+at(['—',2,2,1,2,2]),'余票 '+at([0,0,0,0,1,1]));
      case 75:
        return strip(at(['2 0 2 1 1 0','0 0 2 1 1 2','0 0 2 1 1 2','0 0 1 1 2 2','0 0 1 1 2 2']),at([[0,0,5],[0,0,4],[2,2,4],[2,2,3],[2,4,3]]),'l i r','array',at([[0,5],[0,4],[2,4],[2,3],[4,3]]));
      case 31:
        return strip(at(['1 3 2','1 3 2','1 3 2','2 3 1','2 1 3']),at([[],[0],[0,2],[0,2],[1,2]]),s===4?'l r':'i j');
      case 287:
        return chain('0 1 3 2 4',at([[0,0],[1,0],[4,4],[0,4],[3,3]]),'slow fast') + chips('4 ↩ 2',s===4?'入口 2':'按数值跳转');
    }
  }
  return '<div class="lesson-visual" data-problem="' + n + '">' + draw() + '</div>';
}

export { lessonDiagram };
