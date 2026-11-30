import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useMotionValue, useScroll, useSpring, useTransform } from "framer-motion";
import { BrainCircuit, CheckCircle2, ClipboardX, FileText, Gauge, Mail, ShieldCheck, SquareTerminal, Trophy, XCircle } from "lucide-react";
import Background from "../components/Background";
import Logo from "../components/Logo";
import TypeWriter from "../components/TypeWriter";
import { detectBulkInsert } from "../lib/anticheat";

/* ---------- hero: a round that plays itself ---------- */
const QUESTION = "A service slows down only at peak traffic. How would you find out why?";
const LOG = [
  [2, "ok", "Full screen locked"],
  [7, "warn", "Tab switch detected · strike 1 of 3"],
  [9, "bad", "Copied text blocked · 14 words"],
];

function HeroDemo() {
  const [tick, setTick] = useState(0);
  const mx = useMotionValue(0), my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 80, damping: 18 }), sy = useSpring(my, { stiffness: 80, damping: 18 });
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setTick(9); return; }
    const id = setInterval(() => setTick((t) => (t + 1) % 13), 1500);
    return () => clearInterval(id);
  }, []);
  const par = (k) => ({ x: useTransform(sx, [-0.5, 0.5], [-k, k]), y: useTransform(sy, [-0.5, 0.5], [-k, k]) });
  const p1 = par(10), p2 = par(18), p3 = par(26);
  const tests = ["Sample 1", "Sample 2", "Hidden 1–6"];

  return (
    <div className="demo" onPointerMove={move} aria-label="Animated preview of an interview round">
      <motion.div className="panel demo-chat" style={p1}>
        <div className="panel-head"><BrainCircuit size={16} /> Adaptive interview</div>
        <p className="demo-q">{tick < 13 && <TypeWriter key={tick === 0 ? "a" : "b"} text={QUESTION} speed={22} />}</p>
        <div className="meter">
          <span>Difficulty</span>
          <div className="meter-bars">
            {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= (tick >= 4 ? 4 : 3) ? "on" : ""} />)}
          </div>
          <AnimatePresence>{tick >= 4 && <motion.b initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>Answer scored 8/10, going harder</motion.b>}</AnimatePresence>
        </div>
      </motion.div>

      <motion.div className="panel demo-code" style={p2}>
        <div className="panel-head"><SquareTerminal size={16} /> Two Sum · Python</div>
        <pre><code>{`class Solution:
    def twoSum(self, nums, target):
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i`}</code></pre>
        <div className="chips">
          {tests.map((t, i) => (
            <span key={t} className={`chip ${tick >= 5 + i ? "pass" : ""}`}>
              {tick >= 5 + i ? <CheckCircle2 size={14} /> : <span className="dot" />} {t}
            </span>
          ))}
        </div>
        <AnimatePresence>{tick >= 8 && <motion.div className="verdict ok" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>Accepted · 48 ms</motion.div>}</AnimatePresence>
      </motion.div>

      <motion.div className="panel demo-log" style={p3}>
        <div className="panel-head"><ShieldCheck size={16} /> Integrity monitor</div>
        <ul>
          <AnimatePresence initial={false}>
            {LOG.filter(([t]) => tick >= t).map(([t, tone, msg]) => (
              <motion.li key={msg} className={tone} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }}>
                {tone === "ok" ? <CheckCircle2 size={14} /> : tone === "warn" ? <XCircle size={14} /> : <ClipboardX size={14} />} {msg}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </motion.div>
    </div>
  );
}

/* ---------- playground: the real paste rule, no server ---------- */
function Playground() {
  const [text, setText] = useState("");
  const [hit, setHit] = useState(null);
  const onChange = (e) => {
    const next = e.target.value;
    const r = detectBulkInsert(text, next);
    if (r.bulk) { setHit({ id: Date.now(), words: r.words }); return; }
    setText(next);
  };
  useEffect(() => { if (!hit) return; const t = setTimeout(() => setHit(null), 3200); return () => clearTimeout(t); }, [hit]);
  return (
    <div className="playground">
      <textarea value={text} onChange={onChange} rows={5} spellCheck="false"
        placeholder="Type here, then try pasting a paragraph. Typing is fine; more than 10 words in a single input is rejected." />
      <AnimatePresence>
        {hit && (
          <motion.div key={hit.id} className="playground-hit" role="status"
            initial={{ opacity: 0, y: 10, rotate: -3 }} animate={{ opacity: 1, y: 0, rotate: -2 }} exit={{ opacity: 0 }}>
            <ClipboardX size={22} /> <div><strong>Copied</strong><span>{hit.words} words arrived at once, so they were removed.</span></div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- how a round runs ---------- */
const STEPS = [
  [FileText, "Upload the job description", "A PDF is indexed and the AI lists the skills worth testing."],
  [Mail, "Invite candidates", "Each person gets an access code and a link that opens at the scheduled time."],
  [BrainCircuit, "Adaptive interview", "Questions get harder or easier with each answer; a second AI checks every score."],
  [SquareTerminal, "Coding round", "LeetCode-style problems with sample and hidden tests, run in Python or JavaScript."],
  [Gauge, "Scorecard with evidence", "Interview score, coding score and an integrity report, side by side."],
];

function Timeline() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 70%", "end 60%"] });
  const h = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);
  return (
    <div className="timeline" ref={ref}>
      <div className="timeline-rail"><motion.div style={{ height: h }} /></div>
      {STEPS.map(([Icon, title, text], i) => (
        <motion.div key={title} className="tl-item" initial={{ opacity: 0.25 }} whileInView={{ opacity: 1 }} viewport={{ margin: "-35% 0px -35% 0px" }}>
          <span className="tl-icon"><Icon size={20} /></span>
          <div><h3>{title}</h3><p>{text}</p></div>
        </motion.div>
      ))}
    </div>
  );
}

export default function Landing() {
  return (
    <div className="landing">
      <Background />
      <div className="aurora" aria-hidden="true" />
      <header className="nav">
        <Logo />
        <nav>
          <a href="#how">How it works</a>
          <a href="#integrity">Integrity</a>
          <Link className="btn ghost" to="/candidate">Candidate sign in</Link>
          <Link className="btn primary" to="/recruiter">Recruiter login</Link>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }}>
            Run the whole technical round in one place, and know the work was theirs.
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.12 }}>
            InterviewIQ asks adaptive questions, runs a LeetCode-style coding test and notices tab switches and pasted answers. You get a scorecard backed by evidence, not a gut feeling.
          </motion.p>
          <motion.div className="hero-cta" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.24 }}>
            <Link className="btn primary lg" to="/recruiter">Start hiring</Link>
            <Link className="btn ghost lg" to="/candidate">I have an access code</Link>
          </motion.div>
        </div>
        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, delay: 0.3 }}>
          <HeroDemo />
        </motion.div>
      </section>

      <section className="section" id="how">
        <div className="section-head">
          <h2>From job description to decision</h2>
          <p>Every step runs inside the same product, so nothing gets lost between tools.</p>
        </div>
        <Timeline />
      </section>

      <section className="section split" id="integrity">
        <div>
          <div className="section-head left">
            <h2>Integrity checks that explain themselves</h2>
            <p>Candidates are told the rules up front. Every violation is logged with a time and a reason, and three strikes end the session. You decide what the evidence means.</p>
          </div>
          <ul className="checks">
            <li><ShieldCheck size={18} /> Tab switches and lost focus are recorded</li>
            <li><ClipboardX size={18} /> More than 10 words in one input is treated as copied text</li>
            <li><Trophy size={18} /> The server counts strikes, so a refresh does not reset them</li>
          </ul>
        </div>
        <div>
          <Playground />
          <p className="hint">This box uses the same rule as the real interview.</p>
        </div>
      </section>

      <section className="section cta-band">
        <h2>Ready to run your first round?</h2>
        <Link className="btn primary lg" to="/recruiter">Create a recruiter account</Link>
      </section>
      <footer className="foot">InterviewIQ · AI interviews with evidence behind every score</footer>
    </div>
  );
}
