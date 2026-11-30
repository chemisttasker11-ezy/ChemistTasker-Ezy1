"""R04D manager approval adds states without rewriting published case history.

0003 belongs to the parallel M13 intent-closure lane. The integration branch
joins the independent successors explicitly; it must not renumber old files.
"""
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('shifts', '0002_protect_cancellation_action_history')]

    operations = [migrations.AlterField(
        model_name='bookingcancellation', name='state',
        field=models.CharField(max_length=20, default='cancelled', choices=[
            ('awaiting_agreement', 'Awaiting the other party'), ('awaiting_approval', 'Awaiting pharmacy approval'),
            ('response_due', 'Worker response due'), ('cancelled', 'Cancelled'), ('disputed', 'Disputed'),
            ('resolved', 'Resolved'), ('declined', 'Declined'), ('withdrawn', 'Withdrawn by worker')]),
    )]
