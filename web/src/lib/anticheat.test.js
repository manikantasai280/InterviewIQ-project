import { describe, expect, it } from "vitest";
import { countWords, detectBulkInsert, insertedText } from "./anticheat";

describe("countWords", () => {
  it("counts words and ignores extra whitespace", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   ")).toBe(0);
    expect(countWords("one")).toBe(1);
    expect(countWords("  one   two\nthree\t")).toBe(3);
  });
});

describe("insertedText", () => {
  it("finds text added in the middle, start and end", () => {
    expect(insertedText("hello world", "hello big world")).toBe("big ");
    expect(insertedText("", "abc")).toBe("abc");
    expect(insertedText("abc", "abcdef")).toBe("def");
    expect(insertedText("abc", "xyzabc")).toBe("xyz");
  });
  it("handles deletions and repeated characters", () => {
    expect(insertedText("abcdef", "abef")).toBe("");
    expect(insertedText("aaa", "aaaa")).toBe("a");
  });
  it("treats a replaced selection as just the new text", () => {
    expect(insertedText("the quick fox", "the slow fox")).toBe("slow");
  });
});

describe("detectBulkInsert", () => {
  const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  it("allows normal typing, one character at a time", () => {
    let text = "";
    for (const ch of "I would use a hash map here") {
      const next = text + ch;
      expect(detectBulkInsert(text, next).bulk).toBe(false);
      text = next;
    }
  });
  it("allows exactly 10 words but flags 11", () => {
    expect(detectBulkInsert("", words(10)).bulk).toBe(false);
    const r = detectBulkInsert("", words(11));
    expect(r.bulk).toBe(true);
    expect(r.words).toBe(11);
  });
  it("flags a paste in the middle of existing text", () => {
    const prev = "Start of my answer. End.";
    const next = "Start of my answer. " + words(25) + " End.";
    expect(detectBulkInsert(prev, next).bulk).toBe(true);
  });
  it("flags one huge unbroken token", () => {
    expect(detectBulkInsert("", "x".repeat(300)).bulk).toBe(true);
  });
  it("does not flag deleting a lot of text", () => {
    expect(detectBulkInsert(words(50), words(5)).bulk).toBe(false);
  });
});
