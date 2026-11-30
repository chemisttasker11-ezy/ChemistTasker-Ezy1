from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("ratings", "0003_clean_constraint_names")]

    operations = [
        migrations.CreateModel(
            name="RatingWorkAgain",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("occurrence_key", models.CharField(max_length=100)),
                ("assignment_id", models.PositiveBigIntegerField()),
                ("would_work_again", models.BooleanField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("rating", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                                             related_name="work_again_responses", to="ratings.rating")),
            ],
            options={"constraints": [models.UniqueConstraint(fields=("rating", "occurrence_key"),
                                                             name="uniq_rating_repeat_occurrence")]},
        ),
    ]
