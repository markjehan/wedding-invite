from datetime import datetime
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import IntegrityError, models, transaction
from django.utils import timezone

from .codes import new_code
from .phones import normalise_phone

# When guests' links start showing their table: 6.00 am on the wedding morning, Sri Lanka time. The
# couple can move it on the Tables page.
REVEAL_AT = datetime(2026, 12, 7, 6, 0, tzinfo=ZoneInfo('Asia/Colombo'))


def reveal_default():
    return REVEAL_AT


class Guest(models.Model):
    """One invitation: a person, a couple or a family, with the seats kept for them and their reply."""

    REPLIES = [('', 'No reply yet'), ('yes', 'Coming'), ('no', 'Not coming')]
    SIDES = [('', '—'), ('bride', "Bride's side"), ('groom', "Groom's side")]

    code = models.CharField(max_length=8, unique=True, editable=False)
    name = models.CharField(max_length=100, help_text='As the invitation greets them, e.g. "Nimal" or "Sunil & Kamala".')
    name_si = models.CharField('name in Sinhala', max_length=100, blank=True,
                               help_text='Used when they read the invitation in Sinhala. Left empty, the English name is used.')
    phone = models.CharField(max_length=20, blank=True, help_text='With the country code and no leading 0, e.g. 94771234567.')
    seats = models.PositiveSmallIntegerField(default=1)
    side = models.CharField(max_length=5, choices=SIDES, blank=True)
    notes = models.TextField(blank=True, help_text='Only for you. Guests never see this.')
    created_at = models.DateTimeField(auto_now_add=True)
    # When their invitation was first sent from the admin pages, and when they were last reminded.
    sent_at = models.DateTimeField(null=True, blank=True)
    reminded_at = models.DateTimeField(null=True, blank=True)

    # Filled in by the invitation itself. "Opened" is reported by the page once it is open in a
    # browser, not when the link is fetched, so a WhatsApp link preview does not count as opening it.
    first_opened_at = models.DateTimeField(null=True, blank=True)
    last_opened_at = models.DateTimeField(null=True, blank=True)
    times_opened = models.PositiveIntegerField(default=0)

    reply = models.CharField(max_length=3, choices=REPLIES, blank=True)
    people = models.PositiveSmallIntegerField(default=0, help_text='How many of their seats they will use.')
    message = models.TextField(blank=True)
    reply_language = models.CharField(max_length=2, blank=True)
    replied_at = models.DateTimeField(null=True, blank=True)

    # Where they sit, set on the Tables page. table_sent_number is the table their WhatsApp message gave
    # them (0 for the couple's own table), so a move after it went out can be spotted and sent again.
    # All three may be empty, so pages from before the tables existed can still add guests.
    table = models.ForeignKey('Table', null=True, blank=True, on_delete=models.SET_NULL, related_name='guests')
    table_sent_at = models.DateTimeField(null=True, blank=True)
    table_sent_number = models.SmallIntegerField(null=True, blank=True)
    # When their thank-you note was sent from the Thank you page, after the wedding.
    thanked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name

    # Where each guest is on the way from being added to replying. Every guest is in exactly one;
    # dashboard.STAGES holds the same five as database filters.
    @property
    def stage(self):
        if self.reply == 'yes':
            return 'coming'
        if self.reply == 'no':
            return 'declined'
        if self.first_opened_at:
            return 'opened'
        return 'sent' if self.sent_at else 'unsent'

    def clean(self):
        try:
            self.phone = normalise_phone(self.phone)
        except ValueError:
            raise ValidationError({'phone': 'This does not look like a phone number. Try 0771234567 or +94 77 123 4567.'})
        if self.seats < 1:
            raise ValidationError({'seats': 'Keep at least one seat.'})

    def save(self, *args, **kwargs):
        if self.code:
            return super().save(*args, **kwargs)
        # Two guests drawing the same code is vanishingly unlikely; if it happens, draw again.
        for _ in range(5):
            self.code = new_code()
            try:
                with transaction.atomic():
                    return super().save(*args, **kwargs)
            except IntegrityError:
                continue
        raise IntegrityError('Could not find a free guest code.')


class ReplyTo(models.Model):
    """Where a guest's reply goes on WhatsApp: the bride's number for her side, the groom's for his, and
    the main number for anyone without a side or when a side has none. There is only ever one of these."""

    MAIN = '94771281561'  # the number the invitation used before there were sides

    bride = models.CharField("bride's WhatsApp number", max_length=20, blank=True)
    groom = models.CharField("groom's WhatsApp number", max_length=20, blank=True)
    everyone = models.CharField('main WhatsApp number', max_length=20, default=MAIN)

    def __str__(self):
        return 'Where replies go'

    @classmethod
    def current(cls):
        return cls.objects.get_or_create(pk=1)[0]

    def for_side(self, side):
        return {'bride': self.bride, 'groom': self.groom}.get(side) or self.everyone

    def clean(self):
        errors = {}
        for field in ('bride', 'groom', 'everyone'):
            try:
                setattr(self, field, normalise_phone(getattr(self, field)))
            except ValueError:
                errors[field] = 'This does not look like a phone number. Try 0771234567 or +94 77 123 4567.'
        if not errors and not self.everyone:
            errors['everyone'] = 'Keep a main number, so a reply always has somewhere to go.'
        if errors:
            raise ValidationError(errors)


class Table(models.Model):
    """A table in the hall: a round or long table for guests, or the couple's own, where the two of them
    always sit side by side. Its key is the Tables page's own name for it, so the page can add a table
    and keep working with it before the server has answered."""

    SHAPES = [('round', 'Round'), ('long', 'Long')]

    key = models.CharField(max_length=24, unique=True)
    number = models.PositiveSmallIntegerField(default=0, help_text='0 for the couple’s own table.')
    is_couple = models.BooleanField(default=False)
    shape = models.CharField(max_length=5, choices=SHAPES, default='round')
    seats = models.PositiveSmallIntegerField(default=10, help_text='At the couple’s table, the two of them included.')
    # Where it was put on the hand-built room plan (900 × 1040) before the map became the hotel's own plan,
    # where a table stands by its number. Kept, unused, so the pages before that still work.
    x = models.FloatField(null=True, blank=True)
    y = models.FloatField(null=True, blank=True)
    turn = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['-is_couple', 'number']

    def __str__(self):
        return 'Naveen & Dulanjani’s table' if self.is_couple else f'Table {self.number}'


class RoomItem(models.Model):
    """Something put in the hand-built room before the map became the hotel's own plan: the stage and Poruwa,
    the dance floor, the bar or the entrance. Kept, unused, so the pages before that still work."""

    KINDS = [('stage', 'Stage & Poruwa'), ('dance', 'Dance floor'), ('bar', 'Bar'), ('entrance', 'Entrance')]

    key = models.CharField(max_length=24, unique=True)
    kind = models.CharField(max_length=8, choices=KINDS)
    x = models.FloatField(default=450)
    y = models.FloatField(default=520)
    size = models.FloatField(default=1)
    turn = models.PositiveSmallIntegerField(default=0)

    def __str__(self):
        return self.get_kind_display()


class TablePlan(models.Model):
    """The seating plan's settings. There is only ever one.

    version goes up with every saved change to the room or the seating, so two phones working at once
    never quietly undo each other: a change made on an older version is turned back and the page reloads.
    """

    reveal_at = models.DateTimeField('tables appear on guests’ links from', default=reveal_default)
    # Off until the couple tick it (Send table numbers): each guest then sees the names at their table.
    show_mates = models.BooleanField('guests see who else is at their table', default=False)
    # Whether guests see the map of the hall, the hotel's own plan with their table lit up: both switches
    # on (Show guests the map of the hall, in Settings). On from the start, now that the map is the hotel's.
    map_on = models.BooleanField('the couple use a map of the hall', default=True)
    show_map = models.BooleanField('guests see the room map', default=True)
    # "Check your table" links on a guest's own invitation: one under the welcome mark that scrolls down to
    # the other, just after the reply, which opens their table page. Off until the couple tick it.
    show_links = models.BooleanField('guests see “Check your table” links on their invitation', default=False)
    # Their table card on the invitation itself, under the reply. On, as it has been since the tables went live.
    show_card = models.BooleanField('guests see their table on the invitation itself', default=True)
    seats_per_table = models.PositiveSmallIntegerField(default=10)
    # How far apart the round tables are set on the plan; their drawn size follows from it.
    table_size = models.PositiveSmallIntegerField(default=154)
    # The hotel's floor plan as a picture, from when the couple traced over it. Kept, unused.
    floor_image = models.TextField(blank=True)
    floor_fade = models.FloatField(default=0.35)
    floor_version = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=0)
    # When each account last opened the Tables page, so guests who said yes since then are marked New.
    seen = models.JSONField(default=dict, blank=True)

    def __str__(self):
        return 'Table plan'

    @classmethod
    def current(cls):
        return cls.objects.get_or_create(pk=1)[0]

    def revealed(self, now=None):
        return (now or timezone.now()) >= self.reveal_at

    @property
    def guests_see_map(self):
        """Guests see the map of the hall only while both switches are on."""
        return self.map_on and self.show_map


class TableNote(models.Model):
    """Something the couple should hear about on the Tables page, such as a guest whose seat came free
    because they changed their reply to can't come."""

    created_at = models.DateTimeField(auto_now_add=True)
    text = models.CharField(max_length=300)
    dismissed = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.text
