import { Link } from "react-router-dom";

export function LogoMark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--violet)" />
      <path d="M9 22V10m7 12V10m7 12V14" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export default function Logo({ to = "/" }) {
  return (
    <Link to={to} className="logo" aria-label="InterviewIQ home">
      <LogoMark /> <span>InterviewIQ</span>
    </Link>
  );
}
