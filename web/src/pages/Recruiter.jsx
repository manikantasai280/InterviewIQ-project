import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, Briefcase, FileText, LogOut, Mail, SquareTerminal } from "lucide-react";
import Logo from "../components/Logo";
import { api, auth } from "../lib/api";
import { useToast } from "../components/Toast";
import Interviews from "./recruiter/Interviews";
import JobDescription from "./recruiter/JobDescription";
import CodingRoundBuilder from "./recruiter/CodingRoundBuilder";
import Invitations from "./recruiter/Invitations";
import Results from "./recruiter/Results";

const TABS = [
  ["interviews", "Interviews", Briefcase],
  ["jd", "Job description", FileText],
  ["coding", "Coding round", SquareTerminal],
  ["invite", "Invitations", Mail],
  ["results", "Results", BarChart3],
];

export default function Recruiter({ onLogout }) {
  const [tab, setTab] = useState("interviews");
  const [me, setMe] = useState(null);
  const [interviews, setInterviews] = useState([]);
  const [selected, setSelected] = useState(null);
  const toast = useToast();

  const reload = useCallback(async (selectId) => {
    try {
      const list = await api.get("/interviews/");
      setInterviews(list);
      setSelected((cur) => selectId ?? (list.find((i) => i.id === cur)?.id ?? list[0]?.id ?? null));
    } catch (e) { toast(e.message, "error"); }
  }, [toast]);

  useEffect(() => { api.get("/auth/me").then(setMe).catch(() => {}); reload(); }, [reload]);

  const iv = interviews.find((i) => i.id === selected) || null;
  const needsInterview = tab !== "interviews" && !iv;

  return (
    <div className="dash">
      <aside className="side">
        <Logo to="/recruiter" />
        <label className="field compact">
          <span>Working on</span>
          <select value={selected ?? ""} onChange={(e) => setSelected(Number(e.target.value))} disabled={!interviews.length}>
            {!interviews.length && <option value="">No interviews yet</option>}
            {interviews.map((i) => <option key={i.id} value={i.id}>#{i.id} {i.title}</option>)}
          </select>
        </label>
        <nav>
          {TABS.map(([id, label, Icon]) => (
            <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              {tab === id && <motion.span layoutId="side-pill" className="side-pill" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
              <Icon size={18} /> <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="side-foot">
          {me && <div className="who"><b>{me.full_name}</b><span>{me.email}</span></div>}
          <button className="btn ghost block" onClick={() => { auth.token = null; onLogout(); }}><LogOut size={16} /> Log out</button>
          <Link to="/" className="muted small center">Back to site</Link>
        </div>
      </aside>

      <main className="main">
        <AnimatePresence mode="wait">
          <motion.div key={tab + (selected ?? "")} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
            {tab === "interviews" && <Interviews interviews={interviews} selected={selected} onSelect={setSelected} onCreated={(id) => { reload(id); }} />}
            {needsInterview && (
              <div className="empty"><Briefcase size={30} /><h2>Create an interview first</h2><p>Every other step belongs to an interview.</p>
                <button className="btn primary" onClick={() => setTab("interviews")}>Create interview</button></div>
            )}
            {tab === "jd" && iv && <JobDescription iv={iv} onChanged={() => reload(iv.id)} />}
            {tab === "coding" && iv && <CodingRoundBuilder iv={iv} />}
            {tab === "invite" && iv && <Invitations iv={iv} />}
            {tab === "results" && iv && <Results iv={iv} />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
