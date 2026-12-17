"""When each guest's thank-you note was sent, from the Thank you page. One added column that may be
empty: the code before this still works on the database after it."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('guests', '0008_table_links'),
    ]

    operations = [
        migrations.AddField(
            model_name='guest',
            name='thanked_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
