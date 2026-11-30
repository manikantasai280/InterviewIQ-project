import smtplib
import socket
import ssl
from email.message import EmailMessage

from backend.app.core.config import settings


class _SMTP4(smtplib.SMTP):
    """SMTP that connects over IPv4 only (some ISPs drop mail traffic sent over IPv6)."""

    def _get_socket(self, host, port, timeout):
        ip = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        return socket.create_connection((ip, port), timeout, self.source_address)


class _SMTP_SSL4(smtplib.SMTP_SSL):
    def _get_socket(self, host, port, timeout):
        ip = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        raw = socket.create_connection((ip, port), timeout, self.source_address)
        return self.context.wrap_socket(raw, server_hostname=self._host)


def _deliver(msg: EmailMessage) -> None:
    """Send one message over SMTP.

    Port 465 uses an SSL connection from the start; any other port (587) uses
    STARTTLS. Some networks block or break one of the two, so both are supported.
    """
    if not settings.smtp_username or not settings.smtp_password:
        raise RuntimeError("SMTP_USERNAME and SMTP_PASSWORD are not set in .env")
    context = ssl.create_default_context()
    try:
        if settings.smtp_port == 465:
            with _SMTP_SSL4(settings.smtp_host, 465, timeout=30, context=context) as server:
                server.login(settings.smtp_username, settings.smtp_password)
                server.send_message(msg)
        else:
            with _SMTP4(settings.smtp_host, settings.smtp_port, timeout=30) as server:
                server.ehlo()
                server.starttls(context=context)
                server.ehlo()
                server.login(settings.smtp_username, settings.smtp_password)
                server.send_message(msg)
    except smtplib.SMTPAuthenticationError as e:
        raise RuntimeError(
            "The SMTP server rejected authentication. For Gmail, set a Google App Password "
            "(not your normal account password) as SMTP_PASSWORD. "
            f"Server said: {e.smtp_code} {e.smtp_error!r}"
        ) from e
    except (smtplib.SMTPServerDisconnected, ConnectionError, TimeoutError, OSError) as e:
        raise RuntimeError(
            f"Could not talk to {settings.smtp_host}:{settings.smtp_port} ({e}). The network, a "
            "firewall or antivirus email shield may be blocking it. Try SMTP_PORT=465, or "
            "another network such as a phone hotspot."
        ) from e
    except smtplib.SMTPException as e:
        raise RuntimeError(
            f"SMTP server {settings.smtp_host}:{settings.smtp_port} rejected the message: {e}"
        ) from e


def send_invitation_email(
    to_email: str,
    interview_title: str,
    interview_id: int,
    access_code: str,
    scheduled_at_text: str,
) -> None:
    """Send (or, in dry-run mode, print) one interview invitation."""
    link = f"{settings.frontend_url.rstrip('/')}/candidate?id={interview_id}&code={access_code}"
    subject = f"Interview invitation: {interview_title}"
    body = (
        f"Hello,\n\n"
        f"You are invited to an AI interview: {interview_title}\n"
        f"Date and time: {scheduled_at_text}\n\n"
        f"Interview ID: {interview_id}\n"
        f"Access code: {access_code}\n\n"
        f"Open this link at the start time (it fills in your ID and code):\n{link}\n\n"
        f"Good luck!\nInterviewIQ"
    )
    send_email(to_email, subject, body)


def send_email(to_email: str, subject: str, body: str) -> None:
    """Send (or, in dry-run mode, print) one email."""
    if settings.email_dry_run:
        print(f"\n--- DRY RUN EMAIL to {to_email} ---\n{subject}\n\n{body}\n---\n")
        return

    msg = EmailMessage()
    msg["From"] = settings.smtp_username
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body)
    _deliver(msg)
