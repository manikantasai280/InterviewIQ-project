import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import { ArrowRight, CheckCircle2, ClipboardX, Clock3, Loader2, Maximize, ShieldAlert, SquareTerminal, TabletSmartphone, Wifi } from "lucide-react";
import Background from "../components/Background";
import Logo from "../components/Logo";
import { useToast } from "../components/Toast";
import { candidate as capi } from "../lib/api";
import { fmtClock, useCountdown } from "../lib/hooks";
import { ProctorProvider, enterFullscreen, fullscreenSupported } from "../lib/proctor";
import InterviewRound from "./candidate/InterviewRound";
import CodingRound from "./candidate/CodingRound";

const KEY = "iq_access";
const exitFs = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
const Shell = ({ children, wide }) => (
  <div className="cand-page">
    <Background density={0.00004} />
    <div className="aurora" aria-hidden="true" />
    <div className="auth-top"><Logo /></div>
    <motion.div className={`center-card ${wide ? "wide" : ""}`} initial={{ opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 150, damping: 20 }}>
      {children}
    </motion.div>
  </div>
);

/* ------------------------------ access form ------------------------------ */
function AccessForm({ onSubmit, busy, initial }) {
  const [id, setId] = useState(initial.id);
  const [code, setCode] = useState(initial.code);
  return (
    <Shell>
      <h1>Join your interview</h1>
      <p className="muted">Enter the ID and access code from your invitation email.</p>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit({ interview_id: Number(id), access_code: code.trim() }); }}>
        <label className="field"><span>Interview ID</span><input inputMode="numeric" pattern="[0-9]*" value={id} onChange={(e) => setId(e.target.value)} required /></label>
        <label className="field"><span>Access code</span><input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" /></label>
        <button className="btn primary lg block" disabled={busy}>{busy ? <Loader2 className="spin" size={18} /> : null} Continue</button>
      </form>
    </Shell>
  );
}

/* --------------------------------- lobby --------------------------------- */
const RULES = [
  [Maximize, "Stay in full screen", "Leaving full screen counts as a strike."],
  [TabletSmartphone, "Stay on this tab", "Switching tabs or windows counts as a strike."],
  [ClipboardX, "Type everything yourself", "Pasting, or more than 10 words appearing at once, is removed and counts as a strike."],
];

function Lobby({ info, access, busy, onBegin, onRecheck }) {
  const [agree, setAgree] = useState(false);
  const [online, setOnline] = useState(null);
  const waiting = info.status === "waiting";
  const left = useCountdown(info.seconds_until_start);
  const fs = fullscreenSupported();
  useEffect(() => { fetch("/api/health").then((r) => setOnline(r.ok)).catch(() => setOnline(false)); }, []);
  useEffect(() => { if (waiting && left === 0) onRecheck(); }, [waiting, left]);
  const resume = info.status === "in_progress" || info.status === "coding";
  const max = info.max_violations;

  return (
    <Shell wide>
      <h1>{waiting ? "Your interview starts soon" : resume ? "Welcome back" : "Ready when you are"}</h1>
      {waiting ? (
        <div className="countdown"><Clock3 size={26} /><motion.b key={left} initial={{ scale: 1.15 }} animate={{ scale: 1 }}>{fmtClock(left)}</motion.b><span className="muted">until the start time</span></div>
      ) : (
        <p className="muted">{info.has_coding ? `This session has an interview followed by a ${info.coding_minutes}-minute coding round.` : "This session is a conversational interview."} Read the rules, then start.</p>
      )}
      <ul className="rules">
        {RULES.map(([Icon, t, d], i) => (
          <motion.li key={t} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.1 }}>
            <Icon size={20} /><div><b>{t}</b><span>{d}</span></div>
          </motion.li>
        ))}
      </ul>
      <p className="notice"><ShieldAlert size={16} /> {max > 0 ? `You get ${max} strikes. The ${max === 1 ? "first" : `${ordinal(max)}`} one ends the session.` : "Violations are recorded and shown to the recruiter."} {info.strikes > 0 && <b>You already have {info.strikes}.</b>}</p>
      <div className="checks-row">
        <span className={online ? "ok" : online === false ? "bad" : ""}><Wifi size={16} /> {online === null ? "Checking connection" : online ? "Server reachable" : "Server unreachable"}</span>
        <span className={fs ? "ok" : "warn"}><Maximize size={16} /> {fs ? "Full screen available" : "Full screen not supported here; other checks still apply"}</span>
      </div>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> <span>I understand these rules and agree to the session being monitored.</span></label>
      <button className="btn primary lg block" disabled={waiting || !agree || busy || online === false} onClick={onBegin}>
        {busy ? <Loader2 className="spin" size={18} /> : <Maximize size={18} />} {waiting ? "Waiting for the start time" : resume ? "Enter secure mode and resume" : "Enter secure mode and begin"}
      </button>
    </Shell>
  );
}
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4) % 4] || "th"}`;

/* ---------------------------- end / transition ---------------------------- */
function CodingIntro({ info, count, busy, onBegin }) {
  return (
    <Shell>
      <div className="big-icon"><CheckCircle2 size={34} /></div>
      <h1>Interview complete</h1>
      <p className="muted">Next is the coding round. You can switch between problems, run sample tests and submit as many times as you like. The best result for each problem counts.</p>
      <div className="facts"><div><b>{info.coding_minutes}</b><span>minutes</span></div><div><b>{count ?? "?"}</b><span>problems</span></div><div><b>Python</b><span>or JavaScript</span></div></div>
      <p className="muted small">The timer starts when you press the button.</p>
      <button className="btn primary lg block" onClick={onBegin} disabled={busy}>{busy ? <Loader2 className="spin" size={18} /> : <SquareTerminal size={18} />} Begin coding round</button>
    </Shell>
  );
}

function Done() {
  useEffect(() => {
    exitFs();
    const end = Date.now() + 1400;
    (function frame() {
      confetti({ particleCount: 5, angle: 60, spread: 70, origin: { x: 0 }, colors: ["#7b61ff", "#35d6f4", "#3ee6a8"] });
      confetti({ particleCount: 5, angle: 120, spread: 70, origin: { x: 1 }, colors: ["#7b61ff", "#35d6f4", "#3ee6a8"] });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    sessionStorage.removeItem(KEY);
  }, []);
  return (
    <Shell>
      <motion.div className="big-icon ok" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 14 }}><CheckCircle2 size={38} /></motion.div>
      <h1>All done. Thank you!</h1>
      <p className="muted">Your answers were submitted. The recruiter will review your results and contact you. You can close this window.</p>
      <Link to="/" className="btn ghost">Back to InterviewIQ</Link>
    </Shell>
  );
}

function Terminated({ reason }) {
  useEffect(() => { exitFs(); sessionStorage.removeItem(KEY); }, []);
  return (
    <Shell>
      <div className="big-icon bad"><ShieldAlert size={36} /></div>
      <h1>This session has ended</h1>
      <p className="muted">{reason || "The session was ended because the integrity rules were broken too many times."} What you completed so far was saved and the recruiter can see it.</p>
      <Link to="/" className="btn ghost">Back to InterviewIQ</Link>
    </Shell>
  );
}

/* --------------------------------- page ---------------------------------- */
export default function Candidate() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [access, setAccess] = useState(null);
  const [info, setInfo] = useState(null);       // from /status
  const [view, setView] = useState("access");   // access | lobby | interview | codingIntro | coding | done | terminated
  const [iv, setIv] = useState(null);           // first question etc.
  const [coding, setCoding] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const saved = useRef(null);
  try { saved.current ??= JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { saved.current = null; }

  const route = useCallback((stage, data = {}) => {
    if (stage === "terminated") return setView("terminated");
    if (stage === "completed") return setView("done");
    if (stage === "coding") { setInfo((i) => ({ ...i, ...data })); return setView("codingIntro"); }
    if (stage === "in_progress") { setIv(data); return setView("interview"); }
  }, []);

  const check = useCallback(async (acc) => {
    setBusy(true);
    try {
      const s = await capi.post("/status", acc);
      setAccess(acc); setInfo(s); sessionStorage.setItem(KEY, JSON.stringify(acc));
      if (s.status === "terminated") { setReason(s.reason); setView("terminated"); }
      else if (s.status === "completed") setView("done");
      else setView("lobby");
    } catch (e) { toast(e.message, "error"); } finally { setBusy(false); }
  }, [toast]);

  useEffect(() => { // deep link from the invitation email, or resume after refresh
    const id = params.get("id"), code = params.get("code");
    if (id && code) check({ interview_id: Number(id), access_code: code });
    else if (saved.current) check(saved.current);
  }, []); // eslint-disable-line

  const begin = async () => {
    setBusy(true);
    try {
      await enterFullscreen();
      if (info.status === "coding") { setView("codingIntro"); return; }
      const r = await capi.post("/start", access);
      setInfo((i) => ({ ...i, strikes: r.strikes, max_violations: r.max_violations }));
      route(r.stage, r);
    } catch (e) { toast(e.message, "error"); exitFs(); } finally { setBusy(false); }
  };
  const beginCoding = async () => {
    setBusy(true);
    try { setCoding(await capi.post("/coding/problems", access)); setView("coding"); }
    catch (e) { toast(e.message, "error"); if (e.status === 403) setView("done"); } finally { setBusy(false); }
  };
  const onTerminated = useCallback(() => { setReason("Integrity violations reached the limit."); setView("terminated"); }, []);

  const secure = ["interview", "codingIntro", "coding"].includes(view);
  const stage = view === "coding" ? "coding" : "interview";

  return (
    <ProctorProvider access={access} active={secure} stage={stage} initialStrikes={info?.strikes ?? 0} initialMax={info?.max_violations ?? 3} onTerminated={onTerminated}>
      <AnimatePresence mode="wait">
        <motion.div key={view} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {view === "access" && <AccessForm busy={busy} onSubmit={check} initial={{ id: params.get("id") || "", code: params.get("code") || "" }} />}
          {view === "lobby" && <Lobby info={info} access={access} busy={busy} onBegin={begin} onRecheck={() => check(access)} />}
          {view === "interview" && <InterviewRound access={access} initial={iv} onStage={route} />}
          {view === "codingIntro" && <CodingIntro info={info} count={info.problem_count} busy={busy} onBegin={beginCoding} />}
          {view === "coding" && <CodingRound access={access} data={coding} onFinished={() => setView("done")} />}
          {view === "done" && <Done />}
          {view === "terminated" && <Terminated reason={reason} />}
        </motion.div>
      </AnimatePresence>
    </ProctorProvider>
  );
}
