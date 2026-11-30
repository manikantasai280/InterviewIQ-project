import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.database import get_db
from backend.app.models.coding import CodingProblem, InterviewProblem
from backend.app.models.interview import Interview
from backend.app.models.user import User

router = APIRouter(tags=["coding"])


def _recruiter(user: User = Depends(get_current_user)) -> User:
    if user.role != "recruiter":
        raise HTTPException(403, "Only recruiters can manage coding rounds.")
    return user


def problem_summary(p: CodingProblem) -> dict:
    return {
        "id": p.id, "slug": p.slug, "title": p.title, "difficulty": p.difficulty,
        "tags": p.tags, "source": p.source, "description": p.description,
        "examples": p.examples, "constraints": p.constraints,
        "test_count": len(p.test_cases),
    }


@router.get("/coding/problems")
def list_problems(user: User = Depends(_recruiter), db: Session = Depends(get_db)):
    rows = db.scalars(select(CodingProblem).order_by(CodingProblem.id))
    return [problem_summary(p) for p in rows]


class GenerateIn(BaseModel):
    topic: str = Field(min_length=2, max_length=200)
    difficulty: str = Field(default="Medium", pattern="^(Easy|Medium|Hard)$")


@router.post("/coding/generate")
def generate_problem(data: GenerateIn, user: User = Depends(_recruiter), db: Session = Depends(get_db)):
    from backend.app.agents.coding_agent import coding_agent  # lazy: heavy imports

    try:
        result = coding_agent.invoke(
            {"topic": data.topic.strip(), "difficulty": data.difficulty, "attempt": 0}
        )
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"The AI service failed: {str(e)[:200]}")
    if result.get("error") or not result.get("problem"):
        raise HTTPException(
            422, "The AI could not produce a valid problem. Try a simpler topic. "
                 f"({result.get('error', '')[:160]})"
        )
    pr = result["problem"]
    base = re.sub(r"[^a-z0-9]+", "-", pr["title"].lower()).strip("-")[:80] or "problem"
    slug, n = base, 1
    while db.scalar(select(CodingProblem.id).where(CodingProblem.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    row = CodingProblem(slug=slug, source="ai", **pr)
    db.add(row)
    db.commit()
    db.refresh(row)
    return problem_summary(row)


def _owned(interview_id: int, user: User, db: Session) -> Interview:
    iv = db.get(Interview, interview_id)
    if iv is None or iv.recruiter_id != user.id:
        raise HTTPException(404, "Interview not found.")
    return iv


@router.get("/interviews/{interview_id}/coding")
def get_round(interview_id: int, user: User = Depends(_recruiter), db: Session = Depends(get_db)):
    iv = _owned(interview_id, user, db)
    rows = db.scalars(
        select(CodingProblem)
        .join(InterviewProblem, InterviewProblem.problem_id == CodingProblem.id)
        .where(InterviewProblem.interview_id == iv.id)
        .order_by(InterviewProblem.position)
    )
    return {"problem_ids": [p.id for p in rows]}


class RoundIn(BaseModel):
    problem_ids: list[int] = Field(max_length=10)


@router.put("/interviews/{interview_id}/coding")
def set_round(interview_id: int, data: RoundIn, user: User = Depends(_recruiter),
              db: Session = Depends(get_db)):
    iv = _owned(interview_id, user, db)
    ids = list(dict.fromkeys(data.problem_ids))
    found = set(db.scalars(select(CodingProblem.id).where(CodingProblem.id.in_(ids))))
    if found != set(ids):
        raise HTTPException(422, "One or more problems do not exist.")
    db.execute(delete(InterviewProblem).where(InterviewProblem.interview_id == iv.id))
    for pos, pid in enumerate(ids):
        db.add(InterviewProblem(interview_id=iv.id, problem_id=pid, position=pos))
    db.commit()
    return {"problem_ids": ids}
