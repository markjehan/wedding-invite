"""The Thank you page, under /admin/thank-you/: after the wedding, the couple thank their guests.

Two ways, chosen by the switch at the top of the page:

- Personal: each guest is sent their own message on WhatsApp, with a link to a thank-you note that
  greets them by name (thank-you.html), worded for their reply. The page remembers who has been thanked.
- General: one link, /thank-you, and one message for everyone, to copy or share into any chat, group
  or WhatsApp Status.
"""
from django.conf import settings
from django.contrib import messages
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import names, whatsapp
from .dashboard import couple_only
from .models import Guest

# The lists the personal side is split into, by reply.
SHOWS = [
    ('yes', 'Came', Q(reply='yes')),
    ('no', "Couldn't come", Q(reply='no')),
    ('none', 'No reply', Q(reply='')),
]
SHOW = {key: where for key, _, where in SHOWS}
REPLY_WORDS = {'yes': 'Came to the wedding', 'no': "Couldn't come", '': 'Never replied'}


def _base(request):
    return settings.SITE_URL or request.build_absolute_uri('/').rstrip('/')


def thanks_path(guest, path_of):
    """The guest's thank-you note: /thank-you?name=Their+Name, or ?g=<code> when another guest's name
    reads the same (see names.paths)."""
    path = path_of(guest)
    return '/thank-you' + (path[1:] if path.startswith('/?') else f'?g={guest.code}')


def thanks_link(request, guest, path_of=None):
    return _base(request) + thanks_path(guest, path_of or names.paths())


def _show_of(guest):
    return {'yes': 'yes', 'no': 'no'}.get(guest.reply, 'none')


@couple_only
def page(request):
    mode = 'general' if request.GET.get('mode') == 'general' else 'personal'
    show = request.GET.get('show') if request.GET.get('show') in SHOW else 'yes'
    path_of = names.paths()
    counts = Guest.objects.aggregate(
        everyone=Count('id'), thanked=Count('id', filter=Q(thanked_at__isnull=False)),
        **{key: Count('id', filter=where) for key, _, where in SHOWS},
        **{f'{key}_thanked': Count('id', filter=where & Q(thanked_at__isnull=False)) for key, _, where in SHOWS},
    )
    guests = list(Guest.objects.filter(SHOW[show]).order_by('thanked_at', 'name'))
    for guest in guests:
        guest.thanks_path = thanks_path(guest, path_of)
        guest.reply_words = REPLY_WORDS.get(guest.reply, '')
    # The next guest to thank: the first on this list not thanked yet who has a WhatsApp number.
    following = next((guest for guest in guests if guest.thanked_at is None and guest.phone), None)
    if following:
        following.text = whatsapp.thanks_message(following, _base(request) + following.thanks_path)
    general_link = _base(request) + '/thank-you'
    general_text = whatsapp.thanks_all(general_link)
    return render(request, 'couple/thanks.html', {
        'section': 'thanks',
        'mode': mode,
        'show': show,
        'tabs': [{'key': key, 'label': label, 'count': counts[key], 'thanked': counts[f'{key}_thanked']}
                 for key, label, _ in SHOWS],
        'counts': counts,
        'share': round(100 * counts['thanked'] / counts['everyone']) if counts['everyone'] else 0,
        'guests': guests,
        'following': following,
        'general_link': general_link,
        'general_text': general_text,
        'general_share': whatsapp.share_url(general_text),
    })


@require_POST
@couple_only
def send(request, pk):
    """WhatsApp, on a chat with the guest, with their thank-you message written. The page notes they
    were thanked."""
    guest = get_object_or_404(Guest, pk=pk)
    if not guest.phone:
        messages.error(request, f'{guest.name} has no WhatsApp number yet. Add it on their page first, '
                                'or copy their link and send it another way.')
        return redirect(reverse('couple:thanks') + f'?show={_show_of(guest)}')
    guest.thanked_at = timezone.now()
    guest.save(update_fields=['thanked_at'])
    return redirect(whatsapp.text_url(guest, whatsapp.thanks_message(guest, thanks_link(request, guest))))


@require_POST
@couple_only
def mark(request, pk):
    """For a guest thanked some other way (in person, by phone): marked thanked, or back to not yet."""
    guest = get_object_or_404(Guest, pk=pk)
    guest.thanked_at = None if guest.thanked_at else timezone.now()
    guest.save(update_fields=['thanked_at'])
    show = request.POST.get('show', '')
    return redirect(reverse('couple:thanks') + (f'?show={show}' if show in SHOW else ''))
