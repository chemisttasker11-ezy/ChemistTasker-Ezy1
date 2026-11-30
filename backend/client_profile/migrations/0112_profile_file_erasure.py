from django.db import migrations, models
import django.utils.timezone
import infrastructure.encrypted_fields


class Migration(migrations.Migration):
    # Isolated lane dependency; integration advances this to C0111 after B0110.
    dependencies = [('client_profile', '0107_explorer_upgrade_consent')]
    operations = [migrations.CreateModel(name='ProfileFileErasureJob', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('subject_reference', models.PositiveBigIntegerField(db_index=True)),
        ('key_digest', models.CharField(editable=False, max_length=64, unique=True)),
        ('source_model', models.CharField(max_length=40)),
        ('field_name', models.CharField(max_length=32)),
        ('storage_name', infrastructure.encrypted_fields.EncryptedTextField(editable=False)),
        ('next_attempt_at', models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
        ('attempts', models.PositiveIntegerField(default=0)),
    ])]
