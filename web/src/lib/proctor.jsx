import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ClipboardX, Eye, Maximize, ShieldAlert, TriangleAlert } from "lucide-react";
import { candidate } from "./api";
import { countWords } from "./anticheat";

const Ctx = createContext(null);
export const useProctor = () => useContext(Ctx);

export const fullscreenSupported = () =>
  typeof document !== "undefined" && !!document.documentElement.requestFullscreen;

export async function enterFullscreen() {
  try {
    if (fullscreenSupported() && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
    return true;
  } catch {
    return false;
  }
}

const COPY = {
  tab_switch: ["Tab switch detected", "You left the interview tab."],
  focus_lost: ["Window lost focus", "You moved to another window or app."],
  fullscreen_exit: ["Full screen exited", "The test must stay in full screen."],
  devtools_attempt: ["Developer tools blocked", "Opening browser tools is not allowed."],
  paste_detected: ["Copied text detected", "Pasting is blocked during the test."],
  bulk_input: ["Copied text detected", "More than 10 words appeared at once."],
};

/**
 * Wraps the secure part of the candidate flow. While `active` it watches the
 * browser, reports events to the server (which counts strikes and ends the
 * session at the limit) and shows warnings. Children use `useProctor()` to
 * report bulk inserts from text fields and the code editor.
 */
export function ProctorProvider({ access, active, stage, initialStrikes = 0, initialMax = 3, onTerminated, children }) {
  const [strikes, setStrikes] = useState(initialStrikes);
  const [max, setMax] = useState(initialMax);
  const [banner, setBanner] = useState(null); // {id, kind, title, text}
  const [stamp, setStamp] = useState(null); // {id, words}
  const [fsLost, setFsLost] = useState(false);
  const last = useRef({}); // throttle info-only events
  const hiddenReported = useRef(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const terminatedRef = useRef(false);

  const report = useCallback(async (type, detail) => {
    if (!active || terminatedRef.current) return;
    const counted = !["copy_attempt", "cut_attempt", "context_menu", "print_attempt"].includes(type);
    if (!counted) { // info events: at most one every 5 s
      const now = Date.now();
      if (now - (last.current[type] || 0) < 5000) return;
      last.current[type] = now;
    }
    if (counted) setStrikes((s) => s + 1); // optimistic; the server value replaces it below
    try {
      const r = await candidate.post("/event", access, { type, detail, stage: stageRef.current });
      setStrikes(r.strikes);
      setMax(r.max_violations);
      if (r.terminated) { terminatedRef.current = true; onTerminated?.(); }
    } catch { /* offline: the local strike count still shows the warning */ }
  }, [active, access, onTerminated]);

  const warn = useCallback((type, detail) => {
    const [title, text] = COPY[type] || ["Warning", detail || ""];
    setBanner({ id: Date.now(), title, text });
  }, []);

  const reportBulk = useCallback((words, where = "answer") => {
    setStamp({ id: Date.now(), words });
    report("bulk_input", `${words} words inserted at once in the ${where}`);
  }, [report]);

  const reportPaste = useCallback((text, where = "page") => {
    const words = countWords(text || "");
    setStamp({ id: Date.now(), words });
    report("paste_detected", `Paste blocked in the ${where}${words ? ` (${words} words)` : ""}`);
  }, [report]);

  useEffect(() => {
    if (!active) return;
    let blurTimer;

    const onVisibility = () => {
      if (document.hidden) {
        hiddenReported.current = true;
        report("tab_switch", "Tab hidden or window minimised");
        warn("tab_switch");
      } else {
        hiddenReported.current = false;
      }
    };
    const onBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hasFocus() && !document.hidden && !hiddenReported.current) {
          hiddenReported.current = true;
          report("focus_lost", "Window lost focus for more than 1.5 s");
          warn("focus_lost");
        }
      }, 1500);
    };
    const onFocus = () => { clearTimeout(blurTimer); if (!document.hidden) hiddenReported.current = false; };
    const onFullscreen = () => {
      if (!document.fullscreenElement && fullscreenSupported()) {
        setFsLost(true);
        report("fullscreen_exit", "Left full screen");
        warn("fullscreen_exit");
      } else setFsLost(false);
    };
    const block = (e) => { e.preventDefault(); e.stopPropagation(); };
    const onCopy = (e) => { block(e); report("copy_attempt", "Copy blocked"); setBanner({ id: Date.now(), kind: "soft", title: "Copying is disabled", text: "Questions and answers can't be copied." }); };
    const onCut = (e) => { block(e); report("cut_attempt", "Cut blocked"); };
    const onPaste = (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      reportPaste(e.clipboardData?.getData("text") || "", e.target?.closest?.(".monaco-editor") ? "code editor" : "answer");
    };
    const onDrop = (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      reportPaste(e.dataTransfer?.getData("text") || "", "page (drag and drop)");
    };
    const onContext = (e) => { block(e); report("context_menu", "Right-click blocked"); };
    const onKey = (e) => {
      const k = (e.key || "").toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const devtools = k === "f12" || (mod && e.shiftKey && ["i", "j", "c"].includes(k)) || (mod && k === "u");
      if (devtools) { block(e); report("devtools_attempt", `Blocked shortcut ${e.ctrlKey ? "Ctrl" : "Cmd"}+${e.shiftKey ? "Shift+" : ""}${k}`); warn("devtools_attempt"); }
      else if (mod && (k === "p" || k === "s")) { block(e); report("print_attempt", `Blocked ${k === "p" ? "print" : "save"} shortcut`); }
      else if (k === "printscreen") { report("print_attempt", "PrintScreen pressed"); }
    };
    const onPrint = () => report("print_attempt", "Print dialog opened");

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("beforeprint", onPrint);
    for (const [n, h] of [["copy", onCopy], ["cut", onCut], ["paste", onPaste], ["drop", onDrop], ["contextmenu", onContext], ["keydown", onKey], ["dragstart", block]]) {
      document.addEventListener(n, h, true);
    }
    return () => {
      clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("beforeprint", onPrint);
      for (const [n, h] of [["copy", onCopy], ["cut", onCut], ["paste", onPaste], ["drop", onDrop], ["contextmenu", onContext], ["keydown", onKey], ["dragstart", block]]) {
        document.removeEventListener(n, h, true);
      }
    };
  }, [active, report, warn, reportPaste]);

  // auto-hide the banner / stamp
  useEffect(() => { if (!banner) return; const t = setTimeout(() => setBanner(null), 5000); return () => clearTimeout(t); }, [banner]);
  useEffect(() => { if (!stamp) return; const t = setTimeout(() => setStamp(null), 3800); return () => clearTimeout(t); }, [stamp]);

  const value = useMemo(() => ({ strikes, max, active, report, reportBulk, reportPaste }), [strikes, max, active, report, reportBulk, reportPaste]);
  const remaining = max > 0 ? Math.max(0, max - strikes) : null;

  return (
    <Ctx.Provider value={value}>
      {children}
      {active && (
        <>
          <AnimatePresence>
            {banner && (
              <motion.div key={banner.id} className={`proctor-banner ${banner.kind || ""}`} role="alert"
                initial={{ y: -80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -80, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}>
                {banner.kind === "soft" ? <Eye size={20} /> : <TriangleAlert size={20} />}
                <div>
                  <strong>{banner.title}</strong>
                  <span>{banner.text}{banner.kind !== "soft" && remaining !== null ? ` Strike ${Math.min(strikes, max)} of ${max}. ${remaining} left before the session ends.` : ""}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {stamp && (
              <motion.div key={stamp.id} className="copied-overlay" role="alert"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.div className="copied-stamp"
                  initial={{ scale: 2.4, rotate: -14, opacity: 0 }} animate={{ scale: 1, rotate: -5, opacity: 1 }}
                  exit={{ scale: 0.8, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 22 }}>
                  <ClipboardX size={54} strokeWidth={1.6} />
                  <h2>Copied</h2>
                  <p>{stamp.words ? `${stamp.words} words arrived at once.` : "Pasted content detected."} It was removed and the event was recorded.</p>
                  {remaining !== null && <b>Strike {Math.min(strikes, max)} of {max}</b>}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {fsLost && (
              <motion.div className="gate" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="gate-card">
                  <ShieldAlert size={40} />
                  <h2>Return to full screen to continue</h2>
                  <p>The test is paused from view until you go back to full screen. The timer keeps running.</p>
                  <button className="btn primary" onClick={() => enterFullscreen()}><Maximize size={18} /> Return to full screen</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </Ctx.Provider>
  );
}
