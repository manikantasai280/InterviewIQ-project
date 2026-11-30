import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clock3, Loader2, Send, ShieldCheck } from "lucide-react";
import ProtectedTextarea from "../../components/ProtectedTextarea";
import TypeWriter from "../../components/TypeWriter";
import { useToast } from "../../components/Toast";
import { candidate as capi } from "../../lib/api";
import { countWords } from "../../lib/anticheat";
import { fmtClock, useCountdown } from "../../lib/hooks";
import { useProctor } from "../../lib/proctor";
import Logo from "../../components/Logo";

export function Strikes() {
  const p = useProctor();
  if (!p || !p.max) return null;
  return (
    <div className="strikes" title={`${p.strikes} of ${p.max} strikes`} aria-label={`${p.strikes} of ${p.max} strikes`}>
      <ShieldCheck size={16} />
      {Array.from({ length: p.max }, (_, i) => <motion.i key={i} className={i < p.strikes ? "hit" : ""} animate={i < p.strikes ? { scale: [1, 1.5, 1] } : {}} />)}
    </div>
  );
}

export default function InterviewRound({ access, initial, onStage }) {
  const toast = useToast();
  const [q, setQ] = useState(initial);            // {question, question_number, skill}
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState(false);
  const [secs, setSecs] = useState(initial.seconds_left);
  const left = useCountdown(secs);
  const box = useRef(null);
  const words = countWords(answer);

  useEffect(() => { setAnswer(""); setTyped(false); box.current?.focus(); }, [q.question_number]);

  const submit = async () => {
    if (!answer.trim() || busy) return;
    setBusy(true);
    try {
      const r = await capi.post("/answer", access, { answer });
      if (r.stage === "in_progress") { setQ(r); setSecs(r.seconds_left); } else onStage(r.stage, r);
    } catch (e) { toast(e.message, "error"); } finally { setBusy(false); }
  };

  return (
    <div className="secure interview">
      <header className="topbar">
        <Logo to="#" />
        <div className="topbar-mid"><span className="tag">{q.skill}</span><span className="muted">Question {q.question_number}</span></div>
        <div className="topbar-right">
          <Strikes />
          <span className={`timer ${left < 300 ? "low" : ""}`}><Clock3 size={16} /> {fmtClock(left)}</span>
        </div>
      </header>

      <div className="interview-body">
        <div className="orb-col" aria-hidden="true">
          <div className={`orb ${busy ? "think" : ""}`}><i /><i /><i /></div>
          <span className="muted small">{busy ? "Reviewing your answer" : "Your interviewer"}</span>
        </div>
        <div className="qa">
          <AnimatePresence mode="wait">
            <motion.div key={q.question_number} className="question" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <TypeWriter text={q.question} speed={16} onDone={() => setTyped(true)} />
            </motion.div>
          </AnimatePresence>

          <motion.div className="answer" animate={{ opacity: typed || answer ? 1 : 0.55 }}>
            <ProtectedTextarea ref={box} value={answer} onChange={setAnswer} rows={9} disabled={busy}
              placeholder="Type your answer. Explain your reasoning, not only the result."
              onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submit(); }} />
            <div className="answer-foot">
              <span className="muted small">{words} {words === 1 ? "word" : "words"} · Ctrl+Enter to submit</span>
              <button className="btn primary" disabled={!answer.trim() || busy} onClick={submit}>
                {busy ? <><Loader2 className="spin" size={16} /> Evaluating</> : <><Send size={16} /> Submit answer</>}
              </button>
            </div>
          </motion.div>
          {busy && <div className="thinking" role="status"><i /><i /><i /><span>Scoring your answer and checking the score. This can take up to 30 seconds.</span></div>}
        </div>
      </div>
    </div>
  );
}
