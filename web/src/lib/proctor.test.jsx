// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ProctorProvider } from "./proctor";
import ProtectedTextarea from "../components/ProtectedTextarea";

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
let calls;

beforeEach(() => {
  calls = [];
  let strikes = 0;
  globalThis.fetch = vi.fn(async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    if (!["copy_attempt", "context_menu"].includes(body.type)) strikes += 1;
    return { ok: true, status: 200, json: async () => ({ strikes, max_violations: 3, terminated: strikes >= 3 }) };
  });
  document.documentElement.requestFullscreen = undefined;
});
afterEach(cleanup);

function Box() {
  const [v, setV] = useState("");
  return <ProtectedTextarea aria-label="answer" value={v} onChange={setV} />;
}
const mount = (props = {}) =>
  render(
    <ProctorProvider access={{ interview_id: 1, access_code: "x" }} active stage="interview" onTerminated={props.onTerminated}>
      <Box />
    </ProctorProvider>
  );
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });

describe("proctoring", () => {
  it("lets normal typing through without any event", async () => {
    mount();
    const box = screen.getByLabelText("answer");
    fireEvent.change(box, { target: { value: "I would profile first" } });
    await flush();
    expect(box.value).toBe("I would profile first");
    expect(calls).toHaveLength(0);
  });

  it("rejects 11+ words arriving at once, shows COPIED and reports bulk_input", async () => {
    mount();
    const box = screen.getByLabelText("answer");
    fireEvent.change(box, { target: { value: words(14) } });
    await flush();
    expect(box.value).toBe("");                       // change was undone
    expect(screen.getByText("Copied")).toBeTruthy();  // the stamp
    expect(calls.map((c) => c.type)).toEqual(["bulk_input"]);
    expect(calls[0].detail).toContain("14 words");
  });

  it("accepts exactly 10 words", async () => {
    mount();
    const box = screen.getByLabelText("answer");
    fireEvent.change(box, { target: { value: words(10) } });
    await flush();
    expect(box.value).toBe(words(10));
    expect(calls).toHaveLength(0);
  });

  it("blocks a paste event and reports paste_detected with the word count", async () => {
    mount();
    const ev = new Event("paste", { bubbles: true, cancelable: true });
    ev.clipboardData = { getData: () => words(30) };
    await act(async () => { screen.getByLabelText("answer").dispatchEvent(ev); });
    await flush();
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.getByText("Copied")).toBeTruthy();
    expect(calls[0]).toMatchObject({ type: "paste_detected" });
    expect(calls[0].detail).toContain("30 words");
  });

  it("reports a tab switch when the page becomes hidden", async () => {
    mount();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    expect(calls.map((c) => c.type)).toEqual(["tab_switch"]);
    expect(screen.getByText("Tab switch detected")).toBeTruthy();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  });

  it("blocks copy and dev-tools shortcuts", async () => {
    mount();
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    await act(async () => { document.body.dispatchEvent(copy); });
    expect(copy.defaultPrevented).toBe(true);
    const f12 = new KeyboardEvent("keydown", { key: "F12", bubbles: true, cancelable: true });
    await act(async () => { document.body.dispatchEvent(f12); });
    await flush();
    expect(f12.defaultPrevented).toBe(true);
    expect(calls.map((c) => c.type)).toEqual(["copy_attempt", "devtools_attempt"]);
  });

  it("calls onTerminated when the server ends the session", async () => {
    const onTerminated = vi.fn();
    mount({ onTerminated });
    const box = screen.getByLabelText("answer");
    for (let i = 0; i < 3; i++) { fireEvent.change(box, { target: { value: words(12) } }); await flush(); }
    expect(onTerminated).toHaveBeenCalledTimes(1);
  });

  it("does nothing when not active (e.g. on the lobby)", async () => {
    render(
      <ProctorProvider access={{ interview_id: 1, access_code: "x" }} active={false} stage="interview">
        <Box />
      </ProctorProvider>
    );
    const box = screen.getByLabelText("answer");
    fireEvent.change(box, { target: { value: words(20) } });
    await flush();
    expect(calls).toHaveLength(0);
  });
});
