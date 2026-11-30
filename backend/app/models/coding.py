from datetime import datetime

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.database import Base
from backend.app.models.interview import Interview  # noqa: F401
from backend.app.models.invitation import Invitation  # noqa: F401


class CodingProblem(Base):
    """A LeetCode-style problem. Built-in ones are seeded; others are AI-generated."""

    __tablename__ = "coding_problems"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(255))
    difficulty: Mapped[str] = mapped_column(String(10))  # Easy / Medium / Hard
    tags: Mapped[list] = mapped_column(JSON, default=list)
    description: Mapped[str] = mapped_column(Text)
    examples: Mapped[list] = mapped_column(JSON, default=list)
    constraints: Mapped[list] = mapped_column(JSON, default=list)
    function_name: Mapped[str] = mapped_column(String(100))
    starter_code: Mapped[dict] = mapped_column(JSON, default=dict)  # {language: code}
    # [{"input": [args...], "expected": value, "hidden": bool}]
    test_cases: Mapped[list] = mapped_column(JSON, default=list)
    compare: Mapped[str] = mapped_column(String(20), default="exact")
    source: Mapped[str] = mapped_column(String(20), default="builtin")  # builtin / ai
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class InterviewProblem(Base):
    """Which problems make up an interview's coding round, in order."""

    __tablename__ = "interview_problems"
    __table_args__ = (UniqueConstraint("interview_id", "problem_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    interview_id: Mapped[int] = mapped_column(
        ForeignKey("interviews.id", ondelete="CASCADE"), index=True
    )
    problem_id: Mapped[int] = mapped_column(
        ForeignKey("coding_problems.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer, default=0)


class CodingSubmission(Base):
    __tablename__ = "coding_submissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    invitation_id: Mapped[int] = mapped_column(
        ForeignKey("invitations.id", ondelete="CASCADE"), index=True
    )
    problem_id: Mapped[int] = mapped_column(
        ForeignKey("coding_problems.id", ondelete="CASCADE"), index=True
    )
    language: Mapped[str] = mapped_column(String(20))
    code: Mapped[str] = mapped_column(Text)
    verdict: Mapped[str] = mapped_column(String(30))
    passed: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    runtime_ms: Mapped[int | None] = mapped_column(Integer, default=None)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ProctorEvent(Base):
    """One integrity event from the candidate's browser."""

    __tablename__ = "proctor_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    invitation_id: Mapped[int] = mapped_column(
        ForeignKey("invitations.id", ondelete="CASCADE"), index=True
    )
    event_type: Mapped[str] = mapped_column(String(40))
    detail: Mapped[str | None] = mapped_column(String(500), default=None)
    counted: Mapped[bool] = mapped_column(default=False)  # did it cost a strike?
    stage: Mapped[str | None] = mapped_column(String(20), default=None)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
