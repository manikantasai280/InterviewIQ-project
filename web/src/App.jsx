import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { auth } from "./lib/api";
import Landing from "./pages/Landing";
import RecruiterAuth from "./pages/RecruiterAuth";
import Recruiter from "./pages/Recruiter";
import Candidate from "./pages/Candidate";

function RecruiterGate() {
  const [authed, setAuthed] = useState(!!auth.token);
  useEffect(() => {
    const out = () => setAuthed(false);
    window.addEventListener("iq:logout", out);
    return () => window.removeEventListener("iq:logout", out);
  }, []);
  return authed ? <Recruiter onLogout={() => setAuthed(false)} /> : <RecruiterAuth onLoggedIn={() => setAuthed(true)} />;
}

export default function App() {
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <AnimatePresence mode="wait">
      <motion.div key={loc.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
        <Routes location={loc}>
          <Route path="/" element={<Landing />} />
          <Route path="/recruiter" element={<RecruiterGate />} />
          <Route path="/candidate" element={<Candidate />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}
