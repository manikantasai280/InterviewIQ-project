import { forwardRef } from "react";
import { detectBulkInsert } from "../lib/anticheat";
import { useProctor } from "../lib/proctor";

/**
 * A textarea that rejects any single change adding more than 10 words
 * (a paste, drag-drop, autofill, voice dictation dump...). The change is undone,
 * the "Copied" stamp is shown and the event is reported to the server.
 */
const ProtectedTextarea = forwardRef(function ProtectedTextarea({ value, onChange, ...rest }, ref) {
  const proctor = useProctor();
  const handle = (e) => {
    const next = e.target.value;
    const { bulk, words } = detectBulkInsert(value, next);
    if (bulk && proctor?.active) {
      proctor.reportBulk(words || Math.ceil(next.length / 6), "answer box");
      return; // controlled input: not updating `value` reverts the change
    }
    onChange(next);
  };
  return <textarea ref={ref} {...rest} value={value} onChange={handle} spellCheck="false" autoComplete="off" autoCorrect="off" />;
});
export default ProtectedTextarea;
