import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.agents.interview_agent import START_LEVEL, interview_agent
from backend.app.agents.scorecard_agent import build_scorecard
from backend.app.core.config import settings
from backend.app.db.database import get_db
from backend.app.models.coding import (
    CodingProblem,
    CodingSubmission,
    InterviewProblem,
    ProctorEvent,
)
from backend.app.models.interview import Interview
from backend.app.models.interview_session import InterviewSession
from backend.app.models.invitation import Invitation
from backend.app.services import code_runner

router = APIRouter(prefix="/candidate", tags=["candidate"])

TIME_LIMIT_MINUTES = 60  # after this, the agent wraps up the interview
GRACE_SECONDS = 30       # network slack when the coding timer ends

# Events the browser may report. True = costs the candidate one strike.
EVENT_TYPES = {
    "tab_switch": True,      # tab hidden / window minimised
    "focus_lost": True,      # window lost focus for more than ~1.5 s
    "fullscreen_exit": True,
    "paste_detected": True,  # a paste was attempted
    "bulk_input": True,      # more than 10 words appeared in one input event
    "devtools_attempt": True,
    "copy_attempt": False,
    "cut_attempt": False,
    "context_menu": False,
    "print_attempt": False,
}


class Access(BaseModel):
    interview_id: int
    access_code: str


class AnswerIn(Access):
    answer: str


class EventIn(Access):
    type: str
    detail: str | None = Field(default=None, max_length=500)
    stage: str | None = Field(default=None, max_length=20)


class CodeIn(Access):
    problem_id: int
    language: str
    code: str
    custom_input: list | None = None


# ------------------------------------------------------------------ helpers --

def _get_invitation(data: Access, db: Session) -> Invitation:
    inv = db.scalar(
        select(Invitation).where(
            Invitation.interview_id == data.interview_id,
            Invitation.access_code == data.access_code,
        )
    )
    if inv is None:  # same message for a wrong ID or a wrong code
        raise HTTPException(404, "Invalid interview ID or access code.")
    return inv


def _get_session(inv: Invitation, db: Session):
    return db.scalar(
        select(InterviewSession).where(InterviewSession.invitation_id == inv.id)
    )


def _pending(state: dict):
    """The unanswered question: text, its number (1-based) and its skill."""
    history = state["history"]
    for i in range(len(history) - 1, -1, -1):
        if history[i]["answer"] is None:
            return {"question": history[i]["question"], "question_number": i + 1,
                    "skill": history[i]["skill"]}
    return {"question": None, "question_number": len(history), "skill": None}


def _round_problems(inv: Invitation, db: Session) -> list[CodingProblem]:
    return list(db.scalars(
        select(CodingProblem)
        .join(InterviewProblem, InterviewProblem.problem_id == CodingProblem.id)
        .where(InterviewProblem.interview_id == inv.interview_id)
        .order_by(InterviewProblem.position)
    ))


def _has_coding(inv: Invitation, db: Session) -> bool:
    return db.scalar(
        select(func.count()).select_from(InterviewProblem)
        .where(InterviewProblem.interview_id == inv.interview_id)
    ) > 0


def _strikes(inv: Invitation, db: Session) -> int:
    return db.scalar(
        select(func.count()).select_from(ProctorEvent)
        .where(ProctorEvent.invitation_id == inv.id, ProctorEvent.counted.is_(True))
    ) or 0


def _stage_after_interview(inv: Invitation, session: InterviewSession, db: Session) -> str:
    if session.terminated:
        return "terminated"
    if _has_coding(inv, db) and session.coding_finished_at is None:
        return "coding"
    return "completed"


def _stage(inv: Invitation, session, db: Session) -> str:
    if session is None:
        return "waiting" if inv.scheduled_at > datetime.now(timezone.utc) else "ready"
    if session.terminated:
        return "terminated"
    if session.status != "completed":
        return "in_progress"
    return _stage_after_interview(inv, session, db)


def _interview_seconds_left(session: InterviewSession) -> int:
    elapsed = (datetime.now(timezone.utc) - session.created_at).total_seconds()
    return max(0, int(TIME_LIMIT_MINUTES * 60 - elapsed))


def _coding_deadline(session: InterviewSession) -> datetime | None:
    if session.coding_started_at is None:
        return None
    return session.coding_started_at + timedelta(minutes=settings.coding_time_limit_minutes)


def _coding_seconds_left(session: InterviewSession) -> int:
    deadline = _coding_deadline(session)
    if deadline is None:
        return settings.coding_time_limit_minutes * 60
    return max(0, int((deadline - datetime.now(timezone.utc)).total_seconds()))


def _proctor_info(inv: Invitation, db: Session) -> dict:
    return {"max_violations": settings.max_violations, "strikes": _strikes(inv, db)}


def _terminate(inv: Invitation, session: InterviewSession, db: Session, reason: str):
    """End the whole session for integrity reasons, keeping whatever was answered."""
    session.terminated = True
    session.terminated_reason = reason[:255]
    session.status = "completed"
    now = datetime.now(timezone.utc)
    session.coding_finished_at = session.coding_finished_at or now
    inv.status = "terminated"
    answered = [h for h in session.state.get("history", []) if h.get("score") is not None]
    if answered and session.scorecard is None:
        try:
            interview = db.get(Interview, inv.interview_id)
            session.scorecard = build_scorecard(
                interview.job_role, session.state["history"], session.state.get("skill_results", {})
            )
        except Exception:
            session.scorecard = None
    db.commit()


# --------------------------------------------------------- interview round --

@router.post("/status")
def interview_status(data: Access, db: Session = Depends(get_db)):
    inv = _get_invitation(data, db)
    session = _get_session(inv, db)
    stage = _stage(inv, session, db)
    out = {"status": stage, "has_coding": _has_coding(inv, db),
           "problem_count": len(_round_problems(inv, db)),
           "coding_minutes": settings.coding_time_limit_minutes,
           **_proctor_info(inv, db)}
    if stage == "waiting":
        out["seconds_until_start"] = int((inv.scheduled_at - datetime.now(timezone.utc)).total_seconds())
    if session and stage == "terminated":
        out["reason"] = session.terminated_reason
    return out


@router.post("/start")
def start_interview(data: Access, db: Session = Depends(get_db)):
    inv = _get_invitation(data, db)
    now = datetime.now(timezone.utc)
    if inv.scheduled_at > now:
        raise HTTPException(
            403, f"Not started yet. Starts in {int((inv.scheduled_at - now).total_seconds())} seconds."
        )

    session = _get_session(inv, db)
    proctor = _proctor_info(inv, db)
    if session:  # resume, e.g. after a page refresh
        stage = _stage(inv, session, db)
        if stage != "in_progress":
            return {"stage": stage, **proctor}
        return {"stage": "in_progress", **_pending(session.state),
                "seconds_left": _interview_seconds_left(session), **proctor}

    interview = db.get(Interview, inv.interview_id)
    skills = [s.strip() for s in interview.skills.split(",") if s.strip()]
    if not skills:
        raise HTTPException(400, "This interview has no skills yet.")

    result = interview_agent.invoke(
        {
            "job_role": interview.job_role, "skills": skills, "skill_index": 0,
            "level": START_LEVEL, "history": [], "skill_results": {},
            "answer": None, "action": "", "finish": False, "time_up": False,
            "next_question": "", "finished": False, "review": {},
            "critic_note": "", "critic_agrees": True, "corrected_score": 0,
            "review_round": 0,
        }
    )
    session = InterviewSession(invitation_id=inv.id, state=result)
    db.add(session)
    inv.status = "started"
    db.commit()
    db.refresh(session)
    return {"stage": "in_progress", **_pending(result),
            "seconds_left": _interview_seconds_left(session), **proctor}


@router.post("/answer")
def submit_answer(data: AnswerIn, db: Session = Depends(get_db)):
    inv = _get_invitation(data, db)
    session = _get_session(inv, db)
    if session is None:
        raise HTTPException(400, "Interview has not been started.")
    if session.terminated:
        return {"stage": "terminated"}
    if session.status == "completed":
        return {"stage": _stage_after_interview(inv, session, db)}
    if not data.answer.strip():
        raise HTTPException(422, "Answer cannot be empty.")

    state = dict(session.state)
    state["answer"] = data.answer
    elapsed = (datetime.now(timezone.utc) - session.created_at).total_seconds() / 60
    state["time_up"] = elapsed > TIME_LIMIT_MINUTES

    result = interview_agent.invoke(state)
    result["answer"] = None
    session.state = result  # assigning a new dict is what makes SQLAlchemy save it
    if result["finished"]:
        session.status = "completed"
        try:
            interview = db.get(Interview, inv.interview_id)
            session.scorecard = build_scorecard(
                interview.job_role, result["history"], result["skill_results"]
            )
        except Exception:
            # Never lose a finished interview because the report failed.
            session.scorecard = None
        inv.status = "coding" if _has_coding(inv, db) else "completed"
    db.commit()

    if result["finished"]:
        return {"stage": _stage_after_interview(inv, session, db)}
    return {"stage": "in_progress", **_pending(result),
            "seconds_left": _interview_seconds_left(session)}


# ---------------------------------------------------------------- proctoring --

@router.post("/event")
def report_event(data: EventIn, db: Session = Depends(get_db)):
    if data.type not in EVENT_TYPES:
        raise HTTPException(422, "Unknown event type.")
    inv = _get_invitation(data, db)
    session = _get_session(inv, db)
    max_v = settings.max_violations
    if session is None:  # nothing to protect before the session starts
        return {"strikes": 0, "max_violations": max_v, "terminated": False}
    if session.terminated:
        return {"strikes": _strikes(inv, db), "max_violations": max_v, "terminated": True}

    counted = EVENT_TYPES[data.type]
    # Ignore a burst of identical counted events (e.g. blur + visibilitychange fire together)
    if counted:
        last = db.scalar(
            select(ProctorEvent).where(ProctorEvent.invitation_id == inv.id, ProctorEvent.counted.is_(True))
            .order_by(ProctorEvent.id.desc()).limit(1)
        )
        if last and (datetime.now(timezone.utc) - last.created_at).total_seconds() < 1.0:
            counted = False
    db.add(ProctorEvent(invitation_id=inv.id, event_type=data.type, detail=data.detail,
                        counted=counted, stage=data.stage))
    db.commit()

    strikes = _strikes(inv, db)
    terminated = False
    if max_v > 0 and strikes >= max_v:
        _terminate(inv, session, db, f"Integrity violations reached the limit ({strikes}/{max_v}).")
        terminated = True
    return {"strikes": strikes, "max_violations": max_v, "terminated": terminated}


# --------------------------------------------------------------- coding round --

_last_run: dict[int, float] = {}  # invitation id -> time of last run (simple throttle)


def _coding_guard(data: Access, db: Session):
    inv = _get_invitation(data, db)
    session = _get_session(inv, db)
    if session is None or session.status != "completed" or session.terminated:
        raise HTTPException(403, "The coding round is not available.")
    if session.coding_finished_at is not None:
        raise HTTPException(403, "The coding round is already finished.")
    problems = _round_problems(inv, db)
    if not problems:
        raise HTTPException(404, "This interview has no coding round.")
    deadline = _coding_deadline(session)
    if deadline and datetime.now(timezone.utc) > deadline + timedelta(seconds=GRACE_SECONDS):
        session.coding_finished_at = datetime.now(timezone.utc)
        inv.status = "completed"
        db.commit()
        raise HTTPException(403, "Time is up. The coding round has ended.")
    return inv, session, problems


def _pick_problem(problems: list[CodingProblem], problem_id: int) -> CodingProblem:
    for p in problems:
        if p.id == problem_id:
            return p
    raise HTTPException(404, "That problem is not part of this round.")


def _brief(s: CodingSubmission) -> dict:
    return {"id": s.id, "problem_id": s.problem_id, "language": s.language, "verdict": s.verdict,
            "passed": s.passed, "total": s.total, "runtime_ms": s.runtime_ms,
            "at": s.created_at.isoformat()}


@router.post("/coding/problems")
def coding_problems(data: Access, db: Session = Depends(get_db)):
    inv, session, problems = _coding_guard(data, db)
    if session.coding_started_at is None:
        session.coding_started_at = datetime.now(timezone.utc)
        db.commit()
    subs = list(db.scalars(
        select(CodingSubmission).where(CodingSubmission.invitation_id == inv.id)
        .order_by(CodingSubmission.id.desc())
    ))
    last_code: dict = {}
    for s in reversed(subs):  # oldest first, so the newest wins
        last_code.setdefault(str(s.problem_id), {})[s.language] = s.code
    return {
        "seconds_left": _coding_seconds_left(session),
        "languages": code_runner.available_languages(),
        "problems": [
            {
                "id": p.id, "title": p.title, "difficulty": p.difficulty, "tags": p.tags,
                "description": p.description, "examples": p.examples, "constraints": p.constraints,
                "function_name": p.function_name, "starter_code": p.starter_code,
                "samples": [{"input": c["input"], "expected": c["expected"]}
                            for c in p.test_cases if not c.get("hidden")],
                "total_tests": len(p.test_cases),
            }
            for p in problems
        ],
        "submissions": [_brief(s) for s in subs[:100]],
        "last_code": last_code,
        **_proctor_info(inv, db),
    }


def _throttle(inv: Invitation):
    now = time.monotonic()
    if now - _last_run.get(inv.id, 0) < 1.0:
        raise HTTPException(429, "Slow down: wait a second between runs.")
    _last_run[inv.id] = now


@router.post("/coding/run")
def coding_run(data: CodeIn, db: Session = Depends(get_db)):
    inv, session, problems = _coding_guard(data, db)
    problem = _pick_problem(problems, data.problem_id)
    if (err := code_runner.validate_request(data.language, data.code)):
        raise HTTPException(422, err)
    _throttle(inv)
    if data.custom_input is not None:
        return {"mode": "custom", **code_runner.run_custom(
            data.language, data.code, problem.function_name, data.custom_input)}
    visible = [c for c in problem.test_cases if not c.get("hidden")]
    return {"mode": "samples", **code_runner.run_cases(
        data.language, data.code, problem.function_name, visible, problem.compare)}


@router.post("/coding/submit")
def coding_submit(data: CodeIn, db: Session = Depends(get_db)):
    inv, session, problems = _coding_guard(data, db)
    problem = _pick_problem(problems, data.problem_id)
    if (err := code_runner.validate_request(data.language, data.code)):
        raise HTTPException(422, err)
    _throttle(inv)
    result = code_runner.run_cases(
        data.language, data.code, problem.function_name, problem.test_cases, problem.compare
    )
    sub = CodingSubmission(
        invitation_id=inv.id, problem_id=problem.id, language=data.language, code=data.code,
        verdict=result["verdict"], passed=result["passed"], total=result["total"],
        runtime_ms=result.get("runtime_ms"),
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return {"mode": "submit", "submission": _brief(sub), **result}


@router.post("/coding/finish")
def coding_finish(data: Access, db: Session = Depends(get_db)):
    inv = _get_invitation(data, db)
    session = _get_session(inv, db)
    if session is None or session.status != "completed":
        raise HTTPException(403, "The coding round is not available.")
    if session.coding_finished_at is None and not session.terminated:
        session.coding_finished_at = datetime.now(timezone.utc)
        inv.status = "completed"
        db.commit()
    return {"stage": _stage(inv, session, db)}
