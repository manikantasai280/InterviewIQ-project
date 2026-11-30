import smtplib
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from backend.app.core.config import Settings, settings
from backend.app.services import email_service


def test_legacy_postgres_url_uses_installed_psycopg_driver():
    config = Settings(
        _env_file=None,
        database_url="postgresql://user:pass@localhost/interviewiq",
        secret_key="test",
        gemini_api_key="test",
    )
    assert config.database_url == "postgresql+psycopg://user:pass@localhost/interviewiq"


def test_send_email_delivers_message_when_dry_run_is_disabled(monkeypatch):
    captured = []
    monkeypatch.setattr(settings, "email_dry_run", False)
    monkeypatch.setattr(settings, "smtp_username", "recruiter@example.com")
    monkeypatch.setattr(email_service, "_deliver", captured.append)

    email_service.send_email("candidate@example.com", "Interview", "Invitation body")

    assert len(captured) == 1
    assert captured[0]["From"] == "recruiter@example.com"
    assert captured[0]["To"] == "candidate@example.com"
    assert captured[0]["Subject"] == "Interview"
    assert captured[0].get_content().strip() == "Invitation body"


def test_smtp_ssl_authentication_failure_has_actionable_message(monkeypatch):
    class FakeSMTP:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def login(self, username, password):
            raise smtplib.SMTPAuthenticationError(535, b"bad credentials")

    monkeypatch.setattr(settings, "smtp_port", 465)
    monkeypatch.setattr(settings, "smtp_host", "smtp.gmail.com")
    monkeypatch.setattr(settings, "smtp_username", "recruiter@example.com")
    monkeypatch.setattr(settings, "smtp_password", "test-app-password")
    monkeypatch.setattr(email_service, "_SMTP_SSL4", lambda *args, **kwargs: FakeSMTP())

    with pytest.raises(RuntimeError, match="Google App Password"):
        email_service._deliver(email_service.EmailMessage())


def test_invitation_endpoint_sends_without_gemini_and_keeps_failures_retryable(monkeypatch):
    from backend.app.api import invitations as invitations_api

    interview = SimpleNamespace(id=5, recruiter_id=2, title="Backend role")
    invitations = [
        SimpleNamespace(
            candidate_email=address,
            access_code="code",
            scheduled_at=datetime.now(timezone.utc),
            email_sent=False,
        )
        for address in ("failed@example.com", "sent@example.com")
    ]
    db = SimpleNamespace(
        get=lambda *_: interview,
        scalars=lambda *_: iter(invitations),
        commit=lambda: None,
    )
    user = SimpleNamespace(id=2)
    calls = []

    def fake_send(**kwargs):
        calls.append(kwargs["to_email"])
        if kwargs["to_email"] == "failed@example.com":
            raise RuntimeError("SMTP authentication failed")

    monkeypatch.setattr(invitations_api, "send_invitation_email", fake_send)
    monkeypatch.setattr(invitations_api.settings, "email_dry_run", False)

    result = invitations_api.send_invitations(5, current_user=user, db=db)

    assert calls == ["failed@example.com", "sent@example.com"]
    assert result == {
        "sent": ["sent@example.com"],
        "failed": ["failed@example.com: SMTP authentication failed"],
        "dry_run": False,
    }
    assert [invite.email_sent for invite in invitations] == [False, True]
