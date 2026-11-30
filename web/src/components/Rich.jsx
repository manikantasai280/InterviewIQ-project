// Tiny renderer for problem text: **bold**, `code`, blank line = new paragraph.
export function Inline({ text }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code>
    : p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong>
    : <span key={i}>{p}</span>);
}

export function Rich({ text }) {
  return (text || "").split(/\n\s*\n/).map((para, i) => <p key={i}><Inline text={para} /></p>);
}
