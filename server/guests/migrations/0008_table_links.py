"""Two ticks for the couple on the Tables page: "Check your table" links on each guest's invitation (off
until ticked), and their table card on the invitation itself (on, as before). Two added columns with
defaults: the code before this still works on the database after it."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('guests', '0007_hotel_hall_map'),
    ]

    operations = [
        migrations.AddField(
            model_name='tableplan',
            name='show_links',
            field=models.BooleanField(default=False, verbose_name='guests see “Check your table” links on their invitation'),
        ),
        migrations.AddField(
            model_name='tableplan',
            name='show_card',
            field=models.BooleanField(default=True, verbose_name='guests see their table on the invitation itself'),
        ),
    ]
