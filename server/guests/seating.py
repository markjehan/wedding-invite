"""Who sits where: the rules of the seating plan, kept apart from the pages that show it.

The Tables page (tables.py) keeps the plan in the browser and sends the whole of it after every change.
Each save carries the version of the plan it was made on. If the plan has moved on since (the other
phone saved first), the save is turned back as Stale and the page loads the newer plan instead, so two
people working at once never quietly undo each other. Replies are never part of a save: a guest who
says yes appears on the page, and one who says no leaves their table here (free_seats), whatever any
open page thinks.
"""
import hashlib
import json
import math
import re
from datetime import datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Count, Sum
from django.utils import timezone

from . import names
from .models import REVEAL_AT, Guest, RoomItem, Table, TableNote, TablePlan
from .templatetags.phone import phone as written

MAX_TABLES = 100
ROOM_W, ROOM_H = 900, 1040  # the units pages from before the hotel's plan placed tables in
# The tables on Avenra Gardens' plan of the Centrium Ballroom for 7 December, by number; table-map.js draws
# the same hall. The couple's own table is the hotel's head table. A table numbered beyond these is not in
# the hall the hotel drew, so its guests get their number without a map.
HALL_NUMBERS = frozenset(range(1, 23))
KEY = re.compile(r'[A-Za-z0-9_-]{1,24}')
KINDS = {kind for kind, _ in RoomItem.KINDS}
TURNS = {0, 90, 180, 270}
COLOMBO = ZoneInfo('Asia/Colombo')

# When guests' links can start showing their table, as the Tables page offers it.
REVEALS = {
    'sun6pm': datetime(2026, 12, 6, 18, 0, tzinfo=COLOMBO),
    'sun9pm': datetime(2026, 12, 6, 21, 0, tzinfo=COLOMBO),
    'mon5': datetime(2026, 12, 7, 5, 0, tzinfo=COLOMBO),
    'mon6': REVEAL_AT,
    'mon7': datetime(2026, 12, 7, 7, 0, tzinfo=COLOMBO),
}
WEEKDAYS = {'en': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
            'si': ['සඳුදා', 'අඟහරුවාදා', 'බදාදා', 'බ්‍රහස්පතින්දා', 'සිකුරාදා', 'සෙනසුරාදා', 'ඉරිදා']}
MONTHS = {'en': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
                 'October', 'November', 'December'],
          'si': ['ජනවාරි', 'පෙබරවාරි', 'මාර්තු', 'අප්‍රේල්', 'මැයි', 'ජූනි', 'ජූලි', 'අගෝස්තු', 'සැප්තැම්බර්',
                 'ඔක්තෝබර්', 'නොවැම්බර්', 'දෙසැම්බර්']}


class Refused(ValueError):
    """What the page sent is not a plan this server will keep."""


class Stale(Exception):
    """The plan changed on another phone or computer since this one last loaded it."""


def when(moment, lang='en'):
    """A moment as the couple and their guests say it: '6.00 am on Monday 7 December'."""
    local = moment.astimezone(COLOMBO)
    hour = local.hour % 12 or 12
    clock = f'{hour}.{local.minute:02d}'
    if lang == 'si':
        return (f'{MONTHS["si"][local.month - 1]} {local.day} {WEEKDAYS["si"][local.weekday()]}, '
                f'{"පෙ.ව." if local.hour < 12 else "ප.ව."} {clock}')
    return f'{clock} {"am" if local.hour < 12 else "pm"} on {WEEKDAYS["en"][local.weekday()]} {local.day} {MONTHS["en"][local.month - 1]}'


# The latest a couple can choose for guests to see their tables: the end of the wedding day.
LAST_REVEAL = datetime(2026, 12, 7, 23, 59, tzinfo=COLOMBO)


def reveal_moment(value, now=None):
    """When guests start seeing their tables, from what the couple chose: a key of REVEALS, 'now', or a date
    and time written 'YYYY-MM-DDTHH:MM' in Colombo time, up to the end of the wedding day. None if it is none
    of those. A time already past shows the tables straight away, the same as 'now'."""
    now = now or timezone.now()
    if not isinstance(value, str):
        return None
    if value in REVEALS:
        return REVEALS[value]
    if value == 'now':
        return now.replace(second=0, microsecond=0)
    try:
        moment = datetime.strptime(value, '%Y-%m-%dT%H:%M').replace(tzinfo=COLOMBO)
    except ValueError:
        return None
    return moment if moment <= LAST_REVEAL else None


def reveal_choice(plan):
    """Which of REVEALS the plan is set to, or '' for a time set some other way."""
    return next((key for key, moment in REVEALS.items() if moment == plan.reveal_at), '')


def where(table):
    """The table as the couple say it on their pages."""
    if table is None:
        return 'their table'
    return 'your own table' if table.is_couple else f'Table {table.number}'


SIDE_WORDS = {'bride': 'Bride’s side', 'groom': 'Groom’s side', 'both': 'Both sides'}


def table_side(guests):
    """Whose side a table is for, from who sits at it: 'bride', 'groom', 'both', or '' when nobody there has
    a side (or nobody sits there yet). The Tables page works it out the same way (sideOf in tables.js)."""
    sides = {guest.side for guest in guests if guest.side in ('bride', 'groom')}
    return 'both' if len(sides) == 2 else sides.pop() if sides else ''


def free_seats(guests, why, many=None):
    """Takes these guests off their tables, if they had one, and leaves a note on the Tables page.

    why(guest, where) words the note for one guest. When more than three leave at once (replies
    cleared for many guests together), one note says how many, worded by many(count).
    """
    seated = [guest for guest in guests if guest.table_id]
    if not seated:
        return []
    tables = Table.objects.in_bulk({guest.table_id for guest in seated})
    if len(seated) <= 3 or many is None:
        for guest in seated:
            TableNote.objects.create(text=why(guest, where(tables.get(guest.table_id)))[:300])
    else:
        TableNote.objects.create(text=many(len(seated))[:300])
    Guest.objects.filter(pk__in=[guest.pk for guest in seated]).update(table=None)
    for guest in seated:
        guest.table = None
    return seated


def _iso(moment):
    # Always in UTC, so the same moment is always written the same way (a plan made a moment ago still
    # holds its time in Sri Lanka time, one read back from the database in UTC).
    return moment.astimezone(dt_timezone.utc).isoformat() if moment else None


def state(plan=None):
    """The whole plan as the Tables page works with it: the room, everyone coming and where they sit,
    the settings, and the notes waiting to be read."""
    plan = plan or TablePlan.current()
    tables = list(Table.objects.all())
    keys = {table.pk: table.key for table in tables}
    path_of = names.paths()
    waiting = Guest.objects.filter(reply='').aggregate(invitations=Count('id'), seats=Sum('seats', default=0))
    recent = timezone.now() - timedelta(days=14)
    return {
        'version': plan.version,
        'size': plan.table_size,
        'per': plan.seats_per_table,
        'tables': [{'key': table.key, 'n': table.number, 'seats': table.seats, 'shape': table.shape, 'x': table.x,
                    'y': table.y, 'rot': table.turn, 'couple': table.is_couple} for table in tables],
        'items': [{'key': item.key, 'kind': item.kind, 'x': item.x, 'y': item.y, 'k': item.size, 'rot': item.turn}
                  for item in RoomItem.objects.order_by('pk')],
        'guests': [{
            'id': guest.pk, 'name': guest.name, 'si': guest.name_si or guest.name, 'side': guest.side or 'none',
            'people': guest.people, 'table': keys.get(guest.table_id), 'phone': written(guest.phone) if guest.phone else '',
            'sentAt': _iso(guest.table_sent_at), 'sentTable': guest.table_sent_number,
            'repliedAt': _iso(guest.replied_at), 'path': path_of(guest),
        } for guest in Guest.objects.filter(reply='yes').order_by('name')],
        'waiting': waiting,
        'settings': {'reveal': reveal_choice(plan), 'revealWords': when(plan.reveal_at), 'revealAt': _iso(plan.reveal_at), 'revealLocal': plan.reveal_at.astimezone(COLOMBO).strftime('%Y-%m-%dT%H:%M'),
                     'revealed': plan.revealed(), 'mates': plan.show_mates, 'links': plan.show_links, 'card': plan.show_card, 'map': plan.guests_see_map, 'mapOn': plan.map_on,
                     'floor': plan.floor_version if plan.floor_image else 0, 'fade': plan.floor_fade},
        'notes': [{'id': note.pk, 'text': note.text}
                  for note in TableNote.objects.filter(dismissed=False, created_at__gte=recent)[:8]],
    }


def stamp(data):
    """A short fingerprint of the plan, so a page that already has it is told so in a word."""
    return hashlib.sha1(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()[:20]


def _number(value, low, high, whole=False):
    if isinstance(value, bool):
        raise Refused('a yes or no where a number goes')
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise Refused(f'{value!r} is not a number')
    if not math.isfinite(number):
        raise Refused('not a number')
    number = min(high, max(low, number))
    return int(round(number)) if whole else round(number, 1)


def _key(raw, taken):
    key = str(raw.get('key', ''))
    if not KEY.fullmatch(key) or key in taken:
        raise Refused(f'{key!r} cannot name a piece of the room')
    return key


def _read(data):
    """The plan the page sent, checked piece by piece, or Refused."""
    if not isinstance(data, dict):
        raise Refused('not a plan')
    tables_in, items_in, seats_in = data.get('tables'), data.get('items'), data.get('seats')
    if not isinstance(tables_in, list) or not isinstance(items_in, list) or not isinstance(seats_in, dict):
        raise Refused('part of the plan is missing')
    if len(tables_in) > MAX_TABLES + 1:
        raise Refused(f'more than {MAX_TABLES} tables')
    if len(items_in) > 30:
        raise Refused('too many things in the room')
    tables, numbers, couple = {}, set(), False
    for raw in tables_in:
        if not isinstance(raw, dict):
            raise Refused('a table that is not one')
        key = _key(raw, tables)
        is_couple = raw.get('couple') is True
        if is_couple:
            if couple:
                raise Refused('two tables for the couple')
            couple, number = True, 0
        else:
            number = _number(raw.get('n'), 1, 999, whole=True)
            if number in numbers:
                raise Refused(f'two tables numbered {number}')
            numbers.add(number)
        shape = 'long' if raw.get('shape') == 'long' and not is_couple else 'round'
        tables[key] = {
            'number': number, 'is_couple': is_couple, 'shape': shape,
            'seats': _number(raw.get('seats'), 2 if is_couple else 1, 40, whole=True),
            'x': None if raw.get('x') is None else _number(raw.get('x'), 0, ROOM_W),
            'y': None if raw.get('y') is None else _number(raw.get('y'), 0, ROOM_H),
            'turn': 90 if shape == 'long' and raw.get('rot') == 90 else 0,
        }
    items = {}
    for raw in items_in:
        if not isinstance(raw, dict) or raw.get('kind') not in KINDS:
            raise Refused('something in the room that is not a stage, dance floor, bar or entrance')
        key = _key(raw, items)
        items[key] = {
            'kind': raw['kind'], 'x': _number(raw.get('x'), 0, ROOM_W), 'y': _number(raw.get('y'), 0, ROOM_H),
            'size': 1 if raw['kind'] == 'entrance' else _number(raw.get('k', 1), 0.6, 1.6),
            'turn': raw.get('rot') if raw.get('rot') in TURNS else 0,
        }
    seating = {}
    for guest, key in seats_in.items():
        if not str(guest).isdigit() or (key is not None and key not in tables):
            raise Refused('a guest at a table that is not in the room')
        seating[int(guest)] = key
    try:
        version = int(data.get('version'))
    except (TypeError, ValueError):
        raise Refused('no version')
    return {
        'tables': tables, 'items': items, 'seating': seating, 'version': version,
        'size': _number(data.get('size', 154), 50, 190, whole=True),
        'per': _number(data.get('per', 10), 2, 20, whole=True),
    }


def _keep(model, wanted):
    """Makes the rows of this model match `wanted` ({key: fields}): new ones made, changed ones saved,
    missing ones deleted. Returns every row by key."""
    rows = {row.key: row for row in model.objects.all()}
    gone = [key for key in rows if key not in wanted]
    if gone:
        model.objects.filter(key__in=gone).delete()
    for key, fields in wanted.items():
        row = rows.get(key)
        if row is None:
            rows[key] = model.objects.create(key=key, **fields)
        elif any(getattr(row, name) != value for name, value in fields.items()):
            for name, value in fields.items():
                setattr(row, name, value)
            row.save()
    return {key: row for key, row in rows.items() if key in wanted}


def apply(data):
    """Saves the room and the seating as the Tables page sent them. Only guests who are coming are
    seated; anyone else sent with a table is left without one. Guests the page did not mention are
    left where they are."""
    plan = _read(data)
    TablePlan.current()
    with transaction.atomic():
        current = TablePlan.objects.select_for_update().get(pk=1)
        if plan['version'] != current.version:
            raise Stale
        tables = _keep(Table, plan['tables'])
        _keep(RoomItem, plan['items'])
        moves = {}
        for guest in Guest.objects.filter(pk__in=plan['seating']).only('id', 'reply', 'table_id'):
            key = plan['seating'][guest.pk] if guest.reply == 'yes' else None
            target = tables[key].pk if key else None
            if guest.table_id != target:
                moves.setdefault(target, []).append(guest.pk)
        for target, ids in moves.items():
            Guest.objects.filter(pk__in=ids).update(table_id=target)
        current.table_size, current.seats_per_table = plan['size'], plan['per']
        current.version += 1
        current.save(update_fields=['table_size', 'seats_per_table', 'version'])
    return current


def on_the_hall(table):
    """Whether this table stands in the hall as the hotel drew it."""
    return table.is_couple or table.number in HALL_NUMBERS


# The picture for each table, 1200 × 630 as WhatsApp wants it: the hall as the hotel set it with that table
# lit up in gold, and its number. Made by build_assets/hall_cards/ from the same drawing guests see; a
# changed picture needs a new name (the files are kept by browsers for a day).
CARD_VERSION = 2
CARD = f'assets/hall/{{}}-v{CARD_VERSION}.jpg'


def card_name(table):
    return 'head-table' if table.is_couple else f'table-{table.number}'


def card_for(guest):
    """What WhatsApp shows under a guest's table message: the picture of their table in the hall, and a
    title. Only for a guest who is coming, at a table the hotel's plan has, while guests see the map;
    otherwise None, and their link shows the invitation's own picture."""
    table = guest.table if guest.reply == 'yes' else None
    if table is None or not on_the_hall(table) or not TablePlan.current().guests_see_map:
        return None
    where = 'with Naveen & Dulanjani' if table.is_couple else f'Table {table.number}'
    return {'image': CARD.format(card_name(table)), 'title': f'Your table: {where}',
            'alt': f'The Centrium Ballroom, with your table ({where}) lit up in gold'}


def for_guest(guest, preview=False):
    """What a guest's own invitation shows about their table, or None.

    Only for a guest who said yes, and only from the moment the tables appear (plan.reveal_at), except
    for the couple themselves, signed in, looking at a guest's link before then (preview). Their
    tablemates are names only. The map of the hall is the hotel's own plan, drawn on the page; all it needs
    is which table is theirs (0 for the couple's), and it comes only while Settings says guests see it and
    only for a table the hotel's plan has.
    """
    if guest.reply != 'yes':
        return None
    plan = TablePlan.current()
    revealed = plan.revealed()
    if not (revealed or preview):
        return None
    # links: the "Check your table" links on their invitation; card: their table card on it too.
    block = {'number': None, 'people': guest.people or guest.seats, 'links': plan.show_links, 'card': plan.show_card}
    if not revealed:
        block['preview'] = {'en': when(plan.reveal_at, 'en'), 'si': when(plan.reveal_at, 'si')}
    table = guest.table
    if table is None:
        return block
    block.update(number=table.number, couple=table.is_couple)
    if plan.show_mates:
        block['mates'] = [{'name': mate.name, 'si': mate.name_si or mate.name}
                          for mate in Guest.objects.filter(table=table, reply='yes').exclude(pk=guest.pk).order_by('name')]
    if plan.guests_see_map and on_the_hall(table):
        block['map'] = {'mine': 0 if table.is_couple else table.number}
    return block


def board_shown(now=None):
    """Whether the plain invitation, and a name that is not on the list, point to the seating board at
    the entrance. Read from the clock alone, so the plain invitation never wakes the database."""
    return (now or timezone.now()) >= REVEAL_AT


# Words that come before the name a guest looks for on the board: "Mr & Mrs Perera" is found under P.
TITLES = {'mr', 'mrs', 'ms', 'miss', 'dr', 'rev', 'prof', 'the', '&', 'and', 'hon', 'sir', 'madam'}


def board_key(name):
    words = [word.strip('.,').lower() for word in name.split()]
    while len(words) > 1 and words[0] in TITLES:
        words.pop(0)
    return ' '.join(words)
