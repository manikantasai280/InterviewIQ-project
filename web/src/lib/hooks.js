import { useEffect, useRef, useState } from "react";

/** Seconds remaining until a deadline that is set when `seconds` changes. */
export function useCountdown(seconds) {
  const deadline = useRef(Date.now() + (seconds ?? 0) * 1000);
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    if (seconds == null) return;
    deadline.current = Date.now() + seconds * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((deadline.current - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [seconds]);
  return left;
}

export const fmtClock = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
};
