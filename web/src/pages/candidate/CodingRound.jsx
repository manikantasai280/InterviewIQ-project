import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import { Check, CheckCircle2, ChevronDown, Clock3, Flag, History, Loader2, Play, RotateCcw, Send, Terminal, XCircle } from "lucide-react";
import Logo from "../../components/Logo";
import ProtectedTextarea from "../../components/ProtectedTextarea";
import { Inline, Rich } from "../../components/Rich";
import { useToast } from "../../components/Toast";
import { candidate as capi } from "../../lib/api";
import { countWords, MAX_CHARS_AT_ONCE, MAX_WORDS_AT_ONCE } from "../../lib/anticheat";
import { fmtClock, useCountdown } from "../../lib/hooks";
import { useProctor } from "../../lib/proctor";
import { Strikes } from "./InterviewRound";

const show = (v) => (typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v));
const paramNames = (starter) => {
  const m = /def\s+\w+\(\s*self\s*,?\s*([^)]*)\)/.exec(starter?.python || "");
  return m ? m[1].split(",").map((s) => s.split(":")[0].trim()).filter(Boolean) : [];
};
const ago = (iso) => { const s = Math.max(0, (Date.now() - new Date(iso)) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
const VERDICT_CLASS = (v) => (v === "Accepted" ? "ok" : "bad");

function Verdict({ res }) {
  if (!res) return <p className="muted pad">Run your code to see results here.</p>;
  if (res.mode === "custom") {
    return res.ok ? (
      <div className="pad">
        <div className="out-label">Output</div><pre className="out">{show(res.output)}</pre>
        {res.stdout && <><div className="out-label">Stdout</div><pre className="out">{res.stdout}</pre></>}
        <span className="muted small">{res.runtime_ms} ms</span>
      </div>
    ) : (
      <div className="pad"><div className="verdict bad">{res.status}</div><pre className="out err">{res.error}</pre></div>
    );
  }
  const failed = res.results.find((r) => !r.passed && !r.hidden) || null;
  const hiddenFail = res.results.find((r) => !r.passed && r.hidden);
  const first = failed || hiddenFail;
  return (
    <div className="pad">
      <motion.div className={`verdict ${VERDICT_CLASS(res.verdict)}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <b>{res.verdict}</b>
        <span>{res.passed}/{res.total} tests passed{res.runtime_ms != null ? ` · ${res.runtime_ms} ms` : ""}</span>
      </motion.div>
      {res.error && <pre className="out err">{res.error}</pre>}
      <div className="case-dots">
        {res.results.map((r) => <motion.span key={r.case} className={r.passed ? "p" : "f"} title={`Test ${r.case}${r.hidden ? " (hidden)" : ""}: ${r.passed ? "passed" : r.status || "failed"}`} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: r.case * 0.04 }}>{r.passed ? <Check size={12} /> : <XCircle size={12} />}</motion.span>)}
      </div>
      {first && (
        <div className="fail">
          <div className="out-label">{first.hidden ? `Failed on hidden test ${first.case}` : `Failed on test ${first.case}`}{first.status ? ` — ${first.status}` : ""}</div>
          {first.hidden ? <p className="muted small">Hidden test details are not shown. Think about edge cases and large inputs.</p> : (
            <>
              <div className="kv"><span>Input</span><code>{first.input.map(show).join("   ")}</code></div>
              <div className="kv"><span>Expected</span><code>{show(first.expected)}</code></div>
              {"actual" in first && <div className="kv"><span>Yours</span><code className="bad">{show(first.actual)}</code></div>}
              {first.error && <pre className="out err">{first.error}</pre>}
              {first.stdout && <><div className="out-label">Stdout</div><pre className="out">{first.stdout}</pre></>}
            </>
          )}
        </div>
      )}
      {res.verdict === "Accepted" && <p className="ok-note"><CheckCircle2 size={16} /> All tests passed. You can still improve and resubmit; the best result counts.</p>}
    </div>
  );
}

export default function CodingRound({ access, data, onFinished }) {
  const toast = useToast();
  const proctor = useProctor();
  const proctorRef = useRef(proctor); proctorRef.current = proctor;

  const { problems, languages } = data;
  const draftKey = `iq_draft_${access.interview_id}_${access.access_code}`;
  const [idx, setIdx] = useState(0);
  const [lang, setLang] = useState(languages[0]?.id || "python");
  const [drafts, setDrafts] = useState(() => {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(draftKey) || "{}"); } catch { /* ignore */ }
    const d = {};
    for (const p of problems) d[p.id] = { ...(data.last_code?.[p.id] || {}), ...(local[p.id] || {}) };
    return d;
  });
  const [subs, setSubs] = useState(data.submissions);
  const [leftTab, setLeftTab] = useState("desc");
  const [conTab, setConTab] = useState("cases");
  const [conOpen, setConOpen] = useState(true);
  const [caseIdx, setCaseIdx] = useState(0);
  const [custom, setCustom] = useState({ on: false, text: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [split, setSplit] = useState(44);
  const [editorFailed, setEditorFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const editorRef = useRef(null);
  const left = useCountdown(data.seconds_left);
  const finishedRef = useRef(false);

  const problem = problems[idx];
  const starter = problem.starter_code[lang] || "";
  const code = drafts[problem.id]?.[lang] ?? starter;
  const names = useMemo(() => paramNames(problem.starter_code), [problem.id]);
  const solved = useMemo(() => new Set(subs.filter((s) => s.verdict === "Accepted").map((s) => s.problem_id)), [subs]);
  const mySubs = subs.filter((s) => s.problem_id === problem.id);

  // keep latest values for editor shortcuts, which are registered once
  const latest = useRef({}); latest.current = { code, lang, problem, custom };

  useEffect(() => { try { localStorage.setItem(draftKey, JSON.stringify(drafts)); } catch { /* storage full */ } }, [drafts]);
  useEffect(() => { setResult(null); setCaseIdx(0); }, [problem.id, lang]);

  // Editor failed to load from the CDN? Fall back to a plain protected text area.
  useEffect(() => { const t = setTimeout(() => { if (!editorRef.current) setEditorFailed(true); }, 15000); return () => clearTimeout(t); }, []);

  const setCode = (v) => setDrafts((d) => ({ ...d, [problem.id]: { ...d[problem.id], [lang]: v ?? "" } }));

  const mount = (editor, monaco) => {
    editorRef.current = editor;
    // Guard: reject any single edit that inserts more than 10 words. Undo/redo/setValue are exempt.
    editor.onDidChangeModelContent((e) => {
      if (e.isFlush || e.isUndoing || e.isRedoing) return;
      for (const c of e.changes) {
        const words = countWords(c.text);
        if (words > MAX_WORDS_AT_ONCE || c.text.length > MAX_CHARS_AT_ONCE) {
          setTimeout(() => editor.trigger("anticheat", "undo", null), 0);
          proctorRef.current?.reportBulk(words || Math.ceil(c.text.length / 6), "code editor");
          return;
        }
      }
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Quote, () => run());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => submit());
  };

  const call = async (kind, extra = {}) => {
    const { code, lang, problem } = latest.current;
    return capi.post(`/coding/${kind}`, access, { problem_id: problem.id, language: lang, code, ...extra });
  };

  const run = async () => {
    const { custom } = latest.current;
    let custom_input;
    if (custom.on) {
      try { custom_input = JSON.parse(custom.text); if (!Array.isArray(custom_input)) throw 0; }
      catch { setConTab("cases"); return toast("Custom input must be a JSON array of arguments, like [[2,7],9].", "error"); }
    }
    setBusy("run"); setConOpen(true); setConTab("result");
    try { setResult(await call("run", custom_input ? { custom_input } : {})); }
    catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };

  const submit = async () => {
    setBusy("submit"); setConOpen(true); setConTab("result");
    try {
      const r = await call("submit");
      setResult(r);
      setSubs((s) => [r.submission, ...s]);
      if (r.verdict === "Accepted") confetti({ particleCount: 90, spread: 70, origin: { y: 0.75 }, colors: ["#3ee6a8", "#35d6f4", "#7b61ff"] });
    } catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };

  const finish = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    try { await capi.post("/coding/finish", access); } catch { /* the server also closes it at the deadline */ }
    try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
    onFinished();
  }, [access, onFinished]);

  useEffect(() => { if (left === 0) { toast("Time is up. Submitting your round.", "info"); const t = setTimeout(finish, 1200); return () => clearTimeout(t); } }, [left]);

  const reset = () => { editorRef.current ? editorRef.current.setValue(starter) : setCode(starter); setResult(null); };

  // drag the divider between the problem and the editor
  const drag = (e) => {
    e.preventDefault();
    const root = e.currentTarget.parentElement.getBoundingClientRect();
    const move = (ev) => setSplit(Math.min(70, Math.max(25, ((ev.clientX - root.left) / root.width) * 100)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const sample = problem.samples[caseIdx] || problem.samples[0];
  const langInfo = languages.find((l) => l.id === lang);

  return (
    <div className="secure code-page">
      <header className="topbar">
        <Logo to="#" />
        <div className="ptabs" role="tablist" aria-label="Problems">
          {problems.map((p, i) => (
            <button key={p.id} role="tab" aria-selected={i === idx} className={i === idx ? "on" : ""} onClick={() => setIdx(i)}>
              {i === idx && <motion.span layoutId="ptab" className="seg-pill" />}
              <span>{solved.has(p.id) ? <Check size={14} className="okc" /> : i + 1}</span><span className="pt-name">{p.title}</span>
            </button>
          ))}
        </div>
        <div className="topbar-right">
          <Strikes />
          <span className={`timer ${left < 300 ? "low" : ""}`}><Clock3 size={16} /> {fmtClock(left)}</span>
          <button className="btn ghost sm" onClick={() => setConfirm(true)}><Flag size={14} /> Finish</button>
        </div>
      </header>

      <div className="code-split">
        <section className="pane left" style={{ width: `${split}%` }}>
          <div className="pane-tabs">
            <button className={leftTab === "desc" ? "on" : ""} onClick={() => setLeftTab("desc")}>Description</button>
            <button className={leftTab === "subs" ? "on" : ""} onClick={() => setLeftTab("subs")}><History size={14} /> Submissions ({mySubs.length})</button>
          </div>
          <div className="pane-scroll">
            {leftTab === "desc" ? (
              <article className="problem">
                <h1>{idx + 1}. {problem.title}</h1>
                <div className="chips-inline"><span className={`diff ${problem.difficulty}`}>{problem.difficulty}</span>{problem.tags.map((t) => <span key={t} className="tag">{t}</span>)}{solved.has(problem.id) && <span className="tag ok"><Check size={12} /> Solved</span>}</div>
                <Rich text={problem.description} />
                {problem.examples.map((ex, i) => (
                  <div key={i} className="example-block"><b>Example {i + 1}</b>
                    <pre><code>{`Input:  ${ex.input}\nOutput: ${ex.output}${ex.explanation ? `\nWhy:    ${ex.explanation}` : ""}`}</code></pre></div>
                ))}
                <b>Constraints</b>
                <ul className="bullets">{problem.constraints.map((c) => <li key={c}><Inline text={c.replace(/(\d+\^\d+)/g, "`$1`")} /></li>)}</ul>
                <p className="muted small">{problem.total_tests} tests in total: {problem.samples.length} samples you can see, the rest are hidden.</p>
              </article>
            ) : (
              <div className="subs">
                {!mySubs.length ? <p className="muted pad">No submissions yet for this problem.</p> : (
                  <table className="table"><thead><tr><th>Result</th><th>Tests</th><th>Language</th><th>Runtime</th><th>When</th></tr></thead>
                    <tbody>{mySubs.map((s) => <tr key={s.id}><td><span className={`tag ${VERDICT_CLASS(s.verdict)}`}>{s.verdict}</span></td><td>{s.passed}/{s.total}</td><td>{s.language}</td><td>{s.runtime_ms != null ? `${s.runtime_ms} ms` : "—"}</td><td>{ago(s.at)}</td></tr>)}</tbody></table>
                )}
              </div>
            )}
          </div>
        </section>

        <div className="divider" onPointerDown={drag} role="separator" aria-orientation="vertical" aria-label="Resize panels" />

        <section className="pane right">
          <div className="editor-bar">
            <label className="select-wrap"><select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">{languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select><ChevronDown size={14} /></label>
            <button className="icon-btn" onClick={reset} title="Reset to starter code" aria-label="Reset code"><RotateCcw size={16} /></button>
            <span className="muted small hint-r">Pasting is blocked · autocomplete is off</span>
          </div>
          <div className="editor-wrap">
            {editorFailed ? (
              <ProtectedTextarea className="fallback-editor" value={code} onChange={setCode} spellCheck="false" aria-label="Code editor"
                onKeyDown={(e) => { if (e.key === "Tab") { e.preventDefault(); const t = e.target, s = t.selectionStart; setCode(code.slice(0, s) + "    " + code.slice(t.selectionEnd)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; }); } }} />
            ) : (
              <Editor height="100%" theme="vs-dark" path={`p${problem.id}.${lang}`} language={langInfo?.monaco || lang} defaultValue={code} onChange={setCode} onMount={mount}
                loading={<div className="editor-loading"><Loader2 className="spin" size={22} /> Loading editor</div>}
                options={{ fontSize: 14, fontFamily: "JetBrains Mono, Consolas, monospace", fontLigatures: false, minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true, tabSize: 4, contextmenu: false, dragAndDrop: false, quickSuggestions: false, suggestOnTriggerCharacters: false, snippetSuggestions: "none", wordBasedSuggestions: "off", parameterHints: { enabled: false }, acceptSuggestionOnEnter: "off", tabCompletion: "off", formatOnPaste: false, formatOnType: false, padding: { top: 12 }, renderLineHighlight: "line", smoothScrolling: true, cursorSmoothCaretAnimation: "on" }} />
            )}
          </div>

          <div className={`console ${conOpen ? "open" : ""}`}>
            <div className="console-bar">
              <div className="pane-tabs small">
                <button className={conTab === "cases" ? "on" : ""} onClick={() => { setConTab("cases"); setConOpen(true); }}><Terminal size={14} /> Testcase</button>
                <button className={conTab === "result" ? "on" : ""} onClick={() => { setConTab("result"); setConOpen(true); }}>Result{result && result.mode !== "custom" && <i className={`dot-s ${VERDICT_CLASS(result.verdict)}`} />}</button>
              </div>
              <button className="icon-btn" onClick={() => setConOpen(!conOpen)} aria-label={conOpen ? "Collapse console" : "Expand console"}><motion.span animate={{ rotate: conOpen ? 0 : 180 }}><ChevronDown size={18} /></motion.span></button>
            </div>
            {conOpen && (
              <div className="console-body">
                {conTab === "cases" ? (
                  <div className="pad">
                    <div className="case-tabs">
                      {problem.samples.map((_, i) => <button key={i} className={!custom.on && caseIdx === i ? "on" : ""} onClick={() => { setCaseIdx(i); setCustom({ ...custom, on: false }); }}>Case {i + 1}</button>)}
                      <button className={custom.on ? "on" : ""} onClick={() => setCustom({ ...custom, on: true })}>Custom</button>
                    </div>
                    {custom.on ? (
                      <>
                        <ProtectedTextarea className="custom-input" rows={3} value={custom.text} onChange={(v) => setCustom({ ...custom, text: v })} placeholder={`JSON array of arguments${names.length ? `: [${names.join(", ")}]` : ""}, e.g. [[2,7,11,15], 9]`} aria-label="Custom input" />
                        <span className="muted small">Runs your code once on this input and shows the output.</span>
                      </>
                    ) : sample && sample.input.map((v, i) => (
                      <div className="kv" key={i}><span>{names[i] || `arg ${i + 1}`} =</span><code>{show(v)}</code></div>
                    ))}
                    {!custom.on && sample && <div className="kv"><span>expected</span><code>{show(sample.expected)}</code></div>}
                  </div>
                ) : <Verdict res={result} />}
              </div>
            )}
          </div>

          <div className="action-bar">
            <span className="muted small">Ctrl + ' run · Ctrl + Enter submit</span>
            <div>
              <button className="btn ghost" onClick={run} disabled={!!busy}>{busy === "run" ? <Loader2 className="spin" size={16} /> : <Play size={16} />} Run</button>
              <button className="btn primary" onClick={submit} disabled={!!busy}>{busy === "submit" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Submit</button>
            </div>
          </div>
        </section>
      </div>

      <AnimatePresence>
        {confirm && (
          <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirm(false)}>
            <motion.div className="modal" role="dialog" aria-modal="true" aria-label="Finish the coding round" initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              <h2>Finish the coding round?</h2>
              <p className="muted">You have solved {solved.size} of {problems.length} problems. You cannot come back after finishing.</p>
              <div className="btn-row"><button className="btn ghost" onClick={() => setConfirm(false)}>Keep working</button><button className="btn primary" onClick={finish}>Finish and submit</button></div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
