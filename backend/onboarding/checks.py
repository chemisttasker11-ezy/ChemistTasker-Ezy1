"""Deployment checks for implemented verification providers; no live lookups."""
from django.core.checks import Error, Tags, register

from onboarding.verification.configuration import ahpra_configuration_issues


@register(Tags.security, deploy=True)
def check_ahpra_provider_configuration(app_configs, **kwargs):
    return [Error(message, id=code) for code, message in ahpra_configuration_issues()]
