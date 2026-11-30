import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import Background from "../components/Background";
import Logo from "../components/Logo";
import { api } from "../lib/api";
import { useToast } from "../components/Toast";

export default function RecruiterAuth({ onLoggedIn }) {
  const [mode, setMode] = useState("login");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const toast = useToast();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "register") {
        await api.register(f.name, f.email, f.password);
        toast("Account created. Signing you in.", "success");
      }
      await api.login(f.email, f.password);
      onLoggedIn();
    } catch (err) {
      toast(mode === "register" && err.status === 422 ? "Use a valid email and a password of 8 to 72 characters." : err.message, "error");
    } finally { setBusy(false); }
  };

  return (
    <div className="auth-page">
      <Background density={0.00004} />
      <div className="aurora" aria-hidden="true" />
      <div className="auth-top"><Logo /></div>
      <motion.form className="auth-card" onSubmit={submit} initial={{ opacity: 0, y: 30, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 160, damping: 20 }}>
        <div className="seg" role="tablist">
          {["login", "register"].map((m) => (
            <button type="button" key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
              {mode === m && <motion.span layoutId="seg" className="seg-pill" />}
              <span>{m === "login" ? "Log in" : "Create account"}</span>
            </button>
          ))}
        </div>
        <h1>{mode === "login" ? "Welcome back" : "Set up your recruiter account"}</h1>
        <AnimatePresence initial={false}>
          {mode === "register" && (
            <motion.label key="n" className="field" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
              <span>Full name</span>
              <input value={f.name} onChange={set("name")} required autoComplete="name" />
            </motion.label>
          )}
        </AnimatePresence>
        <label className="field"><span>Email</span><input type="email" value={f.email} onChange={set("email")} required autoComplete="email" /></label>
        <label className="field"><span>Password</span><input type="password" value={f.password} onChange={set("password")} required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
        <button className="btn primary lg block" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : null} {mode === "login" ? "Log in" : "Create account"}
        </button>
        <p className="muted small center">Taking an interview? <Link to="/candidate">Use your access code</Link></p>
      </motion.form>
    </div>
  );
}
