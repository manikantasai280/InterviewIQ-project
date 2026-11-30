import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CalendarClock, Copy, Loader2, Send, UserPlus } from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../components/Toast";

const tomorrow10 = () => { const d = new Date(Date.now() + 86400000); d.setHours(10, 0, 0, 0); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T10:00`; };

export default function Invitations({ iv }) {
  const [emails, setEmails] = useState("");
  const [when, setWhen] = useState(tomorrow10());
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState("");
  const toast = useToast();

  const load = useCallback(() => api.get(`/interviews/${iv.id}/invitations/`).then(setRows).catch((e) => toast(e.message, "error")), [iv.id]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    const list = emails.split(/[\n,;]+/).map((e) => e.trim()).filter(Boolean);
    if (!list.length) return toast("Enter at least one email address.", "error");
    setBusy("create");
    try {
      const out = await api.post(`/interviews/${iv.id}/invitations/`, { emails: list, scheduled_at: new Date(when).toISOString() });
      toast(out.length ? `Created ${out.length} invitation(s).` : "Those emails already have invitations.", out.length ? "success" : "info");
      setEmails(""); load();
    } catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };
  const send = async () => {
    setBusy("send");
    try {
      const r = await api.post(`/interviews/${iv.id}/invitations/send`);
      const summary = r.dry_run
        ? `Dry run: ${r.sent.length} email(s) were not sent (printed in the server terminal).`
        : `Sent ${r.sent.length} email(s).`;
      toast(`${summary}${r.failed.length ? ` Failed: ${r.failed.join(", ")}` : ""}`, r.failed.length ? "error" : "success");
      load();
    } catch (e) { toast(e.message, "error"); } finally { setBusy(""); }
  };
  const copy = (text, what) => navigator.clipboard.writeText(text).then(() => toast(`${what} copied.`, "success"), () => toast("Copy failed. Select the text instead.", "error"));
  const link = (r) => `${location.origin}/candidate?id=${iv.id}&code=${r.access_code}`;

  return (
    <>
      <header className="page-head"><h1>Invitations</h1><p>Candidates open their link at the scheduled time; the interview ID is {iv.id}.</p></header>
      <div className="grid two">
        <div className="card">
          <h2><UserPlus size={18} /> Add candidates</h2>
          <label className="field"><span>Emails (one per line)</span><textarea rows={5} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder={"ada@example.com\ngrace@example.com"} /></label>
          <label className="field"><span><CalendarClock size={14} /> Start time (your time zone)</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
          <div className="btn-row">
            <button className="btn primary" onClick={create} disabled={!!busy}>{busy === "create" && <Loader2 className="spin" size={16} />} Create invitations</button>
            <button className="btn ghost" onClick={send} disabled={!!busy || !rows.some((r) => !r.email_sent)}>{busy === "send" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send emails</button>
          </div>
        </div>
        <div className="card">
          <h2>Invited ({rows.length})</h2>
          {!rows.length && <p className="muted">No invitations yet.</p>}
          <ul className="list">
            {rows.map((r, i) => (
              <motion.li key={r.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} className="inv">
                <div><b>{r.candidate_email}</b>
                  <span className="muted small">{new Date(r.scheduled_at).toLocaleString()} · code <code>{r.access_code}</code></span></div>
                <div className="chips-inline">
                  <span className={`tag ${r.email_sent ? "ok" : "warn"}`}>{r.email_sent ? "Emailed" : "Not emailed"}</span>
                  <span className="tag">{r.status}</span>
                  <button className="icon-btn" onClick={() => copy(link(r), "Invite link")} aria-label={`Copy invite link for ${r.candidate_email}`}><Copy size={16} /></button>
                </div>
              </motion.li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
