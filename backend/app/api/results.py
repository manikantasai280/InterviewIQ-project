from fastapi import APIRouter, Depends, HTTPException
from collections import Counter, defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.agents.scorecard_agent import build_scorecard
from backend.app.api.deps import get_current_user
from backend.app.db.database import get_db
from backend.app.core.config import settings
from backend.app.models.coding import (
    CodingProblem,
    CodingSubmission,
    InterviewProblem,
    ProctorEvent,
)
from backend.app.models.interview import Interview
from backend.app.models.interview_session import InterviewSession
from backend.app.models.invitation import Invitation
from backend.app.models.user import User

router = APIRouter(prefix="/interviews/{interview_id}/results", tags=["results"])


def _owned_interview(interview_id: int, user: User, db: Session) -> Interview:
    interview = db.get(Interview, interview_id)
    if interview is None or interview.recruiter_id != user.id:
        raise HTTPException(404, "Interview not found.")
    return interview


@router.get("/")
def list_results(
    interview_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    interview = _owned_interview(interview_id, current_user, db)
    invitations = list(
        db.scalars(select(Invitation).where(Invitation.interview_id == interview.id))
    )
    sessions = {
        s.invitation_id: s
        for s in db.scalars(
            select(InterviewSession).where(
                InterviewSession.invitation_id.in_([i.id for i in invitations])
            )
        )
    }
    inv_ids = [i.id for i in invitations]
    problems = list(db.scalars(
        select(CodingProblem)
        .join(InterviewProblem, InterviewProblem.problem_id == CodingProblem.id)
        .where(InterviewProblem.interview_id == interview.id)
        .order_by(InterviewProblem.position)
    ))
    events_by, subs_by = defaultdict(list), defaultdict(list)
    if inv_ids:
        for e in db.scalars(select(ProctorEvent).where(ProctorEvent.invitation_id.in_(inv_ids))
                            .order_by(ProctorEvent.id)):
            events_by[e.invitation_id].append(e)
        for s in db.scalars(select(CodingSubmission).where(CodingSubmission.invitation_id.in_(inv_ids))
                            .order_by(CodingSubmission.id)):
            subs_by[s.invitation_id].append(s)

    rows = []
    for inv in invitations:
        s = sessions.get(inv.id)
        status = inv.status
        if s:
            status = "terminated" if s.terminated else s.status
            if s.status == "completed" and not s.terminated and problems and s.coding_finished_at is None:
                status = "coding"
        rows.append(
            {
                "invitation_id": inv.id,
                "email": inv.candidate_email,
                "status": status,
                "scorecard": s.scorecard if s else None,
                "coding": _coding_report(problems, subs_by[inv.id], s) if problems else None,
                "integrity": _integrity_report(events_by[inv.id], s),
            }
        )
    return rows


def _integrity_report(events, session) -> dict:
    strikes = sum(1 for e in events if e.counted)
    terminated = bool(session and session.terminated)
    if terminated:
        risk = "terminated"
    elif strikes == 0:
        risk = "clean"
    elif settings.max_violations and strikes >= settings.max_violations - 1:
        risk = "high"
    else:
        risk = "warning"
    return {
        "strikes": strikes,
        "max_violations": settings.max_violations,
        "risk": risk,
        "terminated": terminated,
        "reason": session.terminated_reason if session else None,
        "counts": dict(Counter(e.event_type for e in events)),
        "events": [
            {"type": e.event_type, "detail": e.detail, "counted": e.counted,
             "stage": e.stage, "at": e.created_at.isoformat()}
            for e in events[-100:]
        ],
    }


def _coding_report(problems, submissions, session) -> dict:
    per_problem, ratios = [], []
    for p in problems:
        mine = [s for s in submissions if s.problem_id == p.id]
        best = max(mine, key=lambda s: (s.passed / s.total if s.total else 0, s.id), default=None)
        ratio = (best.passed / best.total) if best and best.total else 0.0
        ratios.append(ratio)
        per_problem.append({
            "problem_id": p.id, "title": p.title, "difficulty": p.difficulty,
            "attempts": len(mine),
            "verdict": best.verdict if best else "Not attempted",
            "passed": best.passed if best else 0, "total": best.total if best else len(p.test_cases),
            "runtime_ms": best.runtime_ms if best else None,
            "language": best.language if best else None,
            "code": best.code if best else None,
        })
    return {
        "score_percent": round(sum(ratios) / len(ratios) * 100) if ratios else 0,
        "finished": bool(session and session.coding_finished_at),
        "problems": per_problem,
    }


@router.post("/{invitation_id}/rebuild")
def rebuild_scorecard(
    interview_id: int,
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    interview = _owned_interview(interview_id, current_user, db)
    session = db.scalar(
        select(InterviewSession)
        .join(Invitation, Invitation.id == InterviewSession.invitation_id)
        .where(
            Invitation.id == invitation_id,
            Invitation.interview_id == interview.id,
        )
    )
    if session is None or session.status != "completed":
        raise HTTPException(404, "No completed interview found for this candidate.")

    session.scorecard = build_scorecard(
        interview.job_role,
        session.state["history"],
        session.state["skill_results"],
    )
    db.commit()
    return session.scorecard