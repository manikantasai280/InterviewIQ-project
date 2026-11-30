"""Checks the judge itself: correct code passes, wrong/slow/broken code fails properly."""
import copy
import os
import shutil
import time

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("SECRET_KEY", "test")
os.environ.setdefault("GEMINI_API_KEY", "test")

import pytest

from backend.app.services.code_runner import available_languages, run_cases, run_custom
from backend.app.services.problem_bank import PROBLEMS, build_test_cases, make_starter


def _py_solution(p):
    import inspect, textwrap
    return "from typing import List\n" + textwrap.dedent(inspect.getsource(p["ref"]))


@pytest.mark.parametrize("p", PROBLEMS, ids=lambda p: p["slug"])
def test_reference_passes_all_cases_python(p):
    cases = build_test_cases(p["ref"], p["inputs"])
    code = _py_solution(p).replace(p["ref"].__name__, p["fn"])
    out = run_cases("python", code, p["fn"], cases, p["compare"])
    assert out["verdict"] == "Accepted", out
    assert out["passed"] == out["total"] == len(cases)


def test_starter_code_runs_and_fails_cleanly():
    p = PROBLEMS[0]
    cases = build_test_cases(p["ref"], p["inputs"])
    out = run_cases("python", make_starter(p["fn"], p["params"])["python"], p["fn"], cases, p["compare"])
    assert out["verdict"] == "Wrong Answer" and out["passed"] == 0


def test_hidden_cases_do_not_leak():
    p = PROBLEMS[0]
    cases = build_test_cases(p["ref"], p["inputs"])
    out = run_cases("python", "class Solution:\n def twoSum(self,n,t): return [0,0]", p["fn"], cases, "exact")
    hidden = [r for r in out["results"] if r["hidden"]]
    assert hidden and all("input" not in r and "expected" not in r and "actual" not in r for r in hidden)


def test_timeout_is_reported():
    p = PROBLEMS[0]
    cases = build_test_cases(p["ref"], p["inputs"])[:2]
    t = time.time()
    out = run_cases("python", "class Solution:\n def twoSum(self,n,t):\n  while True: pass", p["fn"], cases)
    assert out["verdict"] == "Time Limit Exceeded"
    assert time.time() - t < 15


def test_slow_quadratic_solution_gets_tle_on_big_input():
    p = next(x for x in PROBLEMS if x["slug"] == "maximum-subarray")
    cases = build_test_cases(p["ref"], p["inputs"])
    slow = ("class Solution:\n def maxSubArray(self, nums):\n  best = nums[0]\n"
            "  for i in range(len(nums)):\n   s = 0\n   for j in range(i, len(nums)):\n    s += nums[j]\n    best = max(best, s)\n  return best\n")
    out = run_cases("python", slow, p["fn"], cases)
    assert out["verdict"] == "Time Limit Exceeded"
    assert out["passed"] >= 3  # small cases still pass


def test_runtime_and_compile_errors():
    cases = [{"input": [1], "expected": 1, "hidden": False}]
    assert run_cases("python", "def f(x): return 1/0", "f", cases)["verdict"] == "Runtime Error"
    assert run_cases("python", "def f(x) return x", "f", cases)["verdict"] == "Compile Error"
    out = run_cases("python", "def other(x): return x", "f", cases)
    assert out["verdict"] == "Runtime Error" and "Solution" in out["results"][0]["error"]


def test_stdout_is_captured_not_confused_with_result():
    cases = [{"input": [2], "expected": 4, "hidden": False}]
    out = run_cases("python", "def f(x):\n print('debug', x)\n return x*2", "f", cases)
    assert out["verdict"] == "Accepted" and out["results"][0]["stdout"].strip() == "debug 2"


def test_custom_input():
    out = run_custom("python", "def f(a, b): return a + b", "f", [2, 3])
    assert out["ok"] and out["output"] == 5


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_javascript_runs():
    assert {l["id"] for l in available_languages()} == {"python", "javascript"}
    p = PROBLEMS[0]
    cases = build_test_cases(p["ref"], p["inputs"])
    js = ("function twoSum(nums, target){ const m=new Map(); for(let i=0;i<nums.length;i++){"
          "const need=target-nums[i]; if(m.has(need)) return [m.get(need), i]; m.set(nums[i], i);} }")
    out = run_cases("javascript", js, p["fn"], cases, p["compare"])
    assert out["verdict"] == "Accepted", out
    cls = "class Solution { twoSum(n,t){ return [0,0]; } }"
    assert run_cases("javascript", cls, p["fn"], cases, "exact")["verdict"] == "Wrong Answer"
    assert run_cases("javascript", "function twoSum( {", p["fn"], cases)["verdict"] == "Compile Error"
    assert run_cases("javascript", "function twoSum(){ while(true){} }", p["fn"], cases[:1])["verdict"] in (
        "Time Limit Exceeded", "Runtime Error")
