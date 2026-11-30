"""Built-in LeetCode-style problems.

Expected outputs are NOT typed by hand: each problem has a trusted reference
solution and a list of inputs, and the expected answers are computed from the
reference when the problem is seeded. The first three inputs are the visible
sample tests; the rest are hidden (edge cases + large inputs for speed).
"""

from __future__ import annotations

import random
from typing import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.models.coding import CodingProblem

VISIBLE_CASES = 3


def make_starter(fn: str, params: list[str], py_types: str = "", py_ret: str = "") -> dict:
    py_args = py_types or ", ".join(params)
    ret = f" -> {py_ret}" if py_ret else ""
    return {
        "python": (
            "from typing import List\n\n\nclass Solution:\n"
            f"    def {fn}(self, {py_args}){ret}:\n"
            "        # Write your solution here\n        pass\n"
        ),
        "javascript": (
            f"/**\n * @param {{...*}} {', '.join(params)}\n * @return {{*}}\n */\n"
            f"function {fn}({', '.join(params)}) {{\n  // Write your solution here\n}}\n"
        ),
    }


# ----------------------------- reference solutions ------------------------- #

def _two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i


def _valid_parentheses(s):
    pairs, stack = {")": "(", "]": "[", "}": "{"}, []
    for c in s:
        if c in "([{":
            stack.append(c)
        elif not stack or stack.pop() != pairs[c]:
            return False
    return not stack


def _max_subarray(nums):
    best = cur = nums[0]
    for n in nums[1:]:
        cur = max(n, cur + n)
        best = max(best, cur)
    return best


def _longest_unique(s):
    last, start, best = {}, 0, 0
    for i, c in enumerate(s):
        if c in last and last[c] >= start:
            start = last[c] + 1
        last[c] = i
        best = max(best, i - start + 1)
    return best


def _merge_intervals(intervals):
    out = []
    for a, b in sorted(intervals):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def _product_except_self(nums):
    n, res = len(nums), [1] * len(nums)
    left = 1
    for i in range(n):
        res[i] = left
        left *= nums[i]
    right = 1
    for i in range(n - 1, -1, -1):
        res[i] *= right
        right *= nums[i]
    return res


def _coin_change(coins, amount):
    inf = amount + 1
    dp = [0] + [inf] * amount
    for a in range(1, amount + 1):
        for c in coins:
            if c <= a and dp[a - c] + 1 < dp[a]:
                dp[a] = dp[a - c] + 1
    return dp[amount] if dp[amount] != inf else -1


def _trap(height):
    l, r, lm, rm, total = 0, len(height) - 1, 0, 0, 0
    while l < r:
        if height[l] < height[r]:
            lm = max(lm, height[l]); total += lm - height[l]; l += 1
        else:
            rm = max(rm, height[r]); total += rm - height[r]; r -= 1
    return total


def _median(nums1, nums2):
    m = sorted(nums1 + nums2)
    n = len(m)
    return float(m[n // 2]) if n % 2 else (m[n // 2 - 1] + m[n // 2]) / 2


# ------------------------------- test inputs ------------------------------- #

_rng = random.Random(2026)


def _big_two_sum():
    nums = list(range(1, 20001))
    _rng.shuffle(nums)
    return [nums, nums[100] + nums[19000]]


def _big_ints(n, lo=-10000, hi=10000):
    return [_rng.randint(lo, hi) for _ in range(n)]


def _big_intervals(n):
    out = []
    for _ in range(n):
        a = _rng.randint(0, 100000)
        out.append([a, a + _rng.randint(0, 50)])
    _rng.shuffle(out)
    return out


def _big_heights(n):
    return [_rng.randint(0, 10000) for _ in range(n)]


def _big_str(n):
    return "".join(_rng.choice("abcdefghijklmnopqrstuvwxyz") for _ in range(n))


def _sorted_ints(n):
    return sorted(_rng.randint(-10**6, 10**6) for _ in range(n))


PROBLEMS: list[dict] = [
    {
        "slug": "two-sum", "title": "Two Sum", "difficulty": "Easy",
        "tags": ["Array", "Hash Table"], "fn": "twoSum", "params": ["nums", "target"],
        "py_types": "nums: List[int], target: int", "py_ret": "List[int]",
        "compare": "unordered", "ref": _two_sum,
        "description": (
            "Given an array of integers `nums` and an integer `target`, return the indices of the "
            "two numbers that add up to `target`.\n\n"
            "Each input has **exactly one solution**, and you may not use the same element twice. "
            "You can return the answer in any order."
        ),
        "examples": [
            {"input": "nums = [2,7,11,15], target = 9", "output": "[0,1]", "explanation": "nums[0] + nums[1] == 9."},
            {"input": "nums = [3,2,4], target = 6", "output": "[1,2]", "explanation": ""},
        ],
        "constraints": ["2 <= nums.length <= 20000", "-10^9 <= nums[i] <= 10^9", "Exactly one valid answer exists."],
        "inputs": [[[2, 7, 11, 15], 9], [[3, 2, 4], 6], [[3, 3], 6], [[-1, -2, -3, -4, -5], -8],
                   [[0, 4, 3, 0], 0], [[1, 5, 9, 14, 20], 34], _big_two_sum()],
    },
    {
        "slug": "valid-parentheses", "title": "Valid Parentheses", "difficulty": "Easy",
        "tags": ["String", "Stack"], "fn": "isValid", "params": ["s"],
        "py_types": "s: str", "py_ret": "bool", "compare": "exact", "ref": _valid_parentheses,
        "description": (
            "Given a string `s` containing only the characters `'('`, `')'`, `'{'`, `'}'`, `'['` and `']'`, "
            "determine whether it is valid.\n\nA string is valid when open brackets are closed by the "
            "same type of bracket, in the correct order."
        ),
        "examples": [
            {"input": 's = "()[]{}"', "output": "true", "explanation": ""},
            {"input": 's = "(]"', "output": "false", "explanation": ""},
        ],
        "constraints": ["1 <= s.length <= 100000", "s consists only of ()[]{} characters."],
        "inputs": [["()[]{}"], ["(]"], ["([)]"], ["{[]}"], ["("], ["]"], ["(((((())))))"],
                   ["()" * 50000], ["(" * 50000 + ")" * 49999]],
    },
    {
        "slug": "maximum-subarray", "title": "Maximum Subarray", "difficulty": "Medium",
        "tags": ["Array", "Dynamic Programming"], "fn": "maxSubArray", "params": ["nums"],
        "py_types": "nums: List[int]", "py_ret": "int", "compare": "exact", "ref": _max_subarray,
        "description": "Given an integer array `nums`, find the contiguous subarray (at least one element) with the **largest sum** and return that sum.",
        "examples": [
            {"input": "nums = [-2,1,-3,4,-1,2,1,-5,4]", "output": "6", "explanation": "[4,-1,2,1] has the largest sum 6."},
            {"input": "nums = [5,4,-1,7,8]", "output": "23", "explanation": ""},
        ],
        "constraints": ["1 <= nums.length <= 100000", "-10^4 <= nums[i] <= 10^4", "Aim for O(n)."],
        "inputs": [[[-2, 1, -3, 4, -1, 2, 1, -5, 4]], [[1]], [[5, 4, -1, 7, 8]], [[-5]], [[-3, -2, -1]],
                   [[0, 0, 0]], [_big_ints(100000)], [[-1] * 100000]],
    },
    {
        "slug": "longest-substring-without-repeating-characters",
        "title": "Longest Substring Without Repeating Characters", "difficulty": "Medium",
        "tags": ["String", "Sliding Window", "Hash Table"], "fn": "lengthOfLongestSubstring", "params": ["s"],
        "py_types": "s: str", "py_ret": "int", "compare": "exact", "ref": _longest_unique,
        "description": "Given a string `s`, find the length of the **longest substring** that contains no repeating characters.",
        "examples": [
            {"input": 's = "abcabcbb"', "output": "3", "explanation": 'The answer is "abc".'},
            {"input": 's = "bbbbb"', "output": "1", "explanation": ""},
        ],
        "constraints": ["0 <= s.length <= 50000", "s consists of English letters, digits, symbols and spaces."],
        "inputs": [["abcabcbb"], ["bbbbb"], ["pwwkew"], [""], [" "], ["abba"], ["dvdf"],
                   [_big_str(50000)], ["ab" * 25000]],
    },
    {
        "slug": "merge-intervals", "title": "Merge Intervals", "difficulty": "Medium",
        "tags": ["Array", "Sorting"], "fn": "merge", "params": ["intervals"],
        "py_types": "intervals: List[List[int]]", "py_ret": "List[List[int]]",
        "compare": "exact", "ref": _merge_intervals,
        "description": (
            "Given an array of `intervals` where `intervals[i] = [start, end]`, merge all overlapping "
            "intervals and return the non-overlapping intervals **sorted by start**."
        ),
        "examples": [
            {"input": "intervals = [[1,3],[2,6],[8,10],[15,18]]", "output": "[[1,6],[8,10],[15,18]]", "explanation": "[1,3] and [2,6] overlap, so they become [1,6]."},
            {"input": "intervals = [[1,4],[4,5]]", "output": "[[1,5]]", "explanation": "Touching intervals count as overlapping."},
        ],
        "constraints": ["1 <= intervals.length <= 20000", "0 <= start <= end <= 10^5"],
        "inputs": [[[[1, 3], [2, 6], [8, 10], [15, 18]]], [[[1, 4], [4, 5]]], [[[1, 4], [0, 4]]],
                   [[[1, 4], [2, 3]]], [[[5, 5]]], [[[1, 2], [3, 4], [5, 6]]], [_big_intervals(20000)]],
    },
    {
        "slug": "product-of-array-except-self", "title": "Product of Array Except Self",
        "difficulty": "Medium", "tags": ["Array", "Prefix Sum"], "fn": "productExceptSelf", "params": ["nums"],
        "py_types": "nums: List[int]", "py_ret": "List[int]", "compare": "exact", "ref": _product_except_self,
        "description": (
            "Given an integer array `nums`, return an array `answer` where `answer[i]` is the product of all "
            "elements of `nums` **except** `nums[i]`.\n\nSolve it in O(n) time **without using division**."
        ),
        "examples": [
            {"input": "nums = [1,2,3,4]", "output": "[24,12,8,6]", "explanation": ""},
            {"input": "nums = [-1,1,0,-3,3]", "output": "[0,0,9,0,0]", "explanation": ""},
        ],
        "constraints": ["2 <= nums.length <= 20000", "-30 <= nums[i] <= 30"],
        "inputs": [[[1, 2, 3, 4]], [[-1, 1, 0, -3, 3]], [[2, 3]], [[0, 0]], [[1, 1, 1, 1]], [[5, -2, 0, 4]],
                   [[1, -1] * 5000], [_big_ints(20000, -1, 1)]],
    },
    {
        "slug": "coin-change", "title": "Coin Change", "difficulty": "Medium",
        "tags": ["Dynamic Programming", "Array"], "fn": "coinChange", "params": ["coins", "amount"],
        "py_types": "coins: List[int], amount: int", "py_ret": "int", "compare": "exact", "ref": _coin_change,
        "description": (
            "You are given an integer array `coins` (different denominations) and an integer `amount`.\n\n"
            "Return the **fewest number of coins** needed to make up `amount`, or `-1` if it is impossible. "
            "You have an infinite supply of each coin."
        ),
        "examples": [
            {"input": "coins = [1,2,5], amount = 11", "output": "3", "explanation": "11 = 5 + 5 + 1."},
            {"input": "coins = [2], amount = 3", "output": "-1", "explanation": ""},
        ],
        "constraints": ["1 <= coins.length <= 12", "1 <= coins[i] <= 10^4", "0 <= amount <= 10^4"],
        "inputs": [[[1, 2, 5], 11], [[2], 3], [[1], 0], [[186, 419, 83, 408], 6249], [[1, 3, 4], 6],
                   [[2, 5, 10, 1], 27], [[7, 13, 29], 9999], [[3, 7, 405, 436], 8839]],
    },
    {
        "slug": "trapping-rain-water", "title": "Trapping Rain Water", "difficulty": "Hard",
        "tags": ["Array", "Two Pointers", "Stack"], "fn": "trap", "params": ["height"],
        "py_types": "height: List[int]", "py_ret": "int", "compare": "exact", "ref": _trap,
        "description": (
            "Given `n` non-negative integers representing an elevation map where each bar has width 1, "
            "compute how much water it can trap after raining."
        ),
        "examples": [
            {"input": "height = [0,1,0,2,1,0,1,3,2,1,2,1]", "output": "6", "explanation": "6 units of water are trapped."},
            {"input": "height = [4,2,0,3,2,5]", "output": "9", "explanation": ""},
        ],
        "constraints": ["1 <= height.length <= 20000", "0 <= height[i] <= 10^5", "Aim for O(n) time."],
        "inputs": [[[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], [[4, 2, 0, 3, 2, 5]], [[3, 0, 3]], [[1]], [[0, 0, 0]],
                   [[5, 4, 3, 2, 1]], [[1, 2, 3, 4, 5]], [_big_heights(20000)]],
    },
    {
        "slug": "median-of-two-sorted-arrays", "title": "Median of Two Sorted Arrays", "difficulty": "Hard",
        "tags": ["Array", "Binary Search", "Divide and Conquer"], "fn": "findMedianSortedArrays",
        "params": ["nums1", "nums2"], "py_types": "nums1: List[int], nums2: List[int]", "py_ret": "float",
        "compare": "float", "ref": _median,
        "description": (
            "Given two sorted arrays `nums1` and `nums2`, return the **median** of the two sorted arrays.\n\n"
            "The overall run time should be O(log(m+n)) — a merge-and-sort solution works but is slower."
        ),
        "examples": [
            {"input": "nums1 = [1,3], nums2 = [2]", "output": "2.0", "explanation": "Merged array is [1,2,3]; the median is 2."},
            {"input": "nums1 = [1,2], nums2 = [3,4]", "output": "2.5", "explanation": "Merged array is [1,2,3,4]; (2+3)/2 = 2.5."},
        ],
        "constraints": ["0 <= m, n <= 100000", "1 <= m + n", "-10^6 <= nums[i] <= 10^6"],
        "inputs": [[[1, 3], [2]], [[1, 2], [3, 4]], [[], [1]], [[0, 0], [0, 0]], [[2], []], [[1, 3, 5, 7], [2]],
                   [_sorted_ints(100000), _sorted_ints(100000)]],
    },
]


def build_test_cases(ref: Callable, inputs: list[list]) -> list[dict]:
    import copy
    cases = []
    for i, args in enumerate(inputs):
        expected = ref(*copy.deepcopy(args))
        cases.append({"input": args, "expected": expected, "hidden": i >= VISIBLE_CASES})
    return cases


def seed_problem_bank(db: Session) -> int:
    """Insert any built-in problem that is not in the database yet."""
    have = set(db.scalars(select(CodingProblem.slug)))
    added = 0
    for p in PROBLEMS:
        if p["slug"] in have:
            continue
        db.add(CodingProblem(
            slug=p["slug"], title=p["title"], difficulty=p["difficulty"], tags=p["tags"],
            description=p["description"], examples=p["examples"], constraints=p["constraints"],
            function_name=p["fn"], starter_code=make_starter(p["fn"], p["params"], p["py_types"], p["py_ret"]),
            test_cases=build_test_cases(p["ref"], p["inputs"]), compare=p["compare"], source="builtin",
        ))
        added += 1
    if added:
        db.commit()
    return added
