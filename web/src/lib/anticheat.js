// Pure helpers for paste / bulk-input detection (unit-tested in anticheat.test.js)

export const MAX_WORDS_AT_ONCE = 10; // more than this in ONE input event counts as "copied"
export const MAX_CHARS_AT_ONCE = 120; // a single unbroken token that long can't be typed either

export const countWords = (s) => {
  const t = (s || "").trim();
  return t ? t.split(/\s+/).length : 0;
};

/** The text that appeared between two versions of a field (common prefix/suffix removed). */
export function insertedText(prev, next) {
  const max = Math.min(prev.length, next.length);
  let start = 0;
  while (start < max && prev[start] === next[start]) start++;
  let end = 0;
  while (end < max - start && prev[prev.length - 1 - end] === next[next.length - 1 - end]) end++;
  return next.slice(start, next.length - end);
}

/** Did this single change add more than 10 words at once? */
export function detectBulkInsert(prev, next, limit = MAX_WORDS_AT_ONCE) {
  const inserted = insertedText(prev, next);
  const words = countWords(inserted);
  return { bulk: words > limit || inserted.length > MAX_CHARS_AT_ONCE, words, chars: inserted.length };
}
