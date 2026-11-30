"""
Email service — Jinja2 templates + a pluggable transport chosen by MAIL_BACKEND (ADR-008):
  console  log the rendered email (dev only; refused at boot when DEBUG=false)
  smtp     any SMTP server (Mailpit in docker compose)
  resend   Resend API
Always call through BackgroundTasks; failures are logged and swallowed (return False).
"""
import logging
from email.message import EmailMessage

import aiosmtplib
import resend
from jinja2 import Environment, PackageLoader, select_autoescape

from configs.settings import settings
from src.libs.redaction import mask_email

logger = logging.getLogger(__name__)

_env = Environment(
    loader=PackageLoader("src", "templates"),
    autoescape=select_autoescape(["html", "xml"]),
)


class EmailService:
    async def send_email(self, to: str, subject: str, template_name: str, body: dict) -> bool:
        html = _env.get_template(template_name).render(app_name=settings.MAIL_FROM_NAME, **body)
        try:
            await self._deliver(to, subject, html)
            logger.info("Email '%s' sent to %s via %s", subject, mask_email(to),
                        settings.MAIL_BACKEND)
            return True
        except Exception as e:  # noqa: BLE001 — email must never break the request
            logger.error("Email '%s' to %s failed: %s", subject, mask_email(to), e)
            return False

    async def _deliver(self, to: str, subject: str, html: str) -> None:
        sender = f"{settings.MAIL_FROM_NAME} <{settings.MAIL_FROM}>"
        if settings.MAIL_BACKEND == "console":
            # Dev only (settings refuse this backend when DEBUG=false): links contain tokens.
            logger.info("[console email] to=%s subject=%s\n%s", to, subject, html)
        elif settings.MAIL_BACKEND == "smtp":
            message = EmailMessage()
            message["From"], message["To"], message["Subject"] = sender, to, subject
            message.set_content("This email requires an HTML-capable client.")
            message.add_alternative(html, subtype="html")
            await aiosmtplib.send(
                message,
                hostname=settings.SMTP_HOST,
                port=settings.SMTP_PORT,
                username=settings.SMTP_USERNAME or None,
                password=settings.SMTP_PASSWORD or None,
                start_tls=settings.SMTP_STARTTLS,
                use_tls=settings.SMTP_USE_TLS,
            )
        else:  # resend (sync SDK)
            resend.api_key = settings.MAIL_API_KEY
            resend.Emails.send({"from": sender, "to": [to], "subject": subject, "html": html})


email_service = EmailService()
