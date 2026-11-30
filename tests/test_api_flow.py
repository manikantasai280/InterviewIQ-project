"""End-to-end API test: interview -> coding round -> proctoring -> recruiter report.

Needs a throwaway PostgreSQL database (it DROPS and recreates all tables!):
    TEST_DATABASE_URL=postgresql+psycopg://user:pw@localhost/interviewiq_test pytest
The Gemini-powered agents are replaced by small fakes, so no API key is used.
"""
import os
import sys
import time
import types
from datetime import datetime, timedelta, timezone

import pytest

TEST_DB = os.environ.get("TEST_DATABASE_URL", "")
if "test" not in TEST_DB:
    pytest.skip("set TEST_DATABASE_URL (a database with 'test' in its name)", allow_module_level=True)

os.environ.update(DATABASE_URL=TEST_DB, SECRET_KEY="test", GEMINI_API_KEY="test",
                  MAX_VIOLATIONS="3", EMAIL_DRY_RUN="true")


def _install_fake_agents():
    class FakeInterview:
        def invoke(self, st):
            st = dict(st)
            h = [dict(x) for x in st["history"]]
            if st.get("answer"):
                h[-1].update(answer=st["answer"], score=7, feedback="ok", evidence="x")
                done = len([x for x in h if x["answer"]]) >= 2
                st.update(history=h, finished=done, skill_results={"python": {"level": 3, "confident": True}})
                if done:
                    return st
            h.append({"skill": "python", "level": 3, "question": f"Question {len(h) + 1}?",
                      "key_points": [], "answer": None, "score": None, "feedback": None, "evidence": None})
            st.update(history=h, next_question=h[-1]["question"], finished=False)
            return st

    m = types.ModuleType("backend.app.agents.interview_agent")
    m.START_LEVEL, m.interview_agent = 3, FakeInterview()
    sys.modules[m.__name__] = m
    m = types.ModuleType("backend.app.agents.scorecard_agent")
    m.build_scorecard = lambda role, hist, res: {
        "overall_percent": 70, "questions_answered": 2, "skills": [], "summary": "s",
        "strengths": ["a"], "weaknesses": ["b"], "recommendation": "hire"}
    sys.modules[m.__name__] = m
    for name, attr in (("jd_agent", "jd_agent"), ("invite_agent", "invite_agent")):
        m = types.ModuleType(f"backend.app.agents.{name}")
        setattr(m, attr, object())
        sys.modules[m.__name__] = m
    m = types.ModuleType("backend.app.services.rag_service")
    m.ingest_job_description = m.retrieve_context = lambda *a, **k: None
    sys.modules[m.__name__] = m


_install_fake_agents()

from fastapi.testclient import TestClient  # noqa: E402

from backend.app.db.database import Base, engine  # noqa: E402
from backend.app.main import app  # noqa: E402

CORRECT_TWO_SUM = """class Solution:
    def twoSum(self, nums, target):
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
"""


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with TestClient(app) as c:  # runs lifespan -> seeds the problem bank
        yield c


@pytest.fixture(scope="module")
def world(client):
    r = client.post("/api/auth/register", json={"email": "r@x.com", "full_name": "R", "password": "password123"})
    assert r.status_code == 201
    tok = client.post("/api/auth/login", data={"username": "r@x.com", "password": "password123"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    iv = client.post("/api/interviews/", headers=h, json={"title": "T", "job_role": "Dev", "skills": "python"}).json()
    probs = client.get("/api/coding/problems", headers=h).json()
    assert len(probs) >= 9
    two = next(p for p in probs if p["slug"] == "two-sum")
    vp = next(p for p in probs if p["slug"] == "valid-parentheses")
    r = client.put(f"/api/interviews/{iv['id']}/coding", headers=h, json={"problem_ids": [two["id"], vp["id"]]})
    assert r.status_code == 200
    when = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    invs = client.post(f"/api/interviews/{iv['id']}/invitations/", headers=h,
                       json={"emails": ["a@x.com", "b@x.com"], "scheduled_at": when}).json()
    codes = {i["candidate_email"]: i["access_code"] for i in invs}
    acc = lambda who: {"interview_id": iv["id"], "access_code": codes[who]}  # noqa: E731
    return dict(h=h, iv=iv, acc=acc, two=two, vp=vp)


def test_send_invitations_reports_smtp_failures(client, world, monkeypatch):
    from backend.app.api import invitations as invitations_api

    def fake_send(**kwargs):
        if kwargs["to_email"] == "a@x.com":
            raise RuntimeError("SMTP authentication failed")

    monkeypatch.setattr(invitations_api, "send_invitation_email", fake_send)
    monkeypatch.setattr(invitations_api.settings, "email_dry_run", False)

    response = client.post(
        f"/api/interviews/{world['iv']['id']}/invitations/send",
        headers=world["h"],
    )
    assert response.status_code == 200
    result = response.json()
    assert result["sent"] == ["b@x.com"]
    assert result["failed"] == ["a@x.com: SMTP authentication failed"]
    rows = client.get(
        f"/api/interviews/{world['iv']['id']}/invitations/",
        headers=world["h"],
    ).json()
    assert {row["candidate_email"]: row["email_sent"] for row in rows} == {
        "a@x.com": False,
        "b@x.com": True,
    }


def test_wrong_code_and_early_coding_blocked(client, world):
    assert client.post("/api/candidate/status", json={"interview_id": world["iv"]["id"], "access_code": "nope"}).status_code == 404
    a = world["acc"]("a@x.com")
    s = client.post("/api/candidate/status", json=a).json()
    assert s["status"] == "ready" and s["has_coding"] is True
    assert client.post("/api/candidate/coding/problems", json=a).status_code == 403


def test_full_candidate_journey(client, world):
    a = world["acc"]("a@x.com")
    st = client.post("/api/candidate/start", json=a).json()
    assert st["stage"] == "in_progress" and st["question_number"] == 1 and st["seconds_left"] > 3000
    # resume after refresh returns the same question
    assert client.post("/api/candidate/start", json=a).json()["question"] == st["question"]
    r = client.post("/api/candidate/answer", json={**a, "answer": "first"}).json()
    assert r["stage"] == "in_progress" and r["question_number"] == 2
    r = client.post("/api/candidate/answer", json={**a, "answer": "second"}).json()
    assert r["stage"] == "coding"
    assert client.post("/api/candidate/status", json=a).json()["status"] == "coding"

    cp = client.post("/api/candidate/coding/problems", json=a).json()
    assert [p["title"] for p in cp["problems"]] == ["Two Sum", "Valid Parentheses"]
    two = cp["problems"][0]
    assert len(two["samples"]) == 3 and two["total_tests"] > 3
    assert "reference" not in str(cp).lower()
    assert {l["id"] for l in cp["languages"]} >= {"python"}

    base = {**a, "problem_id": two["id"], "language": "python"}
    r = client.post("/api/candidate/coding/run", json={**base, "code": CORRECT_TWO_SUM}).json()
    assert r["verdict"] == "Accepted" and r["total"] == 3
    time.sleep(1.1)
    r = client.post("/api/candidate/coding/run", json={**base, "code": CORRECT_TWO_SUM, "custom_input": [[1, 2, 3], 5]}).json()
    assert r["ok"] and r["output"] == [1, 2]
    time.sleep(1.1)
    bad = client.post("/api/candidate/coding/submit", json={**base, "code": "class Solution:\n def twoSum(self,n,t): return [0,0]"}).json()
    assert bad["verdict"] == "Wrong Answer" and bad["passed"] < bad["total"]
    hidden = [x for x in bad["results"] if x["hidden"]]
    assert hidden and all("expected" not in x for x in hidden)
    time.sleep(1.1)
    good = client.post("/api/candidate/coding/submit", json={**base, "code": CORRECT_TWO_SUM}).json()
    assert good["verdict"] == "Accepted" and good["passed"] == good["total"]
    time.sleep(1.1)
    assert client.post("/api/candidate/coding/run", json={**base, "code": "x", "language": "cobol"}).status_code == 422
    # throttle
    assert client.post("/api/candidate/coding/run", json={**base, "code": CORRECT_TWO_SUM}).status_code == 200
    assert client.post("/api/candidate/coding/run", json={**base, "code": CORRECT_TWO_SUM}).status_code == 429
    # problem that is not in this round
    assert client.post("/api/candidate/coding/run", json={**base, "problem_id": 99999, "code": "x"}).status_code == 404
    # reload keeps submissions + code
    cp2 = client.post("/api/candidate/coding/problems", json=a).json()
    assert len(cp2["submissions"]) == 2 and cp2["last_code"][str(two["id"])]["python"] == CORRECT_TWO_SUM

    assert client.post("/api/candidate/coding/finish", json=a).json()["stage"] == "completed"
    assert client.post("/api/candidate/coding/problems", json=a).status_code == 403


def test_proctoring_strikes_and_termination(client, world):
    b = world["acc"]("b@x.com")
    # events before the session exists are ignored
    assert client.post("/api/candidate/event", json={**b, "type": "tab_switch"}).json()["strikes"] == 0
    client.post("/api/candidate/start", json=b)
    assert client.post("/api/candidate/event", json={**b, "type": "bogus"}).status_code == 422
    r = client.post("/api/candidate/event", json={**b, "type": "copy_attempt"}).json()
    assert r["strikes"] == 0                                    # info only
    r = client.post("/api/candidate/event", json={**b, "type": "bulk_input", "detail": "23 words"}).json()
    assert r["strikes"] == 1 and not r["terminated"]
    r = client.post("/api/candidate/event", json={**b, "type": "tab_switch"}).json()
    assert r["strikes"] == 1                                    # burst within 1s is de-duplicated
    time.sleep(1.1)
    assert client.post("/api/candidate/event", json={**b, "type": "tab_switch"}).json()["strikes"] == 2
    time.sleep(1.1)
    r = client.post("/api/candidate/event", json={**b, "type": "paste_detected"}).json()
    assert r["strikes"] == 3 and r["terminated"] is True
    assert client.post("/api/candidate/status", json=b).json()["status"] == "terminated"
    assert client.post("/api/candidate/answer", json={**b, "answer": "hi"}).json()["stage"] == "terminated"
    assert client.post("/api/candidate/coding/problems", json=b).status_code == 403


def test_recruiter_results_report(client, world):
    rows = client.get(f"/api/interviews/{world['iv']['id']}/results/", headers=world["h"]).json()
    by = {r["email"]: r for r in rows}
    a, b = by["a@x.com"], by["b@x.com"]
    assert a["status"] == "completed" and a["integrity"]["risk"] == "clean"
    assert a["coding"]["finished"] and a["coding"]["score_percent"] == 50  # 1 of 2 problems solved
    two = next(p for p in a["coding"]["problems"] if p["title"] == "Two Sum")
    assert two["verdict"] == "Accepted" and two["attempts"] == 2 and "class Solution" in two["code"]
    assert b["status"] == "terminated" and b["integrity"]["terminated"] and b["integrity"]["strikes"] == 3
    assert b["integrity"]["counts"]["bulk_input"] == 1 and b["scorecard"] is None  # nothing answered yet


def test_other_recruiter_cannot_touch_round(client, world):
    client.post("/api/auth/register", json={"email": "o@x.com", "full_name": "O", "password": "password123"})
    tok = client.post("/api/auth/login", data={"username": "o@x.com", "password": "password123"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    assert client.get(f"/api/interviews/{world['iv']['id']}/coding", headers=h).status_code == 404
    assert client.get(f"/api/interviews/{world['iv']['id']}/results/", headers=h).status_code == 404
    assert client.get("/api/coding/problems").status_code == 401
