"""The map of the hall is now Avenra Gardens' own plan of the Centrium Ballroom, so guests see it from the
start: their table lit up on it, on their invitation and in the picture under their WhatsApp message. Who
else sits at their table becomes a tick the couple choose to give, so it starts off. Only the switches'
defaults change (nothing in the database's tables), and the plan already kept is set the same way once.
The couple can change both on the Tables page."""
from django.db import migrations, models


def show_the_hall(apps, schema_editor):
    apps.get_model('guests', 'TablePlan').objects.update(map_on=True, show_map=True, show_mates=False)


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
        migrations.AlterField(
            model_name='tableplan',
            name='show_mates',
            field=models.BooleanField(default=False, verbose_name='guests see who else is at their table'),
        ),
        migrations.RunPython(show_the_hall, migrations.RunPython.noop),
    ]
