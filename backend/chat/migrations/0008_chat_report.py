from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('chat', '0007_message_reaction_revision'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [
        migrations.CreateModel(
            name='ChatReport',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('room_id', models.PositiveBigIntegerField()),
                ('message_id', models.PositiveBigIntegerField(blank=True, null=True)),
                ('subject_key', models.CharField(max_length=80)),
                ('reason', models.CharField(choices=[('harassment', 'Harassment or abuse'), ('spam', 'Spam or scam'), ('privacy', 'Privacy or confidential information'), ('inappropriate', 'Offensive or inappropriate'), ('other', 'Something else')], max_length=24)),
                ('details', models.CharField(blank=True, max_length=500)),
                ('reported_body', models.TextField(blank=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('resolved_at', models.DateTimeField(blank=True, null=True)),
                ('reporter', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('reported_user', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('resolved_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-created_at'],
                'constraints': [models.UniqueConstraint(fields=('reporter', 'subject_key'), name='uniq_chat_report_subject')],
            },
        ),
    ]
