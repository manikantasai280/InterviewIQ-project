"""Runs candidate code against test cases, LeetCode style.

How it works
------------
Every test case runs in its OWN short-lived subprocess:

* the case's arguments go in through stdin as JSON (the expected answer never
  leaves this process, so submitted code can never read it),
* the harness calls ``Solution.<fn>(*args)`` (or a plain ``<fn>(*args)``),
* the result comes back as JSON on a marker line, and the comparison happens
  here in the parent process.

A hard wall-clock timeout per case produces "Time Limit Exceeded", and on
Linux/macOS the child also gets CPU-time / memory / file-size limits.

IMPORTANT: this is process-level isolation, not a security boundary against a
determined attacker (code can still touch the network or the disk as the same
OS user). For a public deployment run the backend inside a locked-down
container (no network, read-only filesystem), or swap ``run_cases`` for a call
to a hosted judge such as Judge0 or Piston.
"""

from __future__ import annotations

import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from backend.app.core.config import settings

MAX_CODE_CHARS = 50_000
MAX_CAPTURE_BYTES = 256 * 1024  # how much of a child's stdout we ever read
MAX_SHOWN_CHARS = 2_000  # how much output/stdout is shown back to the user

_slots = threading.BoundedSemaphore(max(1, settings.code_max_parallel_runs))

# --------------------------------------------------------------------------- #
# Harnesses (run inside the child process)
# --------------------------------------------------------------------------- #

PY_HARNESS = r'''
import sys, json, time, io, traceback
_raw = sys.stdin.read()
_p = json.loads(_raw)
_marker, _code, _fn, _args = _p["marker"], _p["code"], _p["fn"], _p["args"]
_real = sys.stdout
_buf = io.StringIO()
_out = {}
del _raw, _p
try:
    sys.stdout = _buf
    _ns = {"__name__": "solution"}
    exec(compile(_code, "solution.py", "exec"), _ns)
    if "Solution" in _ns and hasattr(_ns["Solution"], _fn):
        _f = getattr(_ns["Solution"](), _fn)
    elif callable(_ns.get(_fn)):
        _f = _ns[_fn]
    else:
        raise NameError("Define `class Solution` with a method `%s`." % _fn)
    _t = time.perf_counter()
    _res = _f(*_args)
    _ms = (time.perf_counter() - _t) * 1000
    json.dumps(_res)
    _out = {"ok": True, "result": _res, "ms": _ms}
except SyntaxError as e:
    _out = {"ok": False, "kind": "compile", "error": "SyntaxError: %s (line %s)" % (e.msg, e.lineno)}
except BaseException as e:
    tb = traceback.format_exc().splitlines()
    tb = [l for l in tb if "harness" not in l and "<string>" not in l]
    _out = {"ok": False, "kind": "runtime", "error": "\n".join(tb[-6:])}
finally:
    sys.stdout = _real
_out["stdout"] = _buf.getvalue()[:__CAP__]
_real.write("\n" + _marker + json.dumps(_out) + "\n")
_real.flush()
'''.replace("__CAP__", str(MAX_SHOWN_CHARS))

JS_HARNESS = r'''
const fs = require("fs");
const vm = require("vm");
const p = JSON.parse(fs.readFileSync(0, "utf8"));
const logs = [];
const fmt = (a) => (typeof a === "string" ? a : JSON.stringify(a));
const sandbox = { console: { log: (...a) => logs.push(a.map(fmt).join(" ")) } };
sandbox.console.error = sandbox.console.warn = sandbox.console.info = sandbox.console.log;
vm.createContext(sandbox);
let out;
try {
  const getter = "\n;(typeof " + p.fn + " === 'function') ? " + p.fn +
    " : (typeof Solution === 'function' ? (function(){ const s = new Solution(); return s." + p.fn + ".bind(s); })() : undefined);";
  const f = vm.runInContext(p.code + getter, sandbox, { filename: "solution.js", timeout: 4000 });
  if (typeof f !== "function") throw new Error("Define a function named `" + p.fn + "`.");
  const t = process.hrtime.bigint();
  const res = f(...p.args);
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  out = { ok: true, result: res === undefined ? null : JSON.parse(JSON.stringify(res)), ms };
} catch (e) {
  const syntax = e instanceof SyntaxError || (e && e.name === "SyntaxError");
  out = { ok: false, kind: syntax ? "compile" : "runtime", error: String((e && e.stack) || e).split("\n").slice(0, 5).join("\n") };
}
out.stdout = logs.join("\n").slice(0, __CAP__);
process.stdout.write("\n" + p.marker + JSON.stringify(out) + "\n");
'''.replace("__CAP__", str(MAX_SHOWN_CHARS))

LANGUAGES = {
    "python": {"label": "Python 3", "monaco": "python", "ext": "py"},
    "javascript": {"label": "JavaScript (Node)", "monaco": "javascript", "ext": "js"},
}


def _python_cmd() -> list[str]:
    return [sys.executable, "-I", "-"]


def _node_cmd() -> list[str] | None:
    node = shutil.which("node")
    return [node, "--max-old-space-size=256", "-"] if node else None


def available_languages() -> list[dict]:
    langs = [{"id": "python", **LANGUAGES["python"]}]
    if _node_cmd():
        langs.append({"id": "javascript", **LANGUAGES["javascript"]})
    return langs


# --------------------------------------------------------------------------- #
# Running one case
# --------------------------------------------------------------------------- #

def _limits_preexec():  # pragma: no cover - runs in the child, POSIX only
    import resource

    cpu = int(settings.code_run_time_limit_seconds) + 2
    resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_CAPTURE_BYTES * 4,) * 2)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def _run_one(language: str, code: str, fn: str, args: list, timeout: float) -> dict:
    marker = "@@IQ" + secrets.token_hex(12) + "@@"
    if language == "python":
        cmd, harness = _python_cmd(), PY_HARNESS
    else:
        cmd, harness = _node_cmd(), JS_HARNESS
        if cmd is None:
            return {"ok": False, "kind": "internal", "error": "Node.js is not installed on the server."}
    # python reads the harness from "-" (stdin), so pass it + payload differently:
    payload = json.dumps({"marker": marker, "code": code, "fn": fn, "args": args})

    with tempfile.TemporaryDirectory(prefix="iq_run_") as tmp:
        script = Path(tmp) / ("harness.py" if language == "python" else "harness.js")
        script.write_text(harness, encoding="utf-8")
        cmd = cmd[:-1] + [str(script)]  # replace the trailing "-" with the script path
        out_path = Path(tmp) / "stdout.bin"
        env = {"PATH": os.environ.get("PATH", ""), "PYTHONIOENCODING": "utf-8", "HOME": tmp}
        if os.name == "nt":  # Windows needs these to start a process at all
            env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
        kwargs = {"preexec_fn": _limits_preexec} if os.name == "posix" else {}
        try:
            with open(out_path, "wb") as out_file:
                proc = subprocess.Popen(
                    cmd, stdin=subprocess.PIPE, stdout=out_file, stderr=subprocess.DEVNULL,
                    cwd=tmp, env=env, **kwargs,
                )
                try:
                    proc.communicate(payload.encode("utf-8"), timeout=timeout)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
                    return {"ok": False, "kind": "timeout", "error": "Time Limit Exceeded"}
            raw = out_path.read_bytes()[:MAX_CAPTURE_BYTES].decode("utf-8", "replace")
        except OSError as e:
            return {"ok": False, "kind": "internal", "error": f"Could not start the runner: {e}"}

    for line in reversed(raw.splitlines()):
        if line.startswith(marker):
            try:
                return json.loads(line[len(marker):])
            except ValueError:
                break
    kind = "runtime" if proc.returncode else "internal"
    return {"ok": False, "kind": kind,
            "error": "The program crashed or ran out of resources (memory/CPU)."}


# --------------------------------------------------------------------------- #
# Comparing answers
# --------------------------------------------------------------------------- #

def _canon(x, deep: bool):
    if isinstance(x, list):
        items = [_canon(i, deep) for i in x]
        if deep:
            items.sort(key=lambda i: json.dumps(i, sort_keys=True))
        return items
    if isinstance(x, dict):
        return {k: _canon(v, deep) for k, v in x.items()}
    return x


def answers_match(actual, expected, mode: str = "exact") -> bool:
    if mode == "float":
        try:
            return abs(float(actual) - float(expected)) <= 1e-5
        except (TypeError, ValueError):
            return False
    if mode == "unordered" and isinstance(actual, list) and isinstance(expected, list):
        key = lambda i: json.dumps(i, sort_keys=True)  # noqa: E731
        return sorted(actual, key=key) == sorted(expected, key=key)
    if mode == "unordered_deep":
        return _canon(actual, True) == _canon(expected, True)
    return actual == expected


def _clip(s: str | None, n: int = MAX_SHOWN_CHARS) -> str:
    s = s or ""
    return s if len(s) <= n else s[:n] + "… (truncated)"


# --------------------------------------------------------------------------- #
# Public API
# --------------------------------------------------------------------------- #

def validate_request(language: str, code: str) -> str | None:
    if language not in {l["id"] for l in available_languages()}:
        return f"Language '{language}' is not available on this server."
    if not code.strip():
        return "Write some code first."
    if len(code) > MAX_CODE_CHARS:
        return "Code is too long."
    return None


def run_cases(
    language: str,
    code: str,
    fn: str,
    cases: list[dict],
    compare: str = "exact",
    reveal_hidden: bool = False,
    stop_on_compile_error: bool = True,
) -> dict:
    """Run every case. Hidden cases never reveal their input/expected/actual."""
    timeout = float(settings.code_run_time_limit_seconds) + 1.0

    def work(case):
        with _slots:
            return _run_one(language, code, fn, case["input"], timeout)

    # a syntax error would fail every case identically, so check with the first one
    first = work(cases[0]) if (stop_on_compile_error and cases) else None
    if first is not None and not first["ok"] and first.get("kind") == "compile":
        return {
            "verdict": "Compile Error", "passed": 0, "total": len(cases),
            "runtime_ms": None, "error": _clip(first["error"]), "results": [],
        }

    with ThreadPoolExecutor(max_workers=max(1, settings.code_max_parallel_runs)) as pool:
        rest = list(pool.map(work, cases[1:])) if first is not None else list(pool.map(work, cases))
    raw = ([first] if first is not None else []) + rest

    results, passed, slowest = [], 0, 0.0
    verdict = "Accepted"
    for i, (case, r) in enumerate(zip(cases, raw), start=1):
        hidden = bool(case.get("hidden")) and not reveal_hidden
        item = {"case": i, "hidden": hidden}
        if r.get("ok"):
            good = answers_match(r["result"], case["expected"], compare)
            slowest = max(slowest, float(r.get("ms") or 0))
            item.update(passed=good, runtime_ms=round(float(r.get("ms") or 0), 2))
            if not hidden:
                item.update(input=case["input"], expected=case["expected"],
                            actual=r["result"], stdout=_clip(r.get("stdout")))
            if good:
                passed += 1
            elif verdict == "Accepted":
                verdict = "Wrong Answer"
        else:
            kind = r.get("kind")
            item.update(passed=False, error=_clip(r.get("error")))
            if not hidden:
                item.update(input=case["input"], expected=case["expected"])
            if kind == "timeout":
                item["status"] = "Time Limit Exceeded"
                if verdict in ("Accepted", "Wrong Answer"):
                    verdict = "Time Limit Exceeded"
            else:
                item["status"] = "Runtime Error"
                if verdict in ("Accepted", "Wrong Answer"):
                    verdict = "Runtime Error"
            if kind == "compile":
                verdict = "Compile Error"
        results.append(item)

    return {
        "verdict": verdict, "passed": passed, "total": len(cases),
        "runtime_ms": round(slowest) if passed else None, "results": results,
    }


def run_custom(language: str, code: str, fn: str, args: list) -> dict:
    """Run once on user-provided input (no expected answer)."""
    with _slots:
        r = _run_one(language, code, fn, args, float(settings.code_run_time_limit_seconds) + 1.0)
    if r.get("ok"):
        return {"ok": True, "output": r["result"], "stdout": _clip(r.get("stdout")),
                "runtime_ms": round(float(r.get("ms") or 0), 2)}
    return {"ok": False, "status": {"timeout": "Time Limit Exceeded", "compile": "Compile Error"}.get(
        r.get("kind"), "Runtime Error"), "error": _clip(r.get("error"))}


def compute_expected(reference_code: str, fn: str, inputs: list[list]) -> list:
    """Run a trusted/validated Python reference solution to get expected outputs.

    Raises ValueError with a readable message if the reference fails on any input.
    """
    expected = []
    for i, args in enumerate(inputs, start=1):
        with _slots:
            r = _run_one("python", reference_code, fn, args, float(settings.code_run_time_limit_seconds) + 4.0)
        if not r.get("ok"):
            raise ValueError(f"Reference solution failed on test {i}: {r.get('error')}")
        expected.append(r["result"])
    return expected
