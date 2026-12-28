/* =========================================================
 * 考研四科学习路线：每个科目一个栏目，内置推荐课程目录
 *   · 高数 → 张宇《基础30讲·高数分册》《高等数学18讲》
 *   · 英语 → 《新概念英语》第三册（60 课）、第四册（48 课）
 *   · 政治 → 马原 / 毛中特 / 新思想 / 史纲 / 思修法基 / 时政
 *   · 408  → 王道四科（数据结构 / 计组 / 操作系统 / 计网）
 * 目录只作学习路线展示，点「加入我的课程」后才写入 state.courses 并参与打卡。
 * =======================================================*/
var EXAM_TRACKS = {
  math: {
    source: '张宇考研数学',
    tagline: '张宇 · 基础30讲 / 高等数学18讲',
    intro: '跟着张宇老师的高数课程体系走：先用《基础30讲》把概念和计算打牢，再用《高等数学18讲》强化题型方法，最后用《题源1000题》和真题巩固。',
    steps: ['基础30讲逐讲听', '例题 + 基础300题', '高数18讲强化题型', '1000题 / 真题限时练'],
    tracks: [
      {
        id: 'zhangyu-base-30',
        stage: '基础阶段',
        title: '张宇《考研数学基础30讲》· 高等数学分册',
        meta: '18 讲 · 配套《基础300题》',
        desc: '基础阶段主教材。每讲先看张宇老师的视频讲解，再回头过一遍书上的知识结构与例题，课后完成对应基础习题。',
        episodes: [
          '第1讲 高等数学预备知识',
          '第2讲 数列极限',
          '第3讲 函数极限与连续性',
          '第4讲 一元函数微分学的概念与计算',
          '第5讲 一元函数微分学的几何应用',
          '第6讲 中值定理',
          '第7讲 零点问题与微分不等式',
          '第8讲 一元函数积分学的概念与计算',
          '第9讲 一元函数积分学的几何应用',
          '第10讲 积分等式与积分不等式',
          '第11讲 多元函数微分学',
          '第12讲 二重积分',
          '第13讲 常微分方程',
          '第14讲 无穷级数（数一、数三）',
          '第15讲 数学一、数学二专题内容',
          '第16讲 数学三专题内容',
          '第17讲 多元函数积分学基础知识（数一）',
          '第18讲 三重积分、曲线曲面积分（数一）'
        ]
      },
      {
        id: 'zhangyu-gaoshu-18',
        stage: '强化阶段',
        title: '张宇《高等数学18讲》',
        meta: '18 讲 · 强化提高',
        desc: '强化阶段主教材，按讲梳理常考题型与解题方法；配合《题源探析经典1000题》高数篇刷题，错题回到对应讲复盘。',
        episodes: [
          '第1讲 函数极限与连续',
          '第2讲 数列极限',
          '第3讲 一元函数微分学的概念',
          '第4讲 一元函数微分学的计算',
          '第5讲 微分学的应用（一）· 几何应用',
          '第6讲 微分学的应用（二）· 中值定理、微分等式与不等式',
          '第7讲 微分学的应用（三）· 物理应用与经济应用',
          '第8讲 一元函数积分学的概念与性质',
          '第9讲 一元函数积分学的计算',
          '第10讲 积分学的应用（一）· 几何应用',
          '第11讲 积分学的应用（二）· 积分等式与积分不等式',
          '第12讲 积分学的应用（三）· 物理应用与经济应用',
          '第13讲 多元函数微分学',
          '第14讲 二重积分',
          '第15讲 微分方程',
          '第16讲 无穷级数（数一、数三）',
          '第17讲 多元函数积分学的预备知识（数一）',
          '第18讲 多元函数积分学（数一）'
        ]
      }
    ]
  },
  english: {
    source: '新概念英语',
    tagline: '新概念英语 · 第三册 + 第四册',
    intro: '以《新概念英语》第三册、第四册为主线：三册练长难句和写作，四册拓展原版阅读与思辨，每天推进 1 课，听说读写一起过。',
    steps: ['盲听 + 听写课文', '对照原文订正', '拆长难句 / 记生词', '跟读复述 + 仿写一句'],
    tracks: [
      {
        id: 'nce-3',
        stage: '第三册 · 培养技能',
        title: '新概念英语第三册',
        meta: '60 课 · 长难句、词汇与写作',
        desc: '每天 1 课：先听写，再对照原文标出没听出来的地方，挑 2–3 个长难句拆结构，最后跟读并仿写一句。',
        episodes: [
          'L01 A puma at large 逃遁的美洲狮',
          'L02 Thirteen equals one 十三等于一',
          'L03 An unknown goddess 无名女神',
          'L04 The double life of Alfred Bloggs 阿尔弗雷德·布洛格斯的双重生活',
          'L05 The facts 确切数字',
          'L06 Smash-and-grab 砸橱窗抢劫',
          'L07 Mutilated ladies 残钞鉴别组',
          'L08 A famous monastery 著名的修道院',
          'L09 Flying cats 飞猫',
          'L10 The loss of the Titanic “泰坦尼克”号的沉没',
          'L11 Not guilty 无罪',
          'L12 Life on a desert island 荒岛生活',
          'L13 It’s only me “是我，别害怕”',
          'L14 A noble gangster 贵族歹徒',
          'L15 Fifty pence worth of trouble 五十便士的麻烦',
          'L16 Mary had a little lamb 玛丽有一头小羔羊',
          'L17 The longest suspension bridge in the world 世界上最长的吊桥',
          'L18 Electric currents in modern art 现代艺术中的电流',
          'L19 A very dear cat 一只贵重的宝贝猫',
          'L20 Pioneer pilots 飞行员的先驱',
          'L21 Daniel Mendoza 丹尼尔·门多萨',
          'L22 By heart 熟记台词',
          'L23 One man’s meat is another man’s poison 各有所爱',
          'L24 A skeleton in the cupboard “家丑”',
          'L25 The Cutty Sark “卡蒂萨克”号帆船',
          'L26 Wanted: a large biscuit tin 征购大饼干筒',
          'L27 Nothing to sell and nothing to buy 不卖也不买',
          'L28 Five pounds too dear 五镑也太贵',
          'L29 Funny or not? 是否可笑？',
          'L30 The death of a ghost 幽灵之死',
          'L31 A lovable eccentric 可爱的怪人',
          'L32 A lost ship 一艘沉船',
          'L33 A day to remember 难忘的一天',
          'L34 A happy discovery 幸运的发现',
          'L35 Justice was done 伸张正义',
          'L36 A chance in a million 百万分之一的机遇',
          'L37 The Westhaven Express 开往威斯特海温的快车',
          'L38 The first calendar 最早的日历',
          'L39 Nothing to worry about 不必担心',
          'L40 Who’s who 真假难辨',
          'L41 Illusions of pastoral peace 宁静田园生活的遐想',
          'L42 Modern cavemen 现代洞穴人',
          'L43 Fully insured 全保险',
          'L44 Speed and comfort 又快捷又舒适',
          'L45 The power of the press 新闻报道的威力',
          'L46 Do it yourself 自己动手',
          'L47 Too high a price? 代价太高？',
          'L48 The silent village 沉默的村庄',
          'L49 The ideal servant 理想的仆人',
          'L50 New Year resolutions 新年的决心',
          'L51 Predicting the future 预测未来',
          'L52 Mud is mud 实事求是',
          'L53 In the public interest 为了公众的利益',
          'L54 Instinct or cleverness? 是本能还是机智？',
          'L55 From the earth: Greetings 来自地球的问候',
          'L56 Our neighbour, the river 河流，我们的邻居',
          'L57 Back in the old country 重返故里',
          'L58 A spot of bother 一点儿小麻烦',
          'L59 Collecting 收藏',
          'L60 Too early and too late 太早和太晚'
        ]
      },
      {
        id: 'nce-4',
        stage: '第四册 · 流利英语',
        title: '新概念英语第四册',
        meta: '48 课 · 原版阅读与思辨',
        desc: '三册过完后进入四册：先通读抓主旨，再逐段精读，积累学术词汇和复杂句型；每周选一篇做口头复述或摘要写作。',
        episodes: [
          'L01 Finding fossil man 发现化石人',
          'L02 Spare that spider 不要伤害蜘蛛',
          'L03 Matterhorn man 马特霍恩山区人',
          'L04 Seeing hands 能看见东西的手',
          'L05 Youth 青年',
          'L06 The sporting spirit 体育的精神',
          'L07 Bats 蝙蝠',
          'L08 Trading standards 贸易标准',
          'L09 Royal espionage 王室谍报活动',
          'L10 Silicon valley 硅谷',
          'L11 How to grow old 论老之将至',
          'L12 Banks and their customers 银行和顾客',
          'L13 The search for oil 探寻石油',
          'L14 The Butterfly Effect 蝴蝶效应',
          'L15 Secrecy in industry 工业中的秘密',
          'L16 The modern city 现代城市',
          'L17 A man-made disease 人为的疾病',
          'L18 Porpoises 海豚',
          'L19 The stuff of dreams 话说梦的本质',
          'L20 Snake poison 蛇毒',
          'L21 William S. Hart and the early “Western” film 威廉·S·哈特和早期的西部片',
          'L22 Knowledge and progress 知识和进步',
          'L23 Bird flight 鸟的飞行方法',
          'L24 Beauty 美',
          'L25 Non-auditory effects of noise 噪音的非听觉效应',
          'L26 The past life of the earth 地球上的昔日生命',
          'L27 The “Vasa” “瓦萨”号',
          'L28 Patients and doctors 病人与医生',
          'L29 The hovercraft 气垫船',
          'L30 Exploring the sea-floor 海底勘探',
          'L31 The sculptor speaks 雕塑家的语言',
          'L32 Galileo reborn 伽利略的复生',
          'L33 Education 教育',
          'L34 Adolescence 青春期',
          'L35 Space odyssey 太空探索',
          'L36 The cost of government 政府的开支',
          'L37 The process of ageing 衰老过程',
          'L38 Water and the traveller 水和旅行者',
          'L39 What every writer wants 作家之所需',
          'L40 Waves 海浪',
          'L41 Training elephants 训练大象',
          'L42 Recording an earthquake 记录地震',
          'L43 Are there strangers in space? 宇宙中有外星人吗？',
          'L44 Patterns of culture 文化的模式',
          'L45 Of men and galaxies 人和星系',
          'L46 Hobbies 业余爱好',
          'L47 The great escape 大逃亡',
          'L48 Planning a share portfolio 规划股份投资'
        ]
      }
    ]
  },
  politics: {
    source: '考研政治大纲',
    tagline: '马原 · 毛中特 · 新思想 · 史纲 · 思修法基 · 时政',
    intro: '按考研政治大纲的六大模块走第一轮：先听懂知识点，再刷对应选择题；错题回到讲义标注，冲刺阶段集中背分析题。',
    steps: ['一轮精讲过知识点', '每节刷对应选择题', '错题标注 + 回看', '冲刺背诵分析题'],
    tracks: [
      {
        id: 'politics-round-1',
        stage: '第一轮 · 系统精讲',
        title: '考研政治 · 一轮全科精讲',
        meta: '6 大模块 · 48 节',
        desc: '按马原 → 毛中特 → 新思想 → 史纲 → 思修法基 → 时政的顺序过一遍，每学完一节就做对应选择题并把错题记在笔记里。',
        episodes: [
          '马原 · 导论：马克思主义与时代',
          '马原 · 世界的物质性及发展规律',
          '马原 · 实践与认识及其发展规律',
          '马原 · 人类社会及其发展规律',
          '马原 · 资本主义的本质及规律',
          '马原 · 资本主义的发展及其趋势',
          '马原 · 社会主义的发展及其规律',
          '马原 · 共产主义崇高理想及其最终实现',
          '毛中特 · 毛泽东思想及其历史地位',
          '毛中特 · 新民主主义革命理论',
          '毛中特 · 社会主义改造理论',
          '毛中特 · 社会主义建设道路初步探索',
          '毛中特 · 邓小平理论',
          '毛中特 · “三个代表”重要思想',
          '毛中特 · 科学发展观',
          '新思想 · 新时代坚持和发展中国特色社会主义',
          '新思想 · 中国式现代化',
          '新思想 · 坚持党的全面领导',
          '新思想 · 坚持以人民为中心',
          '新思想 · 全面深化改革开放',
          '新思想 · 推动高质量发展',
          '新思想 · 发展全过程人民民主',
          '新思想 · 全面依法治国',
          '新思想 · 建设社会主义文化强国',
          '新思想 · 增进民生福祉',
          '新思想 · 建设美丽中国',
          '新思想 · 国家安全与国防军队建设',
          '新思想 · “一国两制”与祖国统一',
          '新思想 · 中国特色大国外交',
          '新思想 · 全面从严治党',
          '史纲 · 进入近代后中华民族的磨难与抗争',
          '史纲 · 不同社会力量对国家出路的早期探索',
          '史纲 · 辛亥革命与君主专制制度的终结',
          '史纲 · 中国共产党成立和中国革命新局面',
          '史纲 · 中国革命的新道路',
          '史纲 · 中华民族的抗日战争',
          '史纲 · 为建立新中国而奋斗',
          '史纲 · 新中国成立与社会主义建设道路的探索',
          '史纲 · 改革开放与中国特色社会主义的开创和发展',
          '史纲 · 中国特色社会主义新时代',
          '思修法基 · 领悟人生真谛 把握人生方向',
          '思修法基 · 追求远大理想 坚定崇高信念',
          '思修法基 · 继承优良传统 弘扬中国精神',
          '思修法基 · 明确价值要求 践行价值准则',
          '思修法基 · 遵守道德规范 锤炼道德品格',
          '思修法基 · 学习法治思想 提升法治素养',
          '时政 · 形势与政策',
          '时政 · 当代世界经济与政治'
        ]
      }
    ]
  },
  '408': {
    source: '王道考研四科',
    tagline: '数据结构 · 计算机组成原理 · 操作系统 · 计算机网络',
    intro: '按王道四本复习指导逐章推进：每章先看知识点总结，再刷课后选择题，大题单独做专项；四科过完后按套刷历年真题。',
    steps: ['王道章节过知识点', '课后选择题全刷', '大题专项训练', '真题按套限时'],
    tracks: [
      {
        id: '408-ds',
        stage: '数据结构',
        title: '408 · 数据结构（王道）',
        meta: '8 章 · 45 分',
        desc: '线性表、树与图是代码大题的高频区，栈队列和查找排序注意边界与复杂度。',
        episodes: [
          '第1章 绪论',
          '第2章 线性表',
          '第3章 栈、队列和数组',
          '第4章 串',
          '第5章 树与二叉树',
          '第6章 图',
          '第7章 查找',
          '第8章 排序'
        ]
      },
      {
        id: '408-co',
        stage: '计算机组成原理',
        title: '408 · 计算机组成原理（王道）',
        meta: '7 章 · 45 分',
        desc: '存储系统和 CPU 是重点，注意 Cache、指令流水线与总线时序的计算。',
        episodes: [
          '第1章 计算机系统概述',
          '第2章 数据的表示和运算',
          '第3章 存储系统',
          '第4章 指令系统',
          '第5章 中央处理器',
          '第6章 总线',
          '第7章 输入/输出系统'
        ]
      },
      {
        id: '408-os',
        stage: '操作系统',
        title: '408 · 操作系统（王道）',
        meta: '5 章 · 35 分',
        desc: '进程与线程、内存管理是核心，PV 操作和页面置换算法要动手写、动手算。',
        episodes: [
          '第1章 操作系统概述',
          '第2章 进程与线程',
          '第3章 内存管理',
          '第4章 文件管理',
          '第5章 输入/输出管理'
        ]
      },
      {
        id: '408-cn',
        stage: '计算机网络',
        title: '408 · 计算机网络（王道）',
        meta: '6 章 · 25 分',
        desc: '按分层模型梳理协议与设备，重点掌握 IP 子网划分、TCP 可靠传输与 HTTP。',
        episodes: [
          '第1章 计算机网络体系结构',
          '第2章 物理层',
          '第3章 数据链路层',
          '第4章 网络层',
          '第5章 传输层',
          '第6章 应用层'
        ]
      }
    ]
  }
};

function examTracks(subjectId) {
  return EXAM_TRACKS[subjectId] || null;
}

function findExamTrack(trackId) {
  var subjects = Object.keys(EXAM_TRACKS);
  for (var i = 0; i < subjects.length; i++) {
    var list = EXAM_TRACKS[subjects[i]].tracks;
    for (var k = 0; k < list.length; k++) {
      if (list[k].id === trackId) return { subject: subjects[i], track: list[k] };
    }
  }
  return null;
}

export {
  EXAM_TRACKS, examTracks, findExamTrack
};
