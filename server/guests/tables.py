"""The Tables page, under /admin/tables/: seating everyone who said yes, sending each guest their table
number, the map of the hall (Avenra Gardens' own plan of the Centrium Ballroom, drawn by table-map.js, which
guests see on their invitation while Settings says they do), and the lists for the hotel and the entrance board.

The page itself (static/guests/tables.js) holds the plan while it is used and sends all of it after each
change (save); seating.py checks it and keeps it. Every address here needs the couple's sign-in and code.
"""
import base64
import binascii
import json
import re
from io import BytesIO

from django.db.models import Count
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST
from openpyxl import Workbook
from openpyxl.styles import Font

from . import seating
from .dashboard import WEDDING, _download, couple_only, table_text
from .models import Guest, Table, TableNote, TablePlan
from .templatetags.phone import phone as written

# The hotel's floor plan, as a photo or screenshot made smaller on the couple's own device first.
PICTURE = re.compile(r'data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})')
# Characters. Django itself turns away anything over 2.5 MB (and Vercel over 4.5 MB); the page makes the
# picture smaller than this before sending it.
PICTURE_LIMIT = 2_400_000


def _json(request):
    try:
        return json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return None


def _fresh(**extra):
    data = seating.state()
    return {**data, 'stamp': seating.stamp(data), **extra}


@couple_only
def page(request, view='seat'):
    """The page, with the whole plan written into it. Opening it also notes when this account last
    looked, so guests who said yes since then are marked New."""
    plan = TablePlan.current()
    data = seating.state(plan)
    seen = dict(plan.seen or {})
    since = seen.get(str(request.user.pk))
    seen[str(request.user.pk)] = timezone.now().isoformat()
    TablePlan.objects.filter(pk=plan.pk).update(seen=seen)
    return render(request, 'couple/tables.html', {
        'section': 'tables',
        'boot': {
            'state': {**data, 'stamp': seating.stamp(data)},
            'newSince': since,
            'view': view,
            'reveals': [{'key': key, 'words': seating.when(moment)} for key, moment in seating.REVEALS.items()],
            'urls': {
                'state': reverse('couple:tables_now'), 'save': reverse('couple:tables_save'),
                'settings': reverse('couple:tables_settings'), 'floor': reverse('couple:tables_floor'),
                'note': reverse('couple:tables_note', args=[0]), 'message': reverse('couple:tables_message', args=[0]),
                'send': reverse('couple:send', args=[0]), 'guest': reverse('couple:guest', args=[0]),
                'hotel': reverse('couple:tables_hotel'), 'hotelSheet': reverse('couple:tables_hotel_sheet'),
                'board': reverse('couple:tables_board'), 'guests': reverse('couple:guests'),
            },
        },
        'days': (WEDDING - timezone.localdate()).days,
    })


@couple_only
def now(request):
    """The plan as it stands, for the page to pick up the other phone's changes and new replies. A page
    that already has it gets a single word back."""
    data = seating.state()
    stamp = seating.stamp(data)
    if request.GET.get('stamp') == stamp:
        return JsonResponse({'same': True, 'stamp': stamp})
    return JsonResponse({**data, 'stamp': stamp})


@require_POST
@couple_only
def save(request):
    data = _json(request)
    if data is None:
        return JsonResponse({'error': 'unreadable'}, status=400)
    try:
        seating.apply(data)
    except seating.Stale:
        return JsonResponse({'error': 'stale', 'state': _fresh()}, status=409)
    except seating.Refused as why:
        return JsonResponse({'error': 'refused', 'why': str(why)}, status=400)
    return JsonResponse(_fresh())


@require_POST
@couple_only
def plan_settings(request):
    """When tables appear on guests' links, whether guests see who they sit with, whether their invitation
    carries "Check your table" links (links) and their table card (card), and whether they see the map
    of the hall (mapOn and map together; mapOn false hides it). fade is kept for pages opened before the map
    was the hotel's own plan."""
    data = _json(request)
    if not isinstance(data, dict):
        return JsonResponse({'error': 'unreadable'}, status=400)
    plan, fields = TablePlan.current(), []
    if 'reveal' in data:
        # One of the times offered, 'now', or a date and time the couple chose ('2026-12-06T19:30', Colombo time).
        moment = seating.reveal_moment(data['reveal'])
        if moment is None:
            return JsonResponse({'error': 'refused', 'why': 'not a time that can be used'}, status=400)
        plan.reveal_at = moment
        fields.append('reveal_at')
    if 'mapOn' in data:
        plan.map_on = data['mapOn'] is True
        fields.append('map_on')
        if not plan.map_on:
            # Switched off, guests stop seeing it; switched on again, the couple are asked afresh whether
            # it matches the hall.
            plan.show_map = False
            fields.append('show_map')
    if 'mates' in data:
        plan.show_mates = data['mates'] is True
        fields.append('show_mates')
    if 'links' in data:
        plan.show_links = data['links'] is True
        fields.append('show_links')
    if 'card' in data:
        plan.show_card = data['card'] is True
        fields.append('show_card')
    if 'map' in data:
        # Guests can only be shown a map the couple are using.
        plan.show_map = data['map'] is True and plan.map_on
        if 'show_map' not in fields:
            fields.append('show_map')
    if 'fade' in data:
        try:
            plan.floor_fade = min(.8, max(.1, round(float(data['fade']), 2)))
        except (TypeError, ValueError):
            return JsonResponse({'error': 'refused', 'why': 'fade'}, status=400)
        fields.append('floor_fade')
    if fields:
        plan.save(update_fields=fields)
    return JsonResponse(_fresh())


@couple_only
def floor(request):
    """The hotel's floor plan behind the room: sent as a picture (POST), taken away (POST with none),
    or fetched to draw (GET)."""
    plan = TablePlan.current()
    if request.method == 'POST':
        data = _json(request)
        if not isinstance(data, dict):
            return JsonResponse({'error': 'unreadable'}, status=400)
        picture = data.get('picture')
        if picture:
            found = PICTURE.fullmatch(picture) if isinstance(picture, str) else None
            if not found or len(picture) > PICTURE_LIMIT:
                return JsonResponse({'error': 'refused', 'why': 'not a picture, or too large'}, status=400)
            try:
                base64.b64decode(found.group(2), validate=True)
            except (binascii.Error, ValueError):
                return JsonResponse({'error': 'refused', 'why': 'not a picture'}, status=400)
            plan.floor_image = picture
        else:
            plan.floor_image = ''
        plan.floor_version += 1
        plan.save(update_fields=['floor_image', 'floor_version'])
        return JsonResponse(_fresh())
    if request.method not in ('GET', 'HEAD') or not plan.floor_image:
        raise Http404
    found = PICTURE.fullmatch(plan.floor_image)
    if not found:
        raise Http404
    return HttpResponse(base64.b64decode(found.group(2)), content_type=f'image/{found.group(1)}')


@require_POST
@couple_only
def note(request, pk):
    """A note on the Tables page, read and put away."""
    TableNote.objects.filter(pk=pk).update(dismissed=True)
    return JsonResponse({'ok': True})


@couple_only
def message(request, pk):
    """A guest's table message as Send will write it, to read first."""
    guest = get_object_or_404(Guest, pk=pk, reply='yes')
    if guest.table is None:
        raise Http404
    change = request.GET.get('kind') == 'change'
    card = seating.card_for(guest)
    if card:
        card['image'] = '/' + card['image']
    return JsonResponse({'text': table_text(request, guest, guest.table, change), 'phone': written(guest.phone), 'card': card})


def _seated():
    """Every table in number order (the couple's first), with who sits at each and whose side it is for."""
    tables = list(Table.objects.all())
    people = {table.pk: [] for table in tables}
    for guest in Guest.objects.filter(reply='yes', table__isnull=False).order_by('name'):
        people[guest.table_id].append(guest)
    for table in tables:
        table.here = people[table.pk]
        table.count = sum(guest.people for guest in table.here) + (2 if table.is_couple else 0)
        table.side_words = '' if table.is_couple else seating.SIDE_WORDS.get(seating.table_side(table.here), '')
    return tables


def _waiting():
    return Guest.objects.filter(reply='yes', table__isnull=True).aggregate(invitations=Count('id'))['invitations']


@couple_only
def hotel(request):
    """For Avenra Gardens: their own plan of the hall with every table's number and whose side it is for,
    then every table with who sits there, how many, and whose side it is for, ready to print or save as a PDF."""
    tables = _seated()
    return render(request, 'couple/tables_hotel.html', {
        'tables': tables, 'people': sum(table.count for table in tables), 'waiting': _waiting(),
        'hall': {table.number if not table.is_couple else 0: {
            'side': '' if table.is_couple else seating.table_side(table.here), 'count': table.count, 'seats': table.seats,
        } for table in tables if table.is_couple or table.number in seating.HALL_NUMBERS},
        'printed': timezone.localtime(),
    })


@couple_only
def hotel_sheet(request):
    """The same list as an Excel file: a row for every guest, and a sheet with each table's head count."""
    tables = _seated()
    book = Workbook()
    sheet = book.active
    sheet.title = 'Who sits where'
    sheet.append(['Table', 'Guest', 'People'])
    for table in tables:
        label = 'Top table' if table.is_couple else f'Table {table.number}'
        if table.is_couple:
            sheet.append([label, 'Naveen & Dulanjani', 2])
        for guest in table.here:
            sheet.append([label, guest.name, guest.people])
    totals = book.create_sheet('Tables')
    totals.append(['Table', 'Shape', 'Seats', 'People seated', 'Side'])
    for table in tables:
        totals.append(['Top table' if table.is_couple else f'Table {table.number}',
                       'Long' if table.shape == 'long' else 'Round', table.seats, table.count, table.side_words])
    totals.append(['All tables', '', sum(table.seats for table in tables), sum(table.count for table in tables), ''])
    for part, widths in ((sheet, [14, 40, 9]), (totals, [14, 9, 9, 15, 15])):
        for cell in part[1]:
            cell.font = Font(bold=True)
        for column, width in zip('ABCDE', widths):
            part.column_dimensions[column].width = width
        part.freeze_panes = 'A2'
    out = BytesIO()
    book.save(out)
    return _download(out.getvalue(), f'tables-for-the-hotel-{timezone.localdate():%Y-%m-%d}.xlsx')


@couple_only
def board(request):
    """Everyone seated, A to Z by the name they look for, with their table: the board at the entrance."""
    rows = sorted(Guest.objects.filter(reply='yes', table__isnull=False).select_related('table'),
                  key=lambda guest: seating.board_key(guest.name))
    letters = []
    for guest in rows:
        letter = (seating.board_key(guest.name)[:1] or '#').upper()
        if not letter.isalpha():
            letter = '#'
        if not letters or letters[-1]['letter'] != letter:
            letters.append({'letter': letter, 'guests': []})
        letters[-1]['guests'].append(guest)
    return render(request, 'couple/tables_board.html', {'letters': letters, 'count': len(rows), 'waiting': _waiting()})
