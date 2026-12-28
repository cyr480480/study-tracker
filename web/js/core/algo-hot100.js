/* =========================================================
 * LeetCode 热题 100：按力扣官方题单的 17 个分类与顺序整理
 * 数据取自 leetcode.cn「热题 100」题单；seq 为按类型排列后的连续编号 1–100。
 * =======================================================*/
var ALGO_HOT100 = [
  { seq: 1, no: 1, slug: 'two-sum', title: '两数之和', difficulty: 'easy', group: '哈希' },
  { seq: 2, no: 49, slug: 'group-anagrams', title: '字母异位词分组', difficulty: 'medium', group: '哈希' },
  { seq: 3, no: 128, slug: 'longest-consecutive-sequence', title: '最长连续序列', difficulty: 'medium', group: '哈希' },
  { seq: 4, no: 283, slug: 'move-zeroes', title: '移动零', difficulty: 'easy', group: '双指针' },
  { seq: 5, no: 11, slug: 'container-with-most-water', title: '盛最多水的容器', difficulty: 'medium', group: '双指针' },
  { seq: 6, no: 15, slug: '3sum', title: '三数之和', difficulty: 'medium', group: '双指针' },
  { seq: 7, no: 42, slug: 'trapping-rain-water', title: '接雨水', difficulty: 'hard', group: '双指针' },
  { seq: 8, no: 3, slug: 'longest-substring-without-repeating-characters', title: '无重复字符的最长子串', difficulty: 'medium', group: '滑动窗口' },
  { seq: 9, no: 438, slug: 'find-all-anagrams-in-a-string', title: '找到字符串中所有字母异位词', difficulty: 'medium', group: '滑动窗口' },
  { seq: 10, no: 560, slug: 'subarray-sum-equals-k', title: '和为 K 的子数组', difficulty: 'medium', group: '子串' },
  { seq: 11, no: 239, slug: 'sliding-window-maximum', title: '滑动窗口最大值', difficulty: 'hard', group: '子串' },
  { seq: 12, no: 76, slug: 'minimum-window-substring', title: '最小覆盖子串', difficulty: 'hard', group: '子串' },
  { seq: 13, no: 53, slug: 'maximum-subarray', title: '最大子数组和', difficulty: 'medium', group: '普通数组' },
  { seq: 14, no: 56, slug: 'merge-intervals', title: '合并区间', difficulty: 'medium', group: '普通数组' },
  { seq: 15, no: 189, slug: 'rotate-array', title: '轮转数组', difficulty: 'medium', group: '普通数组' },
  { seq: 16, no: 238, slug: 'product-of-array-except-self', title: '除了自身以外数组的乘积', difficulty: 'medium', group: '普通数组' },
  { seq: 17, no: 41, slug: 'first-missing-positive', title: '缺失的第一个正数', difficulty: 'hard', group: '普通数组' },
  { seq: 18, no: 73, slug: 'set-matrix-zeroes', title: '矩阵置零', difficulty: 'medium', group: '矩阵' },
  { seq: 19, no: 54, slug: 'spiral-matrix', title: '螺旋矩阵', difficulty: 'medium', group: '矩阵' },
  { seq: 20, no: 48, slug: 'rotate-image', title: '旋转图像', difficulty: 'medium', group: '矩阵' },
  { seq: 21, no: 240, slug: 'search-a-2d-matrix-ii', title: '搜索二维矩阵 II', difficulty: 'medium', group: '矩阵' },
  { seq: 22, no: 160, slug: 'intersection-of-two-linked-lists', title: '相交链表', difficulty: 'easy', group: '链表' },
  { seq: 23, no: 206, slug: 'reverse-linked-list', title: '反转链表', difficulty: 'easy', group: '链表' },
  { seq: 24, no: 234, slug: 'palindrome-linked-list', title: '回文链表', difficulty: 'easy', group: '链表' },
  { seq: 25, no: 141, slug: 'linked-list-cycle', title: '环形链表', difficulty: 'easy', group: '链表' },
  { seq: 26, no: 142, slug: 'linked-list-cycle-ii', title: '环形链表 II', difficulty: 'medium', group: '链表' },
  { seq: 27, no: 21, slug: 'merge-two-sorted-lists', title: '合并两个有序链表', difficulty: 'easy', group: '链表' },
  { seq: 28, no: 2, slug: 'add-two-numbers', title: '两数相加', difficulty: 'medium', group: '链表' },
  { seq: 29, no: 19, slug: 'remove-nth-node-from-end-of-list', title: '删除链表的倒数第 N 个结点', difficulty: 'medium', group: '链表' },
  { seq: 30, no: 24, slug: 'swap-nodes-in-pairs', title: '两两交换链表中的节点', difficulty: 'medium', group: '链表' },
  { seq: 31, no: 25, slug: 'reverse-nodes-in-k-group', title: 'K 个一组翻转链表', difficulty: 'hard', group: '链表' },
  { seq: 32, no: 138, slug: 'copy-list-with-random-pointer', title: '随机链表的复制', difficulty: 'medium', group: '链表' },
  { seq: 33, no: 148, slug: 'sort-list', title: '排序链表', difficulty: 'medium', group: '链表' },
  { seq: 34, no: 23, slug: 'merge-k-sorted-lists', title: '合并 K 个升序链表', difficulty: 'hard', group: '链表' },
  { seq: 35, no: 146, slug: 'lru-cache', title: 'LRU 缓存', difficulty: 'medium', group: '链表' },
  { seq: 36, no: 94, slug: 'binary-tree-inorder-traversal', title: '二叉树的中序遍历', difficulty: 'easy', group: '二叉树' },
  { seq: 37, no: 104, slug: 'maximum-depth-of-binary-tree', title: '二叉树的最大深度', difficulty: 'easy', group: '二叉树' },
  { seq: 38, no: 226, slug: 'invert-binary-tree', title: '翻转二叉树', difficulty: 'easy', group: '二叉树' },
  { seq: 39, no: 101, slug: 'symmetric-tree', title: '对称二叉树', difficulty: 'easy', group: '二叉树' },
  { seq: 40, no: 543, slug: 'diameter-of-binary-tree', title: '二叉树的直径', difficulty: 'easy', group: '二叉树' },
  { seq: 41, no: 102, slug: 'binary-tree-level-order-traversal', title: '二叉树的层序遍历', difficulty: 'medium', group: '二叉树' },
  { seq: 42, no: 108, slug: 'convert-sorted-array-to-binary-search-tree', title: '将有序数组转换为二叉搜索树', difficulty: 'easy', group: '二叉树' },
  { seq: 43, no: 98, slug: 'validate-binary-search-tree', title: '验证二叉搜索树', difficulty: 'medium', group: '二叉树' },
  { seq: 44, no: 230, slug: 'kth-smallest-element-in-a-bst', title: '二叉搜索树中第 K 小的元素', difficulty: 'medium', group: '二叉树' },
  { seq: 45, no: 199, slug: 'binary-tree-right-side-view', title: '二叉树的右视图', difficulty: 'medium', group: '二叉树' },
  { seq: 46, no: 114, slug: 'flatten-binary-tree-to-linked-list', title: '二叉树展开为链表', difficulty: 'medium', group: '二叉树' },
  { seq: 47, no: 105, slug: 'construct-binary-tree-from-preorder-and-inorder-traversal', title: '从前序与中序遍历序列构造二叉树', difficulty: 'medium', group: '二叉树' },
  { seq: 48, no: 437, slug: 'path-sum-iii', title: '路径总和 III', difficulty: 'medium', group: '二叉树' },
  { seq: 49, no: 236, slug: 'lowest-common-ancestor-of-a-binary-tree', title: '二叉树的最近公共祖先', difficulty: 'medium', group: '二叉树' },
  { seq: 50, no: 124, slug: 'binary-tree-maximum-path-sum', title: '二叉树中的最大路径和', difficulty: 'hard', group: '二叉树' },
  { seq: 51, no: 200, slug: 'number-of-islands', title: '岛屿数量', difficulty: 'medium', group: '图论' },
  { seq: 52, no: 994, slug: 'rotting-oranges', title: '腐烂的橘子', difficulty: 'medium', group: '图论' },
  { seq: 53, no: 207, slug: 'course-schedule', title: '课程表', difficulty: 'medium', group: '图论' },
  { seq: 54, no: 208, slug: 'implement-trie-prefix-tree', title: '实现 Trie (前缀树)', difficulty: 'medium', group: '图论' },
  { seq: 55, no: 46, slug: 'permutations', title: '全排列', difficulty: 'medium', group: '回溯' },
  { seq: 56, no: 78, slug: 'subsets', title: '子集', difficulty: 'medium', group: '回溯' },
  { seq: 57, no: 17, slug: 'letter-combinations-of-a-phone-number', title: '电话号码的字母组合', difficulty: 'medium', group: '回溯' },
  { seq: 58, no: 39, slug: 'combination-sum', title: '组合总和', difficulty: 'medium', group: '回溯' },
  { seq: 59, no: 22, slug: 'generate-parentheses', title: '括号生成', difficulty: 'medium', group: '回溯' },
  { seq: 60, no: 79, slug: 'word-search', title: '单词搜索', difficulty: 'medium', group: '回溯' },
  { seq: 61, no: 131, slug: 'palindrome-partitioning', title: '分割回文串', difficulty: 'medium', group: '回溯' },
  { seq: 62, no: 51, slug: 'n-queens', title: 'N 皇后', difficulty: 'hard', group: '回溯' },
  { seq: 63, no: 35, slug: 'search-insert-position', title: '搜索插入位置', difficulty: 'easy', group: '二分查找' },
  { seq: 64, no: 74, slug: 'search-a-2d-matrix', title: '搜索二维矩阵', difficulty: 'medium', group: '二分查找' },
  { seq: 65, no: 34, slug: 'find-first-and-last-position-of-element-in-sorted-array', title: '在排序数组中查找元素的第一个和最后一个位置', difficulty: 'medium', group: '二分查找' },
  { seq: 66, no: 33, slug: 'search-in-rotated-sorted-array', title: '搜索旋转排序数组', difficulty: 'medium', group: '二分查找' },
  { seq: 67, no: 153, slug: 'find-minimum-in-rotated-sorted-array', title: '寻找旋转排序数组中的最小值', difficulty: 'medium', group: '二分查找' },
  { seq: 68, no: 4, slug: 'median-of-two-sorted-arrays', title: '寻找两个正序数组的中位数', difficulty: 'hard', group: '二分查找' },
  { seq: 69, no: 20, slug: 'valid-parentheses', title: '有效的括号', difficulty: 'easy', group: '栈' },
  { seq: 70, no: 155, slug: 'min-stack', title: '最小栈', difficulty: 'medium', group: '栈' },
  { seq: 71, no: 394, slug: 'decode-string', title: '字符串解码', difficulty: 'medium', group: '栈' },
  { seq: 72, no: 739, slug: 'daily-temperatures', title: '每日温度', difficulty: 'medium', group: '栈' },
  { seq: 73, no: 84, slug: 'largest-rectangle-in-histogram', title: '柱状图中最大的矩形', difficulty: 'hard', group: '栈' },
  { seq: 74, no: 215, slug: 'kth-largest-element-in-an-array', title: '数组中的第K个最大元素', difficulty: 'medium', group: '堆' },
  { seq: 75, no: 347, slug: 'top-k-frequent-elements', title: '前 K 个高频元素', difficulty: 'medium', group: '堆' },
  { seq: 76, no: 295, slug: 'find-median-from-data-stream', title: '数据流的中位数', difficulty: 'hard', group: '堆' },
  { seq: 77, no: 121, slug: 'best-time-to-buy-and-sell-stock', title: '买卖股票的最佳时机', difficulty: 'easy', group: '贪心算法' },
  { seq: 78, no: 55, slug: 'jump-game', title: '跳跃游戏', difficulty: 'medium', group: '贪心算法' },
  { seq: 79, no: 45, slug: 'jump-game-ii', title: '跳跃游戏 II', difficulty: 'medium', group: '贪心算法' },
  { seq: 80, no: 763, slug: 'partition-labels', title: '划分字母区间', difficulty: 'medium', group: '贪心算法' },
  { seq: 81, no: 70, slug: 'climbing-stairs', title: '爬楼梯', difficulty: 'easy', group: '动态规划' },
  { seq: 82, no: 118, slug: 'pascals-triangle', title: '杨辉三角', difficulty: 'easy', group: '动态规划' },
  { seq: 83, no: 198, slug: 'house-robber', title: '打家劫舍', difficulty: 'medium', group: '动态规划' },
  { seq: 84, no: 279, slug: 'perfect-squares', title: '完全平方数', difficulty: 'medium', group: '动态规划' },
  { seq: 85, no: 322, slug: 'coin-change', title: '零钱兑换', difficulty: 'medium', group: '动态规划' },
  { seq: 86, no: 139, slug: 'word-break', title: '单词拆分', difficulty: 'medium', group: '动态规划' },
  { seq: 87, no: 300, slug: 'longest-increasing-subsequence', title: '最长递增子序列', difficulty: 'medium', group: '动态规划' },
  { seq: 88, no: 152, slug: 'maximum-product-subarray', title: '乘积最大子数组', difficulty: 'medium', group: '动态规划' },
  { seq: 89, no: 416, slug: 'partition-equal-subset-sum', title: '分割等和子集', difficulty: 'medium', group: '动态规划' },
  { seq: 90, no: 32, slug: 'longest-valid-parentheses', title: '最长有效括号', difficulty: 'hard', group: '动态规划' },
  { seq: 91, no: 62, slug: 'unique-paths', title: '不同路径', difficulty: 'medium', group: '多维动态规划' },
  { seq: 92, no: 64, slug: 'minimum-path-sum', title: '最小路径和', difficulty: 'medium', group: '多维动态规划' },
  { seq: 93, no: 5, slug: 'longest-palindromic-substring', title: '最长回文子串', difficulty: 'medium', group: '多维动态规划' },
  { seq: 94, no: 1143, slug: 'longest-common-subsequence', title: '最长公共子序列', difficulty: 'medium', group: '多维动态规划' },
  { seq: 95, no: 72, slug: 'edit-distance', title: '编辑距离', difficulty: 'medium', group: '多维动态规划' },
  { seq: 96, no: 136, slug: 'single-number', title: '只出现一次的数字', difficulty: 'easy', group: '技巧' },
  { seq: 97, no: 169, slug: 'majority-element', title: '多数元素', difficulty: 'easy', group: '技巧' },
  { seq: 98, no: 75, slug: 'sort-colors', title: '颜色分类', difficulty: 'medium', group: '技巧' },
  { seq: 99, no: 31, slug: 'next-permutation', title: '下一个排列', difficulty: 'medium', group: '技巧' },
  { seq: 100, no: 287, slug: 'find-the-duplicate-number', title: '寻找重复数', difficulty: 'medium', group: '技巧' },
];

var ALGO_HOT100_GROUPS = ["哈希", "双指针", "滑动窗口", "子串", "普通数组", "矩阵", "链表", "二叉树", "图论", "回溯", "二分查找", "栈", "堆", "贪心算法", "动态规划", "多维动态规划", "技巧"];

function hot100Item(seq) {
  var n = Number(seq);
  for (var i = 0; i < ALGO_HOT100.length; i++) if (ALGO_HOT100[i].seq === n) return ALGO_HOT100[i];
  return null;
}

function hot100ByGroup() {
  return ALGO_HOT100_GROUPS.map(function (name) {
    return {
      name: name,
      items: ALGO_HOT100.filter(function (h) { return h.group === name; })
    };
  });
}

export {
  ALGO_HOT100, ALGO_HOT100_GROUPS, hot100Item, hot100ByGroup
};
