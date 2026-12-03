from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("shifts", "0007_cancellation_support_clocks"),
        ("shifts", "0010_booking_cancellation_consent"),
        ("client_profile", "0121_merge_phase3_widening_and_remote"),
    ]

    operations = []
