"""Text sanitising for chat messages."""
import re
from django.utils.html import strip_tags


_EMAIL = re.compile(r"(?<![\w.+-])[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}(?!\w)", re.UNICODE)


def mask_chat_email(value):
    """Redact contact addresses before serialization, preview truncation or delivery."""
    return _EMAIL.sub('[email hidden]', value) if isinstance(value, str) else value


def chat_display_name(user):
    if not user:
        return ''
    return mask_chat_email(user.get_full_name() or getattr(user, 'username', '') or 'Chat participant')


def sanitize_chat_text(value: str) -> str:
    raw_value = (value or "").strip()
    # Drop script/style blocks entirely so their inner text is not kept in messages.
    raw_value = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", raw_value, flags=re.IGNORECASE | re.DOTALL)
    cleaned = strip_tags(raw_value)
    return mask_chat_email(" ".join(cleaned.split()))
