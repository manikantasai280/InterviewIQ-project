"""add coding round and proctoring

Revision ID: a1c0de0c0001
Revises: 9380fa0cf78c
Create Date: 2026-11-23 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1c0de0c0001"
down_revision: Union[str, Sequence[str], None] = "9380fa0cf78c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "coding_problems",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("difficulty", sa.String(length=10), nullable=False),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("examples", sa.JSON(), nullable=False),
        sa.Column("constraints", sa.JSON(), nullable=False),
        sa.Column("function_name", sa.String(length=100), nullable=False),
        sa.Column("starter_code", sa.JSON(), nullable=False),
        sa.Column("test_cases", sa.JSON(), nullable=False),
        sa.Column("compare", sa.String(length=20), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_coding_problems_slug"), "coding_problems", ["slug"], unique=True)

    op.create_table(
        "interview_problems",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("interview_id", sa.Integer(), nullable=False),
        sa.Column("problem_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["interview_id"], ["interviews.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["problem_id"], ["coding_problems.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("interview_id", "problem_id"),
    )
    op.create_index(op.f("ix_interview_problems_interview_id"), "interview_problems", ["interview_id"], unique=False)

    op.create_table(
        "coding_submissions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("invitation_id", sa.Integer(), nullable=False),
        sa.Column("problem_id", sa.Integer(), nullable=False),
        sa.Column("language", sa.String(length=20), nullable=False),
        sa.Column("code", sa.Text(), nullable=False),
        sa.Column("verdict", sa.String(length=30), nullable=False),
        sa.Column("passed", sa.Integer(), nullable=False),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("runtime_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["invitation_id"], ["invitations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["problem_id"], ["coding_problems.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_coding_submissions_invitation_id"), "coding_submissions", ["invitation_id"], unique=False)
    op.create_index(op.f("ix_coding_submissions_problem_id"), "coding_submissions", ["problem_id"], unique=False)

    op.create_table(
        "proctor_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("invitation_id", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column("detail", sa.String(length=500), nullable=True),
        sa.Column("counted", sa.Boolean(), nullable=False),
        sa.Column("stage", sa.String(length=20), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["invitation_id"], ["invitations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_proctor_events_invitation_id"), "proctor_events", ["invitation_id"], unique=False)

    op.add_column("interview_sessions", sa.Column("coding_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("interview_sessions", sa.Column("coding_finished_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("interview_sessions", sa.Column("terminated", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("interview_sessions", sa.Column("terminated_reason", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("interview_sessions", "terminated_reason")
    op.drop_column("interview_sessions", "terminated")
    op.drop_column("interview_sessions", "coding_finished_at")
    op.drop_column("interview_sessions", "coding_started_at")
    op.drop_index(op.f("ix_proctor_events_invitation_id"), table_name="proctor_events")
    op.drop_table("proctor_events")
    op.drop_index(op.f("ix_coding_submissions_problem_id"), table_name="coding_submissions")
    op.drop_index(op.f("ix_coding_submissions_invitation_id"), table_name="coding_submissions")
    op.drop_table("coding_submissions")
    op.drop_index(op.f("ix_interview_problems_interview_id"), table_name="interview_problems")
    op.drop_table("interview_problems")
    op.drop_index(op.f("ix_coding_problems_slug"), table_name="coding_problems")
    op.drop_table("coding_problems")
