from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0103_shift_offer_withdrawal'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.AddField(model_name='workershiftrequest', name='team_visible_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='workershiftrequest', name='team_visible_by', field=models.ForeignKey(blank=True, null=True,
            on_delete=django.db.models.deletion.SET_NULL, related_name='published_team_cover_requests', to=settings.AUTH_USER_MODEL)),
        migrations.AlterField(model_name='pharmacy', name='auto_publish_worker_requests', field=models.BooleanField(default=False,
            help_text="If True, worker-initiated cover requests are visible to this pharmacy's internal team. If False, a roster manager controls team publication and invitations. The original assignment stays until manager-approved replacement or release.")),
        migrations.CreateModel(name='WorkerCoverInvitation', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('status', models.CharField(choices=[('INVITED', 'Invited'), ('ACCEPTED', 'Accepted'), ('DECLINED', 'Declined')], default='INVITED', max_length=12)),
            ('accepted_snapshot', models.JSONField(default=dict)),
            ('responded_at', models.DateTimeField(null=True)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('invited_by', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='sent_team_cover_invitations', to=settings.AUTH_USER_MODEL)),
            ('request', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='cover_invitations', to='client_profile.workershiftrequest')),
            ('target', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='team_cover_invitations', to=settings.AUTH_USER_MODEL)),
        ], options={'ordering': ['created_at', 'pk'], 'constraints': [models.UniqueConstraint(fields=('request', 'target'), name='unique_team_cover_invitation')]}),
    ]
