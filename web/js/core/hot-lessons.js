// 按力扣题号索引。frames 每项为带讲解的核心语句序号（从 1 开始）和执行后的示例状态。
var HOT_LESSONS = {
  // 1 · 两数之和
  1: {
    topic: "哈希表找搭档",
    task: "在整数数组中找两个不同下标，使对应数字之和等于 target。恰有一组解，返回下标，顺序不限。",
    example: ["nums = [2,7,11,15], target = 9","[0,1]"],
    vars: [["i","当前下标"],["need","还缺的数"],["seen","已读数字及其下标"]],
    question: "为什么先查再存？找 6 时若先存 3，就会用同一个 3 两次。先查保证搭档来自左边，遇到第二个 3 仍能配对。",
    time: "平均 O(n)，每个数查表一次",
    space: "O(n)，最多保存 n 个下标",
    memory: "先问缺几，再把自己登记。",
    frames: [[1,"i=0，读到 2，缺 9−2=7"],[2,"seen={}，7 还没出现"],[4,"seen={2→0}"],[1,"i=1，读到 7，缺 9−7=2"],[2,"seen 中有 2，对应下标 0"],[3,"返回 [0,1]，两个下标不同"]],
    java: `import java.util.*;

class Solution {
    public int[] twoSum(int[] nums, int target) {
        Map<Integer,Integer> seen = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i]; // 固定右边的数，把枚举左边变成查找差值
            if (seen.containsKey(need)) { // 表里只存已经走过的位置
                return new int[]{seen.get(need), i}; // 搭档下标在前，当前下标在后
            }
            seen.put(nums[i], i); // 没找到就留下自己的位置，供后面的数查询
        }
        return new int[0];
    }
}`
  },
  // 49 · 字母异位词分组
  49: {
    topic: "排序后的共同特征",
    task: "把小写字符串分组。同组单词必须恰好能通过重排字母互相得到，组内和组间次序任意。",
    example: ["[\"eat\",\"tea\",\"tan\"]","[[\"eat\",\"tea\"],[\"tan\"]]"],
    vars: [["s","原单词"],["a","可排序的字符副本"],["groups","特征串对应的原词列表"]],
    question: "为什么按排序结果分组？同一字母出现几次，排完仍然出现几次，所以相同的键能同时保证字母种类和次数相同。只用集合会把 a 和 aa 放在一起。",
    time: "O(n·k log(k+1))，n 个非空词的最大长度为 k，空词另计 O(1) 每个",
    space: "O(n·(k+1))，存键和原词引用",
    memory: "排序做钥匙，原词进抽屉。",
    frames: [[1,"eat → [e,a,t]"],[2,"[e,a,t] → [a,e,t]"],[3,"key=\"aet\""],[4,"aet → [eat]"],[2,"tea 排序后还是 aet"],[4,"aet → [eat,tea]"],[4,"tan 排序后得到 ant，另开一组 [tan]"]],
    java: `import java.util.*;

class Solution {
    public List<List<String>> groupAnagrams(String[] strs) {
        Map<String,List<String>> groups = new HashMap<>();
        for (String s : strs) {
            char[] a = s.toCharArray(); // 复制字符，保留原来的拼写
            Arrays.sort(a); // 把所有排列统一成字典序最小的那一种
            String key = new String(a); // 字符串按内容判等，字符数组直接做键会按引用比较
            groups.computeIfAbsent(key, k -> new ArrayList<>()).add(s); // 第一次见到键就新建列表，再放入原词
        }
        return new ArrayList<>(groups.values());
    }
}`
  },
  // 128 · 最长连续序列
  128: {
    topic: "从连续段起点出发",
    task: "给无序整数数组，找出能组成的最长连续整数段的长度。允许重排，重复数字只算一次，要求期望线性时间。",
    example: ["[9,3,1,2,2]","3"],
    vars: [["set","去重后的数字"],["x","候选起点"],["y","第一个缺失的位置"]],
    question: "内层循环会让时间变成平方吗？2 和 3 各有前驱，只有 1 会走完整段。每个数只在所属连续段中被向右数一次，外层也必须遍历去重后的集合。",
    time: "期望 O(n)，哈希查询均摊常数时间",
    space: "O(n)，保存不同数字",
    memory: "有前驱就跳过，没前驱才往后数。",
    frames: [[1,"set={1,2,3,9}，以先访问 1 为例"],[2,"x=1，0 不在集合里"],[3,"y=1 → 2 → 3 → 4，4 缺失"],[4,"best=max(0,4−1)=3"]],
    java: `import java.util.*;

class Solution {
    public int longestConsecutive(int[] nums) {
        Set<Integer> set = new HashSet<>();
        for (int x : nums) set.add(x); // 把相邻关系变成是否存在的查询
        int best = 0;
        for (int x : set) {
            if (set.contains(x - 1)) continue; // 前一个整数存在，说明这一段另有起点
            int y = x;
            while (set.contains(y)) y++; // 从起点逐个试探，到缺口为止
            best = Math.max(best, y - x); // 左闭右开区间的长度刚好是两端之差
        }
        return best;
    }
}`
  },
  // 283 · 移动零
  283: {
    topic: "快慢指针原地搬运",
    task: "把所有 0 移到数组末尾，保持非零元素原有的相对顺序，直接修改原数组。",
    example: ["[0,1,0,3]","[1,3,0,0]"],
    vars: [["x","当前读到的值"],["w","下一个写入位置"]],
    question: "写入会覆盖没读的数字吗？已经收集的非零数最多等于读过的元素数，所以写指针永远追不过读指针。读完再统一补零即可。",
    time: "O(n)，读一遍并补零",
    space: "O(1)，复用原数组",
    memory: "非零靠前写，空位补上零。",
    frames: [[1,"w=0，数组 [0,1,0,3]"],[2,"跳过 0，写入 1 → [1,1,0,3]，w=1"],[2,"跳过 0，写入 3 → [1,3,0,3]，w=2"],[3,"[1,3,0,0]，w=4"]],
    java: `class Solution {
    public void moveZeroes(int[] nums) {
        int w = 0; // 左侧已排好的非零区间最初为空
        for (int x : nums) {
            if (x != 0) nums[w++] = x; // 按遇到的顺序写到前面，写完才移动指针
        }
        while (w < nums.length) nums[w++] = 0; // 有效区之后都是多余的旧值，逐个清零
    }
}`
  },
  // 11 · 盛最多水的容器
  11: {
    topic: "双指针淘汰短边",
    task: "数组中每个高度代表一条竖线，横坐标为下标。选两条线与横轴围成容器，求最多能装多少水，容器不能倾斜。",
    example: ["[1,4,2,3]","6"],
    vars: [["l","左边界"],["r","右边界"],["best","已见最大面积"]],
    question: "为什么可以放弃短边？保留短边时，水位最高仍是它的高度，往内移动另一端只会让宽度缩小。与这条短边有关的更优组合已经不存在。",
    time: "O(n)，每次排除一条线",
    space: "O(1)，只记边界和最大值",
    memory: "宽度只会减，换掉短板才可能赚。",
    frames: [[1,"l=0，r=3，面积 3×1=3"],[2,"best=3"],[3,"1<3，l 移到 1"],[1,"l=1，r=3，面积 2×3=6"],[2,"best=6"],[4,"r=2，剩下的面积只有 1×2=2"]],
    java: `class Solution {
    public int maxArea(int[] h) {
        int l = 0, r = h.length - 1, best = 0;
        while (l < r) {
            int area = (r - l) * Math.min(h[l], h[r]); // 取短边当水位，线之间的距离当宽度
            best = Math.max(best, area); // 先结算当前容器，再移动边界
            if (h[l] < h[r]) l++; // 左边更矮时，剩余所有以它为左端的组合都可排除
            else r--; // 右边更矮或等高，可以舍弃右端
        }
        return best;
    }
}`
  },
  // 15 · 三数之和
  15: {
    topic: "固定一个数再向中间夹",
    task: "在数组中选三个不同位置，返回和为零的所有不重复数值三元组。三元组顺序任意。",
    example: ["[-1,0,1,2,-1]","[[-1,-1,2],[-1,0,1]]"],
    vars: [["i","固定的最左位置"],["l,r","剩余两数的边界"],["sum","三数之和"]],
    question: "命中后为什么两边都能动？固定第一个数后，第二个数唯一决定第三个数。保留其中一端只会遇到重复解或错误的和，所以跨过两端整段重复值。",
    time: "O(n²)，每个固定点配一次线性扫描",
    space: "通常 O(log n)，排序栈，不计答案",
    memory: "排序定一位，小移左，大移右，命中跳相同。",
    frames: [[1,"[-1,-1,0,1,2]"],[2,"i=0，固定 −1"],[3,"−1−1+2=0"],[4,"收下 [-1,-1,2]"],[5,"l=2，指向 0"],[6,"r=3，指向 1，下一组为 [-1,0,1]"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> threeSum(int[] a) {
        Arrays.sort(a); // 排序后才知道移动哪一端能让和增大
        List<List<Integer>> ans = new ArrayList<>();
        for (int i = 0; i < a.length - 2; i++) {
            if (i > 0 && a[i] == a[i-1]) continue; // 相同的首值只处理第一次
            int l = i + 1, r = a.length - 1;
            while (l < r) {
                int sum = a[i] + a[l] + a[r]; // 只在固定点右侧配对，避免重复下标
                if (sum < 0) l++;
                else if (sum > 0) r--;
                else {
                    ans.add(Arrays.asList(a[i], a[l], a[r])); // 先保存，再越过相同的值
                    int x = a[l], y = a[r];
                    while (l < r && a[l] == x) l++; // 跳过左侧相同值
                    while (l < r && a[r] == y) r--; // 剩下的区间继续找下一对
                }
            }
        }
        return ans;
    }
}`
  },
  // 42 · 接雨水
  42: {
    topic: "两侧最高挡板",
    task: "给一排宽度为 1 的非负柱高，下雨后各处能留下多少水？返回总量。",
    example: ["[3,0,2,0,4]","7"],
    vars: [["left","两端扫描时的左侧最高柱"],["right","右侧最高柱"],["water","累计水量"]],
    question: "为什么只看较低一边就能结算？若左侧最高柱较低，右侧已经有足够高的墙。左边新柱低于左墙就补差，高于左墙就成为新墙，当前位置都不用再回头看。",
    time: "O(n)，每根柱只结算一次",
    space: "O(1)，两端各记一个高度",
    memory: "两边存高墙，低侧先算账，墙高减柱高。",
    frames: [[1,"两边均为 0，先看左端"],[2,"left=3"],[3,"3>0，先看右端，right=4"],[4,"最右柱自身不积水，r=3"],[2,"left=3 ≤ right=4，接下来从左结算"],[3,"l=1，3−0=3，累计 3"],[3,"l=2，3−2=1，累计 4"],[3,"l=3，3−0=3，累计 7"]],
    java: `class Solution {
    public int trap(int[] h) {
        int l = 0, r = h.length - 1, left = 0, right = 0, water = 0;
        while (l <= r) {
            if (left <= right) { // 左侧的旧水位已得到右侧保障
                left = Math.max(left, h[l]); // 遇到高柱先更新，避免产生负水量
                water += left - h[l++];
            } else {
                right = Math.max(right, h[r]); // 右侧较低就对称处理
                water += right - h[r--]; // 结算后向内移动一格
            }
        }
        return water;
    }
}`
  },
  // 3 · 无重复字符的最长子串
  3: {
    topic: "滑动窗口避开重复",
    task: "给字符串 s，找出不含重复字符的最长连续子串，返回其长度。空串答案为 0。",
    example: ["\"abba\"","2"],
    vars: [["last","每个字符上次出现的下标"],["l","合法窗口左端"],["r","新字符的位置"]],
    question: "为什么左端要取最大值？第二个 a 对应的旧 a 在窗口之外。如果把 l 退回到 1，就会把两个 b 都装回来，得到错误长度 3。",
    time: "平均 O(n)，右端遍历一次",
    space: "O(min(n,字符集大小))，保存最近位置",
    memory: "遇重跳过去，左边不回头。",
    frames: [
      [2,"第一个 a 没出现过，左边界停在 0。"],[3,"记录 a 最近出现的位置 0。"],[4,"窗口 a，长度 1。"],
      [2,"读到第一个 b，窗口可以向右扩展。"],[3,"记录 b 最近出现的位置 1。"],[4,"窗口 ab，最长长度更新为 2。"],
      [1,"又读到 b。下标 1 和 2 的两个 b 冲突，先看旧记录。"],[2,"左边界跳到旧 b 的下一格，l = max(0, 1 + 1) = 2。"],
      [3,"把 b 的最近位置从 1 更新为 2。"],[4,"窗口只剩一个 b，最长长度仍为 2。"],
      [1,"读到最后一个 a，它上次在下标 0，已经位于窗口外。"],[2,"l = max(2, 0 + 1) = 2，左边界不能退回 1。"],
      [3,"把 a 的最近位置更新为 3。"],[4,"窗口 ba，长度 2，扫描完成。"]
    ],
    java: `import java.util.*;

class Solution {
    public int lengthOfLongestSubstring(String s) {
        Map<Character,Integer> last = new HashMap<>();
        int l = 0, best = 0;
        for (int r = 0; r < s.length(); r++) {
            char c = s.charAt(r); // 右端纳入一个字符，检查它上一次出现的位置是否还在窗口内
            l = Math.max(l, last.getOrDefault(c, -1) + 1); // 越过窗口内的旧字符，没见过时下界为零
            last.put(c, r); // 先利用旧下标，再登记当前下标
            best = Math.max(best, r - l + 1); // 两端都包含在窗口中，需要加一
        }
        return best;
    }
}`
  },
  // 438 · 找到字符串中所有字母异位词
  438: {
    topic: "定长窗口比词频",
    task: "给小写字符串 s 和非空 p，找出 s 中所有与 p 字母种类、次数完全相同的连续子串，返回起点下标。允许重叠。",
    example: ["s=\"abac\", p=\"ab\"","[0,1]"],
    vars: [["m","目标长度"],["need","目标词频"],["win","当前窗口词频"]],
    question: "为什么移出的是 r−m？希望保留的区间从 r−m+1 开始，因此紧挨它左边的那个字符刚好过期。窗口可以只移动一格，重叠解就不会漏掉。",
    time: "O(26n+m)，每次比较 26 个计数",
    space: "O(26)，两份固定字母表",
    memory: "右进左出，等长比次数。",
    frames: [[1,"need={a:1,b:1}"],[2,"r=1，已装入 ab"],[4,"ab 满足，记录 0"],[4,"加入 a 并移出旧 a，ba 满足，记录 1"],[4,"加入 c 并移出 b，ac 不满足"]],
    java: `import java.util.*;

class Solution {
    public List<Integer> findAnagrams(String s, String p) {
        int[] need = new int[26], win = new int[26];
        int m = p.length();
        List<Integer> ans = new ArrayList<>();
        for (int i = 0; i < m; i++) need[p.charAt(i)-'a']++; // 分别统计每个字母需要几份
        for (int r = 0; r < s.length(); r++) {
            win[s.charAt(r)-'a']++; // 先纳入右边字符
            if (r >= m) win[s.charAt(r-m)-'a']--; // 超过目标长度时移除最左边一份
            if (Arrays.equals(win, need)) ans.add(r-m+1); // 总数一致也保证了窗口已达到目标长度
        }
        return ans;
    }
}`
  },
  // 560 · 和为 K 的子数组
  560: {
    topic: "前缀和统计起点",
    task: "统计和恰好等于 k 的非空连续子数组个数，数组里可以有零和负数。",
    example: ["nums=[1,-1,1], k=1","3"],
    vars: [["sum","走到当前的前缀和"],["freq","每种旧前缀和出现次数"],["ans","合法区间总数"]],
    question: "为什么表里要先放一个零？从下标 0 开始的区间要减去空前缀。后面再次得到 0 时也要累计次数，两个不同起点能贡献两个答案。",
    time: "平均 O(n)，每项查表并更新",
    space: "O(n)，最多 n+1 种前缀",
    memory: "当前减目标，查旧值有多少，查完再记账。",
    frames: [[1,"freq={0:1}"],[2,"读 1，sum=1"],[3,"查 0 有 1 个，ans=1"],[4,"记录 1 后再读 −1，sum=0，查 −1 未命中，freq[0]=2"],[2,"最后一个 1 使 sum=1"],[3,"查 0 有两种起点，ans=1+2=3"]],
    java: `import java.util.*;

class Solution {
    public int subarraySum(int[] nums, int k) {
        Map<Integer,Integer> freq = new HashMap<>();
        freq.put(0, 1); // 空前缀提供一个起点
        int sum = 0, ans = 0;
        for (int x : nums) {
            sum += x; // 把当前元素包含进前缀
            ans += freq.getOrDefault(sum-k, 0); // 右前缀减左前缀等于 k，反推出要查的左前缀
            freq.merge(sum, 1, Integer::sum); // 查完才计入当前前缀，避免 k 为零时算入空区间
        }
        return ans;
    }
}`
  },
  // 239 · 滑动窗口最大值
  239: {
    topic: "单调递减队列",
    task: "窗口大小固定为 k，从左向右每次移动一格，依次返回每个完整窗口里的最大值。",
    example: ["nums=[4,2,3,1], k=3","[4,3]"],
    vars: [["q","候选下标，值从大到小"],["i","窗口右端"],["ans","每个窗口的答案"]],
    question: "为什么能扔掉队尾？新数更大或相等，同时比旧数更晚离开窗口。以后只要旧数还在，新数一定也在，旧数没有胜出的机会。",
    time: "O(n)，每个下标最多进出一次",
    space: "O(k)，只存窗口中的候选",
    memory: "头去过期，尾去弱小，队首报最大。",
    frames: [[1,"i=0，队列为空"],[3,"依次放入 4、2，下标队列 [0,1]"],[3,"读 3 淘汰 2，队列 [0,2]"],[4,"窗口 [4,2,3] → 4"],[4,"下标 0 过期，加入 1 后队列 [2,3] → 3"]],
    java: `import java.util.*;

class Solution {
    public int[] maxSlidingWindow(int[] a, int k) {
        Deque<Integer> q = new ArrayDeque<>();
        int[] ans = new int[a.length-k+1];
        for (int i = 0; i < a.length; i++) {
            if (!q.isEmpty() && q.peek() <= i-k) q.poll(); // 存下标才能判断队首是否过期
            while (!q.isEmpty() && a[q.peekLast()] <= a[i]) q.pollLast(); // 从尾部淘汰被新数压住的候选
            q.offerLast(i); // 新数一定是最晚过期的，放在末尾
            if (i >= k-1) ans[i-k+1] = a[q.peek()]; // 窗口填满后，取队首下标对应的值
        }
        return ans;
    }
}`
  },
  // 76 · 最小覆盖子串
  76: {
    topic: "可变窗口与缺口",
    task: "在 s 中找包含 t 所有字符且数量足够的最短连续片段，区分大小写。t 非空，只含英文字母，无解返回空串。",
    example: ["s=\"DAABBC\", t=\"ABC\"","\"ABBC\""],
    vars: [["need","每个字母还缺几份"],["missing","总缺口"],["l","左端"],["start","最优起点"]],
    question: "为什么计数可以为负？负数表示窗口里有富余。移出多余的 A 只会把 −1 变为 0，移走最后一份才会重新产生缺口。",
    time: "O(m+n)，两端只向右移动",
    space: "O(128)，使用固定字符表，不计返回串",
    memory: "右边补齐，左边缩短，破坏前记答案。",
    frames: [[1,"DAABB 中还缺 C，missing=1"],[1,"读入 C，missing=0，开始收缩"],[2,"先记 DAABBC，长度 6"],[3,"移走 D 和多余的 A，最短更新为 ABBC"],[3,"再移 A，missing=1，停止收缩"]],
    java: `class Solution {
    public String minWindow(String s, String t) {
        int[] need = new int[128];
        for (int i = 0; i < t.length(); i++) need[t.charAt(i)]++;
        int missing = t.length(), l = 0, start = 0, best = s.length()+1;
        for (int r = 0; r < s.length(); r++) {
            if (need[s.charAt(r)]-- > 0) missing--; // 先检查原来是否缺这一份，再减去一个需求
            while (missing == 0) {
                if (r-l+1 < best) {
                    best = r-l+1;
                    start = l; // 趁覆盖仍然成立，保存更短的区间
                }
                if (++need[s.charAt(l++)] > 0) missing++; // 移出左端后，只有需求变正才说明缺了一个字符
            }
        }
        return best > s.length() ? "" : s.substring(start, start+best);
    }
}`
  },
  // 53 · 最大子数组和
  53: {
    topic: "以当前位置结尾的最优和",
    task: "给非空整数数组，找出和最大的非空连续子数组，返回这个和。",
    example: ["[-2,3,-1,4,-5]","6"],
    vars: [["end","必须在当前元素结束的最大和"],["best","所有结束位置中的最大值"]],
    question: "为什么不能直接返回 end？最优片段可以提前结束。示例中最后加入 −5 时结尾和降到 1，但之前的 6 必须保留。全负数组也要选一个数。",
    time: "O(n)，每个位置做一次选择",
    space: "O(1)，仅保留上个状态和全局答案",
    memory: "负担就丢掉，盈利才接上，沿途记最高。",
    frames: [[1,"end=best=−2"],[2,"3+max(0,−2)=3"],[2,"−1+3=2"],[2,"4+2=6"],[3,"best=6"],[3,"读完 −5，end=1，best 仍为 6"]],
    java: `class Solution {
    public int maxSubArray(int[] nums) {
        int end = nums[0], best = end; // 用第一项保证选中的区间非空
        for (int i = 1; i < nums.length; i++) {
            end = nums[i] + Math.max(0, end); // 前段若为负就从当前元素重新开始
            best = Math.max(best, end); // 枚举所有可能的结尾，保留最大值
        }
        return best;
    }
}`
  },
  // 56 · 合并区间
  56: {
    topic: "排序后合并重叠段",
    task: "将所有有交集的闭区间合并，返回覆盖范围相同且互不重叠的区间。共享端点也算相交。",
    example: ["[[5,7],[1,3],[3,4]]","[[1,4],[5,7]]"],
    vars: [["cur","当前区间"],["out","已合并的区间列表"],["last","最后一段的下标"]],
    question: "为什么只用比较最后一段？起点已经递增，一旦某段与下一段断开，后面所有起点都更靠右，再也不可能碰到这段。",
    time: "O(n log n)，排序占主导",
    space: "O(n)，排序及列表",
    memory: "起点排序，断开另起，重合取远。",
    frames: [[1,"[1,3] [3,4] [5,7]"],[2,"加入 [1,3]"],[3,"3≤3，合成 [1,4]"],[4,"5>4，最终两段 [1,4] [5,7]"]],
    java: `import java.util.*;

class Solution {
    public int[][] merge(int[][] intervals) {
        Arrays.sort(intervals, Comparator.comparingInt(a -> a[0])); // 把可能相交的区间排到一起
        List<int[]> out = new ArrayList<>();
        for (int[] cur : intervals) {
            int last = out.size()-1;
            if (last < 0 || cur[0] > out.get(last)[1]) {
                out.add(cur.clone()); // 起点严格超过旧终点，开一个新区间
            } else {
                int[] prev = out.get(last);
                prev[1] = Math.max(prev[1], cur[1]); // 遇到被包含的区间时，旧终点不能缩小
            }
        }
        return out.toArray(new int[0][]); // 列表中每一项对应一个独立区间
    }
}`
  },
  // 189 · 轮转数组
  189: {
    topic: "三次反转",
    task: "把非空数组向右循环移动 k 步，k 非负，要求原地修改。",
    example: ["nums=[1,2,3,4,5], k=2","[4,5,1,2,3]"],
    vars: [["k","取余后的步数"],["l,r","当前反转区间两端"]],
    question: "为什么要反转三次？把数组看成前段 A 和末尾 k 个数 B。整体倒序得到反向 B 加反向 A，再各自翻正就变成 BA。",
    time: "O(n)，整体和两段各覆盖全数组一次",
    space: "O(1)，原地交换",
    memory: "先翻全体，再翻前 k，最后翻余下。",
    frames: [[1,"2 % 5 = 2"],[2,"[5,4,3,2,1]"],[3,"[4,5,3,2,1]"],[4,"[4,5,1,2,3]"]],
    java: `class Solution {
    public void rotate(int[] a, int k) {
        k %= a.length; // 绕一整圈等于没动，先去掉整圈
        reverse(a, 0, a.length-1); // 把后段送到前面，此时两段内部都倒序
        reverse(a, 0, k-1); // 恢复原来最后 k 项的顺序
        reverse(a, k, a.length-1); // 恢复剩余部分，k 为零时相当于整体翻回去
    }
    private void reverse(int[] a, int l, int r) {
        while (l < r) {
            int t = a[l];
            a[l++] = a[r];
            a[r--] = t;
        }
    }
}`
  },
  // 238 · 除了自身以外数组的乘积
  238: {
    topic: "左右两趟累乘",
    task: "返回数组，每个位置存原数组中除自己以外所有元素的乘积。不能使用除法，要求线性时间。",
    example: ["[2,0,3]","[0,6,0]"],
    vars: [["ans[i]","先存左积再存答案"],["right","当前下标右边的乘积"]],
    question: "为什么先写答案再更新乘积？当前位置不能参与自己的结果。先乘入当前值会多算自己，遇到零尤其明显。边界外没有数字时乘积为 1。",
    time: "O(n)，两次扫描",
    space: "O(1)，不计返回数组",
    memory: "左积先存好，右积乘上去，自己最后入。",
    frames: [[1,"ans[0]=1"],[2,"左积 [1,2,0]"],[3,"i=2，0×1=0"],[4,"right=3，下一项 2×3=6"],[4,"乘入 0 后 right=0，首项得到 0"]],
    java: `class Solution {
    public int[] productExceptSelf(int[] a) {
        int n = a.length;
        int[] ans = new int[n];
        ans[0] = 1; // 第一个位置左边是空积
        for (int i = 1; i < n; i++) ans[i] = ans[i-1]*a[i-1]; // 沿用前一个左积，只乘前一个数
        int right = 1;
        for (int i = n-1; i >= 0; i--) {
            ans[i] *= right; // 左右两段正好避开当前项
            right *= a[i]; // 当前数会成为下一位置的右侧因子
        }
        return ans;
    }
}`
  },
  // 41 · 缺失的第一个正数
  41: {
    topic: "下标充当存储格",
    task: "找出无序整数数组缺失的最小正整数，允许修改原数组，要求线性时间和常数额外空间。",
    example: ["[3,4,-1,1]","2"],
    vars: [["n","数组长度"],["i","正在整理的位置"],["j","数字应在的位置"]],
    question: "为什么只管 1 到 n？n 个位置最多能填满前 n 个正整数，全部齐全才返回 n+1。重复数字已经有代表时必须停下，否则两个相同数字会无限交换。",
    time: "O(n)，每次交换至少归位一个数",
    space: "O(1)，原地整理",
    memory: "数字 x 坐 x−1，重复停，空位报号。",
    frames: [[1,"i=0，3 合法，目标格 2 还没放 3"],[2,"j=2，换回 −1 后停止这一轮"],[3,"[-1,4,3,1]"],[3,"4 归位，得到 [-1,1,3,4]"],[3,"1 归位，得到 [1,-1,3,4]"],[4,"下标 1 缺少 2，返回 2"]],
    java: `class Solution {
    public int firstMissingPositive(int[] a) {
        int n = a.length;
        for (int i = 0; i < n; i++) {
            while (a[i] >= 1 && a[i] <= n && a[a[i]-1] != a[i]) { // 先检查范围，再安全访问目标格
                int j = a[i]-1; // 每次交换后重新检查搬回来的数
                int t = a[j];
                a[j] = a[i];
                a[i] = t; // 把被占位置的旧数接回来，不能丢掉
            }
        }
        for (int i = 0; i < n; i++) {
            if (a[i] != i+1) return i+1; // 从小到大找第一个没坐对的格子
        }
        return n+1;
    }
}`
  },
  // 73 · 矩阵置零
  73: {
    topic: "首行首列作标记",
    task: "把矩阵中原本为 0 的元素所在行和列全部置零，原地修改。新写入的零不能继续扩散。",
    example: ["[[1,2,3],[4,0,6],[7,8,9]]","[[1,0,3],[0,0,0],[7,0,9]]"],
    vars: [["row","首行原本有零"],["col","首列原本有零"],["a[i][0]","第 i 行的标记"]],
    question: "为什么最后处理首行和首列？它们临时借给其他行列存标记。若提前清空，读取标记时会误判整张表。左上角一个格子也无法独立承载两份信息。",
    time: "O(mn)，常数次扫描",
    space: "O(1)，借用矩阵边界",
    memory: "先存边界，再打标记，先清内部，最后边界。",
    frames: [[1,"row=false，col=false"],[2,"中心为零，标记 [1][0] 和 [0][1]"],[3,"补清 [1][2] 和 [2][1]"],[4,"两个开关均关闭，保留四角"]],
    java: `import java.util.*;

class Solution {
    public void setZeroes(int[][] a) {
        int m = a.length, n = a[0].length;
        boolean row = false, col = false;
        for (int x : a[0]) row |= x == 0;
        for (int[] line : a) col |= line[0] == 0; // 先单独保存首行和首列的原始状态
        for (int i = 1; i < m; i++) {
            for (int j = 1; j < n; j++) {
                if (a[i][j] == 0) a[i][0] = a[0][j] = 0; // 发现零只在对应边界登记
            }
        }
        for (int i = 1; i < m; i++) {
            for (int j = 1; j < n; j++) {
                if (a[i][0] == 0 || a[0][j] == 0) a[i][j] = 0; // 两种标记有一个命中就清零
            }
        }
        if (row) Arrays.fill(a[0], 0);
        if (col) for (int[] line : a) line[0] = 0; // 此时标记已用完，按原始状态处理边界
    }
}`
  },
  // 54 · 螺旋矩阵
  54: {
    topic: "逐圈缩小边界",
    task: "从矩阵左上角出发，按顺时针螺旋顺序访问所有元素，返回访问序列。",
    example: ["[[1,2,3],[4,5,6]]","[1,2,3,6,5,4]"],
    vars: [["t,b","剩余区域的上下边界"],["l,r","剩余区域的左右边界"]],
    question: "为什么走下边和左边前还要检查？只剩一行时，上边走完就已经耗尽行。只剩一列时，右边走完也耗尽列。再走回去会重复添加。",
    time: "O(mn)，每格访问一次",
    space: "O(1)，不计答案",
    memory: "上右下左走一圈，走完一边收一边。",
    frames: [[1,"向右 [1,2,3]"],[2,"向下追加 6"],[3,"还剩第 1 行，第 0 到 1 列"],[4,"向左追加 5、4"],[5,"b<t，不再追加"]],
    java: `import java.util.*;

class Solution {
    public List<Integer> spiralOrder(int[][] a) {
        List<Integer> ans = new ArrayList<>();
        int t = 0, b = a.length-1, l = 0, r = a[0].length-1;
        while (t <= b && l <= r) {
            for (int j = l; j <= r; j++) ans.add(a[t][j]); // 横向读完顶行，下一步从它下面开始
            t++;
            for (int i = t; i <= b; i++) ans.add(a[i][r]); // 沿右边向下，避开右上角
            r--;
            if (t > b || l > r) break; // 若剩余矩形已经为空就立即结束
            for (int j = r; j >= l; j--) ans.add(a[b][j]); // 沿底边逆向读，跳过已读的右端
            b--;
            for (int i = b; i >= t; i--) ans.add(a[i][l]); // 左边向上回到内圈的入口
            l++;
        }
        return ans;
    }
}`
  },
  // 48 · 旋转图像
  48: {
    topic: "转置加左右翻转",
    task: "将 n×n 方阵顺时针旋转 90 度，只能在原矩阵上操作。",
    example: ["[[1,2],[3,4]]","[[3,1],[4,2]]"],
    vars: [["i","行号"],["j","列号"],["t","交换时暂存旧值"]],
    question: "为什么先转置再翻转每一行？坐标 (i,j) 先变成 (j,i)，再变成 (j,n−1−i)，正好是顺时针旋转的落点。两步颠倒方向就反了。",
    time: "O(n²)，每个元素最多参与两次交换",
    space: "O(1)，只用临时变量",
    memory: "沿对角线翻，再把每行反。",
    frames: [[1,"i=0，j=1，选中 2 和 3"],[2,"[[1,3],[2,4]]"],[3,"第一行 [3,1]"],[3,"第二行 [4,2]"]],
    java: `class Solution {
    public void rotate(int[][] a) {
        int n = a.length;
        for (int i = 0; i < n; i++) {
            for (int j = i+1; j < n; j++) { // 只走上三角，每一对只交换一次
                int t = a[i][j];
                a[i][j] = a[j][i];
                a[j][i] = t; // 交换对称位置完成转置
            }
        }
        for (int[] row : a) {
            for (int j = 0; j < n/2; j++) {
                int t = row[j];
                row[j] = row[n-1-j];
                row[n-1-j] = t; // 左右镜像，奇数阶中间列自然不动
            }
        }
    }
}`
  },
  // 240 · 搜索二维矩阵 II
  240: {
    topic: "从右上角排除行列",
    task: "矩阵的每一行从左到右递增，每一列从上到下递增。判断目标值是否存在。",
    example: ["matrix=[[1,4,7],[2,5,8]], target=5","true"],
    vars: [["i","剩余区域最上行"],["j","剩余区域最右列"],["x","当前比较值"]],
    question: "为什么从右上角出发？它既是当前行最大值，又是当前列最小值。比目标大能删列，比目标小能删行。左上角太小时无法决定删哪边。",
    time: "O(m+n)，最多走完一条高和一条宽",
    space: "O(1)，只记录坐标",
    memory: "右上出发，大了向左，小了向下。",
    frames: [[1,"坐标 (0,2)，x=7"],[2,"7>5，删去最后一列，看到 4"],[3,"4<5，向下到 (1,1)，命中 5"]],
    java: `class Solution {
    public boolean searchMatrix(int[][] a, int target) {
        int i = 0, j = a[0].length-1;
        while (i < a.length && j >= 0) {
            int x = a[i][j]; // 始终查看尚未被排除区域的右上角
            if (x == target) return true;
            if (x > target) j--; // 该列更下面的值只会更大
            else i++; // 该行左边的值更小，舍弃整行
        }
        return false;
    }
}`
  },
  // 160 · 相交链表
  160: {
    topic: "交换路线对齐链表",
    task: "两条无环单链表可能共享同一段尾链。返回第一个公共节点的引用，若没有则返回 null，保持原结构。",
    example: ["A: 1→2→8→9，B: 3→8→9，共享 8→9","节点 8"],
    vars: [["a","从 A 出发的指针"],["b","从 B 出发的指针"]],
    question: "为什么换头能对齐？两人先后走过各自的独有段、公共尾和对方的独有段，总距离相等。无交点时最终一起到 null。判断必须比较引用，值相同不一定是同一节点。",
    time: "O(m+n)，每人最多走两条链",
    space: "O(1)，两个引用",
    memory: "走完换条路，同址才相逢。",
    frames: [[1,"a=1，b=3"],[2,"a=2，b 还在 3"],[3,"(a,b)=(2,8) → (8,9) → (9,null)"],[3,"(null,1) → (3,2) → (8,8)"]],
    java: `class Solution {
    public ListNode getIntersectionNode(ListNode headA, ListNode headB) {
        ListNode a = headA, b = headB; // 两人同时从各自表头出发
        while (a != b) {
            a = a == null ? headB : a.next; // 走到空位后切换到另一条链
            b = b == null ? headA : b.next; // 另一人也按同样规则走一步
        }
        return a;
    }
}`
  },
  // 206 · 反转链表
  206: {
    topic: "三个指针",
    task: "把单链表的所有 next 指向反过来，返回新的头节点。节点的值不变。反转后原头节点成为尾节点，空链表仍返回 null。这是回文链表和 K 个一组翻转链表的基础。",
    example: ["head → 1 → 2 → 3 → 4 → null","4 → 3 → 2 → 1 → null"],
    vars: [["pre","前一个节点，指向已经反转好的链表头部"],["cur","当前节点，正在处理它的 next"],["temp","临时节点，保存未处理部分的入口"]],
    question: "为什么最后返回 pre？循环结束时 cur 已经指向 null，pre 指向原来的最后一个节点 4。head 仍然指向节点 1，它现在是尾节点。cur.next = pre 改变节点之间的连接，pre = cur 只改变变量指向的节点。",
    time: "O(n)，每个节点反转一次",
    space: "O(1)，只需三个辅助引用",
    memory: "先保存，再反转，移 pre，移 cur。",
    frames: [[1,"null     1 → 2 → 3 → 4 → null\npre = null　cur = 1　temp = 2"],[2,"null ← 1     2 → 3 → 4 → null\npre = null　cur = 1　temp = 2"],[3,"null ← 1     2 → 3 → 4 → null\npre = 1　cur = 1　temp = 2"],[4,"null ← 1     2 → 3 → 4 → null\npre = 1　cur = 2　temp = 2"],[1,"null ← 1     2 → 3 → 4 → null\npre = 1　cur = 2　temp = 3"],[2,"null ← 1 ← 2     3 → 4 → null\npre = 1　cur = 2　temp = 3"],[3,"null ← 1 ← 2     3 → 4 → null\npre = 2　cur = 2　temp = 3"],[4,"null ← 1 ← 2     3 → 4 → null\npre = 2　cur = 3　temp = 3"],[1,"null ← 1 ← 2     3 → 4 → null\npre = 2　cur = 3　temp = 4"],[2,"null ← 1 ← 2 ← 3     4 → null\npre = 2　cur = 3　temp = 4"],[3,"null ← 1 ← 2 ← 3     4 → null\npre = 3　cur = 3　temp = 4"],[4,"null ← 1 ← 2 ← 3     4 → null\npre = 3　cur = 4　temp = 4"],[1,"null ← 1 ← 2 ← 3     4 → null\npre = 3　cur = 4　temp = null"],[2,"null ← 1 ← 2 ← 3 ← 4     null\npre = 3　cur = 4　temp = null"],[3,"null ← 1 ← 2 ← 3 ← 4     null\npre = 4　cur = 4　temp = null"],[4,"null ← 1 ← 2 ← 3 ← 4     null\npre = 4　cur = null　temp = null"]],
    java: `class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode pre = null;
        ListNode cur = head;
        while (cur != null) {
            ListNode temp = cur.next; // 保存下一个节点。马上要改写 cur.next，没有 temp 就会丢失剩下的链表
            cur.next = pre; // 反转指针。处理节点 2 时，把原来的 2 → 3 改成 2 → 1，这一步真正改变了链表
            pre = cur; // 移动 pre，让它指向刚刚反转完成的节点，成为已反转部分的新表头
            cur = temp; // 移动 cur，沿着刚才保存的入口继续处理原链表的下一节点
        }
        return pre;
    }
}`
  },
  // 234 · 回文链表
  234: {
    topic: "后半段反转",
    task: "判断单链表从前往后和从后往前的值是否完全一致。要求线性时间、常数额外空间。",
    example: ["1→2→3→2→1","true"],
    vars: [["slow","前半段末尾或中点"],["fast","每次走两步"],["right","反转后的后半段入口"]],
    question: "为什么只比较到右链结束？奇数长度的中点天然和自己相同，所以右边只取需要配对的节点。即使提前发现不同，也要恢复后半段再返回。",
    time: "O(n)，找中点、反转和比较都是线性",
    space: "O(1)，复用节点",
    memory: "快慢找中点，后段翻过来，比完再还原。",
    frames: [[1,"slow 到 3，fast 到末尾 1"],[2,"右边 2→1 翻成 1→2"],[3,"1=1，再比 2=2，ok=true"],[4,"恢复 3→2→1"]],
    java: `class Solution {
    public boolean isPalindrome(ListNode head) {
        if (head == null) return true;
        ListNode slow = head, fast = head;
        while (fast.next != null && fast.next.next != null) {
            slow = slow.next;
            fast = fast.next.next; // 快指针能走两步才前进，让慢指针停在分界处
        }
        ListNode right = reverse(slow.next); // 让原尾节点变成右半段第一个比较对象
        ListNode p = head;
        boolean ok = true;
        for (ListNode q = right; q != null; q = q.next) {
            if (p.val != q.val) ok = false; // 逐对比较节点值，保留比较结果
            p = p.next;
        }
        slow.next = reverse(right); // 把原链表的后半段接回去
        return ok;
    }
    private ListNode reverse(ListNode cur) {
        ListNode pre = null;
        while (cur != null) {
            ListNode temp = cur.next;
            cur.next = pre;
            pre = cur;
            cur = temp;
        }
        return pre;
    }
}`
  },
  // 141 · 环形链表
  141: {
    topic: "快慢追赶",
    task: "判断单链表是否有环，即沿 next 能否再次回到已经访问的节点。不要修改链表。",
    example: ["1→2→3→4，4 的 next 指向 2","true"],
    vars: [["slow","每轮一步"],["fast","每轮两步"]],
    question: "快指针会跳过慢指针吗？两人入环以后，每轮相对距离恰好缩短一格，最多一圈就会相遇。要先走再判断，否则起点重合会误报。",
    time: "O(n)，入环后至多再走一圈",
    space: "O(1)，两个引用",
    memory: "快二慢一，遇空无环，同址有环。",
    frames: [[1,"起点 (1,1)，允许前进"],[2,"slow=2"],[3,"fast=3，下一轮 (3,2)"],[4,"第三轮 (4,4)，有环"]],
    java: `class Solution {
    public boolean hasCycle(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) { // 先检查两次跳转是否安全
            slow = slow.next; // 慢指针前进一步
            fast = fast.next.next; // 快指针跨两格，每轮多走一格
            if (slow == fast) return true; // 地址相同才算追上
        }
        return false;
    }
}`
  },
  // 142 · 环形链表 II
  142: {
    topic: "从相遇点找入口",
    task: "若单链表有环，返回第一个进入环的节点，否则返回 null。不能修改链表。",
    example: ["1→2→3→4，尾部指向 2","节点 2"],
    vars: [["slow","慢指针"],["fast","快指针"],["p","从头重新出发的指针"]],
    question: "为什么同速再走会在入口相遇？设头到入口距离 a，慢指针共走 s 步。相遇时快指针多走的 s 步是整圈，所以从相遇点再走 a 步等价于从头走 a 步。头指针进入环前两者不可能相遇。",
    time: "O(n)，追赶和再次同步各一次",
    space: "O(1)，只移动指针",
    memory: "快慢相遇，一人回头，同速到入口。",
    frames: [[1,"(2,3) → (3,2) → (4,4)"],[2,"p=1，slow=4"],[3,"p=2，slow=2，入口确定"]],
    java: `class Solution {
    public ListNode detectCycle(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next; // 先按一慢二快寻找环内的相遇点
            if (slow == fast) {
                ListNode p = head; // 留一个指针在环里，另一个回到头部
                while (p != slow) {
                    p = p.next;
                    slow = slow.next; // 这次每人都只走一步
                }
                return p;
            }
        }
        return null;
    }
}`
  },
  // 21 · 合并两个有序链表
  21: {
    topic: "双路有序归并",
    task: "合并两条非降序单链表，复用原节点，返回新链表的头节点。",
    example: ["a=1→4，b=2→3","1→2→3→4"],
    vars: [["dummy","虚拟头节点"],["tail","已合并段的尾部"],["a,b","两条链的剩余入口"]],
    question: "为什么剩下的链能整体接上？刚才选走的是两个头中较小的一个，剩下所有节点都不小于它，而且剩余链内部已有序。",
    time: "O(m+n)，每个节点最多选一次",
    space: "O(1)，复用原节点",
    memory: "两头比小，尾巴跟上，一边走完接另一边。",
    frames: [[1,"tail=dummy"],[2,"1≤2，选 a 的 1"],[3,"接着选 2，再选 3"],[4,"b 为空，接上 4"]],
    java: `class Solution {
    public ListNode mergeTwoLists(ListNode a, ListNode b) {
        ListNode dummy = new ListNode(0), tail = dummy; // 用虚拟节点消除第一次接入的特判
        while (a != null && b != null) {
            if (a.val <= b.val) {
                tail.next = a; // 把更小的头节点接到结果末端
                a = a.next;
            } else {
                tail.next = b; // 来自右链时只移动右链入口
                b = b.next;
            }
            tail = tail.next;
        }
        tail.next = a == null ? b : a; // 其中一条已空，直接拼上另一条尾链
        return dummy.next;
    }
}`
  },
  // 2 · 两数相加
  2: {
    topic: "逐位相加和进位",
    task: "两条链表分别逆序保存两个非负整数的十进制数字，每个节点一位。把和也按低位在前的顺序返回。",
    example: ["9→9 和 1，表示 99+1","0→0→1"],
    vars: [["carry","上一位进位"],["sum","当前位总和"],["tail","结果链尾"]],
    question: "为什么循环还要检查 carry？两个输入都耗尽后可能仍有一个最高位。例如 99+1 最后的 1 完全来自进位。",
    time: "O(max(m,n))，逐位处理",
    space: "O(1)，不计结果链",
    memory: "缺位补零，模十落位，除十进位。",
    frames: [[1,"个位初始 sum=0"],[2,"9+1=10，写 0"],[3,"carry=1"],[3,"十位 9+1=10，再写 0，仍进 1"],[3,"百位只剩进位，写 1，carry=0"]],
    java: `class Solution {
    public ListNode addTwoNumbers(ListNode a, ListNode b) {
        ListNode dummy = new ListNode(0), tail = dummy;
        int carry = 0;
        while (a != null || b != null || carry != 0) {
            int sum = carry; // 先接收上一位的进位，缺失的数字不参与相加
            if (a != null) {
                sum += a.val;
                a = a.next;
            }
            if (b != null) {
                sum += b.val;
                b = b.next;
            }
            tail.next = new ListNode(sum % 10); // 个位留在当前节点
            tail = tail.next;
            carry = sum / 10; // 十位交给下一轮
        }
        return dummy.next;
    }
}`
  },
  // 19 · 删除链表的倒数第 N 个结点
  19: {
    topic: "固定间距定位前驱",
    task: "删除链表从尾部数第 n 个节点并返回新头，n 从 1 开始且保证有效，尝试一次遍历。",
    example: ["1→2→3→4，n=2","1→2→4"],
    vars: [["dummy","头节点的前驱"],["fast","领先 n 步"],["slow","待删节点的前驱"]],
    question: "为什么让 fast 停在尾节点？此时 slow 后面恰好还有 n 个节点，要删除的正是它的下一个。删除首节点时 slow 会停在 dummy。",
    time: "O(n)，指针各走至多一遍链",
    space: "O(1)，间距代替长度数组",
    memory: "快先走 n，快到尾，慢删后。",
    frames: [[1,"fast=2，slow=dummy"],[2,"(fast,slow)=(3,1) → (4,2)"],[3,"2 跳过 3，指向 4"]],
    java: `class Solution {
    public ListNode removeNthFromEnd(ListNode head, int n) {
        ListNode dummy = new ListNode(0);
        dummy.next = head;
        ListNode fast = dummy, slow = dummy;
        for (int i = 0; i < n; i++) fast = fast.next; // 从同一起点建立 n 步间隔
        while (fast.next != null) {
            fast = fast.next;
            slow = slow.next; // 一起走，保持间距不变
        }
        slow.next = slow.next.next; // 绕开目标节点，把前驱直接连到后继
        return dummy.next;
    }
}`
  },
  // 24 · 两两交换链表中的节点
  24: {
    topic: "成对改接节点",
    task: "每两个相邻节点交换一次，返回新头。必须改变连接关系，不能只交换值，奇数长度时保留最后一个节点。",
    example: ["1→2→3","2→1→3"],
    vars: [["pre","本组的前驱"],["a","原第一个节点"],["b","原第二个节点"]],
    question: "为什么下一轮让 pre 指向 a？交换后组内顺序是 b→a，原来的第一个节点成了这一组的尾巴，它正好在下一组之前。",
    time: "O(n)，每组改三条边",
    space: "O(1)，固定数量引用",
    memory: "一接后，二接一，前接二，尾跟进。",
    frames: [[1,"1→3，b 仍指向 2"],[2,"2→1→3"],[3,"dummy→2→1→3"],[4,"pre=1，剩余 3 保持原样"]],
    java: `class Solution {
    public ListNode swapPairs(ListNode head) {
        ListNode dummy = new ListNode(0);
        dummy.next = head;
        ListNode pre = dummy;
        while (pre.next != null && pre.next.next != null) {
            ListNode a = pre.next, b = a.next;
            a.next = b.next; // 先让第一个节点接住剩余部分，避免后续成环
            b.next = a; // 把第二个节点挪到第一个前面
            pre.next = b; // 让上一组接上新的组头
            pre = a; // 旧组头现在是组尾，不足两个时退出
        }
        return dummy.next;
    }
}`
  },
  // 25 · K 个一组翻转链表
  25: {
    topic: "整组检查再反转",
    task: "每 k 个节点为一组反转链表，最后不足 k 个的部分保持原样。k 为正数，只能改链接。",
    example: ["1→2→3→4→5，k=2","2→1→4→3→5"],
    vars: [["before","本组前驱"],["end","第 k 个节点"],["after","下一组入口"],["first","旧组头"]],
    question: "为什么 pre 初始指向 after？本组第一个节点反转后就是尾节点，它应该直接指向下一组。必须提前保存 after，反转过程中 end.next 会改变。",
    time: "O(n)，每组先检查再反转",
    space: "O(1)，复用节点",
    memory: "先数够，再反转，头变尾，接下组。",
    frames: [[1,"第一组数够 1、2，end=2"],[2,"pre=3，cur=1"],[3,"1→3，再让 2→1"],[4,"dummy→2→1→3→4→5"],[5,"前驱移到 1，下一组翻成 4→3，最后 5 不动"]],
    java: `class Solution {
    public ListNode reverseKGroup(ListNode head, int k) {
        ListNode dummy = new ListNode(0);
        dummy.next = head;
        ListNode before = dummy;
        while (true) {
            ListNode end = before;
            for (int i = 0; i < k; i++) {
                end = end.next;
                if (end == null) return dummy.next; // 必须凑齐一组才动手，剩余部分直接保留
            }
            ListNode first = before.next, after = end.next;
            ListNode pre = after, cur = first; // 把下一组当作本组反转的终点
            while (cur != after) {
                ListNode temp = cur.next;
                cur.next = pre; // 保存后继再反转，到 after 之前停下
                pre = cur;
                cur = temp;
            }
            before.next = pre; // 上一组的尾接到反转后的新头
            before = first; // 旧组头成为下一组的前驱
        }
    }
}`
  },
  // 138 · 随机链表的复制
  138: {
    topic: "原节点与副本的映射",
    task: "深拷贝带 next 和 random 的链表。random 可指向任意节点或 null。新链中不能有指针回到原链。",
    example: ["A(7)→B(7)，两条随机边都指向 B","A′→B′，两条随机边均指向 B′"],
    vars: [["copy","原节点与副本的对应表"],["p","原节点"],["q","新节点"]],
    question: "为什么不能按值建表？两个值为 7 的节点可能指向不同地方。按对象身份建表才能区分，先造齐所有副本才能连接尚未访问的目标。",
    time: "平均 O(n)，两次遍历",
    space: "O(n)，保存映射",
    memory: "先造点，再连线，两个方向都查表。",
    frames: [[1,"A→A′，B→B′"],[2,"A′.next=B′"],[3,"A′.random=B′"],[3,"B′.random=B′，保留自环"]],
    java: `import java.util.*;

class Solution {
    public Node copyRandomList(Node head) {
        Map<Node,Node> copy = new IdentityHashMap<>();
        for (Node p = head; p != null; p = p.next) {
            copy.put(p, new Node(p.val)); // 以原对象为键，值相同也各建一份
        }
        for (Node p = head; p != null; p = p.next) {
            Node q = copy.get(p);
            q.next = copy.get(p.next); // 原后继对应的副本就是新后继，空键自然得到 null
            q.random = copy.get(p.random); // 随机边也必须落在副本上
        }
        return copy.get(head);
    }
}`
  },
  // 148 · 排序链表
  148: {
    topic: "链表归并排序",
    task: "按节点值升序排列单链表并返回新头，目标时间 O(n log n)。",
    example: ["4→1→3→2","1→2→3→4"],
    vars: [["slow","左段尾巴"],["mid","右段入口"],["tail","合并后的尾巴"]],
    question: "为什么 fast 从第二个节点出发？长度为 2 时 slow 要停在第一个节点。若没有断成两个更小的问题，递归就无法结束。",
    time: "O(n log n)，每层共合并 n 项",
    space: "O(log n)，递归栈",
    memory: "快慢切两半，各自排好再合并。",
    frames: [[1,"4→1 和 3→2"],[2,"1→4 和 2→3"],[3,"依次选出 1、2、3"],[4,"最后接入 4"]],
    java: `class Solution {
    public ListNode sortList(ListNode head) {
        if (head == null || head.next == null) return head;
        ListNode slow = head, fast = head.next;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
        }
        ListNode mid = slow.next;
        slow.next = null; // 先保存右段入口，再把两段断开
        ListNode a = sortList(head), b = sortList(mid); // 分别递归得到两条有序链
        ListNode dummy = new ListNode(0), tail = dummy;
        while (a != null && b != null) {
            if (a.val <= b.val) {
                tail.next = a;
                a = a.next;
            } else {
                tail.next = b;
                b = b.next;
            }
            tail = tail.next; // 每次取较小的头节点，尾指针随之推进
        }
        tail.next = a == null ? b : a; // 接上剩下的有序段
        return dummy.next;
    }
}`
  },
  // 23 · 合并 K 个升序链表
  23: {
    topic: "小根堆挑链表头",
    task: "合并 k 条升序链表，返回一条升序链表。输入可以含空链。",
    example: ["[1→4,2→3,空]","1→2→3→4"],
    vars: [["heap","各条非空链的头节点"],["x","本轮最小节点"],["tail","结果尾部"]],
    question: "为什么每条链只放一个？每条链的头已经是它的最小值，全局最小必在这些头中。取走谁就只需补谁的后继。",
    time: "O(k+N log(k+1))，N 是总节点数",
    space: "O(k)，堆最多 k 项",
    memory: "各派一个头，最小先出，谁出谁补。",
    frames: [[1,"候选 {1,2}"],[2,"弹出 1"],[3,"补入 4，候选 {2,4}"],[4,"取 2 补 3，再取 3、4"]],
    java: `import java.util.*;

class Solution {
    public ListNode mergeKLists(ListNode[] lists) {
        PriorityQueue<ListNode> heap = new PriorityQueue<>(Comparator.comparingInt(p -> p.val));
        for (ListNode p : lists) if (p != null) heap.offer(p); // 忽略空链，先收集候选头
        ListNode dummy = new ListNode(0), tail = dummy;
        while (!heap.isEmpty()) {
            ListNode x = heap.poll(); // 取出全局最小的头节点
            if (x.next != null) heap.offer(x.next); // 在改动连接前接收后继
            tail.next = x;
            tail = x; // 延长有序部分
        }
        return dummy.next;
    }
}`
  },
  // 146 · LRU 缓存
  146: {
    topic: "最近最少使用缓存",
    task: "实现正容量缓存。get 命中返回值，否则返回 −1。put 新增或更新，超容量时删除最久未用的键。两种操作平均常数时间。",
    example: ["容量 2，put(1,10)，put(2,20)，get(1)，put(3,30)，get(2)","两次查询依次返回 10 和 -1"],
    vars: [["cap","容量上限"],["cache","按访问顺序维护的哈希表"],["oldest","最久未用的键"]],
    question: "为什么构造器要传 true？LinkedHashMap 开启访问顺序后，读取或更新会将命中的键移到尾部。单纯按插入时间排序会漏掉查询带来的变化。",
    time: "平均 O(1)，哈希定位加链表调整",
    space: "O(cap)，只保留容量内条目",
    memory: "命中移到尾，超限删最前。",
    frames: [[1,"cap=2，缓存为空"],[3,"依次写入 1 和 2，顺序 [1,2]"],[2,"get(1) 返回 10，顺序 [2,1]"],[3,"写入 3，顺序 [2,1,3]"],[4,"oldest=2"],[5,"删除 2，剩下 [1,3]"],[2,"get(2) 返回 −1"]],
    java: `import java.util.*;

class LRUCache {
    private final int cap;
    private final LinkedHashMap<Integer,Integer> cache = new LinkedHashMap<>(16, 0.75f, true);
    public LRUCache(int capacity) {
        cap = capacity; // 保存容量，表头最旧，表尾最新
    }
    public int get(int key) {
        return cache.getOrDefault(key, -1); // 成功读取自动刷新顺序，未命中不插入
    }
    public void put(int key, int value) {
        cache.put(key, value); // 先写入，更新已有键不会增加大小
        if (cache.size() > cap) {
            int oldest = cache.keySet().iterator().next(); // 迭代器第一个键就是最久未用的键
            cache.remove(oldest); // 每次最多超出一个，删除一项即可
        }
    }
}`
  },
  // 94 · 二叉树的中序遍历
  94: {
    topic: "中序遍历顺序",
    task: "按左子树、根、右子树的顺序返回二叉树的节点值列表。树用层序数组表示，null 为空位置。",
    example: ["[1,null,2,3]","[1,3,2]"],
    vars: [["p","当前子树根"],["ans","按访问顺序收集的值"]],
    question: "为什么 3 会排在 2 前面？进入以 2 为根的子树后仍要先走左边。只有左子树递归返回，才轮到当前节点。",
    time: "O(n)，各节点访问一次",
    space: "O(h)，递归栈高度，不计答案",
    memory: "先左再根后右，遇空就回头。",
    frames: [[1,"1 的左边为空，返回"],[3,"加入 1，ans=[1]"],[4,"进入 2，先看它的左边 3"],[3,"加入 3 再加入 2，ans=[1,3,2]"]],
    java: `import java.util.*;

class Solution {
    public List<Integer> inorderTraversal(TreeNode root) {
        List<Integer> ans = new ArrayList<>();
        visit(root, ans);
        return ans;
    }
    private void visit(TreeNode p, List<Integer> ans) {
        if (p == null) return; // 空树没有元素，直接返回
        visit(p.left, ans); // 先处理完整的左子树
        ans.add(p.val); // 根夹在左右递归之间
        visit(p.right, ans); // 右子树也遵循同样顺序
    }
}`
  },
  // 104 · 二叉树的最大深度
  104: {
    topic: "树高的递归定义",
    task: "求二叉树根到最深叶子的路径包含多少个节点。空树深度为 0。",
    example: ["[1,2,3,4]","3"],
    vars: [["left","左子树深度"],["right","右子树深度"]],
    question: "为什么取最大再加一？根到叶子只能选一侧继续走，较深一侧决定答案，根自身还占一层。叶子两边为空，所以高度是 1。",
    time: "O(n)，每点计算一次",
    space: "O(h)，递归深度为树高",
    memory: "空树零层，左右取大，加上自身。",
    frames: [[1,"4 的空孩子返回 0"],[2,"4 返回 1，2 返回 2，根的 left=2"],[3,"3 是叶子，right=1"],[4,"1+max(2,1)=3"]],
    java: `class Solution {
    public int maxDepth(TreeNode root) {
        if (root == null) return 0; // 空子树是递归的起点
        int left = maxDepth(root.left); // 左递归回溯得到左边高度
        int right = maxDepth(root.right); // 右边独立求深度
        return 1 + Math.max(left, right); // 把根也计入路径
    }
}`
  },
  // 226 · 翻转二叉树
  226: {
    topic: "每个节点左右交换",
    task: "将二叉树原地变为镜像，返回根节点。示例按层序给出。",
    example: ["[1,2,3,4,5]","[1,3,2,null,null,5,4]"],
    vars: [["root","当前子树根"],["left","原左子树翻转后的根"]],
    question: "为什么先保存左边？若先覆盖 root.left 再读它，原左子树会丢失。保存一侧后另一侧才能安全覆盖。",
    time: "O(n)，每个节点交换一次",
    space: "O(h)，树高决定递归栈",
    memory: "左右各自翻，回来换两边。",
    frames: [[1,"节点 2 的孩子变为 5、4"],[2,"根的左边变为 3"],[3,"根右边为 2，下面依次为 5、4"]],
    java: `class Solution {
    public TreeNode invertTree(TreeNode root) {
        if (root == null) return null;
        TreeNode left = invertTree(root.left); // 记住左边翻转后的结果
        root.left = invertTree(root.right); // 右边翻转后成为新左边
        root.right = left; // 保存的左子树放到右边
        return root;
    }
}`
  },
  // 101 · 对称二叉树
  101: {
    topic: "镜像节点成对比较",
    task: "判断二叉树沿根节点左右对折能否完全重合，值和结构都要相同。",
    example: ["[1,2,2,3,4,4,3]","true"],
    vars: [["a","左侧节点"],["b","右侧镜像位置"]],
    question: "为什么交叉递归？镜像后左边的左孩子对应右边的右孩子，内侧也互相对应。只比每层的值容易漏掉空位置不对称的情况。",
    time: "O(n)，每对比较一次",
    space: "O(h)，递归栈",
    memory: "空要成双，值要相同，外对外，内对内。",
    frames: [[1,"根的两边都非空，继续"],[2,"2 与 2 相等"],[3,"外侧 3 对 3，内侧 4 对 4，下面都是空，返回 true"]],
    java: `class Solution {
    public boolean isSymmetric(TreeNode root) {
        return root == null || mirror(root.left, root.right);
    }
    private boolean mirror(TreeNode a, TreeNode b) {
        if (a == null || b == null) return a == b; // 有空位时只有双方都空才对称
        if (a.val != b.val) return false; // 镜像位置值必须相等
        return mirror(a.left, b.right) && mirror(a.right, b.left); // 外侧和内侧必须同时成立
    }
}`
  },
  // 543 · 二叉树的直径
  543: {
    topic: "子树高度与直径",
    task: "求二叉树任意两个节点之间最长简单路径的边数，可以不经过根节点。",
    example: ["[1,2,3,4,5]","3"],
    vars: [["l,r","左右子树高度"],["best","已见最长路径边数"]],
    question: "为什么更新用相加，返回用最大？经过当前节点可以连接左右两臂。向父节点延伸时只能选一臂，否则会分叉。子树节点高度正好等于当前节点到那侧最深叶子的边数。",
    time: "O(n)，一次后序遍历",
    space: "O(h)，递归栈",
    memory: "两臂相加争直径，单臂加一报高度。",
    frames: [[1,"节点 2 得到 l=1，r=1"],[2,"路径 4→2→5 长 2"],[3,"节点 2 向上返回 2，根右边高度为 1"],[2,"根更新 best=max(2,2+1)=3"]],
    java: `class Solution {
    private int best;
    public int diameterOfBinaryTree(TreeNode root) {
        best = 0;
        height(root);
        return best;
    }
    private int height(TreeNode p) {
        if (p == null) return 0;
        int l = height(p.left), r = height(p.right); // 先求两边各能延伸多远
        best = Math.max(best, l+r); // 枚举每个可能的路径最高点
        return Math.max(l,r)+1; // 父节点只能沿一侧继续走
    }
}`
  },
  // 102 · 二叉树的层序遍历
  102: {
    topic: "队列分层",
    task: "从上往下逐层读取二叉树，每层从左到右，返回分层列表。",
    example: ["[1,2,3,null,4]","[[1],[2,3],[4]]"],
    vars: [["q","等待访问的节点"],["size","本层节点数"],["row","本层结果"]],
    question: "为什么先固定 size？遍历本层时孩子会入队。如果循环条件直接读取不断变化的队列长度，就可能把两层混在一起。",
    time: "O(n)，各点进出一次",
    space: "O(w)，w 为最大层宽，不计答案",
    memory: "先数本层，再出旧入新。",
    frames: [[1,"第一层只有 1，size=1"],[2,"row=[1]"],[3,"队列 [2,3]"],[4,"依次收下 [1]、[2,3]、[4]"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> levelOrder(TreeNode root) {
        List<List<Integer>> ans = new ArrayList<>();
        Queue<TreeNode> q = new ArrayDeque<>();
        if (root != null) q.offer(root);
        while (!q.isEmpty()) {
            int size = q.size(); // 锁定这一层的处理次数
            List<Integer> row = new ArrayList<>();
            for (int i = 0; i < size; i++) {
                TreeNode p = q.poll();
                row.add(p.val); // 取队首，按顺序记录当前层
                if (p.left != null) q.offer(p.left);
                if (p.right != null) q.offer(p.right); // 先左后右入队，下一层天然从左到右
            }
            ans.add(row); // 一层完整结束再收进结果
        }
        return ans;
    }
}`
  },
  // 108 · 将有序数组转换为二叉搜索树
  108: {
    topic: "选中点建平衡树",
    task: "将严格递增数组变成高度平衡的二叉搜索树。每个节点的两边高度差最多为 1，返回任意合法根。",
    example: ["[-2,0,5]","层序 [0,-2,5]"],
    vars: [["l,r","当前闭区间"],["mid","根节点的数组下标"]],
    question: "为什么选中点？中点左边都更小，右边都更大，恰好满足搜索树要求。每次把规模分成几乎相等的两半，也保证树高平衡。",
    time: "O(n)，每个元素建一次节点",
    space: "O(log n)，递归栈，不计新树",
    memory: "中点作根，左小右大，两边再分。",
    frames: [[1,"[0,2] 的中点是 1"],[2,"根值 0"],[3,"[0,0] 建立 −2"],[4,"[2,2] 建立 5"]],
    java: `class Solution {
    public TreeNode sortedArrayToBST(int[] nums) {
        return build(nums, 0, nums.length-1);
    }
    private TreeNode build(int[] a, int l, int r) {
        if (l > r) return null;
        int mid = l+(r-l)/2; // 用差值折半，避免左右端点直接相加溢出
        TreeNode p = new TreeNode(a[mid]); // 把中间元素从子区间中拿出来作根
        p.left = build(a, l, mid-1); // 左边只包含更小的数
        p.right = build(a, mid+1, r); // 右边只包含更大的数
        return p;
    }
}`
  },
  // 98 · 验证二叉搜索树
  98: {
    topic: "祖先传递的开区间",
    task: "判断一棵二叉树是否为严格二叉搜索树。每个节点左子树所有值都小于它，右子树所有值都大于它。",
    example: ["[5,1,7,null,null,4,8]","false"],
    vars: [["lo","祖先给出的严格下界"],["hi","严格上界"],["p","当前节点"]],
    question: "只比较父子为什么会错？4 虽然小于父节点 7，却在 5 的右子树，必须同时大于 5。初始界限用 long 才能允许 int 的极值。",
    time: "O(n)，每点最多检查一次",
    space: "O(h)，递归栈",
    memory: "左传上界，右传下界，碰界也出局。",
    frames: [[1,"根 5 在初始范围内"],[2,"1 在 (−∞,5) 内"],[3,"7 在 (5,+∞) 内"],[1,"4 不在 (5,7) 内，返回 false"]],
    java: `class Solution {
    public boolean isValidBST(TreeNode root) {
        return valid(root, Long.MIN_VALUE, Long.MAX_VALUE);
    }
    private boolean valid(TreeNode p, long lo, long hi) {
        if (p == null) return true;
        if (p.val <= lo || p.val >= hi) return false; // 任意一条祖先限制被违反就失败
        if (!valid(p.left, lo, p.val)) return false; // 走左边时收紧上界，保留旧下界
        return valid(p.right, p.val, hi); // 走右边时收紧下界，保留旧上界
    }
}`
  },
  // 230 · 二叉搜索树中第 K 小的元素
  230: {
    topic: "中序计数",
    task: "在二叉搜索树中找第 k 小的节点值，k 从 1 开始且有效。",
    example: ["[3,1,4,null,2]，k=2","2"],
    vars: [["stack","暂未访问的祖先"],["p","当前节点"],["k","还要弹出几次"]],
    question: "为什么弹栈时才减 k？入栈只表示经过节点，左边可能还有更小的数。弹栈时左边已全部访问，当前值才是剩余最小值。",
    time: "O(h+k)，最多多压入一条树高路径",
    space: "O(h)，保存祖先",
    memory: "左路压到底，弹出数一次，再往右。",
    frames: [[1,"依次压入 3、1"],[2,"弹出 1"],[3,"k=1，继续"],[4,"进入 2，再弹出它，k=0"]],
    java: `import java.util.*;

class Solution {
    public int kthSmallest(TreeNode root, int k) {
        Deque<TreeNode> stack = new ArrayDeque<>();
        TreeNode p = root;
        while (p != null || !stack.isEmpty()) {
            while (p != null) {
                stack.push(p); // 暂存根，先沿左边寻找更小值
                p = p.left;
            }
            p = stack.pop(); // 弹出下一个中序节点
            if (--k == 0) return p.val; // 先减再判断，第一次对应第 1 小
            p = p.right; // 左边和根已处理，转向右子树
        }
        throw new IllegalArgumentException();
    }
}`
  },
  // 199 · 二叉树的右视图
  199: {
    topic: "右侧优先的深度遍历",
    task: "从二叉树右侧观察，每层只能看到最靠右的节点。按从上到下返回能看到的值。",
    example: ["[1,2,3,4]","[1,3,4]"],
    vars: [["depth","从 0 开始的层号"],["ans","每层第一个看到的值"]],
    question: "为什么不能沿着右孩子一直走？右边可能提前结束。先右后左遍历仍会访问更深的左子树，只有从未出现的新层才会补入答案。",
    time: "O(n)，遍历全树",
    space: "O(h)，递归栈",
    memory: "右边先到先记，左边只补新层。",
    frames: [[1,"depth=0，记 1"],[2,"depth=1，记 3"],[3,"2 被遮住，4 是第 2 层首个节点，记 4"]],
    java: `import java.util.*;

class Solution {
    public List<Integer> rightSideView(TreeNode root) {
        List<Integer> ans = new ArrayList<>();
        visit(root, 0, ans);
        return ans;
    }
    private void visit(TreeNode p, int depth, List<Integer> ans) {
        if (p == null) return;
        if (depth == ans.size()) ans.add(p.val); // 层号恰等于已有层数，说明本层首次到达
        visit(p.right, depth+1, ans); // 先把右边能看见的层占好
        visit(p.left, depth+1, ans); // 左边只有更深的新层能贡献答案
    }
}`
  },
  // 114 · 二叉树展开为链表
  114: {
    topic: "逆先序串联",
    task: "按根、左、右的先序顺序原地展开二叉树，所有 left 清空，right 指向下一个节点。",
    example: ["[1,2,5,3,4]","1→2→3→4→5"],
    vars: [["next","已串好的后半段入口"],["p","正在接到前面的节点"]],
    question: "为什么先递归右边？目标顺序是根左右，倒过来就是右左根。倒着处理时每个节点都知道它的后继，也不会在改指针前丢掉孩子。",
    time: "O(n)，每点改接一次",
    space: "O(h)，递归栈",
    memory: "右左根，头插法，左清空，右接它。",
    frames: [[1,"先到 5，形成 5→null"],[2,"处理 4、3、2，得到 2→3→4→5"],[3,"1.right=2"],[4,"next=1，整条链完成"]],
    java: `class Solution {
    private TreeNode next;
    public void flatten(TreeNode root) {
        next = null;
        link(root);
    }
    private void link(TreeNode p) {
        if (p == null) return;
        link(p.right); // 最靠后的部分先处理
        link(p.left); // 左子树应该接在右子树前面
        p.right = next; // 当前节点指向已完成的后半段
        p.left = null;
        next = p; // 清空左边后更新整段入口
    }
}`
  },
  // 105 · 从前序与中序遍历序列构造二叉树
  105: {
    topic: "前序选根与中序分区",
    task: "给出同一棵树的前序和中序数组，节点值互异，重建并返回根节点。",
    example: ["前序 [3,1,2,5]，中序 [1,2,3,5]","层序 [3,1,5,null,2]"],
    vars: [["idx","前序中下一个根"],["pos","每个值在中序的位置"],["l,r","当前中序范围"]],
    question: "为什么必须先递归左边？前序按根、整个左边、整个右边排列。共享的 idx 每次只向前移动，若先建右边就会拿到左子树的根。",
    time: "平均 O(n)，用表定位中序分割点",
    space: "O(n)，位置表与递归栈",
    memory: "前序拿根，中序切分，左先右后。",
    frames: [[1,"idx=0，取 3"],[2,"m=2，左 [1,2]，右 [5]"],[3,"取 1，再取它的右孩子 2"],[4,"最后取 5，成为 3 的右孩子"]],
    java: `import java.util.*;

class Solution {
    private int idx;
    private Map<Integer,Integer> pos;
    public TreeNode buildTree(int[] preorder, int[] inorder) {
        idx = 0;
        pos = new HashMap<>();
        for (int i = 0; i < inorder.length; i++) pos.put(inorder[i], i);
        return build(preorder, 0, inorder.length-1);
    }
    private TreeNode build(int[] pre, int l, int r) {
        if (l > r) return null;
        TreeNode p = new TreeNode(pre[idx++]); // 非空区间消耗一个前序根
        int m = pos.get(p.val); // 中序根位置把左右子树隔开
        p.left = build(pre, l, m-1); // 左区间用完后 idx 自然移到右子树
        p.right = build(pre, m+1, r); // 空区间不消耗前序元素
        return p;
    }
}`
  },
  // 437 · 路径总和 III
  437: {
    topic: "路径上的前缀和",
    task: "统计二叉树中节点和为目标值的向下路径数。可以从任意节点开始或结束，必须连续且非空。",
    example: ["[1,1,1]，targetSum=2","2"],
    vars: [["sum","根到当前的累加和"],["freq","当前祖先路径上的前缀次数"],["count","已找到的路径数"]],
    question: "为什么回溯时一定要减一？左子树的节点不能作为右子树的祖先。离开节点就撤销它的前缀，表里才只剩当前路径。累加和用 long 避免溢出。",
    time: "平均 O(n)，各节点登记和撤销一次",
    space: "O(n)，含计数归零的键和栈",
    memory: "先查差，再登记，左右走完要撤销。",
    frames: [[1,"根 sum=1，查 −1 得 0"],[2,"登记 1，左孩子 sum=2 查 0 命中一次"],[3,"左边撤销 2，右边独立再命中一次"]],
    java: `import java.util.*;

class Solution {
    public int pathSum(TreeNode root, int targetSum) {
        Map<Long,Integer> freq = new HashMap<>();
        freq.put(0L, 1);
        return dfs(root, 0L, targetSum, freq);
    }
    private int dfs(TreeNode p, long sum, int k, Map<Long,Integer> freq) {
        if (p == null) return 0;
        sum += p.val;
        int count = freq.getOrDefault(sum-k, 0); // 查旧前缀，空前缀也可作为起点
        freq.merge(sum, 1, Integer::sum); // 登记当前前缀供孩子使用
        count += dfs(p.left, sum, k, freq);
        count += dfs(p.right, sum, k, freq);
        freq.merge(sum, -1, Integer::sum); // 离开当前分支时恢复进入前的次数
        return count;
    }
}`
  },
  // 236 · 二叉树的最近公共祖先
  236: {
    topic: "子树向上汇报",
    task: "在普通二叉树中找同时包含 p 和 q 的最深公共祖先。两个不同目标都存在，节点可以是自己的祖先。",
    example: ["[3,5,1,6,2]，p=6，q=1","节点 3"],
    vars: [["left","左边找到的目标或祖先"],["right","右边的结果"]],
    question: "碰到目标为什么能直接返回？若另一目标在它下面，它自己就是答案。若在外面，上层只需要知道这一侧找到了目标，最终会在分叉处汇合。",
    time: "O(n)，最多遍历全树",
    space: "O(h)，递归栈",
    memory: "遇目标就报，双侧有报选根，单侧有报上传。",
    frames: [[1,"节点 6 返回自己"],[3,"节点 5 把 6 向上传递"],[1,"右边的 1 返回自己"],[2,"节点 3 收到 6 和 1，返回 3"]],
    java: `class Solution {
    public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
        if (root == null || root == p || root == q) return root; // 空树交回空，目标交回自己的引用
        TreeNode left = lowestCommonAncestor(root.left, p, q);
        TreeNode right = lowestCommonAncestor(root.right, p, q);
        if (left != null && right != null) return root; // 左右都命中时，当前节点恰好是分叉点
        return left != null ? left : right; // 只有一侧有结果时原样向上传递
    }
}`
  },
  // 124 · 二叉树中的最大路径和
  124: {
    topic: "最大路径和与单边贡献",
    task: "在非空二叉树中找一条节点值总和最大的非空简单路径，可以经过任意节点，返回最大和。",
    example: ["[-10,9,20,null,null,15,7]","42"],
    vars: [["gain","可交给父节点的单边和"],["best","所有完整路径的最大和"],["l,r","左右可用贡献"]],
    question: "为什么 best 不能初始化为零？即使全树都是负数也必须选一个节点。左右贡献可以丢弃，但以当前节点为拐点的候选一定包含它自身。",
    time: "O(n)，后序遍历一次",
    space: "O(h)，递归栈",
    memory: "负枝剪掉，两臂争冠，单臂上传。",
    frames: [[1,"节点 20 的左贡献为 15"],[2,"右贡献为 7"],[3,"15+20+7=42"],[4,"20 只上传 35，根处 9−10+35=34，保留 42"]],
    java: `class Solution {
    private int best;
    public int maxPathSum(TreeNode root) {
        best = Integer.MIN_VALUE;
        gain(root);
        return best;
    }
    private int gain(TreeNode p) {
        if (p == null) return 0;
        int l = Math.max(0, gain(p.left)); // 负贡献会拖低总和，可以舍弃
        int r = Math.max(0, gain(p.right)); // 右边也可以独立选择不用
        best = Math.max(best, p.val+l+r); // 完整路径可同时用左右两边
        return p.val + Math.max(l,r); // 继续向上时只能带一边，否则会分叉
    }
}`
  },
  // 200 · 岛屿数量
  200: {
    topic: "洪水填充",
    task: "字符网格里 1 是陆地，0 是海水。只允许上下左右相连，求岛屿数。本解允许改写网格。",
    example: ["[\"110\",\"010\",\"001\"]","2"],
    vars: [["count","已发现的岛数"],["q","待扩展的陆地"],["d","四个相邻方向"]],
    question: "为什么入队时就改成水？同一块陆地可能被多个邻居发现。入队立即标记即可保证只处理一次，一次搜索会淹没整座岛。",
    time: "O(mn)，每格最多入队一次",
    space: "O(mn)，队列上界",
    memory: "见陆加一，入队变水，四邻找齐。",
    frames: [[1,"(0,0) 是陆地，count=1"],[2,"起点入队并标记"],[3,"依次淹没 (0,1)、(1,1)"],[4,"(2,2) 另成一岛，共 2 座"]],
    java: `import java.util.*;

class Solution {
    public int numIslands(char[][] a) {
        int m = a.length, n = a[0].length, count = 0;
        int[] d = {-1,0,1,0,-1};
        Queue<Integer> q = new ArrayDeque<>();
        for (int i = 0; i < m; i++) {
            for (int j = 0; j < n; j++) {
                if (a[i][j] != '1') continue;
                count++; // 上一次搜索没有到达这里，说明发现新岛
                a[i][j] = '0';
                q.offer(i*n+j); // 行列压成一个整数方便入队
                while (!q.isEmpty()) {
                    int v = q.poll();
                    for (int k = 0; k < 4; k++) {
                        int x = v/n+d[k], y = v%n+d[k+1];
                        if (x<0 || x>=m || y<0 || y>=n || a[x][y]!='1') continue;
                        a[x][y] = '0'; // 边界内的未访问陆地才继续扩展
                        q.offer(x*n+y);
                    }
                }
            }
        }
        return count; // 对角相邻不算连通，剩下的陆地会另起搜索
    }
}`
  },
  // 994 · 腐烂的橘子
  994: {
    topic: "多源广度优先搜索",
    task: "网格中 0 为空，1 是新鲜橘子，2 是腐烂橘子。每分钟所有烂橘子同时感染上下左右的新鲜橘子。求全部腐烂的最少分钟数，无法完成返回 −1。",
    example: ["[[2,1,1],[0,1,2]]","1"],
    vars: [["fresh","新鲜数"],["q","同时传播的源"],["time","已过分钟数"]],
    question: "为什么把所有烂橘子同时入队？一个橘子的腐烂时间由离它最近的源决定。分层扩展能保证同一分钟感染的橘子下一分钟才传播。",
    time: "O(mn)，每格最多感染一次",
    space: "O(mn)，传播队列",
    memory: "多源一起走，一层一分钟，剩鲜就无解。",
    frames: [[1,"源 (0,0)、(1,2)，fresh=3"],[2,"进入第 1 分钟，只处理旧的两个源"],[3,"(0,1) 被感染，fresh=2"],[3,"(0,2)、(1,1) 同时被感染，fresh=0"]],
    java: `import java.util.*;

class Solution {
    public int orangesRotting(int[][] a) {
        int m = a.length, n = a[0].length, fresh = 0, time = 0;
        Queue<Integer> q = new ArrayDeque<>();
        int[] d = {-1,0,1,0,-1};
        for (int i = 0; i < m; i++) {
            for (int j = 0; j < n; j++) {
                if (a[i][j] == 1) fresh++;
                if (a[i][j] == 2) q.offer(i*n+j); // 所有初始源属于第零层
            }
        }
        while (!q.isEmpty() && fresh > 0) {
            time++; // 只有仍有新鲜橘子时才推进时间
            for (int size = q.size(); size > 0; size--) {
                int v = q.poll();
                for (int k = 0; k < 4; k++) {
                    int x = v/n+d[k], y = v%n+d[k+1];
                    if (x<0 || x>=m || y<0 || y>=n || a[x][y]!=1) continue;
                    a[x][y] = 2;
                    fresh--; // 立即标记和扣减，避免两个源重复计数
                    q.offer(x*n+y);
                }
            }
        }
        return fresh == 0 ? time : -1;
    }
}`
  },
  // 207 · 课程表
  207: {
    topic: "入度与拓扑排序",
    task: "课程编号从 0 到 n−1，每对 [a,b] 表示学 a 前必须先学 b。判断能否学完所有课程。",
    example: ["n=3，[[1,0],[2,1]]","true"],
    vars: [["in","还没学完的先修课数"],["g","每门课能解锁的后续课"],["done","已修数"]],
    question: "为什么队列空了还没修完就有环？每门剩余课程都有未完成的前置依赖，沿依赖逆向不停找，在有限节点里必然重复。",
    time: "O(n+e)，每条依赖处理一次",
    space: "O(n+e)，邻接表和队列",
    memory: "零入度先学，学完减后继，数齐才通过。",
    frames: [[1,"建边 0→1→2"],[2,"in=[0,1,1]，队列 [0]"],[3,"修完 0 解锁 1，修完 1 解锁 2"],[4,"done=3，全部完成"]],
    java: `import java.util.*;

class Solution {
    public boolean canFinish(int n, int[][] prerequisites) {
        List<List<Integer>> g = new ArrayList<>();
        for (int i = 0; i < n; i++) g.add(new ArrayList<>());
        int[] in = new int[n];
        for (int[] e : prerequisites) {
            g.get(e[1]).add(e[0]); // 从先修课连向后修课
            in[e[0]]++;
        }
        Queue<Integer> q = new ArrayDeque<>();
        for (int i = 0; i < n; i++) if (in[i] == 0) q.offer(i); // 没有前置要求的课先入队
        int done = 0;
        while (!q.isEmpty()) {
            int u = q.poll();
            done++;
            for (int v : g.get(u)) {
                if (--in[v] == 0) q.offer(v); // 最后一门前置修完才解锁
            }
        }
        return done == n; // 有环时至少环上的课程无法入队
    }
}`
  },
  // 208 · 实现 Trie (前缀树)
  208: {
    topic: "前缀树的路径和终点",
    task: "设计小写字母前缀树。insert 插入单词，search 查完整单词，startsWith 判断是否有单词以给定串开头。",
    example: ["插入 apple，查询 search(\"app\")、startsWith(\"app\")","false，true"],
    vars: [["next","26 条孩子边"],["end","这里是否有单词结束"],["p","当前走到的节点"]],
    question: "为什么需要结束标记？插入 apple 已经创建了 app 路径，但 app 还没有作为单词插入。只有最后一个节点的 end 能区分整词和前缀。",
    time: "每次 O(L)，L 为字符串长度",
    space: "整棵树 O(26S)，S 是插入字符总数加一",
    memory: "沿字母走，缺边就建，整词看终点。",
    frames: [[1,"依次建 a→p→p→l→e"],[2,"只有 e 的 end=true"],[4,"app 路径存在，但 end=false"],[5,"app 能走到底，返回 true"]],
    java: `class Trie {
    private Trie[] next = new Trie[26];
    private boolean end;
    public void insert(String word) {
        Trie p = this;
        for (char c : word.toCharArray()) {
            int i = c-'a';
            if (p.next[i] == null) p.next[i] = new Trie(); // 已有前缀共用节点，缺哪条边才建哪条
            p = p.next[i];
        }
        p.end = true; // 只标记完整单词的末尾
    }
    private Trie walk(String s) {
        Trie p = this;
        for (char c : s.toCharArray()) {
            p = p.next[c-'a'];
            if (p == null) return null; // 查询不建边，遇到缺口即失败
        }
        return p;
    }
    public boolean search(String word) {
        Trie p = walk(word);
        return p != null && p.end; // 整词必须存在路径且在此结束
    }
    public boolean startsWith(String prefix) {
        return walk(prefix) != null; // 前缀只要求路径连通
    }
}`
  },
  // 46 · 全排列
  46: {
    topic: "排列树和已用标记",
    task: "给互不相同的整数，返回所有可能的全排列，顺序不限。",
    example: ["[1,2]","[[1,2],[2,1]]"],
    vars: [["path","已确定的前缀"],["used","下标在本条路径是否已用"],["ans","完整排列"]],
    question: "为什么要复制 path？递归返回后还要删除末尾继续试别的数。若直接保存引用，所有答案都指向同一个不断变化的列表。",
    time: "O(n·n!)，枚举并复制排列",
    space: "O(n)，路径、标记与栈，不计结果",
    memory: "每层挑未用，满长存副本，回来还原。",
    frames: [[2,"选 1，再选 2，保存 [1,2]"],[3,"退回 [1]，再退回 []"],[4,"先选 2，再选 1，得到 [2,1]"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> permute(int[] nums) {
        List<List<Integer>> ans = new ArrayList<>();
        dfs(nums, new boolean[nums.length], new ArrayList<>(), ans);
        return ans;
    }
    private void dfs(int[] a, boolean[] used, List<Integer> path, List<List<Integer>> ans) {
        if (path.size() == a.length) {
            ans.add(new ArrayList<>(path)); // 完整排列存独立副本
            return;
        }
        for (int i = 0; i < a.length; i++) {
            if (used[i]) continue;
            used[i] = true;
            path.add(a[i]); // 选定本层的一个数，下一层不可再选
            dfs(a, used, path, ans);
            path.remove(path.size()-1); // 撤回刚才添加的数
            used[i] = false; // 释放这个位置，允许兄弟分支重新选择
        }
    }
}`
  },
  // 78 · 子集
  78: {
    topic: "子集枚举的起始位置",
    task: "给互不相同的整数，返回所有子集，包括空集和全集，不能有重复子集。",
    example: ["[1,2]","[[],[1],[1,2],[2]]"],
    vars: [["start","可选的最小下标"],["path","当前子集"]],
    question: "为什么每次进入函数都记录？任何已经选出的组合都是一个子集。下次只选更靠后的元素，顺序就固定了，[2,1] 不会重复出现。",
    time: "O(n·2ⁿ)，共 2ⁿ 个子集，复制至多 n 项",
    space: "O(n)，递归与路径，不计输出",
    memory: "进门就收集，只往后面选。",
    frames: [[1,"先收 []"],[2,"选 1 收 [1]，继续选 2 收 [1,2]"],[3,"回到根再选 2，收 [2]"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> subsets(int[] nums) {
        List<List<Integer>> ans = new ArrayList<>();
        dfs(nums, 0, new ArrayList<>(), ans);
        return ans;
    }
    private void dfs(int[] a, int start, List<Integer> path, List<List<Integer>> ans) {
        ans.add(new ArrayList<>(path)); // 根节点也要记录，对应空集
        for (int i = start; i < a.length; i++) {
            path.add(a[i]);
            dfs(a, i+1, path, ans); // 选择后只开放后面的下标
            path.remove(path.size()-1); // 恢复上一层前缀，尝试跳过刚才的数
        }
    }
}`
  },
  // 17 · 电话号码的字母组合
  17: {
    topic: "数字到字母的映射",
    task: "输入仅含 2 到 9 的电话按键串，每位任选对应的一个字母，返回所有可能字符串。空输入返回空列表。",
    example: ["\"23\"","[\"ad\",\"ae\",\"af\",\"bd\",\"be\",\"bf\",\"cd\",\"ce\",\"cf\"]"],
    vars: [["keys","各按键的字母"],["i","正在填写的位置"],["path","当前组合"]],
    question: "为什么不用撤销字符？每层只负责数组里自己的格子，再次选择会覆盖旧值。只有全部填满才复制为新字符串。",
    time: "O(n·4ⁿ)，每位最多四种选择",
    space: "O(n)，固定路径与递归栈，不计结果",
    memory: "一位按键一层树，填满一串收答案。",
    frames: [[2,"按键 2 对应 abc"],[3,"先写 a，按键 3 提供 def"],[4,"得到 ad、ae、af，再换 b 和 c，共 9 种"]],
    java: `import java.util.*;

class Solution {
    private final String[] keys = {"","","abc","def","ghi","jkl","mno","pqrs","tuv","wxyz"};
    public List<String> letterCombinations(String digits) {
        List<String> ans = new ArrayList<>();
        if (!digits.isEmpty()) dfs(digits, 0, new char[digits.length()], ans);
        return ans;
    }
    private void dfs(String s, int i, char[] path, List<String> ans) {
        if (i == s.length()) {
            ans.add(new String(path)); // 每一位都已填写，复制成独立结果
            return;
        }
        String choices = keys[s.charAt(i)-'0']; // 字符减去零字符才得到按键编号
        for (char c : choices.toCharArray()) {
            path[i] = c; // 当前层只填写当前下标
            dfs(s, i+1, path, ans); // 固定前缀，枚举下一位的全部选择
        }
    }
}`
  },
  // 39 · 组合总和
  39: {
    topic: "可重复选择的组合",
    task: "给不同的正整数和目标值。每个数可以使用多次，返回所有和为目标的组合，忽略顺序，不能重复。",
    example: ["候选 [2,3,5]，目标 5","[[2,3],[5]]"],
    vars: [["start","允许选择的起始下标"],["rest","距离目标还差多少"],["path","已选数字"]],
    question: "为什么递归传 i 而非 i+1？同一个数允许反复使用，保留 i 才能继续选它。排除更小下标又能避免同一组合换顺序重复出现。",
    time: "排序 O(n log n)，搜索宽松上界 O((n+1)^(d+1))，d 为目标除最小数向下取整",
    space: "O(d+log n)，递归与排序栈，不计结果",
    memory: "允许重复留在 i，超出剩余就停止。",
    frames: [[2,"目标 5，先选最小的 2"],[3,"再选 2 剩 1，无法继续"],[4,"退回 [2]，选 3 凑齐"],[4,"回到根，单选 5 也满足"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> combinationSum(int[] a, int target) {
        Arrays.sort(a);
        List<List<Integer>> ans = new ArrayList<>();
        dfs(a, 0, target, new ArrayList<>(), ans);
        return ans;
    }
    private void dfs(int[] a, int start, int rest, List<Integer> path, List<List<Integer>> ans) {
        if (rest == 0) {
            ans.add(new ArrayList<>(path)); // 剩余为零才是一份完整组合
            return;
        }
        for (int i = start; i < a.length && a[i] <= rest; i++) { // 排过序，当前都放不下时后面也不用试
            path.add(a[i]);
            dfs(a, i, rest-a[i], path, ans); // 扣掉当前值，允许下层继续使用它
            path.remove(path.size()-1); // 退回到上一个选择点，尝试下一种数
        }
    }
}`
  },
  // 22 · 括号生成
  22: {
    topic: "合法括号前缀",
    task: "给正整数 n，生成所有恰好由 n 对圆括号构成、匹配正确的字符串。",
    example: ["n=2","[\"(())\",\"()()\"]"],
    vars: [["l","已放左括号数"],["r","已放右括号数"],["s","长度为 2n 的路径"]],
    question: "为什么放右括号要满足 r<l？每个右括号都要消耗之前尚未配对的左括号。若前缀中右边数量已经超出，后面再补左括号也无法挽救。",
    time: "O(n·Cₙ)，Cₙ 是合法结果数",
    space: "O(n)，路径与递归栈，不计答案",
    memory: "左不超总数，右不超左数。",
    frames: [[2,"从空串开始，只能放 (，再放 ( 得 (("],[3,"左边用完，连续关闭两次，得到 (())"],[4,"回到第一个 (，先关闭再开一对，得到 ()()"]],
    java: `import java.util.*;

class Solution {
    public List<String> generateParenthesis(int n) {
        List<String> ans = new ArrayList<>();
        dfs(n, 0, 0, new char[2*n], ans);
        return ans;
    }
    private void dfs(int n, int l, int r, char[] s, List<String> ans) {
        if (r == n) {
            ans.add(new String(s)); // 右括号用完时左括号也一定用完
            return;
        }
        if (l < n) {
            s[l+r] = '('; // 左括号还有额度就能开启一对
            dfs(n, l+1, r, s, ans);
        }
        if (r < l) {
            s[l+r] = ')'; // 有未闭合的左括号才允许关闭
            dfs(n, l, r+1, s, ans); // 下一格由新的左右数量之和决定
        }
    }
}`
  },
  // 79 · 单词搜索
  79: {
    topic: "路径占用与恢复",
    task: "在字母矩阵里找一条上下左右相邻的路径，依次拼出非空单词。同一格在一次匹配中最多用一次。",
    example: ["[\"AB\",\"DC\"]，word=\"ABC\"","true"],
    vars: [["i,j","当前格"],["k","要匹配的字符位置"],["old","本格原字母"]],
    question: "为什么找到答案也要恢复？临时标记只对当前路径有效。若直接从递归中提前返回，输入矩阵会残留标记，影响再次查询。",
    time: "O(mn·3ᴸ)，L 为词长，首步后不能原路返回",
    space: "O(L)，递归深度受词长限制",
    memory: "先对字，再占位，四向试，回来还。",
    frames: [[2,"(0,0) 匹配 A，暂时写成 #"],[3,"往下 D 失败，往右 B，再往下 C 成功"],[4,"依次恢复 B、A，返回 true"]],
    java: `class Solution {
    public boolean exist(char[][] a, String word) {
        for (int i = 0; i < a.length; i++) {
            for (int j = 0; j < a[0].length; j++) {
                if (dfs(a, word, i, j, 0)) return true;
            }
        }
        return false;
    }
    private boolean dfs(char[][] a, String w, int i, int j, int k) {
        if (i<0 || i>=a.length || j<0 || j>=a[0].length || a[i][j]!=w.charAt(k)) return false;
        if (k == w.length()-1) return true; // 当前字母也相同，匹配到最后一位才成功
        char old = a[i][j];
        a[i][j] = '#'; // 用字母表之外的字符防止本轮重复使用
        boolean ok = dfs(a,w,i+1,j,k+1) || dfs(a,w,i-1,j,k+1)
        || dfs(a,w,i,j+1,k+1) || dfs(a,w,i,j-1,k+1); // 找到任意成功方向即可停止尝试
        a[i][j] = old; // 返回前恢复原格，其他路径才可复用
        return ok;
    }
}`
  },
  // 131 · 分割回文串
  131: {
    topic: "回文前缀切分",
    task: "将字符串切成若干非空连续片段，要求每段正反读都一样，列出全部切法。",
    example: ["\"aab\"","[[\"a\",\"a\",\"b\"],[\"aa\",\"b\"]]"],
    vars: [["start","本段起点"],["end","本段末尾"],["path","已经切好的片段"]],
    question: "为什么只检查刚切出的一段？之前进入路径的段都已确认回文，后面怎么切也改变不了它们。当前段不合格仍可继续加长，例如 ab 可以变成 aba。",
    time: "O(n·2ⁿ)，枚举切分并检查或复制",
    space: "O(n)，单条路径、子串及栈，不计结果",
    memory: "枚举切口，回文才走，到尾收集，退回换刀。",
    frames: [[2,"先试第一个 a，可以切"],[3,"先切成 a、a、b，收集第一种"],[4,"改切 aa、b，整段 aab 不回文"]],
    java: `import java.util.*;

class Solution {
    public List<List<String>> partition(String s) {
        List<List<String>> ans = new ArrayList<>();
        cut(s, 0, new ArrayList<>(), ans);
        return ans;
    }
    private void cut(String s, int start, List<String> path, List<List<String>> ans) {
        if (start == s.length()) {
            ans.add(new ArrayList<>(path)); // 所有字符恰好被合法分段覆盖
            return;
        }
        for (int end = start; end < s.length(); end++) {
            if (!pal(s, start, end)) continue; // 双指针确认当前段，失败就换更远的切口
            path.add(s.substring(start, end+1)); // 截取时右边界不包含在内，要多加一
            cut(s, end+1, path, ans);
            path.remove(path.size()-1); // 回到当前起点尝试更长片段
        }
    }
    private boolean pal(String s, int l, int r) {
        while (l < r) if (s.charAt(l++) != s.charAt(r--)) return false;
        return true;
    }
}`
  },
  // 51 · N 皇后
  51: {
    topic: "列与两组斜线",
    task: "把 n 个皇后放在 n×n 棋盘上，任意两个不能同行、同列或同一斜线。返回全部棋盘，Q 表示皇后，点表示空位。",
    example: ["n=4","[\".Q..\",\"...Q\",\"Q...\",\"..Q.\"] 和 [\"..Q.\",\"Q...\",\"...Q\",\".Q..\"]"],
    vars: [["r","当前行"],["col","列占用"],["up,down","两类斜线占用"]],
    question: "为什么用行列和与差？沿一条斜线走，行列同时加一，差不变。另一方向一增一减，和不变。差可能为负，所以加 n−1 再作下标。",
    time: "O(n²·n!) 的宽松上界，含列扫描和输出",
    space: "O(n²)，当前路径保存棋盘字符串，不计答案",
    memory: "一行一后，看列、看和、看差，退回全解锁。",
    frames: [[1,"看成功分支，首行选第 1 列，u=1，d=2"],[2,"下一行 0、1、2 列都有冲突，只剩 3"],[3,"按列号 [1,3,0,2] 放置得到第一解"],[4,"回溯后找到 [2,0,3,1]"]],
    java: `import java.util.*;

class Solution {
    private boolean[] col, up, down;
    public List<List<String>> solveNQueens(int n) {
        col = new boolean[n];
        up = new boolean[2*n-1];
        down = new boolean[2*n-1];
        List<List<String>> ans = new ArrayList<>();
        place(n, 0, new ArrayList<>(), ans);
        return ans;
    }
    private void place(int n, int r, List<String> path, List<List<String>> ans) {
        if (r == n) {
            ans.add(new ArrayList<>(path));
            return;
        }
        for (int c = 0; c < n; c++) {
            int u = r+c, d = r-c+n-1; // 计算两条斜线的非负编号
            if (col[c] || up[u] || down[d]) continue; // 任何一条被占都不能放
            col[c] = up[u] = down[d] = true;
            char[] row = new char[n];
            Arrays.fill(row, '.');
            row[c] = 'Q';
            path.add(new String(row)); // 每次递归只放一行，天然不会同行
            place(n, r+1, path, ans);
            path.remove(path.size()-1);
            col[c] = up[u] = down[d] = false; // 返回时三个方向一起释放
        }
    }
}`
  },
  // 35 · 搜索插入位置
  35: {
    topic: "第一个不小于目标的位置",
    task: "严格递增数组中有目标就返回其下标，否则返回保持顺序的插入下标。要求对数时间。",
    example: ["[1,3,5,6]，target=2","1"],
    vars: [["l","左边都小于目标"],["r","从这里开始都不小于目标"],["m","中间位置"]],
    question: "为什么右端可以取数组长度？答案可能是末尾追加。用左闭右开区间，循环里 m 总比 r 小，既能返回 n 又不会读到 a[n]。",
    time: "O(log n)，搜索范围每次约减半",
    space: "O(1)，三个下标",
    memory: "小了越过中点，够大留下中点，相遇就是位置。",
    frames: [[1,"[0,4)"],[3,"m=2，5≥2，r=2"],[3,"m=1，3≥2，r=1"],[4,"m=0，1<2，l=1，返回 1"]],
    java: `class Solution {
    public int searchInsert(int[] a, int target) {
        int l = 0, r = a.length; // 允许插在最后一项之后
        while (l < r) {
            int m = l+(r-l)/2;
            if (a[m] < target) l = m+1; // 中点及之前均不够大
            else r = m; // 中点可能是答案，保留为右侧边界
        }
        return l; // 左右相遇，左边全小，右边全够
    }
}`
  },
  // 74 · 搜索二维矩阵
  74: {
    topic: "展平矩阵后二分",
    task: "每行非降序，且下一行首项严格大于上一行末项。判断目标是否存在，要求对数时间。",
    example: ["[[1,3,5],[7,9,11]]，target=9","true"],
    vars: [["n","列数"],["m","虚拟一维下标"],["l,r","待搜索闭区间"]],
    question: "为什么不用真的展开？每行恰有 n 项，整除得到跨过的行数，余数得到本行偏移。跨行也有序才可以这样做。",
    time: "O(log(mn))，m、n 为矩阵行列数",
    space: "O(1)，只换算下标",
    memory: "除列数得行，模列数得列，按一维二分。",
    frames: [[1,"m=2 → (0,2)，x=5"],[2,"5<9，l=3"],[1,"m=4 → (1,1)，x=9，命中"]],
    java: `class Solution {
    public boolean searchMatrix(int[][] a, int target) {
        int n = a[0].length, l = 0, r = a.length*n-1;
        while (l <= r) {
            int m = l+(r-l)/2;
            int x = a[m/n][m%n]; // 用虚拟下标直接读取原矩阵
            if (x == target) return true;
            if (x < target) l = m+1; // 目标更大，跳过左半段
            else r = m-1; // 目标更小，排除中点及其右侧
        }
        return false;
    }
}`
  },
  // 34 · 在排序数组中查找元素的第一个和最后一个位置
  34: {
    topic: "一段相等值的左右边界",
    task: "在非降序数组中返回目标第一次和最后一次出现的下标，不存在返回 [-1,-1]，要求对数时间。",
    example: ["[1,2,2,2,5]，target=2","[1,3]"],
    vars: [["first","第一个大于等于目标的位置"],["strict","是否要求严格大于"],["bound","二分寻找边界"]],
    question: "为什么第二次查严格大于？它恰好落在相等段的后一个位置，减一就是最后一次出现。直接比较还能避免 target+1 在最大整数处溢出。",
    time: "O(log n)，二分两遍",
    space: "O(1)，常数个边界",
    memory: "左找第一个够，右找第一个超，再退一格。",
    frames: [[1,"下标 2 命中仍向左，first=1"],[2,"a[1]=2，确认存在"],[3,"首个大于 2 的下标是 4，右端为 3"]],
    java: `class Solution {
    public int[] searchRange(int[] a, int target) {
        int first = bound(a, target, false); // 先定位可能的起点
        if (first == a.length || a[first] != target) return new int[]{-1,-1}; // 先防越界，再确认目标真的存在
        return new int[]{first, bound(a,target,true)-1}; // 越过整段相等值后退一格
    }
    private int bound(int[] a, int t, boolean strict) {
        int l = 0, r = a.length;
        while (l < r) {
            int m = l+(r-l)/2;
            if (a[m] < t || (strict && a[m] == t)) l = m+1; // 找严格上界时，相等也必须跳过
            else r = m;
        }
        return l;
    }
}`
  },
  // 33 · 搜索旋转排序数组
  33: {
    topic: "旋转数组中的有序半边",
    task: "严格升序数组经循环旋转后，查找目标下标，找不到返回 −1。无重复值，要求对数时间。",
    example: ["[4,5,6,7,0,1,2]，target=0","4"],
    vars: [["l,r","当前闭区间"],["m","中点"]],
    question: "为什么能确定一半有序？旋转只产生一个下降断点，中点切开的两边至少一边不跨断点。用那一边的端点就能判断目标是否在里面。",
    time: "O(log n)，每轮舍弃一半",
    space: "O(1)，固定下标",
    memory: "先判哪边顺，再看目标在不在。",
    frames: [[1,"m=3，7 不等于 0"],[2,"4≤7，左半有序"],[3,"0 不在 [4,7)，l=4"],[2,"m=5，左半 [0,1] 包含 0，r=4"],[1,"m=4，命中 0，返回 4"]],
    java: `class Solution {
    public int search(int[] a, int target) {
        int l = 0, r = a.length-1;
        while (l <= r) {
            int m = l+(r-l)/2;
            if (a[m] == target) return m; // 提前处理相等，后面两侧都可排除中点
            if (a[l] <= a[m]) { // 左端到中点递增，单个元素也算有序
                if (a[l] <= target && target < a[m]) r = m-1;
                else l = m+1; // 不在有序半边，只可能在另一边
            } else {
                if (a[m] < target && target <= a[r]) l = m+1; // 左侧跨断点时用右侧的范围判断
                else r = m-1;
            }
        }
        return -1;
    }
}`
  },
  // 153 · 寻找旋转排序数组中的最小值
  153: {
    topic: "与右端比较找最小",
    task: "非空严格升序数组经过若干次循环旋转，找最小值。没有重复元素，要求对数时间。",
    example: ["[4,5,1,2,3]","1"],
    vars: [["l,r","最小值所在闭区间"],["m","中点"]],
    question: "为什么有时保留 m？若中点小于右端，右半已经有序，最小值可能就是中点。若大于右端，断点一定在它后面，此时才可以跳过它。",
    time: "O(log n)，每轮折半",
    space: "O(1)，固定变量",
    memory: "中大往右跳，中小留下来。",
    frames: [[1,"m=2，a[m]=1"],[3,"1<3，r=2"],[4,"m=1，5>1，l=2，返回 1"]],
    java: `class Solution {
    public int findMin(int[] a) {
        int l = 0, r = a.length-1;
        while (l < r) {
            int m = l+(r-l)/2; // 向下取整，确保还有两个候选时中点小于右端
            if (a[m] > a[r]) l = m+1; // 右端更小，最小值在中点右侧
            else r = m; // 中点仍有资格，保留在新区间
        }
        return a[l]; // 只剩一个候选就返回其值
    }
}`
  },
  // 4 · 寻找两个正序数组的中位数
  4: {
    topic: "两个有序数组的分割线",
    task: "两个非降序数组至少一个非空。求合并后的中位数，偶数时取中间两数均值，要求对数时间。",
    example: ["a=[1,3]，b=[2]","2.0"],
    vars: [["i","短数组放到左边的个数"],["j","长数组放到左边的个数"],["al,bl","左半两端最大值"],["ar,br","右半两端最小值"]],
    question: "为什么只检验交叉大小？数组内部已经排好，只要两边的左尾都不超过对方右首，整个左半就不大于右半。左半多留一个位置，奇数时直接取左半最大值。",
    time: "O(log(min(m,n)+1))，只二分短数组",
    space: "O(1)，至多交换一次参数",
    memory: "短边二分，左多一个，交叉不逆，取中间。",
    frames: [[1,"交换为 a=[2]，b=[1,3]"],[2,"i=0，j=2，左半 [1,3]"],[3,"bl=3，ar=2"],[4,"3>2，改为 i=1，j=1"],[5,"左半 [1,2]，右半 [3]，left=2"]],
    java: `class Solution {
    public double findMedianSortedArrays(int[] a, int[] b) {
        if (a.length > b.length) return findMedianSortedArrays(b,a); // 短数组先分，保证另一条分割线不越界
        int m = a.length, n = b.length, l = 0, r = m;
        while (l <= r) {
            int i = l+(r-l)/2, j = (m+n+1)/2-i; // 两条分割线左侧共放一半，奇数向上取整
            int al = i==0 ? Integer.MIN_VALUE : a[i-1];
            int ar = i==m ? Integer.MAX_VALUE : a[i];
            int bl = j==0 ? Integer.MIN_VALUE : b[j-1];
            int br = j==n ? Integer.MAX_VALUE : b[j]; // 空侧用极值占位，统一边界比较
            if (al > br) r = i-1;
            else if (bl > ar) l = i+1; // 长数组左尾太大，要把更多短数组元素分到左侧
            else {
                double left = Math.max(al,bl); // 先转成浮点数，求平均时避免整数相加溢出
                return (m+n)%2 == 1 ? left : (left+Math.min(ar,br))/2;
            }
        }
        throw new IllegalArgumentException();
    }
}`
  },
  // 20 · 有效的括号
  20: {
    topic: "期待闭合的栈",
    task: "字符串只含三种左右括号 ()、[]、{}。判断能否按正确顺序逐对匹配并全部闭合。",
    example: ["\"([])\"","true"],
    vars: [["stack","尚未匹配的右括号"],["c","当前字符"]],
    question: "为什么用栈？最后打开的括号必须最先关闭。读到左括号就把期待的右括号压入，遇到 ([)] 时期待 ] 却读到 )，立刻知道交叉了。",
    time: "O(n)，每个字符一次",
    space: "O(n)，全是左括号时最长",
    memory: "左边存期待，右边对栈顶，结束查空栈。",
    frames: [[1,"读 (，期待 )"],[2,"读 [，栈顶变为 ]"],[3,"读 ] 弹出 ]，再读 ) 弹出 )"],[4,"栈为空，返回 true"]],
    java: `import java.util.*;

class Solution {
    public boolean isValid(String s) {
        Deque<Character> stack = new ArrayDeque<>();
        for (char c : s.toCharArray()) {
            if (c == '(') stack.push(')'); // 栈顶直接存下一个允许关闭的符号
            else if (c == '[') stack.push(']'); // 内层括号优先匹配
            else if (c == '{') stack.push('}');
            else if (stack.isEmpty() || stack.pop() != c) return false; // 先判空再弹出，防止多余的右括号
        }
        return stack.isEmpty(); // 没用完的左括号同样不合法
    }
}`
  },
  // 155 · 最小栈
  155: {
    topic: "每层保存历史最小值",
    task: "设计支持 push、pop、top 和 getMin 的栈，所有操作要求常数时间，读取和弹出时保证非空。",
    example: ["压入 3、1、1，弹一次查最小，再弹一次查最小","1，3"],
    vars: [["s","每层保存数值和最小值"],["min","压入新值后的最小值"]],
    question: "为什么每层都记最小值？弹掉最小元素后需要知道上一个状态。重复最小值也各占一层，弹掉一个 1 仍能正确得到另一个 1。",
    time: "每次 O(1)，链式栈只操作头部",
    space: "O(n)，每层多存一个数",
    memory: "入栈带最小，出栈回过去。",
    frames: [[1,"压 3 得 (3,3)"],[2,"再压两次 1，增加两层 (1,1)"],[3,"弹掉一个 1，剩 (3,3)、(1,1)"],[4,"第一次查得 1，再弹一层后查得 3"]],
    java: `import java.util.*;

class MinStack {
    private Deque<int[]> s = new LinkedList<>();
    public void push(int val) {
        int min = s.isEmpty() ? val : Math.min(val, s.peek()[1]); // 空栈时自己最小，否则和旧最小值比较
        s.push(new int[]{val,min}); // 成对保存，不会弄乱两个状态
    }
    public void pop() {
        s.pop(); // 移除当前层，上一层的最小值自动恢复
    }
    public int top() {
        return s.peek()[0];
    }
    public int getMin() {
        return s.peek()[1]; // 第二格始终是整个当前栈的最小值
    }
}`
  },
  // 394 · 字符串解码
  394: {
    topic: "嵌套字符串的上下文栈",
    task: "给合法编码，k[片段] 表示把内部内容重复 k 次，允许多位次数及嵌套。返回解码后的字符串。",
    example: ["\"2[a3[b]]\"","\"abbbabbb\""],
    vars: [["times","各层重复次数"],["prefix","外层已读前缀"],["cur","当前层文本"],["k","正在读取的倍数"]],
    question: "为什么要保存外层前缀？进入内层后只想重复 b，外部 a 应该保留到内层算完再接起来。每遇到右括号就恢复最近的一层。",
    time: "O(n+各层展开追加的字符数之和)，嵌套会反复复制",
    space: "O(n+L)，L 为解码长度",
    memory: "数字累乘十，左括号存现场，右括号拼回去。",
    frames: [[1,"读到 2，k=2"],[2,"第一次存空串和 2，第二次存 a 和 3"],[3,"内层 b 重复 3 次，接到 a 后得到 abbb"],[4,"外层重复 2 次，得到 abbbabbb"]],
    java: `import java.util.*;

class Solution {
    public String decodeString(String s) {
        Deque<Integer> times = new ArrayDeque<>();
        Deque<StringBuilder> prefix = new ArrayDeque<>();
        StringBuilder cur = new StringBuilder();
        int k = 0;
        for (char c : s.toCharArray()) {
            if (Character.isDigit(c)) k = k*10+c-'0'; // 十进制累加，支持 12 这样的多位数
            else if (c == '[') {
                times.push(k);
                prefix.push(cur); // 把外层已完成的部分暂时存起来
                k = 0;
                cur = new StringBuilder();
            } else if (c == ']') {
                StringBuilder outer = prefix.pop();
                for (int t = times.pop(); t > 0; t--) outer.append(cur); // 把当前层结果按次数追加到外层
                cur = outer; // 合并后的外层重新成为当前层
            } else cur.append(c);
        }
        return cur.toString();
    }
}`
  },
  // 739 · 每日温度
  739: {
    topic: "未等到升温的下标栈",
    task: "对每天的温度，求等几天才会迎来严格更高的温度。以后都不升温的位置填 0。",
    example: ["[73,74,74,76,71]","[1,2,1,0,0]"],
    vars: [["stack","还在等升温的日期"],["i","今天"],["j","被今天解决的日期"]],
    question: "为什么相同温度不弹出？题目要求严格更高。两个 74 需要一起等到 76，它们的等待天数又不同，所以必须存下标。",
    time: "O(n)，每天下标进出至多一次",
    space: "O(n)，单调栈",
    memory: "低温先等，遇高弹出，日期相减。",
    frames: [[1,"第 1 天 74 比第 0 天 73 高"],[2,"ans[0]=1"],[3,"两个 74 一起等待，栈底到顶 [1,2]"],[3,"76 让 2、1 依次弹出，分别等 1、2 天"],[3,"76 和 71 都留在栈中，默认 0"]],
    java: `import java.util.*;

class Solution {
    public int[] dailyTemperatures(int[] t) {
        int[] ans = new int[t.length];
        Deque<Integer> stack = new ArrayDeque<>();
        for (int i = 0; i < t.length; i++) {
            while (!stack.isEmpty() && t[i] > t[stack.peek()]) { // 今天比栈顶暖，且之前还没有更暖的日子
                int j = stack.pop();
                ans[j] = i-j; // 用日期差计算等待天数
            }
            stack.push(i); // 今天的答案还未知，先入栈
        }
        return ans;
    }
}`
  },
  // 84 · 柱状图中最大的矩形
  84: {
    topic: "单调栈确定最大宽度",
    task: "每根柱子宽 1，高度非负，求直方图内能画出的最大轴对齐矩形面积，底边在横轴上。",
    example: ["[2,1,5,6,2,3]","10"],
    vars: [["stack","高度非降的下标栈"],["i","右侧首个更矮位置"],["left","弹出后的左边界"]],
    question: "为什么宽度要减一？右侧 i 比当前柱矮，左边界也先排除，能使用的是 left+1 到 i−1。若左边等高，最左那根等高柱稍后会覆盖完整宽度。",
    time: "O(n)，每柱至多入栈出栈一次",
    space: "O(n)，单调栈",
    memory: "遇矮结算，弹后看左，两界相减再减一。",
    frames: [[1,"读到下标 4，高 2，栈内下标 [1,2,3]"],[2,"弹出高度 6"],[3,"left=2，宽 4−2−1=1"],[4,"6×1=6，再弹 5，left=1，5×2=10"],[4,"末尾清算，最大值仍为 10"]],
    java: `import java.util.*;

class Solution {
    public int largestRectangleArea(int[] h) {
        Deque<Integer> stack = new ArrayDeque<>();
        int best = 0;
        for (int i = 0; i <= h.length; i++) {
            int cur = i == h.length ? 0 : h[i]; // 末尾补一个虚拟零，触发剩余正高度结算
            while (!stack.isEmpty() && h[stack.peek()] > cur) {
                int height = h[stack.pop()]; // 当前更矮，弹出柱的右侧扩展到此为止
                int left = stack.isEmpty() ? -1 : stack.peek(); // 空栈时矩形可以一直延伸到下标 0
                best = Math.max(best, height*(i-left-1)); // 排除两端边界，计算以弹出高度为低边的面积
            }
            if (i < h.length) stack.push(i);
        }
        return best;
    }
}`
  },
  // 215 · 数组中的第K个最大元素
  215: {
    topic: "固定容量小根堆",
    task: "求未排序数组按降序排列后的第 k 个数，重复值也各占一个名次。k 有效，不要整体排序。",
    example: ["[3,2,3,1,5]，k=3","3"],
    vars: [["heap","当前最大的 k 个数"],["x","刚读到的数字"]],
    question: "为什么求第 k 大却用小根堆？保留最大的 k 个数后，这一组里最小的刚好排第 k。使用集合会错误地合并相同数字。",
    time: "O(n log(k+1))，堆大小受 k 限制",
    space: "O(k)，最多暂存 k+1 个数",
    memory: "只留前 k 大，最小就是门槛。",
    frames: [[1,"读入前三项，堆中 {2,3,3}"],[2,"加入 1 又淘汰 1"],[2,"加入 5 淘汰 2，留下 {3,3,5}"],[3,"堆顶为 3"]],
    java: `import java.util.*;

class Solution {
    public int findKthLargest(int[] nums, int k) {
        PriorityQueue<Integer> heap = new PriorityQueue<>();
        for (int x : nums) {
            heap.offer(x); // 先允许新元素参加排名
            if (heap.size() > k) heap.poll(); // 一旦超额就淘汰最小者
        }
        return heap.peek(); // 最大 k 项里最小的就是第 k 大
    }
}`
  },
  // 347 · 前 K 个高频元素
  347: {
    topic: "按出现次数分桶",
    task: "找出出现频率最高的 k 个不同整数，保证答案集合唯一，返回顺序不限。目标优于完整排序。",
    example: ["[2,2,2,5,5,8]，k=2","[2,5]"],
    vars: [["freq","每个数出现几次"],["buckets","下标为次数的列表"],["size","已取出的种类数"]],
    question: "为什么可以直接按频次建桶？数字本身可能很大或为负，但频次一定在 1 到 n 之间。每个不同数字只进一个桶，逆序扫桶即可获得最高频的几种。",
    time: "平均 O(n)，统计、入桶和扫描均为线性",
    space: "O(n)，哈希表和频次桶",
    memory: "数字先计数，次数当下标，高桶往下捞。",
    frames: [[1,"2→3，5→2，8→1"],[2,"桶 3 放 2，桶 2 放 5，桶 1 放 8"],[3,"跳过空桶，先取 2 再取 5"]],
    java: `import java.util.*;

class Solution {
    public int[] topKFrequent(int[] nums, int k) {
        Map<Integer,Integer> freq = new HashMap<>();
        for (int x : nums) freq.merge(x, 1, Integer::sum); // 相同元素的出现次数相加
        List<List<Integer>> buckets = new ArrayList<>();
        for (int i = 0; i <= nums.length; i++) buckets.add(new ArrayList<>());
        for (int x : freq.keySet()) buckets.get(freq.get(x)).add(x); // 同频的不同数放在同一个桶中
        int[] ans = new int[k];
        int size = 0;
        for (int f = nums.length; f > 0; f--) {
            for (int x : buckets.get(f)) {
                ans[size++] = x; // 从最大频率开始取，只收集 k 种
                if (size == k) return ans;
            }
        }
        return ans;
    }
}`
  },
  // 295 · 数据流的中位数
  295: {
    topic: "两个堆平分数据流",
    task: "设计 addNum 接收整数，findMedian 查询当前非空数据流的中位数。偶数项时取中间两个数的平均值。",
    example: ["依次加入 2、5，查询，再加入 1，查询","3.5，2.0"],
    vars: [["low","较小一半的大根堆"],["high","较大一半的小根堆"]],
    question: "为什么先从左堆移一个去右堆？左堆最大值可能越过分界，移过去后左边一定不大于右边。再调大小，让左边与右边等长或多一个即可。",
    time: "插入 O(log n)，查询 O(1)",
    space: "O(n)，两个堆共存 n 项",
    memory: "左大右小守中线，左边最多多一件。",
    frames: [[1,"加入 2，low={2}"],[2,"2 先移到 high"],[3,"2 移回来，再加 5 后 low={2}，high={5}"],[5,"两堆等长，(2+5)/2=3.5"],[3,"再加 1，调整后 low={1,2}，high={5}"],[4,"左边多一个，返回左堆顶 2"]],
    java: `import java.util.*;

class MedianFinder {
    private PriorityQueue<Integer> low = new PriorityQueue<>(Collections.reverseOrder());
    private PriorityQueue<Integer> high = new PriorityQueue<>();
    public void addNum(int num) {
        low.offer(num); // 新数先交给较小的一半
        high.offer(low.poll()); // 把左边最大者搬到右边，恢复两侧顺序
        if (low.size() < high.size()) low.offer(high.poll()); // 若右边更多，归还它的最小值
    }
    public double findMedian() {
        if (low.size() > high.size()) return low.peek(); // 奇数时中间数留在左堆顶
        return ((double)low.peek()+high.peek())/2; // 先转浮点再相加，防溢出也保留小数
    }
}`
  },
  // 121 · 买卖股票的最佳时机
  121: {
    topic: "历史最低买价",
    task: "每天有一个股价，最多买入一次并在之后某天卖出。求最大利润，允许不交易。",
    example: ["[7,1,5,3,6,4]","5"],
    vars: [["low","到目前为止的最低价"],["best","已知最大收益"],["price","今日价格"]],
    question: "为什么不直接用最高减最低？最高价可能在最低价之前。按卖出日从左到右扫描，最低价就永远来自今天或更早，同日差价零等于不交易。",
    time: "O(n)，扫描一次",
    space: "O(1)，只存两个最优值",
    memory: "沿途记低价，每天试卖出。",
    frames: [[1,"起价 7，best=0"],[2,"读到 1，low=1"],[3,"5−1=4，3−1=2，保留 4"],[3,"6−1=5，最后 4 不会改善"]],
    java: `class Solution {
    public int maxProfit(int[] prices) {
        int low = prices[0], best = 0; // 不交易时利润为零
        for (int price : prices) {
            low = Math.min(low, price); // 更新今天能使用的最低买入成本
            best = Math.max(best, price-low); // 固定今天卖出，比较历史最优利润
        }
        return best;
    }
}`
  },
  // 55 · 跳跃游戏
  55: {
    topic: "最远可达边界",
    task: "从非空数组下标 0 出发，每个非负数代表最多向右跳多少步。判断能否到达最后一个下标。",
    example: ["[3,2,1,0,4]","false"],
    vars: [["far","已知最远可达位置"],["i","准备作为起跳点的位置"]],
    question: "为什么超过 far 就能直接失败？之前可用的起点全检查过了，连当前的位置都够不到，后面的数再大也无法利用。最多跳几步意味着中间的位置同样可达。",
    time: "O(n)，起点各看一次",
    space: "O(1)，只存边界",
    memory: "先看能否到，再看跳多远。",
    frames: [[1,"i=0，far=0"],[3,"0+3=3，可达 [0,3]"],[3,"1+2、2+1、3+0 都等于 3"],[2,"i=4 超过 far=3，不能使用最后的 4"]],
    java: `class Solution {
    public boolean canJump(int[] nums) {
        int far = 0; // 起点本身已经可达
        for (int i = 0; i < nums.length; i++) {
            if (i > far) return false; // 不可达的位置不能拿来更新答案
            far = Math.max(far, i+nums[i]); // 合并所有有效起点的覆盖范围
        }
        return true;
    }
}`
  },
  // 45 · 跳跃游戏 II
  45: {
    topic: "每次跳跃覆盖的一层",
    task: "从下标 0 出发，每个位置可以向右跳不超过其数值的步数。保证能抵达末尾，求最少跳跃次数。",
    example: ["[2,3,1,1,4]","2"],
    vars: [["end","当前跳数能覆盖的最右端"],["far","多跳一次能到的最远处"],["jumps","已用次数"]],
    question: "为什么到边界才增加次数？当前范围内全都是同样或更少步数能到达的起点。看完整层才能确定下一层最远能到哪。终点不用起跳，循环要少走一格。",
    time: "O(n)，每个起点只扫描一次",
    space: "O(1)，两个边界和计数",
    memory: "边走边看远，走完一层才加一。",
    frames: [[1,"i=0，far=2"],[2,"到达旧边界 0，jumps=1"],[3,"end=2"],[3,"i=1 能到 4，i=2 只能到 3，第二次跳后 end=4"]],
    java: `class Solution {
    public int jump(int[] a) {
        int end = 0, far = 0, jumps = 0;
        for (int i = 0; i < a.length-1; i++) {
            far = Math.max(far, i+a[i]); // 收集从这一层再跳一次的最远落点
            if (i == end) {
                jumps++; // 当前层已经扫完，必须再跳一次
                end = far; // 用这一层最远覆盖范围开启下一层
            }
        }
        return jumps;
    }
}`
  },
  // 763 · 划分字母区间
  763: {
    topic: "最后出现位置划分区间",
    task: "把小写字符串切成尽可能多的连续段，使每个字母只在其中一段出现。返回各段长度。",
    example: ["\"abaccd\"","[3,2,1]"],
    vars: [["last","各字母最后下标"],["end","当前段至少要延伸到的位置"],["start","段首"]],
    question: "为什么第一次到达 end 就切？段里每个字母最后一次出现都不超过这里，后面不会再使用它们。提前切不合法，推迟切则可能少一段。",
    time: "O(n)，两趟扫描",
    space: "O(26)，固定字母表，不计答案",
    memory: "字母拉长边界，走到边界就切。",
    frames: [[1,"a→2，b→1，c→4，d→5"],[2,"读 a，end=2，读 b 仍为 2"],[3,"i=2，切出 aba，长度 3"],[3,"继续切出 cc 和 d，长度 2、1"]],
    java: `import java.util.*;

class Solution {
    public List<Integer> partitionLabels(String s) {
        int[] last = new int[26];
        for (int i = 0; i < s.length(); i++) last[s.charAt(i)-'a'] = i; // 后一次覆盖前一次，留下最后位置
        int start = 0, end = 0;
        List<Integer> ans = new ArrayList<>();
        for (int i = 0; i < s.length(); i++) {
            end = Math.max(end, last[s.charAt(i)-'a']); // 新字符的最后出现位置可能把右端拉远
            if (i == end) {
                ans.add(i-start+1); // 左右端都算在内，记录当前长度
                start = i+1;
            }
        }
        return ans;
    }
}`
  },
  // 70 · 爬楼梯
  70: {
    topic: "最后一步的分类",
    task: "每次可上 1 级或 2 级台阶。给正整数 n，求到达第 n 级的不同走法数，顺序不同算不同走法。",
    example: ["n=4","5"],
    vars: [["a","到前两级的走法"],["b","到前一级的走法"],["next","本级走法"]],
    question: "为什么第 0 级算一种？什么也不走是唯一的空方案。这样一步跨两格到第 2 级的方案就来自第 0 级，和最后走一格的方案互不重叠。",
    time: "O(n)，每级计算一次",
    space: "O(1)，滚动保存两项",
    memory: "最后一步一或二，前两项相加。",
    frames: [[1,"a=1，b=1"],[2,"第 2 级 1+1=2"],[3,"第 3 级 1+2=3"],[3,"第 4 级 2+3=5"]],
    java: `class Solution {
    public int climbStairs(int n) {
        int a = 1, b = 1; // 第 0 级和第 1 级各一种
        for (int i = 2; i <= n; i++) {
            int next = a+b; // 按最后一步分成互斥的两类
            a = b;
            b = next; // 整体前移，不能先覆盖旧值再求和
        }
        return b;
    }
}`
  },
  // 118 · 杨辉三角
  118: {
    topic: "杨辉三角的上一行",
    task: "返回杨辉三角前 numRows 行。两侧为 1，中间每项等于上一行相邻两项之和。",
    example: ["numRows=4","[[1],[1,1],[1,2,1],[1,3,3,1]]"],
    vars: [["i","从 0 开始的行号"],["j","列号"],["row","正在构建的新行"]],
    question: "为什么边界要单独处理？首尾各缺少一侧的父项。先判断边界就不会读到负下标，第一行也不需要上一行。",
    time: "O(n²)，第 i 行有 i+1 项",
    space: "O(1) 额外空间，新行属于输出",
    memory: "两边写一，中间看上方两邻。",
    frames: [[1,"第 0 行开始"],[2,"前两行 [1]、[1,1]"],[3,"第三行中间 1+1=2"],[3,"下一行 1+2、2+1 都是 3"]],
    java: `import java.util.*;

class Solution {
    public List<List<Integer>> generate(int numRows) {
        List<List<Integer>> ans = new ArrayList<>();
        for (int i = 0; i < numRows; i++) {
            List<Integer> row = new ArrayList<>(); // 每一行使用新列表，避免修改历史行
            for (int j = 0; j <= i; j++) {
                if (j == 0 || j == i) row.add(1); // 最左和最右直接放 1
                else row.add(ans.get(i-1).get(j-1)+ans.get(i-1).get(j)); // 上一行左上与右上相加
            }
            ans.add(row);
        }
        return ans;
    }
}`
  },
  // 198 · 打家劫舍
  198: {
    topic: "相邻选择的限制",
    task: "一排房屋各有非负金额，不能选相邻两间。求能取得的最大总金额。",
    example: ["[2,7,9,3,1]","12"],
    vars: [["prev","截止上上间的最优值"],["best","截止上一间的最优值"],["x","当前金额"]],
    question: "为什么选当前就加 prev？选中这间必须跳过相邻的上一间，之前最远能接到上上间。不选当前则沿用上一间为止的最优解，两种情况覆盖所有方案。",
    time: "O(n)，每间比较两种选择",
    space: "O(1)，滚动保存两个答案",
    memory: "选它加隔壁之前，不选沿用昨天。",
    frames: [[1,"prev=0，best=0"],[2,"看 2、7 后 best=7，prev=2"],[2,"看 9 时 max(7,2+9)=11"],[3,"看 3 仍是 11，看 1 得 11+1=12"]],
    java: `class Solution {
    public int rob(int[] nums) {
        int prev = 0, best = 0; // 还没有房屋时收益都是零
        for (int x : nums) {
            int next = Math.max(best, prev+x); // 比较跳过本间和选中本间
            prev = best;
            best = next; // 旧最优后移一步，给下一轮使用
        }
        return best;
    }
}`
  },
  // 279 · 完全平方数
  279: {
    topic: "平方数的最后一块",
    task: "给正整数 n，用正完全平方数相加得到 n，允许重复，求最少项数。",
    example: ["n=12","3"],
    vars: [["dp[i]","凑出 i 的最少项数"],["j","当前尝试的平方根"]],
    question: "为什么不能每次拿最大平方数？12 先选 9 还要三个 1，共四项。枚举最后一项取 4 时，剩下 8 只需两个 4，总共三项。",
    time: "O(n√n)，每个数枚举平方根",
    space: "O(n)，金额状态表",
    memory: "拆掉最后一个平方，剩余最少再加一。",
    frames: [[1,"dp[0]=0，dp[4] 初始为 4"],[2,"凑 4 可试 1、4，凑 12 可试 1、4、9"],[3,"dp[4]=1，dp[8]=2"],[3,"dp[12]=min(4,3,4)=3"]],
    java: `class Solution {
    public int numSquares(int n) {
        int[] dp = new int[n+1];
        for (int i = 1; i <= n; i++) {
            dp[i] = i; // 全部用 1 一定可行，作为上界
            for (int j = 1; j*j <= i; j++) { // 只试不超过当前总数的正平方
                dp[i] = Math.min(dp[i], dp[i-j*j]+1); // 最后放入一块，剩余部分使用已算好的最少项
            }
        }
        return dp[n];
    }
}`
  },
  // 322 · 零钱兑换
  322: {
    topic: "最少硬币数",
    task: "用给定正整数面额拼出 amount，每种硬币可无限使用，求最少枚数。无法拼出返回 −1，金额 0 需要 0 枚。",
    example: ["coins=[1,3,4]，amount=6","2"],
    vars: [["dp[i]","凑出 i 的最少枚数"],["inf","不可达标记"],["c","最后一枚硬币"]],
    question: "为什么用 amount+1 表示无解？正面额保证可行时最多用 amount 枚。用稍大的哨兵参与加一不会像 Integer.MAX_VALUE 那样溢出变负。",
    time: "O(amount·种类数)，枚举最后一枚",
    space: "O(amount)，一维表",
    memory: "零元零枚，其余先无解，试遍最后一枚。",
    frames: [[1,"inf=7"],[2,"dp[0]=0"],[3,"dp[1..5]=[1,2,1,1,2]"],[3,"凑 6，取 min(2+1,1+1,2+1)=2"]],
    java: `import java.util.*;

class Solution {
    public int coinChange(int[] coins, int amount) {
        int inf = amount+1;
        int[] dp = new int[amount+1];
        Arrays.fill(dp, inf); // 尚不能凑出的金额先记为不可达
        dp[0] = 0; // 凑出零不需要硬币
        for (int i = 1; i <= amount; i++) {
            for (int c : coins) {
                if (c <= i) dp[i] = Math.min(dp[i], dp[i-c]+1); // 枚举最后一枚，把问题转成更小的金额
            }
        }
        return dp[amount] == inf ? -1 : dp[amount];
    }
}`
  },
  // 139 · 单词拆分
  139: {
    topic: "可拆分前缀",
    task: "判断字符串是否能由字典中的非空单词依次拼成，单词可以重复使用，所有字符必须恰好覆盖。",
    example: ["s=\"applepenapple\"，字典 [\"apple\",\"pen\"]","true"],
    vars: [["ok[i]","前 i 个字符能否拼出"],["word","从 i 开始尝试的词"]],
    question: "为什么只从可达位置出发？即使后面某个词匹配，前面有空缺也拼不成整串。ok[0] 为真允许第一个词从头开始，保留多个终点能避免贪心误选。",
    time: "O(n·S)，S 为字典所有词的长度之和",
    space: "O(n)，可达前缀表",
    memory: "空串可达，从真出发，匹配就标终点。",
    frames: [[1,"可达位置 {0}"],[2,"位置 0 可尝试 apple"],[3,"apple 使 5 可达，pen 使 8 可达"],[3,"再次用 apple，13 可达"]],
    java: `import java.util.*;

class Solution {
    public boolean wordBreak(String s, List<String> wordDict) {
        boolean[] ok = new boolean[s.length()+1];
        ok[0] = true; // 长度为零的前缀天然可拼
        for (int i = 0; i < s.length(); i++) {
            if (!ok[i]) continue; // 前缀还拼不出来时跳过这个起点
            for (String word : wordDict) {
                if (s.startsWith(word, i)) ok[i+word.length()] = true; // 整词匹配后把可达位置推到词尾之后
            }
        }
        return ok[s.length()];
    }
}`
  },
  // 300 · 最长递增子序列
  300: {
    topic: "最小结尾数组",
    task: "在整数数组中按原顺序选择若干项，求严格递增子序列的最长长度。允许跳过元素，不能改变先后。",
    example: ["[3,5,2,4,6]","3"],
    vars: [["tails[i]","长度 i+1 的递增序列最小尾值"],["size","已有最长长度"]],
    question: "替换旧尾巴会丢掉答案吗？同长度下尾值越小，能接上的后续数字越多。替换只改善扩展机会。tails 各格可能来自不同序列，不能直接当作完整答案序列。",
    time: "O(n log n)，每项做一次二分",
    space: "O(n)，记录各长度的最小尾值",
    memory: "找首个不小于，能换就换，越尾才加长。",
    frames: [[2,"先得到 [3,5]"],[2,"2 替换 3 得 [2,5]"],[2,"4 替换 5 得 [2,4]"],[3,"6 放到末端，size=3"]],
    java: `class Solution {
    public int lengthOfLIS(int[] nums) {
        int[] tails = new int[nums.length];
        int size = 0;
        for (int x : nums) {
            int l = 0, r = size;
            while (l < r) {
                int m = l+(r-l)/2;
                if (tails[m] < x) l = m+1; // 严格更小才可接在它后面
                else r = m;
            }
            tails[l] = x; // 替换第一个大于等于自己的数，相等时不会增加长度
            if (l == size) size++; // 比所有尾值都大，才开辟新长度
        }
        return size;
    }
}`
  },
  // 152 · 乘积最大子数组
  152: {
    topic: "正负乘积双状态",
    task: "给非空整数数组，求乘积最大的非空连续子数组的乘积。",
    example: ["[-2,3,-4]","24"],
    vars: [["hi","以当前位置结束的最大乘积"],["lo","同位置最小乘积"],["best","历史最大值"]],
    question: "为什么还保留最小值？乘负数会颠倒大小，过去最小的负数可能突然成为最大正数。每次把当前数单独作为候选，也能自然处理零之后的重新开始。",
    time: "O(n)，每项比较三个候选",
    space: "O(1)，双状态滚动",
    memory: "正负两头留，遇负翻身，单独也能开头。",
    frames: [[1,"hi=lo=best=−2"],[2,"乘 3，p=q=−6"],[3,"hi=3，lo=−6"],[4,"乘 −4 时，−6×−4=24，best=24"]],
    java: `class Solution {
    public int maxProduct(int[] a) {
        int hi = a[0], lo = hi, best = hi; // 必须取非空片段，初值取第一项
        for (int i = 1; i < a.length; i++) {
            int x = a[i], p = hi*x, q = lo*x; // 同时使用两个旧值，避免先更新一个污染另一个
            hi = Math.max(x, Math.max(p,q));
            lo = Math.min(x, Math.min(p,q)); // 允许单独从 x 开始，也允许接在旧段后
            best = Math.max(best, hi); // 答案可以在任意位置结束
        }
        return best;
    }
}`
  },
  // 416 · 分割等和子集
  416: {
    topic: "一半容量的 0/1 背包",
    task: "判断正整数数组能否分成两个元素和相等的子集。每个元素恰好归入一边。",
    example: ["[1,2,3,6]","true"],
    vars: [["target","总和的一半"],["ok[j]","已处理元素能否凑出 j"],["x","当前元素"]],
    question: "为什么容量从大到小更新？倒序读取的较小容量仍是上一轮的结果，当前元素最多使用一次。正序会让一个 1 在同一轮凑出 2、3 等不存在的组合。",
    time: "O(n·target)，每个数扫描一次容量",
    space: "O(target)，一维布尔数组",
    memory: "总和先判偶，目标取一半，容量倒着走。",
    frames: [[1,"总和 12，目标 6"],[2,"可达 {0}"],[3,"放入 1、2 后可达 {0,1,2,3}"],[3,"放入 3 后，旧的 3 加 3 得 6，与剩下的 6 平分"]],
    java: `import java.util.*;

class Solution {
    public boolean canPartition(int[] nums) {
        int sum = Arrays.stream(nums).sum();
        if (sum % 2 != 0) return false; // 奇数无法平分成两个整数和
        int target = sum/2;
        boolean[] ok = new boolean[target+1];
        ok[0] = true; // 空集可以凑出零
        for (int x : nums) {
            for (int j = target; j >= x; j--) {
                ok[j] |= ok[j-x]; // 保留不选的方案，也允许从旧容量加上当前数
            }
        }
        return ok[target];
    }
}`
  },
  // 32 · 最长有效括号
  32: {
    topic: "以右括号结尾的有效长度",
    task: "给只含圆括号的字符串，返回最长连续合法括号子串的长度。",
    example: ["\"()(())\"","6"],
    vars: [["dp[i]","必须在 i 结束的最长合法长度"],["j","越过前一段后可能匹配的左括号"]],
    question: "为什么要再加 dp[j−1]？刚配成的一对包住前一个合法段，它左侧还可能紧挨另一段合法串。漏掉拼接时示例只能得到 4，实际是 2+4。",
    time: "O(n)，每个右括号只回看固定位置",
    space: "O(n)，结尾长度表",
    memory: "越过前一段，找左配右，再接更左段。",
    frames: [[1,"i=1 是右括号，dp[1]=2"],[2,"i=4 时 j=3，配成 ()，dp[4]=2"],[2,"i=5 时 j=5−1−2=2"],[3,"dp[5]=2+2+dp[1]=6"]],
    java: `class Solution {
    public int longestValidParentheses(String s) {
        int[] dp = new int[s.length()];
        int best = 0;
        for (int i = 1; i < s.length(); i++) {
            if (s.charAt(i) != ')') continue; // 合法非空串只能由右括号结束
            int j = i-1-dp[i-1]; // 跳过紧邻的完整子串，找尚未匹配的位置
            if (j >= 0 && s.charAt(j) == '(') {
                dp[i] = dp[i-1]+2+(j>0 ? dp[j-1] : 0); // 被包住的段加新的一对，再接前方完整段
                best = Math.max(best, dp[i]);
            }
        }
        return best;
    }
}`
  },
  // 62 · 不同路径
  62: {
    topic: "网格路径的来源",
    task: "机器人从 m 行 n 列网格左上角出发，每次只能向右或向下走一格。求到达右下角的路径总数。",
    example: ["m=3，n=3","6"],
    vars: [["dp[j]","更新前为上方路径数，更新后为当前格路径数"],["dp[j-1]","本行左边的路径数"]],
    question: "为什么第一行全部填一？第一行只能一直向右走，第一列只能一直向下走。它们各只有一条路径，内部格子则按最后一步来自上方或左方相加。",
    time: "O(mn)，逐格递推",
    space: "O(n)，只保留一行",
    memory: "首行首列一条路，上方加左方。",
    frames: [[1,"第 1 行 [1,1,1]"],[2,"第 2 行先保留左端 1"],[3,"第 2 行 [1,2,3]"],[3,"第 3 行 [1,3,6]"]],
    java: `import java.util.*;

class Solution {
    public int uniquePaths(int m, int n) {
        int[] dp = new int[n];
        Arrays.fill(dp, 1); // 首行每格只有一种走法
        for (int i = 1; i < m; i++) {
            for (int j = 1; j < n; j++) { // 第一列永远是 1，从第二列开始
                dp[j] += dp[j-1]; // 左到右更新，旧上方加新左方
            }
        }
        return dp[n-1];
    }
}`
  },
  // 64 · 最小路径和
  64: {
    topic: "网格最小代价",
    task: "非负网格从左上到右下，每步只能向右或向下。求经过数字的最小总和，起点终点都算。",
    example: ["[[1,3,1],[1,5,1],[4,2,1]]","7"],
    vars: [["dp[j]","到第 j 列当前格的最小和"],["row","当前处理的一行"]],
    question: "为什么不能每次挑旁边更小的格？起点下方的 1 虽小，后续却要付出更大代价。按到达每一格的最低总成本做选择，才兼顾已经走过的路。",
    time: "O(mn)，每格一次",
    space: "O(n)，一行代价",
    memory: "上左取小加自身，边界只能走一边。",
    frames: [[1,"初始 [∞,∞,∞]"],[2,"首列依次累计为 1、2、6"],[3,"第 1 行 [1,4,5]，第 2 行 [2,7,6]"],[3,"第 3 行 [6,8,7]，最小和 7"]],
    java: `import java.util.*;

class Solution {
    public int minPathSum(int[][] grid) {
        int n = grid[0].length;
        int[] dp = new int[n];
        Arrays.fill(dp, Integer.MAX_VALUE); // 还没走到的上方设为不可达，避免从网格外抄近路
        dp[0] = 0;
        for (int[] row : grid) {
            dp[0] += row[0]; // 第一列只能从上面来，起点从零开始加
            for (int j = 1; j < n; j++) {
                dp[j] = Math.min(dp[j], dp[j-1])+row[j]; // 旧值代表上方，左侧已更新为本行最小值
            }
        }
        return dp[n-1];
    }
}`
  },
  // 5 · 最长回文子串
  5: {
    topic: "回文区间的内外关系",
    task: "在非空字符串中找出最长的连续回文子串。长度相同时可返回任意一个。",
    example: ["\"cbbd\"","\"bb\""],
    vars: [["ok[l][r]","闭区间是否回文"],["start","最优起点"],["len","最优长度"]],
    question: "为什么左端从右往左算？判断外层要先知道内部 [l+1,r−1] 是否回文。倒序能让下一行提前算好。长度 2 或 3 时内部至多一个字符，直接比较两端即可。",
    time: "O(n²)，枚举所有区间",
    space: "O(n²)，二维回文表",
    memory: "两端要相同，内部也回文，小段先算好。",
    frames: [[1,"下标 2、3 是 b 和 d，跳过"],[2,"下标 1、2 都是 b，长度 2，成立"],[3,"start=1，len=2，其他更长区间都失败"]],
    java: `class Solution {
    public String longestPalindrome(String s) {
        int n = s.length(), start = 0, len = 1;
        boolean[][] ok = new boolean[n][n];
        for (int l = n-1; l >= 0; l--) {
            for (int r = l; r < n; r++) {
                if (s.charAt(l) != s.charAt(r)) continue; // 两端不相等立刻排除
                ok[l][r] = r-l <= 2 || ok[l+1][r-1]; // 短区间直接成立，长区间依赖内部结果
                if (ok[l][r] && r-l+1 > len) {
                    start = l;
                    len = r-l+1; // 只记坐标，最后一次性截取
                }
            }
        }
        return s.substring(start, start+len);
    }
}`
  },
  // 1143 · 最长公共子序列
  1143: {
    topic: "两个前缀的公共子序列",
    task: "从两个字符串中分别删除任意字符而不打乱顺序，求能得到的最长相同序列长度，可以不连续。",
    example: ["\"abcde\" 和 \"ace\"","3"],
    vars: [["dp[i][j]","前 i 和前 j 个字符的最长公共长度"],["i,j","前缀长度"]],
    question: "末字符不同时，为什么取上方和左方的最大值？两个末字符不同就不能同时作为同一末位，至少要舍弃一个。两种舍弃方向都尝试，匹配时则能接在两个更短前缀后面。",
    time: "O(mn)，每对前缀计算一次",
    space: "O(mn)，二维表，空前缀额外占一行一列",
    memory: "相同左上加一，不同上左取大。",
    frames: [[1,"第 0 行 [0,0,0,0]"],[2,"a 匹配 a，dp[1][1]=1"],[3,"跳过 b，c 匹配后长度 2"],[3,"跳过 d，e 匹配后长度 3"]],
    java: `class Solution {
    public int longestCommonSubsequence(String a, String b) {
        int m = a.length(), n = b.length();
        int[][] dp = new int[m+1][n+1]; // 任一字符串为空时公共长度为零
        for (int i = 1; i <= m; i++) {
            for (int j = 1; j <= n; j++) {
                if (a.charAt(i-1) == b.charAt(j-1)) dp[i][j] = dp[i-1][j-1]+1; // 前缀长度减一才是末字符下标，匹配就接到左上角
                else dp[i][j] = Math.max(dp[i-1][j], dp[i][j-1]); // 可以跳过任一末字符，所以不要求连续
            }
        }
        return dp[m][n];
    }
}`
  },
  // 72 · 编辑距离
  72: {
    topic: "插入、删除与替换",
    task: "一次可以插入、删除或替换一个字符。求把第一个字符串变成第二个所需的最少操作次数。",
    example: ["\"horse\" → \"ros\"","3"],
    vars: [["dp[i][j]","源前 i 位变成目标前 j 位的最少次数"],["cost","最后一位是否需要替换"]],
    question: "三个方向分别表示什么？从上格来是删除源末字符，从左格来是补入目标末字符，从左上格来则对齐两边末字符，相同免费，不同替换。",
    time: "O(mn+m+n)，填满前缀表",
    space: "O((m+1)(n+1))，包含空前缀",
    memory: "上删左插，左上看替换，三路取最小。",
    frames: [[1,"horse 变空需 5 次"],[2,"空串变 ros 需 3 次"],[3,"h 变 r 花 1 次，ho 变 ro 仍是 1 次"],[4,"hor→ro 删 r 共 2 次，hors→ros 仍为 2"],[4,"horse 再删 e，共 3 次"]],
    java: `class Solution {
    public int minDistance(String a, String b) {
        int m = a.length(), n = b.length();
        int[][] dp = new int[m+1][n+1];
        for (int i = 0; i <= m; i++) dp[i][0] = i; // 源串变空必须逐个删除
        for (int j = 0; j <= n; j++) dp[0][j] = j; // 空串变目标只能逐个插入
        for (int i = 1; i <= m; i++) {
            for (int j = 1; j <= n; j++) {
                int cost = a.charAt(i-1) == b.charAt(j-1) ? 0 : 1; // 末位相同可直接沿用左上方
                dp[i][j] = Math.min(dp[i-1][j-1]+cost, 1+Math.min(dp[i-1][j], dp[i][j-1])); // 在替换或保留、删除、插入中选代价最低的操作
            }
        }
        return dp[m][n];
    }
}`
  },
  // 136 · 只出现一次的数字
  136: {
    topic: "异或抵消",
    task: "非空整数数组里只有一个数出现一次，其余数字各出现两次。在线性时间和常数空间内找到单独的数。",
    example: ["[4,1,2,1,2]","4"],
    vars: [["ans","已读数字的异或值"],["x","当前数字"]],
    question: "相同数字不挨着也能消掉吗？异或满足交换律和结合律，相同两数异或得零，零和任何数异或都得到它本身。换顺序配对不影响结果。",
    time: "O(n)，逐个异或",
    space: "O(1)，一个累加器",
    memory: "相同归零，零不改变，单个留下。",
    frames: [[1,"ans=0"],[2,"0 异或 4 得 4"],[2,"再异或 1、2，依次得到 5、7"],[2,"再异或 1、2，依次得到 6、4"],[3,"返回 4"]],
    java: `class Solution {
    public int singleNumber(int[] nums) {
        int ans = 0; // 零是异或运算的起点
        for (int x : nums) {
            ans ^= x; // 每个数按位异或，第二次出现时抵消第一次的影响
        }
        return ans; // 所有成对数字都消失，只剩唯一的数
    }
}`
  },
  // 169 · 多数元素
  169: {
    topic: "多数投票",
    task: "非空数组保证有一个数字出现次数严格多于一半，在线性时间和常数空间内返回它。",
    example: ["[2,1,1,2,2]","2"],
    vars: [["candidate","当前候选"],["votes","尚未被抵消的票数"]],
    question: "抵消为什么不会丢掉多数？每删去两个不同的数，至多删去一个多数元素，多数优势仍在。本题保证存在多数，否则还要再遍历一次验证候选。",
    time: "O(n)，单次扫描",
    space: "O(1)，候选和票数",
    memory: "没票换人，同票加一，异票抵消。",
    frames: [[1,"首个 2 成为候选"],[2,"2、1 抵消，votes=0"],[2,"下个 1 接任，又被 2 抵消"],[2,"最后一个 2 接任，votes=1"],[3,"返回 2"]],
    java: `class Solution {
    public int majorityElement(int[] nums) {
        int candidate = 0, votes = 0;
        for (int x : nums) {
            if (votes == 0) candidate = x; // 之前已全部配对，当前数开启下一轮
            votes += x == candidate ? 1 : -1; // 相同就积累，不同就与一张旧票一起抵消
        }
        return candidate; // 有严格多数的保证，剩下的候选就是答案
    }
}`
  },
  // 75 · 颜色分类
  75: {
    topic: "三段分区和待检查区",
    task: "将只含 0、1、2 的数组原地排成先 0、再 1、最后 2。不能用库排序，尽量一次扫描。",
    example: ["[2,0,2,1,1,0]","[0,0,1,1,2,2]"],
    vars: [["l","左侧零区之后"],["i","待检查区起点"],["r","待检查区终点"]],
    question: "换来一个数后为什么有时不移动 i？从右边换回的是未知数，必须再检查。和左边交换时，换回来的要么是已经确认的 1，要么是自己，可以前进。",
    time: "O(n)，待检查区每次缩一格",
    space: "O(1)，原地交换",
    memory: "零放左，两指进，二放右，原地看，一就走。",
    frames: [[2,"初始 2 换末尾 0，得到 [0,0,2,1,1,2]，i 仍为 0"],[1,"连续安放两个 0，l=i=2"],[2,"把 2 换到右边，得到 [0,0,1,1,2,2]"],[3,"跳过两个 1，i=4>r=3，结束"]],
    java: `class Solution {
    public void sortColors(int[] a) {
        int l = 0, i = 0, r = a.length-1;
        while (i <= r) {
            if (a[i] == 0) swap(a, l++, i++); // 零归左，零区和已检查区同时扩大
            else if (a[i] == 2) swap(a, i, r--); // 二归右，换回的数还要再看
            else i++; // 一已在中间区，只推进扫描指针
        }
    }
    private void swap(int[] a, int i, int j) {
        int t = a[i];
        a[i] = a[j];
        a[j] = t;
    }
}`
  },
  // 31 · 下一个排列
  31: {
    topic: "字典序的下一位",
    task: "原地将整数数组变为字典序紧邻的更大排列。如果已经最大，就改成最小的升序排列。允许有重复值。",
    example: ["[1,3,2]","[2,1,3]"],
    vars: [["i","最靠右的可增大位置"],["j","后缀中刚好大于它的位置"],["l,r","反转边界"]],
    question: "为什么交换后反转后缀就够？原后缀非递增，从右找到的第一个较大值就是最小增量。交换后后缀仍非递增，反转便得到最小后缀。全程找不到升序对时反转全部。",
    time: "O(n)，两次逆向查找加一次反转",
    space: "O(1)，原地修改",
    memory: "右找小，右找大，交换后把尾翻转。",
    frames: [[1,"跳过 3≥2，停在 i=0 的 1"],[2,"j=2，选到 2"],[3,"[2,3,1]"],[4,"[2,1,3]"]],
    java: `class Solution {
    public void nextPermutation(int[] a) {
        int i = a.length-2;
        while (i >= 0 && a[i] >= a[i+1]) i--; // 跳过已经排到最大的后缀
        if (i >= 0) {
            int j = a.length-1;
            while (a[j] <= a[i]) j--; // 从右向左找严格更大的最小候选
            swap(a,i,j); // 只把必要的那一位变大
        }
        int l = i+1, r = a.length-1;
        while (l < r) swap(a,l++,r--); // 把余下部分恢复为尽量小的顺序
    }
    private void swap(int[] a, int i, int j) {
        int t = a[i];
        a[i] = a[j];
        a[j] = t;
    }
}`
  },
  // 287 · 寻找重复数
  287: {
    topic: "数组下标形成的环",
    task: "长度为 n+1 的数组中每个数都在 1 到 n 之间，只有一种数重复，可能重复多次。不能改数组，只用常数额外空间找出它。",
    example: ["[1,3,4,2,2]","2"],
    vars: [["a[i]","从下标 i 出发的下一站"],["slow","每次走一步"],["fast","每次走两步"]],
    question: "为什么环入口就是重复数？0 没有入边，沿下标跳转必然先走一段再入环。入口既有环外前驱又有环内前驱，两个不同下标都指向它。相遇时慢指针走了整圈的倍数，再从头同步走就能定位入口。",
    time: "O(n)，找相遇点再定位入口",
    space: "O(1)，只读原数组",
    memory: "数值当路标，快慢先相遇，回零同速找。",
    frames: [[1,"路径 0→1→3→2→4→2，slow=1"],[2,"(slow,fast)=(1,3)→(3,4)→(2,4)→(4,4)"],[3,"slow=0，fast=4"],[4,"(1,2)→(3,4)→(2,2)，返回 2"]],
    java: `class Solution {
    public int findDuplicate(int[] a) {
        int slow = 0, fast = 0;
        do {
            slow = a[slow]; // 把数值当作下一个下标，至少先走一次
            fast = a[a[fast]]; // 连续跳两次，直到在环中追上
        } while (slow != fast);
        slow = 0; // 让一个指针回到没有入边的起点
        while (slow != fast) {
            slow = a[slow];
            fast = a[fast]; // 两人改为同速，第一次重合就是入口
        }
        return slow;
    }
}`
  },
};

export { HOT_LESSONS };
