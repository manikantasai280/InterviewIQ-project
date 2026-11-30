import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { FileUp, Loader2, Sparkles } from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../components/Toast";

export default function JobDescription({ iv, onChanged }) {
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const input = useRef(null);
  const toast = useToast();

  const pick = (f) => {
    if (f && !f.name.toLowerCase().endsWith(".pdf")) return toast("Please choose a PDF file.", "error");
    setFile(f || null);
  };
  const upload = async () => {
    setBusy("upload");
    try { const r = await api.upload(`/interviews/${iv.id}/jd`, file); toast(`Indexed ${r.chunks_stored} sections of the PDF.`, "success"); }
    catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };
  const analyze = async () => {
    setBusy("analyze");
    try { setResult(await api.post(`/interviews/${iv.id}/analyze`)); onChanged(); }
    catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };
  const skills = result?.skills || (iv.skills && iv.skills !== "pending analysis" ? iv.skills.split(",").map((s) => s.trim()) : []);

  return (
    <>
      <header className="page-head"><h1>Job description</h1><p>Upload the PDF for “{iv.title}”. The AI reads it and picks the skills to test.</p></header>
      <div className="grid two">
        <div className="card">
          <h2>1. Upload the PDF</h2>
          <div className={`drop ${drag ? "over" : ""}`} onClick={() => input.current.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}>
            <motion.div animate={drag ? { y: -6, scale: 1.08 } : { y: 0, scale: 1 }}><FileUp size={30} /></motion.div>
            <b>{file ? file.name : "Drop a PDF here or click to choose"}</b>
            <span className="muted small">{file ? `${(file.size / 1024).toFixed(0)} KB` : "Text-based PDFs only, not scans"}</span>
            <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => pick(e.target.files[0])} />
          </div>
          <button className="btn primary" disabled={!file || !!busy} onClick={upload}>{busy === "upload" ? <Loader2 className="spin" size={16} /> : <FileUp size={16} />} Upload and index</button>
        </div>
        <div className="card">
          <h2>2. Pick the skills</h2>
          <p className="muted">After uploading, let the AI agent read the document and choose 5 to 8 skills.</p>
          <button className="btn primary" disabled={!!busy} onClick={analyze}>{busy === "analyze" ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />} Analyze job description</button>
          {result?.role_summary && <p className="summary">{result.role_summary}</p>}
          {skills.length > 0 && (
            <div className="skill-cloud">
              <span className="muted small">Skills to be tested</span>
              <div>{skills.map((s, i) => <motion.span key={s} className="tag big" initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.07, type: "spring", stiffness: 300, damping: 18 }}>{s}</motion.span>)}</div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
