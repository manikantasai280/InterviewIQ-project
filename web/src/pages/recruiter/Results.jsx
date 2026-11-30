import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ClipboardX, Loader2, Maximize, MousePointerClick, RefreshCw, ShieldAlert, ShieldCheck, TabletSmartphone, Terminal } from "lucide-react";
import ScoreRing from "../../components/ScoreRing";
import { api } from "../../lib/api";
import { useToast } from "../../components/Toast";

const REC = { strong_hire: ["Strong hire", "ok"], hire: ["Hire", "ok"], maybe: ["Maybe", "warn"], no_hire: ["No hire", "bad"] };
const RISK = { clean: ["Clean session", "ok", ShieldCheck], warning: ["Warnings", "warn", ShieldAlert], high: ["High risk", "bad", ShieldAlert], terminated: ["Session ended", "bad", ShieldAlert] };
const EVENT = {
  tab_switch: ["Switched tab", TabletSmartphone], focus_lost: ["Window lost focus", TabletSmartphone], fullscreen_exit: ["Left full screen", Maximize],
  paste_detected: ["Paste blocked", ClipboardX], bulk_input: ["Copied text (10+ words at once)", ClipboardX], devtools_attempt: ["Opened dev tools", Terminal],
  copy_attempt: ["Tried to copy", MousePointerClick], cut_attempt: ["Tried to cut", MousePointerClick], context_menu: ["Right-click", MousePointerClick], print_attempt: ["Print / save", MousePointerClick],
};
const VERDICT_TONE = { Accepted: "ok", "Not attempted": "muted" };

function Candidate({ row, ivId, onRebuilt }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const sc = row.scorecard, cd = row.coding, ig = row.integrity;
  const [riskLabel, riskTone, RiskIcon] = RISK[ig.risk];
  const rec = sc && REC[sc.recommendation];

  const rebuild = async () => {
    setBusy(true);
    try { await api.post(`/interviews/${ivId}/results/${row.invitation_id}/rebuild`); onRebuilt(); }
    catch (e) { toast(e.message, "error"); } finally { setBusy(false); }
  };

  return (
    <motion.article layout className={`cand ${ig.risk}`}>
      <button className="cand-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="cand-id"><b>{row.email}</b><span className={`tag ${row.status === "completed" ? "ok" : row.status === "terminated" ? "bad" : "warn"}`}>{row.status.replace("_", " ")}</span></div>
        <div className="cand-rings">
          {sc && <ScoreRing value={sc.overall_percent} label="Interview" size={72} />}
          {cd && <ScoreRing value={cd.score_percent} label="Coding" size={72} color="var(--cyan)" />}
          <div className={`integrity ${riskTone}`}><RiskIcon size={22} /><b>{riskLabel}</b><span>{ig.strikes}/{ig.max_violations || "∞"} strikes</span></div>
          {rec && <span className={`tag big ${rec[1]}`}>{rec[0]}</span>}
        </div>
        <motion.span animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={20} /></motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="cand-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <div className="cand-inner">
              {ig.terminated && <p className="alert bad"><ShieldAlert size={18} /> {ig.reason || "The session was ended for integrity violations."}</p>}
              {sc ? (
                <section>
                  <h3>Interview</h3>
                  <p className="summary">{sc.summary}</p>
                  <div className="two-col">
                    <div><h4>Strengths</h4><ul className="bullets">{sc.strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>
                    <div><h4>Weaknesses</h4><ul className="bullets">{sc.weaknesses.map((s) => <li key={s}>{s}</li>)}</ul></div>
                  </div>
                  <div className="bars">
                    {sc.skills.map((s, i) => (
                      <div key={s.skill} className="bar-row"><span>{s.skill}</span>
                        <div className="bar"><motion.i initial={{ width: 0 }} animate={{ width: `${s.average_score * 10}%` }} transition={{ delay: i * 0.06, duration: 0.8 }} /></div>
                        <b>{s.average_score}/10</b></div>
                    ))}
                  </div>
                </section>
              ) : row.status === "completed" || row.status === "coding" ? (
                <p className="alert warn">The scorecard is missing. <button className="btn ghost sm" onClick={rebuild} disabled={busy}>{busy ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />} Rebuild scorecard</button></p>
              ) : <p className="muted">No interview scorecard yet.</p>}

              {cd && (
                <section>
                  <h3>Coding round {cd.finished ? "" : <span className="tag warn">in progress</span>}</h3>
                  <table className="table">
                    <thead><tr><th>Problem</th><th>Result</th><th>Tests</th><th>Runtime</th><th>Attempts</th><th /></tr></thead>
                    <tbody>
                      {cd.problems.map((p) => (
                        <tr key={p.problem_id}>
                          <td><b>{p.title}</b> <span className={`diff ${p.difficulty}`}>{p.difficulty}</span></td>
                          <td><span className={`tag ${VERDICT_TONE[p.verdict] || "bad"}`}>{p.verdict}</span></td>
                          <td>{p.passed}/{p.total}</td><td>{p.runtime_ms != null ? `${p.runtime_ms} ms` : "—"}</td><td>{p.attempts}</td>
                          <td>{p.code && <button className="btn ghost sm" onClick={() => setCode(code?.problem_id === p.problem_id ? null : p)}>{code?.problem_id === p.problem_id ? "Hide code" : "View code"}</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <AnimatePresence>{code && <motion.pre className="codeblock" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><code>{`# ${code.title} (${code.language}) — best submission\n${code.code}`}</code></motion.pre>}</AnimatePresence>
                </section>
              )}

              <section>
                <h3>Integrity log</h3>
                {!ig.events.length ? <p className="muted">No events were recorded.</p> : (
                  <ol className="events">
                    {ig.events.map((e, i) => {
                      const [label, Icon] = EVENT[e.type] || [e.type, MousePointerClick];
                      return (
                        <motion.li key={i} className={e.counted ? "counted" : ""} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i * 0.025, 0.5) }}>
                          <Icon size={16} /><div><b>{label}</b>{e.counted && <span className="tag bad">strike</span>}<span className="muted small">{e.detail}</span></div>
                          <time>{new Date(e.at).toLocaleTimeString()}{e.stage ? ` · ${e.stage.replace("_", " ")}` : ""}</time>
                        </motion.li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

export default function Results({ iv }) {
  const [rows, setRows] = useState(null);
  const toast = useToast();
  const load = useCallback(() => api.get(`/interviews/${iv.id}/results/`).then(setRows).catch((e) => toast(e.message, "error")), [iv.id]);
  useEffect(() => { setRows(null); load(); }, [load]);

  return (
    <>
      <header className="page-head row-head"><div><h1>Results</h1><p>Interview score, coding score and integrity report for “{iv.title}”.</p></div>
        <button className="btn ghost" onClick={load}><RefreshCw size={16} /> Refresh</button></header>
      {rows === null && <div className="skeleton-list">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div>}
      {rows?.length === 0 && <div className="empty"><h2>No candidates yet</h2><p>Invite candidates in the Invitations tab. Their results show up here.</p></div>}
      <div className="cands">{rows?.map((r) => <Candidate key={r.invitation_id} row={r} ivId={iv.id} onRebuilt={load} />)}</div>
    </>
  );
}
