"""The map of the hall is now Avenra Gardens' own plan of the Centrium Ballroom, so guests see it from the
start: their table lit up on it, on their invitation. Only the switches' defaults change (nothing in the
database's tables), and the plan already kept is switched on once. The couple can still hide it in Settings."""
from django.db import migrations, models


def show_the_hall(apps, schema_editor):
    apps.get_model('guests', 'TablePlan').objects.update(map_on=True, show_map=True)


class Migration(migrations.Migration):

    dependencies = [
        ('guests', '0006_hall_map_switch'),
    ]

    operations = [
        migrations.AlterField(
            model_name='tableplan',
            name='map_on',
            field=models.BooleanField(default=True, verbose_name='the couple use a map of the hall'),
        ),
        migrations.AlterField(
            model_name='tableplan',
            name='show_map',
            field=models.BooleanField(default=True, verbose_name='guests see the room map'),
        ),
        migrations.RunPython(show_the_hall, migrations.RunPython.noop),
    ]
