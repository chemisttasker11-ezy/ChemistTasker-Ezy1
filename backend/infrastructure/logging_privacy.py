"""Keep referee bearer links out of rendered application and request logs."""
import logging
import re


# These are the current API submit/reject and web questionnaire routes. Match
# both raw signed values and URI-encoded values, including legacy invitations.
# Drop query/fragment tails too, so a repeated capability cannot survive there.
_REFEREE_LINK = re.compile(
    r'(?P<route>/(?:onboarding/(?:submit-reference|referee-reject)|referee/questionnaire)/)'
    r'[^/\s?#\'"<>]+(?P<slash>/)?(?:[?#][^\s\'"<>]*)?'
)


class RefereeLinkLogFormatter(logging.Formatter):
    def format(self, record):
        # Scrub after normal formatting so tuple/mapping arguments, exception
        # messages and stack text share the same boundary. Never alter the HTTP
        # request, resolver arguments or the record's original message arguments.
        rendered = super().format(record)
        return _REFEREE_LINK.sub(
            lambda match: match['route'] + '[REDACTED]' + (match['slash'] or ''), rendered,
        )
