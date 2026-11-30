import { useEffect } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";

export function AnimatedNumber({ value, duration = 1.1, suffix = "" }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v) + suffix);
  useEffect(() => { const c = animate(mv, value, { duration, ease: "easeOut" }); return c.stop; }, [value]);
  return <motion.span>{text}</motion.span>;
}

export default function ScoreRing({ value = 0, label, size = 96, color = "var(--violet)" }) {
  const r = (size - 12) / 2, c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${value}%`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 1.2, ease: "easeOut" }} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="ring-num"><AnimatedNumber value={value} suffix="%" /></div>
      {label && <div className="ring-label">{label}</div>}
    </div>
  );
}
