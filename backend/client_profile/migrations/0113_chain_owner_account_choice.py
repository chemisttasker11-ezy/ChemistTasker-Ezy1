from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("client_profile", "0112_profile_file_erasure")]
    operations = [migrations.SeparateDatabaseAndState(
        database_operations=[],
        state_operations=[migrations.AlterField(
            model_name="chain", name="owner",
            field=models.ForeignKey(blank=True, null=True, limit_choices_to={"user__role": "OWNER"},
                on_delete=django.db.models.deletion.CASCADE, related_name="chains", to="client_profile.owneronboarding"),
        )],
    )]
