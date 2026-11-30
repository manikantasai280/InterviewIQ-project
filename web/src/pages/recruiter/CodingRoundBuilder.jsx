import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, Reorder, motion } from "framer-motion";
import { Check, ChevronDown, Loader2, Plus, Save, Sparkles, X } from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../components/Toast";
import { Rich } from "../../components/Rich";

export default function CodingRoundBuilder({ iv }) {
  const [bank, setBank] = useState([]);
  const [picked, setPicked] = useState([]);
  const [saved, setSaved] = useState([]);
  const [filter, setFilter] = useState("All");
  const [open, setOpen] = useState(null);
  const [gen, setGen] = useState({ topic: "", difficulty: "Medium" });
  const [busy, setBusy] = useState("");
  const toast = useToast();

  useEffect(() => {
    setPicked([]);
    Promise.all([api.get("/coding/problems"), api.get(`/interviews/${iv.id}/coding`)])
      .then(([b, r]) => { setBank(b); setPicked(r.problem_ids); setSaved(r.problem_ids); })
      .catch((e) => toast(e.message, "error"));
  }, [iv.id]);

  const byId = useMemo(() => Object.fromEntries(bank.map((p) => [p.id, p])), [bank]);
  const shown = bank.filter((p) => filter === "All" || p.difficulty === filter);
  const toggle = (id) => setPicked((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));
  const dirty = JSON.stringify(picked) !== JSON.stringify(saved);

  const save = async () => {
    setBusy("save");
    try { await api.put(`/interviews/${iv.id}/coding`, { problem_ids: picked }); setSaved(picked); toast(picked.length ? "Coding round saved." : "Coding round removed.", "success"); }
    catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };
  const generate = async (e) => {
    e.preventDefault();
    setBusy("gen");
    try {
      const p = await api.post("/coding/generate", gen);
      setBank((b) => [...b, p]); setPicked((x) => [...x, p.id]); setGen({ ...gen, topic: "" });
      toast(`“${p.title}” was written, tested against its reference solution and added.`, "success");
    } catch (err) { toast(err.message, "error"); } finally { setBusy(""); }
  };

  return (
    <>
      <header className="page-head"><h1>Coding round</h1><p>Choose problems for “{iv.title}”. Candidates take them after the interview, in a LeetCode-style editor with sample and hidden tests. Leave it empty to skip the coding round.</p></header>
      <div className="builder">
        <div>
          <form className="card gen" onSubmit={generate}>
            <h2><Sparkles size={18} /> Generate a problem with AI</h2>
            <div className="gen-row">
              <input value={gen.topic} onChange={(e) => setGen({ ...gen, topic: e.target.value })} placeholder="e.g. sliding window over strings" required minLength={2} aria-label="Topic" />
              <select value={gen.difficulty} onChange={(e) => setGen({ ...gen, difficulty: e.target.value })} aria-label="Difficulty">{["Easy", "Medium", "Hard"].map((d) => <option key={d}>{d}</option>)}</select>
              <button className="btn primary" disabled={!!busy}>{busy === "gen" ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />} Generate</button>
            </div>
            {busy === "gen" && <p className="muted small">Writing the problem, then running a reference solution to compute the expected answers. This can take up to a minute.</p>}
          </form>

          <div className="filters" role="tablist">
            {["All", "Easy", "Medium", "Hard"].map((d) => (
              <button key={d} role="tab" aria-selected={filter === d} className={filter === d ? "on" : ""} onClick={() => setFilter(d)}>{filter === d && <motion.span layoutId="flt" className="seg-pill" />}<span>{d}</span></button>
            ))}
          </div>

          <ul className="bank">
            {shown.map((p) => {
              const on = picked.includes(p.id);
              return (
                <motion.li key={p.id} layout className={`prob ${on ? "on" : ""}`}>
                  <div className="prob-top">
                    <button className={`check ${on ? "on" : ""}`} onClick={() => toggle(p.id)} aria-pressed={on} aria-label={`${on ? "Remove" : "Add"} ${p.title}`}>{on ? <Check size={16} /> : <Plus size={16} />}</button>
                    <div className="prob-title"><b>{p.title}</b>
                      <span className="chips-inline"><span className={`diff ${p.difficulty}`}>{p.difficulty}</span>{p.tags.slice(0, 3).map((t) => <span key={t} className="tag">{t}</span>)}{p.source === "ai" && <span className="tag ai">AI</span>}</span>
                    </div>
                    <button className="icon-btn" onClick={() => setOpen(open === p.id ? null : p.id)} aria-label="Preview" aria-expanded={open === p.id}><motion.span animate={{ rotate: open === p.id ? 180 : 0 }}><ChevronDown size={18} /></motion.span></button>
                  </div>
                  <AnimatePresence>
                    {open === p.id && (
                      <motion.div className="prob-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                        <Rich text={p.description} />
                        {p.examples.slice(0, 2).map((ex, i) => <pre key={i} className="example"><code>{`Input:  ${ex.input}\nOutput: ${ex.output}`}</code></pre>)}
                        <span className="muted small">{p.test_count} tests ({Math.min(3, p.test_count)} visible to the candidate)</span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
        </div>

        <aside className="card sticky">
          <h2>Round order</h2>
          {!picked.length && <p className="muted">No problems selected. Tick problems on the left.</p>}
          <Reorder.Group axis="y" values={picked} onReorder={setPicked} className="order">
            {picked.map((id, i) => byId[id] && (
              <Reorder.Item key={id} value={id} className="order-item" whileDrag={{ scale: 1.03 }}>
                <span className="n">{i + 1}</span>
                <div><b>{byId[id].title}</b><span className={`diff ${byId[id].difficulty}`}>{byId[id].difficulty}</span></div>
                <button className="icon-btn" onClick={() => toggle(id)} aria-label={`Remove ${byId[id].title}`}><X size={16} /></button>
              </Reorder.Item>
            ))}
          </Reorder.Group>
          {picked.length > 0 && <p className="muted small">Drag to reorder.</p>}
          <button className="btn primary block" disabled={!dirty || busy === "save"} onClick={save}>{busy === "save" ? <Loader2 className="spin" size={16} /> : <Save size={16} />} {dirty ? "Save coding round" : "Saved"}</button>
        </aside>
      </div>
    </>
  );
}
