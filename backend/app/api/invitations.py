import logging
import secrets
import smtplib

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.core.config import settings
from backend.app.db.database import get_db
from backend.app.models.interview import Interview
from backend.app.models.invitation import Invitation
from backend.app.models.user import User
from backend.app.schemas.invitation import InvitationCreate, InvitationRead
from backend.app.services.email_service import send_invitation_email

log = logging.getLogger(__name__)

router = APIRouter(prefix="/interviews/{interview_id}/invitations", tags=["invitations"])


def _owned_interview(interview_id: int, user: User, db: Session) -> Interview:
    interview = db.get(Interview, interview_id)
    if interview is None or interview.recruiter_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found."
        )
    return interview


@router.post("/", response_model=list[InvitationRead], status_code=status.HTTP_201_CREATED)
def create_invitations(
    interview_id: int,
    data: InvitationCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    interview = _owned_interview(interview_id, current_user, db)

    # Skip emails that already have an invitation for this interview
    existing = set(
        db.scalars(
            select(Invitation.candidate_email).where(
                Invitation.interview_id == interview.id
            )
        )
    )
    created = []
    for email in dict.fromkeys(str(e).lower() for e in data.emails):
        if email in existing:
            continue
        invitation = Invitation(
            interview_id=interview.id,
            candidate_email=email,
            access_code=secrets.token_urlsafe(8),
            scheduled_at=data.scheduled_at,
        )
        db.add(invitation)
        created.append(invitation)

    db.commit()
    for inv in created:
        db.refresh(inv)
    return created


@router.get("/", response_model=list[InvitationRead])
def list_invitations(
    interview_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    interview = _owned_interview(interview_id, current_user, db)
    query = select(Invitation).where(Invitation.interview_id == interview.id)
    return list(db.scalars(query))
@router.post("/send")
def send_invitations(
    interview_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    interview = _owned_interview(interview_id, current_user, db)
    pending = list(
        db.scalars(
            select(Invitation).where(
                Invitation.interview_id == interview.id,
                Invitation.email_sent.is_(False),
            )
        )
    )
    if not pending:
        return {"sent": [], "failed": [], "dry_run": settings.email_dry_run}

    sent, failed = [], []
    for inv in pending:
        try:
            send_invitation_email(
                to_email=inv.candidate_email,
                interview_title=interview.title,
                interview_id=interview.id,
                access_code=inv.access_code,
                scheduled_at_text=inv.scheduled_at.strftime("%d %b %Y, %I:%M %p %Z"),
            )
        except (RuntimeError, smtplib.SMTPException) as e:
            log.warning("Invitation email to %s failed: %s", inv.candidate_email, e)
            failed.append(f"{inv.candidate_email}: {e}")
        else:
            sent.append(inv.candidate_email)
            if not settings.email_dry_run:
                inv.email_sent = True
    db.commit()
    return {"sent": sent, "failed": failed, "dry_run": settings.email_dry_run}