import { useState } from "react";
import { motion } from "framer-motion";
import { Loader2, Plus } from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../components/Toast";

export default function Interviews({ interviews, selected, onSelect, onCreated }) {
  const [f, setF] = useState({ title: "", job_role: "", description: "" });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await api.post("/interviews/", { title: f.title.trim(), job_role: f.job_role.trim(), description: f.description.trim() || null, skills: "pending analysis" });
      toast(`Interview #${made.id} created. Next, add its job description.`, "success");
      setF({ title: "", job_role: "", description: "" });
      onCreated(made.id);
    } catch (err) { toast(err.message, "error"); } finally { setBusy(false); }
  };

  return (
    <>
      <header className="page-head"><h1>Interviews</h1><p>Create an interview, then walk through the other tabs from top to bottom.</p></header>
      <div className="grid two">
        <form className="card" onSubmit={create}>
          <h2>New interview</h2>
          <label className="field"><span>Title</span><input value={f.title} onChange={set("title")} placeholder="AI Engineer, round 1" required /></label>
          <label className="field"><span>Job role</span><input value={f.job_role} onChange={set("job_role")} placeholder="AI Engineer" required /></label>
          <label className="field"><span>Description (optional)</span><textarea rows={3} value={f.description} onChange={set("description")} /></label>
          <button className="btn primary" disabled={busy}>{busy ? <Loader2 className="spin" size={16} /> : <Plus size={16} />} Create interview</button>
        </form>
        <div className="card">
          <h2>Your interviews</h2>
          {!interviews.length && <p className="muted">Nothing here yet. Your first interview will appear in this list.</p>}
          <ul className="list">
            {interviews.map((i, idx) => (
              <motion.li key={i.id} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: idx * 0.04 }}>
                <button className={`row ${selected === i.id ? "on" : ""}`} onClick={() => onSelect(i.id)}>
                  <div><b>{i.title}</b><span className="muted small">{i.job_role} · ID {i.id}</span></div>
                  <div className="chips-inline">
                    {i.skills && i.skills !== "pending analysis"
                      ? i.skills.split(",").slice(0, 3).map((s) => <span key={s} className="tag">{s.trim()}</span>)
                      : <span className="tag warn">Skills pending</span>}
                  </div>
                </button>
              </motion.li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
