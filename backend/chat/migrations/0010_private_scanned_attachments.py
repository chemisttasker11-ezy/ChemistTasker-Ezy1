from django.db import migrations, models
import chat.attachment_storage
import chat.uploads


class Migration(migrations.Migration):
    dependencies = [('chat', '0009_chat_block')]

    operations = [
        migrations.AddField(
            model_name='message', name='attachment_scan_state',
            field=models.CharField(choices=[('unverified', 'Unverified'), ('clean', 'Clean'), ('rejected', 'Rejected')], default='unverified', max_length=16),
        ),
        migrations.AlterField(
            model_name='message', name='attachment',
            field=models.FileField(blank=True, null=True, storage=chat.attachment_storage.ChatAttachmentStorage(), upload_to=chat.uploads.chat_upload_path),
        ),
    ]
