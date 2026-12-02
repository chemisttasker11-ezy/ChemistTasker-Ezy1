from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("client_profile", "0116_pharmacy_marketplace_rereview_required")]

    operations = [
        migrations.AddField(
            model_name="suspensionrepostcredit",
            name="suspension_source_offer_id",
            field=models.PositiveBigIntegerField(blank=True, null=True),
        ),
    ]
