import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('ratings', '0005_pharmacyworkerblock'), ('client_profile', '0104_team_cover_consent'),
                    migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name='ShiftCompletionReview', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('assignment_id', models.PositiveBigIntegerField()),
        ('reviewed_version', models.CharField(max_length=64)),
        ('occurrence_key', models.CharField(max_length=100)),
        ('confirmed_worked', models.BooleanField()),
        ('note', models.TextField(blank=True, max_length=1000)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('pharmacy', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='client_profile.pharmacy')),
        ('worker', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='shift_completion_reviews', to=settings.AUTH_USER_MODEL)),
        ('recorded_by', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='completion_reviews_recorded', to=settings.AUTH_USER_MODEL)),
    ], options={'constraints': [models.UniqueConstraint(fields=('assignment_id', 'reviewed_version'), name='unique_shift_completion_version')]})]
