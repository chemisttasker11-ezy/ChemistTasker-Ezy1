from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('shifts', '0006_cancellation_replacement_occurrence')]

    operations = [
        migrations.AddField(
            model_name='bookingcancellation',
            name=field,
            field=models.DateTimeField(null=True, blank=True),
        )
        for field in (
            'support_first_review_opened_at',
            'support_first_review_due_at',
            'support_first_reviewed_at',
            'appeal_response_due_at',
            'appeal_responded_at',
        )
    ] + [
        migrations.AddIndex(
            model_name='bookingcancellation',
            index=models.Index(fields=['support_first_review_due_at'], name='cancel_first_review_due',
                               condition=models.Q(support_first_reviewed_at__isnull=True)),
        ),
        migrations.AddIndex(
            model_name='bookingcancellation',
            index=models.Index(fields=['appeal_response_due_at'], name='cancel_appeal_answer_due',
                               condition=models.Q(appeal_responded_at__isnull=True)),
        ),
    ]
