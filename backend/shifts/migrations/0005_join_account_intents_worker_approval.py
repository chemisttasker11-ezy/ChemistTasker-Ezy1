"""Join the independent Package C intent-closure and manager-approval histories."""
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ('shifts', '0003_account_intent_closure'),
        ('shifts', '0004_worker_cancellation_approval'),
    ]
    operations = []
