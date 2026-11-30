// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@monaco-editor/react", () => ({
  default: ({ defaultValue, onChange, path }) => <textarea data-testid="monaco" data-path={path} defaultValue={defaultValue} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {} , set: () => true });
window.scrollTo = () => {};

import { ToastProvider } from "../components/Toast";
import { ProctorProvider } from "../lib/proctor";
import Landing from "./Landing";
import RecruiterAuth from "./RecruiterAuth";
import Candidate from "./Candidate";
import CodingRound from "./candidate/CodingRound";
import Results from "./recruiter/Results";
import CodingRoundBuilder from "./recruiter/CodingRoundBuilder";

const wrap = (ui, path = "/") => render(<MemoryRouter initialEntries={[path]}><ToastProvider>{ui}</ToastProvider></MemoryRouter>);
const json = (data, ok = true, status = 200) => ({ ok, status, json: async () => data });
afterEach(cleanup);

const PROBLEM = { id: 7, title: "Two Sum", difficulty: "Easy", tags: ["Array"], description: "Find `two` numbers.\n\nSecond **para**.",
  examples: [{ input: "nums = [2,7], target = 9", output: "[0,1]", explanation: "yes" }], constraints: ["2 <= n <= 10^4"], function_name: "twoSum",
  starter_code: { python: "class Solution:\n    def twoSum(self, nums: List[int], target: int):\n        pass\n", javascript: "function twoSum(nums, target) {}" },
  samples: [{ input: [[2, 7], 9], expected: [0, 1] }], total_tests: 5 };

describe("pages render", () => {
  it("landing", () => { wrap(<Landing />); expect(screen.getByText(/Run the whole technical round/)).toBeTruthy(); expect(screen.getByText("Integrity monitor")).toBeTruthy(); });
  it("recruiter auth toggles to register", () => { wrap(<RecruiterAuth onLoggedIn={() => {}} />); fireEvent.click(screen.getByRole("tab", { name: "Create account" })); expect(screen.getByText("Full name")).toBeTruthy(); });
  it("candidate access form prefilled from the invite link, then lobby", async () => {
    globalThis.fetch = vi.fn(async (url) => url.includes("/status") ? json({ status: "ready", has_coding: true, coding_minutes: 45, problem_count: 2, strikes: 0, max_violations: 3 }) : json({ status: "healthy" }));
    wrap(<Candidate />, "/candidate?id=5&code=abc123");
    await waitFor(() => expect(screen.getByText("Ready when you are")).toBeTruthy());
    expect(screen.getByText(/followed by a 45-minute coding round/)).toBeTruthy();
    const begin = screen.getByRole("button", { name: /Enter secure mode and begin/ });
    expect(begin.disabled).toBe(true);                       // consent needed first
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(begin.disabled).toBe(false));
  });
  it("candidate lobby counts down while waiting", async () => {
    globalThis.fetch = vi.fn(async (url) => url.includes("/status") ? json({ status: "waiting", seconds_until_start: 3725, strikes: 0, max_violations: 3 }) : json({}));
    wrap(<Candidate />, "/candidate?id=5&code=abc");
    await waitFor(() => expect(screen.getByText("Your interview starts soon")).toBeTruthy());
    expect(screen.getByText("1:02:05")).toBeTruthy();
  });
  it("candidate terminated status", async () => {
    globalThis.fetch = vi.fn(async () => json({ status: "terminated", reason: "Too many strikes" }));
    wrap(<Candidate />, "/candidate?id=5&code=abc");
    await waitFor(() => expect(screen.getByText("This session has ended")).toBeTruthy());
  });
});

describe("coding round", () => {
  let calls;
  beforeEach(() => {
    calls = [];
    globalThis.fetch = vi.fn(async (url, opts) => {
      const body = JSON.parse(opts.body); calls.push([url, body]);
      if (url.endsWith("/coding/run")) return json({ mode: "samples", verdict: "Wrong Answer", passed: 0, total: 1, runtime_ms: null, results: [{ case: 1, hidden: false, passed: false, input: [[2, 7], 9], expected: [0, 1], actual: [1, 1], stdout: "" }] });
      if (url.endsWith("/coding/submit")) return json({ mode: "submit", verdict: "Accepted", passed: 5, total: 5, runtime_ms: 12, results: [1, 2, 3, 4, 5].map((c) => ({ case: c, hidden: c > 1, passed: true })), submission: { id: 1, problem_id: 7, language: "python", verdict: "Accepted", passed: 5, total: 5, runtime_ms: 12, at: new Date().toISOString() } });
      if (url.endsWith("/coding/finish")) return json({ stage: "completed" });
      return json({ strikes: 0, max_violations: 3, terminated: false });
    });
  });
  const data = { seconds_left: 2700, languages: [{ id: "python", label: "Python 3", monaco: "python" }, { id: "javascript", label: "JavaScript (Node)", monaco: "javascript" }], problems: [PROBLEM, { ...PROBLEM, id: 8, title: "Valid Parentheses" }], submissions: [], last_code: {} };
  const mount = (onFinished = () => {}) => wrap(<ProctorProvider access={{ interview_id: 1, access_code: "x" }} active stage="coding"><CodingRound access={{ interview_id: 1, access_code: "x" }} data={data} onFinished={onFinished} /></ProctorProvider>);

  it("shows the problem, runs samples, submits, switches problem and language", async () => {
    mount();
    expect(screen.getByText("1. Two Sum")).toBeTruthy();
    expect(screen.getByText("Example 1")).toBeTruthy();
    expect(screen.getByTestId("monaco").dataset.path).toBe("p7.python");

    fireEvent.click(screen.getByRole("button", { name: /Run/ }));
    await waitFor(() => expect(screen.getByText("Wrong Answer")).toBeTruthy());
    expect(screen.getByText("Failed on test 1")).toBeTruthy();
    expect(calls.at(-1)[1]).toMatchObject({ problem_id: 7, language: "python" });

    fireEvent.click(screen.getByRole("button", { name: /Submit/ }));
    await waitFor(() => expect(screen.getByText("Accepted")).toBeTruthy());
    expect(screen.getByText("5/5 tests passed · 12 ms")).toBeTruthy();

    fireEvent.click(screen.getByText(/Submissions \(1\)/));
    expect(screen.getByText("python")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "javascript" } });
    expect(screen.getByTestId("monaco").dataset.path).toBe("p7.javascript");
    fireEvent.click(screen.getByRole("tab", { name: /Valid Parentheses/ }));
    fireEvent.click(screen.getByText("Description"));
    expect(screen.getByText("2. Valid Parentheses")).toBeTruthy();
  });

  it("custom input must be a JSON array", async () => {
    mount();
    fireEvent.click(screen.getByText("Custom"));
    fireEvent.change(screen.getByLabelText("Custom input"), { target: { value: "not json" } });
    fireEvent.click(screen.getByRole("button", { name: /Run/ }));
    await waitFor(() => expect(screen.getByText(/must be a JSON array/)).toBeTruthy());
    expect(calls.filter(([u]) => u.endsWith("/coding/run"))).toHaveLength(0);
  });

  it("finish asks for confirmation, then calls the server", async () => {
    const done = vi.fn(); mount(done);
    fireEvent.click(screen.getByRole("button", { name: /Finish$/ }));
    expect(screen.getByText("Finish the coding round?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish and submit" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls.some(([u]) => u.endsWith("/coding/finish"))).toBe(true);
  });
});

describe("recruiter views", () => {
  it("results shows scores, integrity risk and the event log", async () => {
    const row = { invitation_id: 1, email: "ada@x.com", status: "terminated",
      scorecard: { overall_percent: 72, summary: "Solid.", strengths: ["APIs"], weaknesses: ["Testing"], recommendation: "hire", skills: [{ skill: "Python", average_score: 7.5 }] },
      coding: { score_percent: 50, finished: true, problems: [{ problem_id: 1, title: "Two Sum", difficulty: "Easy", attempts: 2, verdict: "Accepted", passed: 5, total: 5, runtime_ms: 20, language: "python", code: "class Solution: pass" }] },
      integrity: { strikes: 3, max_violations: 3, risk: "terminated", terminated: true, reason: "Limit reached", counts: {}, events: [{ type: "bulk_input", detail: "23 words", counted: true, stage: "interview", at: new Date().toISOString() }] } };
    globalThis.fetch = vi.fn(async () => json([row]));
    localStorage.setItem("iq_token", "t");
    wrap(<Results iv={{ id: 1, title: "T" }} />);
    await waitFor(() => expect(screen.getByText("ada@x.com")).toBeTruthy());
    expect(screen.getByText("Session ended")).toBeTruthy();
    fireEvent.click(screen.getByText("ada@x.com"));
    await waitFor(() => expect(screen.getByText("Copied text (10+ words at once)")).toBeTruthy());
    fireEvent.click(screen.getByText("View code"));
    expect(screen.getByText(/class Solution: pass/)).toBeTruthy();
  });

  it("coding builder lists the bank and saves a selection", async () => {
    const bank = [{ id: 1, slug: "a", title: "Two Sum", difficulty: "Easy", tags: ["Array"], source: "builtin", description: "d", examples: [], constraints: [], test_count: 7 }];
    const put = vi.fn();
    globalThis.fetch = vi.fn(async (url, opts) => { if (opts?.method === "PUT") { put(JSON.parse(opts.body)); return json({}); } return url.includes("/interviews/") ? json({ problem_ids: [] }) : json(bank); });
    wrap(<CodingRoundBuilder iv={{ id: 4, title: "T" }} />);
    await waitFor(() => expect(screen.getByText("Two Sum")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Add Two Sum"));
    fireEvent.click(screen.getByRole("button", { name: /Save coding round/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ problem_ids: [1] }));
  });
});
