from core.test_settings import *
from django.apps import apps
class NoMigrations:
    def __contains__(self, key):
        return True
    def __getitem__(self, key):
        return None
MIGRATION_MODULES = NoMigrations()
