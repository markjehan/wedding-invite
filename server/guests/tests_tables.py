"""Checks for the Tables page: seating everyone who said yes, the room they sit in, the table numbers sent
on WhatsApp, the hotel's lists, and each guest's table on their own invitation from the wedding morning."""
import base64
import json
from datetime import timedelta
from io import BytesIO
from unittest import mock
from urllib.parse import unquote

from django.contrib.auth.models import User
from django.db import DatabaseError
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from allauth.mfa.totp.internal.auth import TOTP, generate_totp_secret
from openpyxl import load_workbook

from . import seating, whatsapp
from .models import REVEAL_AT, Guest, RoomItem, Table, TableNote, TablePlan
from .tests import invite_data
from .tests_admin import admin_with_two_step


def plan_of(client):
    return client.get(reverse('couple:tables_now')).json()


def save(client, data):
    return client.post(reverse('couple:tables_save'), json.dumps(data), content_type='application/json')


def boot_of(response):
    return json.loads(response.content.decode().split('<script id="tables-boot" type="application/json">')[1].split('</script>')[0])


def table(key, n, seats=10, **more):
    return {'key': key, 'n': n, 'seats': seats, 'shape': 'round', 'x': 100.0 + n * 10, 'y': 300.0, 'rot': 0, 'couple': False, **more}


COUPLE = {'key': 'couple', 'n': 0, 'seats': 2, 'shape': 'round', 'x': 450.0, 'y': 160.0, 'rot': 0, 'couple': True}


class TablesTestCase(TestCase):
    def setUp(self):
        self.client.force_login(admin_with_two_step())
        now = timezone.now()
        self.sunil = Guest.objects.create(name='Sunil & Kamala', seats=2, side='bride', phone='94770000001', reply='yes',
                                          people=2, replied_at=now)
        self.perera = Guest.objects.create(name='The Perera family', seats=4, side='groom', phone='94770000002', reply='yes',
                                           people=4, replied_at=now)
        self.nimal = Guest.objects.create(name='Nimal', seats=1, side='groom', reply='yes', people=1, replied_at=now)
        self.bandara = Guest.objects.create(name='Bandara', seats=2, reply='no', replied_at=now)
        self.waiting = Guest.objects.create(name='Amali', seats=3, phone='94770000005')

    def seat_plan(self, seats=None, version=None, tables=None, items=None):
        """A room with the couple's table and two round tables, with Sunil & Kamala at 1 and the Pereras at 2."""
        return {'version': plan_of(self.client)['version'] if version is None else version, 'size': 154, 'per': 10,
                'tables': tables if tables is not None else [COUPLE, table('t1', 1), table('t2', 2)],
                'items': items if items is not None else [{'key': 'door', 'kind': 'entrance', 'x': 450, 'y': 998, 'k': 1, 'rot': 0}],
                'seats': seats if seats is not None else {str(self.sunil.pk): 't1', str(self.perera.pk): 't2', str(self.nimal.pk): None}}


class SignInTests(TestCase):
    def test_every_tables_address_needs_the_couples_sign_in(self):
        guest = Guest.objects.create(name='Nimal', reply='yes', people=1)
        for url in [reverse('couple:tables'), reverse('couple:tables_send'), reverse('couple:tables_hall'), reverse('couple:tables_now'),
                    reverse('couple:tables_floor'), reverse('couple:tables_message', args=[guest.pk]),
                    reverse('couple:tables_hotel'), reverse('couple:tables_hotel_sheet'), reverse('couple:tables_board')]:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 302, url)
            self.assertTrue(response['Location'].startswith(reverse('account_login')), url)
        for url in [reverse('couple:tables_save'), reverse('couple:tables_settings'), reverse('couple:tables_floor'),
                    reverse('couple:tables_note', args=[1])]:
            response = self.client.post(url, '{}', content_type='application/json')
            self.assertEqual(response.status_code, 302, url)
        self.assertFalse(Table.objects.exists())

    def test_an_account_that_is_not_the_couples_gets_nothing(self):
        user = User.objects.create_user('friend', password='not-the-couple-123')
        TOTP.activate(user, generate_totp_secret())
        self.client.force_login(user)
        self.assertEqual(self.client.get(reverse('couple:tables')).status_code, 403)
        self.assertEqual(self.client.get(reverse('couple:tables_now')).status_code, 403)


class PageTests(TablesTestCase):
    def test_the_page_carries_the_plan_and_everyone_coming(self):
        response = self.client.get(reverse('couple:tables'))
        # Three tabs: the seating chart, sending table numbers, and the map of the hall.
        for words in ('Seat guests', 'Still to seat', 'Send table numbers', 'Hall map'):
            self.assertContains(response, words)
        self.assertContains(response, 'id="tables-boot"')
        boot = json.loads(response.content.decode().split('<script id="tables-boot" type="application/json">')[1].split('</script>')[0])
        names = {guest['name'] for guest in boot['state']['guests']}
        # Only those who said yes are seated; replies still to come are counted, not listed.
        self.assertEqual(names, {'Sunil & Kamala', 'The Perera family', 'Nimal'})
        self.assertEqual(boot['state']['waiting'], {'invitations': 1, 'seats': 3})
        self.assertEqual(boot['view'], 'seat')
        self.assertIsNone(boot['newSince'])
        self.assertEqual(self.client.get(reverse('couple:tables_send')).status_code, 200)

    def test_the_hall_map_tab_is_always_there(self):
        # The map is the hotel's own plan of the hall, so its tab is there whether or not guests see it.
        hall = self.client.get(reverse('couple:tables_hall'))
        self.assertNotContains(hall, 'data-view="hall" aria-selected="false" hidden')
        self.assertContains(hall, 'class="hall-map is-live"')
        self.assertEqual(boot_of(hall)['view'], 'hall')
        TablePlan.objects.filter(pk=1).update(map_on=False, show_map=False)
        self.assertEqual(boot_of(self.client.get(reverse('couple:tables_hall')))['view'], 'hall')

    def test_guests_who_said_yes_since_the_last_visit_are_new(self):
        self.client.get(reverse('couple:tables'))
        response = self.client.get(reverse('couple:tables'))
        boot = json.loads(response.content.decode().split('<script id="tables-boot" type="application/json">')[1].split('</script>')[0])
        self.assertIsNotNone(boot['newSince'])

    def test_the_menu_and_home_lead_to_it(self):
        home = self.client.get(reverse('couple:overview'))
        self.assertContains(home, 'href="/admin/tables/"')
        self.assertContains(home, '3 of those coming have no table yet')
        self.assertContains(home, 'Seat them at tables')

    def test_a_page_that_already_has_the_plan_is_told_so(self):
        first = plan_of(self.client)
        again = self.client.get(reverse('couple:tables_now'), {'stamp': first['stamp']}).json()
        self.assertEqual(again, {'same': True, 'stamp': first['stamp']})
        Guest.objects.filter(pk=self.waiting.pk).update(reply='yes', people=3)
        changed = self.client.get(reverse('couple:tables_now'), {'stamp': first['stamp']}).json()
        self.assertIn('guests', changed)


class SaveTests(TablesTestCase):
    def test_the_room_and_the_seating_are_kept(self):
        response = save(self.client, self.seat_plan())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['version'], 1)
        self.assertEqual(Table.objects.count(), 3)
        self.assertTrue(Table.objects.get(key='couple').is_couple)
        self.assertEqual(RoomItem.objects.get().kind, 'entrance')
        self.sunil.refresh_from_db()
        self.perera.refresh_from_db()
        self.assertEqual((self.sunil.table.number, self.perera.table.number), (1, 2))
        self.assertIsNone(Guest.objects.get(pk=self.nimal.pk).table)

    def test_a_change_made_on_an_older_plan_is_turned_back(self):
        """Two phones at once: the second save, made before it saw the first, changes nothing."""
        old = plan_of(self.client)['version']
        self.assertEqual(save(self.client, self.seat_plan(version=old)).status_code, 200)
        late = save(self.client, self.seat_plan(version=old, seats={str(self.sunil.pk): 't2'}))
        self.assertEqual(late.status_code, 409)
        self.assertEqual(late.json()['error'], 'stale')
        self.assertEqual(late.json()['state']['version'], old + 1)
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table.key, 't1')

    def test_only_guests_who_are_coming_are_seated(self):
        save(self.client, self.seat_plan(seats={str(self.bandara.pk): 't1', str(self.waiting.pk): 't1', str(self.sunil.pk): 't1'}))
        self.assertIsNone(Guest.objects.get(pk=self.bandara.pk).table)
        self.assertIsNone(Guest.objects.get(pk=self.waiting.pk).table)
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table.key, 't1')

    def test_guests_the_page_did_not_mention_stay_where_they_are(self):
        save(self.client, self.seat_plan())
        save(self.client, self.seat_plan(seats={str(self.nimal.pk): 't1'}))
        self.assertEqual(Guest.objects.get(pk=self.perera.pk).table.key, 't2')
        self.assertEqual(Guest.objects.get(pk=self.nimal.pk).table.key, 't1')

    def test_taking_a_table_away_sends_its_guests_back_to_be_seated(self):
        save(self.client, self.seat_plan())
        save(self.client, self.seat_plan(tables=[COUPLE, table('t1', 1)], seats={str(self.sunil.pk): 't1'}))
        self.assertFalse(Table.objects.filter(key='t2').exists())
        self.assertIsNone(Guest.objects.get(pk=self.perera.pk).table)

    def test_moving_and_changing_a_table_keeps_who_sits_there(self):
        save(self.client, self.seat_plan())
        moved = table('t1', 7, seats=12, x=600.0, y=700.0, shape='long', rot=90)
        save(self.client, self.seat_plan(tables=[COUPLE, moved, table('t2', 2)], seats={}))
        t1 = Table.objects.get(key='t1')
        self.assertEqual((t1.number, t1.seats, t1.x, t1.y, t1.shape, t1.turn), (7, 12, 600.0, 700.0, 'long', 90))
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table, t1)

    def test_what_is_not_a_plan_is_refused(self):
        bad = [
            {**self.seat_plan(), 'tables': [table('t1', 1), table('t2', 1)]},  # two tables numbered 1
            {**self.seat_plan(), 'tables': [COUPLE, {**COUPLE, 'key': 'couple2'}]},  # two tables for the couple
            {**self.seat_plan(), 'tables': [table('t 1', 1)], 'seats': {}},  # a name that is not one
            {**self.seat_plan(), 'seats': {str(self.sunil.pk): 'nowhere'}},  # a table that is not in the room
            {**self.seat_plan(), 'items': [{'key': 'x', 'kind': 'swimming pool', 'x': 1, 'y': 1}]},
            {**self.seat_plan(), 'tables': [table(f't{n}', n) for n in range(1, 103)], 'seats': {}},
            {**self.seat_plan(), 'tables': [{**table('t1', 1), 'n': 'one'}], 'seats': {}},
            {**self.seat_plan(), 'version': None},
        ]
        for data in bad:
            response = save(self.client, data)
            self.assertEqual(response.status_code, 400, data)
        self.assertEqual(self.client.post(reverse('couple:tables_save'), 'not json', content_type='application/json').status_code, 400)
        self.assertFalse(Table.objects.exists())
        self.assertEqual(TablePlan.current().version, 0)

    def test_numbers_out_of_bounds_are_kept_inside_the_room(self):
        save(self.client, self.seat_plan(tables=[table('t1', 1, seats=500, x=-50.0, y=99999.0)], seats={}))
        t1 = Table.objects.get(key='t1')
        self.assertEqual((t1.seats, t1.x, t1.y), (40, 0, 1040))


class FreeSeatTests(TablesTestCase):
    def setUp(self):
        super().setUp()
        save(self.client, self.seat_plan())

    def test_a_guest_who_cannot_come_after_all_leaves_their_table(self):
        response = self.client.post(f'/{self.sunil.code}/reply', json.dumps({'attendance': 'no'}), content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(Guest.objects.get(pk=self.sunil.pk).table)
        note = TableNote.objects.get()
        self.assertEqual(note.text, "Sunil & Kamala changed their reply to can't come, so their seat at Table 1 is free again.")
        self.assertIn(note.text, [n['text'] for n in plan_of(self.client)['notes']])
        # Saying yes again keeps nothing reserved: they wait to be seated, and the note can be put away.
        self.client.post(reverse('couple:tables_note', args=[note.pk]))
        self.assertEqual(plan_of(self.client)['notes'], [])

    def test_saying_yes_again_keeps_their_table(self):
        self.client.post(f'/{self.sunil.code}/reply', json.dumps({'attendance': 'yes'}), content_type='application/json')
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table.key, 't1')
        self.assertFalse(TableNote.objects.exists())

    def test_the_couple_marking_them_not_coming_or_clearing_the_reply(self):
        self.client.post(reverse('couple:guest_fix', args=[self.sunil.pk]), {'do': 'not-coming'})
        self.assertIsNone(Guest.objects.get(pk=self.sunil.pk).table)
        self.client.post(reverse('couple:guest_fix', args=[self.perera.pk]), {'do': 'clear'})
        self.assertIsNone(Guest.objects.get(pk=self.perera.pk).table)
        self.assertEqual(TableNote.objects.count(), 2)
        self.assertTrue(TableNote.objects.filter(text__contains='The reply for The Perera family was cleared').exists())

    def test_clearing_many_replies_leaves_one_note(self):
        extra = [Guest.objects.create(name=f'Guest {n}', reply='yes', people=1) for n in range(4)]
        save(self.client, self.seat_plan(seats={str(guest.pk): 't1' for guest in extra}))
        self.client.post(reverse('couple:guest_bulk'), {'everyone': '1', 'do': 'clear'})
        self.assertFalse(Guest.objects.filter(table__isnull=False).exists())
        self.assertEqual(TableNote.objects.get().text, 'Replies were cleared for 6 guests who had a table, so their seats are free again.')


class SettingsTests(TablesTestCase):
    def settings_(self, data):
        return self.client.post(reverse('couple:tables_settings'), json.dumps(data), content_type='application/json')

    def test_when_tables_appear_and_what_guests_see(self):
        self.assertEqual(TablePlan.current().reveal_at, REVEAL_AT)
        response = self.settings_({'reveal': 'sun6pm', 'mates': False, 'mapOn': True, 'map': True, 'fade': 0.5})
        self.assertEqual(response.status_code, 200)
        plan = TablePlan.current()
        self.assertEqual(plan.reveal_at, seating.REVEALS['sun6pm'])
        self.assertEqual((plan.show_mates, plan.map_on, plan.show_map, plan.floor_fade), (False, True, True, 0.5))
        self.assertEqual(response.json()['settings']['revealWords'], '6.00 pm on Sunday 6 December')
        self.assertEqual(self.settings_({'reveal': 'tomorrow'}).status_code, 400)
        # The "Check your table" links start off and the table card on the invitation starts on.
        self.assertEqual((plan.show_links, plan.show_card), (False, True))
        settings = self.settings_({'links': True, 'card': False}).json()['settings']
        self.assertEqual((settings['links'], settings['card']), (True, False))
        plan = TablePlan.current()
        self.assertEqual((plan.show_links, plan.show_card), (True, False))
        self.settings_({'fade': 5})
        self.assertEqual(TablePlan.current().floor_fade, .8)

    def test_the_couple_can_show_tables_now_or_at_a_time_they_choose(self):
        response = self.settings_({'reveal': 'now'})
        self.assertTrue(response.json()['settings']['revealed'])
        self.assertTrue(TablePlan.current().revealed())
        # A day and time of their own, in Sri Lanka time: guests stop seeing tables until then.
        response = self.settings_({'reveal': '2026-12-06T19:30'})
        self.assertEqual(response.json()['settings']['revealWords'], '7.30 pm on Sunday 6 December')
        self.assertEqual(response.json()['settings']['revealLocal'], '2026-12-06T19:30')
        # Nothing after the wedding day, and nothing that isn't a time.
        for wrong in ('2026-12-08T09:00', '6 December', '', None, 5):
            self.assertEqual(self.settings_({'reveal': wrong}).status_code, 400)
        self.assertEqual(TablePlan.current().reveal_at.isoformat(), '2026-12-06T14:00:00+00:00')

    def test_guests_see_the_hall_until_it_is_hidden(self):
        # On from the start: the map is the hotel's own plan.
        plan = TablePlan.current()
        self.assertEqual((plan.map_on, plan.show_map), (True, True))
        self.assertTrue(plan_of(self.client)['settings']['map'])
        # Hidden in Settings, both switches go off and guests stop seeing it.
        self.assertEqual(self.settings_({'mapOn': False}).json()['settings']['map'], False)
        plan = TablePlan.current()
        self.assertEqual((plan.map_on, plan.show_map), (False, False))
        # One switch alone never shows it again.
        self.settings_({'map': True})
        self.assertFalse(TablePlan.current().show_map)
        settings = self.settings_({'mapOn': True, 'map': True}).json()['settings']
        self.assertEqual((settings['mapOn'], settings['map']), (True, True))
        # Even if the switch for guests were left on in the database, a map switched off is never theirs.
        TablePlan.objects.filter(pk=1).update(map_on=False, show_map=True)
        self.assertFalse(plan_of(self.client)['settings']['map'])

    def test_a_plan_kept_before_the_hotels_map_is_switched_on_once(self):
        # The migration that made the map the hotel's own turns guests' map on for the plan already kept.
        from importlib import import_module
        from django.apps import apps
        TablePlan.objects.filter(pk=1).update(map_on=False, show_map=False)
        import_module('guests.migrations.0007_hotel_hall_map').show_the_hall(apps, None)
        plan = TablePlan.current()
        self.assertEqual((plan.map_on, plan.show_map), (True, True))

    def test_the_hotels_plan_is_kept_and_served(self):
        picture = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\nfake').decode()
        response = self.client.post(reverse('couple:tables_floor'), json.dumps({'picture': picture}), content_type='application/json')
        self.assertEqual(response.json()['settings']['floor'], 1)
        served = self.client.get(reverse('couple:tables_floor'))
        self.assertEqual((served['Content-Type'], served.content), ('image/png', b'\x89PNG\r\n\x1a\nfake'))
        for bad in ['data:text/html;base64,PGI+', 'data:image/png;base64,%%%', 'javascript:alert(1)',
                    'data:image/jpeg;base64,' + 'A' * 2_450_000]:
            response = self.client.post(reverse('couple:tables_floor'), json.dumps({'picture': bad}), content_type='application/json')
            self.assertEqual(response.status_code, 400, bad[:30])
        self.client.post(reverse('couple:tables_floor'), json.dumps({'picture': None}), content_type='application/json')
        self.assertEqual(self.client.get(reverse('couple:tables_floor')).status_code, 404)


class SendTests(TablesTestCase):
    def setUp(self):
        super().setUp()
        save(self.client, self.seat_plan())

    def test_whatsapp_opens_with_their_table_and_notes_which_one(self):
        response = self.client.post(reverse('couple:send', args=[self.sunil.pk]), {'kind': 'table'})
        self.assertTrue(response['Location'].startswith('https://api.whatsapp.com/send?phone=94770000001&text='))
        text = unquote(response['Location'])
        self.assertIn('Your table: Table 1\nWe\'ve kept 2 seats for you there.', text)
        self.assertIn('See where it is in the Centrium Ballroom 👇\nhttp://testserver/?name=Sunil+and+Kamala&table=1&v=2', text)
        self.sunil.refresh_from_db()
        self.assertEqual(self.sunil.table_sent_number, 1)
        self.assertIsNotNone(self.sunil.table_sent_at)
        # The invitation itself was not sent again by this.
        self.assertIsNone(self.sunil.sent_at)

    def test_a_guest_moved_since_gets_the_change(self):
        self.client.post(reverse('couple:send', args=[self.sunil.pk]), {'kind': 'table'})
        save(self.client, self.seat_plan(seats={str(self.sunil.pk): 't2'}))
        guest = next(g for g in plan_of(self.client)['guests'] if g['id'] == self.sunil.pk)
        self.assertEqual((guest['table'], guest['sentTable']), ('t2', 1))
        text = unquote(self.client.post(reverse('couple:send', args=[self.sunil.pk]), {'kind': 'change'})['Location'])
        self.assertIn('a small change from us: your table is now Table 2.', text)
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table_sent_number, 2)

    def test_the_couples_own_table_is_said_as_theirs(self):
        save(self.client, self.seat_plan(seats={str(self.sunil.pk): 'couple'}))
        text = unquote(self.client.post(reverse('couple:send', args=[self.sunil.pk]), {'kind': 'table'})['Location'])
        self.assertIn('Your table: With us, at our own table', text)
        self.assertEqual(Guest.objects.get(pk=self.sunil.pk).table_sent_number, 0)

    def test_nobody_is_sent_a_table_they_do_not_have(self):
        unseated = Guest.objects.create(name='Not seated', phone='94770000009', reply='yes', people=1)
        response = self.client.post(reverse('couple:send', args=[unseated.pk]), {'kind': 'table'})
        self.assertRedirects(response, reverse('couple:tables'), fetch_redirect_response=False)
        self.assertIsNone(Guest.objects.get(pk=unseated.pk).table_sent_at)
        # Nimal is seated nowhere and has no number either: his own page asks for the number first.
        response = self.client.post(reverse('couple:send', args=[self.nimal.pk]), {'kind': 'table'})
        self.assertRedirects(response, reverse('couple:guest', args=[self.nimal.pk]), fetch_redirect_response=False)

    def test_the_message_to_read_first(self):
        data = self.client.get(reverse('couple:tables_message', args=[self.perera.pk])).json()
        self.assertIn('Your table: Table 2', data['text'])
        self.assertEqual(data['phone'], '+94 77 000 0002')
        self.assertEqual(self.client.get(reverse('couple:tables_message', args=[self.nimal.pk])).status_code, 404)

    def test_the_message_promises_a_map_only_while_guests_see_one(self):
        message = lambda: self.client.get(reverse('couple:tables_message', args=[self.sunil.pk])).json()['text']
        self.assertIn('See where it is in the Centrium Ballroom', message())
        TablePlan.objects.filter(pk=1).update(map_on=False, show_map=False)
        self.assertNotIn('Centrium Ballroom', message())
        # One switch alone is not enough.
        TablePlan.objects.filter(pk=1).update(show_map=True)
        self.assertNotIn('Centrium Ballroom', message())

    def test_the_greeting_fits_when_it_is_sent(self):
        guest, table_ = Guest(name='Nimal', people=1), Table(number=4)
        say = lambda **when: whatsapp.table_message(guest, table_, 'L', show_map=False, show_mates=True, **when)
        self.assertTrue(say(days=0, hour=7).startswith('Good morning, Nimal! 🌸\n\nToday is the day'))
        self.assertTrue(say(days=1, hour=19).startswith('Good evening, Nimal! 🌸\n\nTomorrow is the day'))
        self.assertIn('Our big day is almost here', say(days=5, hour=13))
        self.assertIn('Your seat is waiting for you there.', say(days=0, hour=7))
        self.assertIn('See where it is in the Centrium Ballroom 👇',
                      whatsapp.table_message(guest, table_, 'L', days=0, hour=7, show_map=True, show_mates=True))
        self.assertIn('Your table is on your invitation too 👇',
                      whatsapp.table_message(guest, table_, 'L', days=0, hour=7, show_map=False, show_mates=False))


class GuestPageTests(TablesTestCase):
    def setUp(self):
        super().setUp()
        save(self.client, self.seat_plan(seats={str(self.sunil.pk): 't1', str(self.perera.pk): 't1'}))
        self.client.logout()

    def reveal(self, **more):
        TablePlan.objects.filter(pk=1).update(reveal_at=timezone.now() - timedelta(minutes=1), **more)

    def test_nothing_shows_before_the_tables_appear(self):
        data = invite_data(self.client.get(f'/{self.sunil.code}'))
        self.assertNotIn('table', data)
        self.assertNotIn('table', invite_data(self.client.get('/?name=Sunil+and+Kamala')))

    def test_the_couple_can_look_early(self):
        self.client.force_login(User.objects.get(username='couple'))
        data = invite_data(self.client.get(f'/{self.sunil.code}'))
        self.assertEqual(data['table']['number'], 1)
        self.assertEqual(data['table']['preview'], {'en': '6.00 am on Monday 7 December', 'si': 'දෙසැම්බර් 7 සඳුදා, පෙ.ව. 6.00'})

    def test_from_the_morning_each_guest_sees_their_table(self):
        # Who else is at their table shows only once the couple tick it.
        self.reveal(show_mates=True)
        data = invite_data(self.client.get(f'/{self.sunil.code}'))
        self.assertEqual(data['table'], {'number': 1, 'people': 2, 'couple': False, 'links': False, 'card': True,
                                         'mates': [{'name': 'The Perera family', 'si': 'The Perera family'}],
                                         'map': {'mine': 1}})
        # Tablemates are names only: never a phone number, a side or anything else.
        self.assertNotIn('94770000002', json.dumps(data))
        unseated = invite_data(self.client.get('/?name=Nimal'))
        self.assertEqual(unseated['table'], {'number': None, 'people': 1, 'links': False, 'card': True})
        self.assertNotIn('table', invite_data(self.client.get(f'/{self.bandara.code}')))
        self.assertNotIn('table', invite_data(self.client.get(f'/{self.waiting.code}')))

    def test_tablemates_and_the_map_follow_the_couples_switches(self):
        self.reveal(show_mates=False)
        data = invite_data(self.client.get(f'/{self.sunil.code}'))['table']
        self.assertNotIn('mates', data)
        # The hall is the hotel's own plan, drawn on the page: all the page is told is which table is theirs.
        self.assertEqual(data['map'], {'mine': 1})
        self.reveal(map_on=False, show_map=False)
        self.assertNotIn('map', invite_data(self.client.get(f'/{self.sunil.code}'))['table'])
        self.reveal(map_on=False, show_map=True)
        self.assertNotIn('map', invite_data(self.client.get(f'/{self.sunil.code}'))['table'])

    def test_the_couples_table_is_the_head_table(self):
        Guest.objects.filter(pk=self.nimal.pk).update(table=Table.objects.get(key='couple'))
        self.reveal()
        data = invite_data(self.client.get(f'/{self.nimal.code}'))['table']
        self.assertTrue(data['couple'])
        self.assertEqual(data['map'], {'mine': 0})

    def test_a_table_the_hotels_plan_does_not_have_gives_no_map(self):
        # The hotel's plan has Tables 1 to 22; where a table stood on the old hand-built map plays no part.
        Table.objects.filter(key='t1').update(number=23)
        self.reveal()
        data = invite_data(self.client.get(f'/{self.sunil.code}'))['table']
        self.assertEqual(data['number'], 23)
        self.assertNotIn('map', data)
        Table.objects.filter(key='t1').update(number=22, x=None, y=None)
        self.assertEqual(invite_data(self.client.get(f'/{self.sunil.code}'))['table']['map'], {'mine': 22})

    def test_a_table_link_opens_the_small_table_page(self):
        self.reveal()
        page = self.client.get(f'/{self.sunil.code}?table=1').content.decode()
        self.assertIn('id="table-page"', page)
        self.assertNotIn('door-intro', page)
        self.assertEqual(invite_data(self.client.get(f'/{self.sunil.code}?table=1'))['table']['number'], 1)
        self.assertIn('assets/hall/table-1-v2.jpg', page)
        # Without ?table= it is the full invitation, doors and all.
        self.assertIn('door-intro', self.client.get(f'/{self.sunil.code}').content.decode())

    def test_a_table_link_before_the_tables_appear_is_the_invitation(self):
        page = self.client.get(f'/{self.sunil.code}?table=1').content.decode()
        self.assertNotIn('id="table-page"', page)
        self.assertIn('door-intro', page)

    def test_the_plain_invitation_points_to_the_board_on_the_day(self):
        self.assertNotIn('board', invite_data(self.client.get('/')))
        with mock.patch('guests.seating.timezone.now', return_value=REVEAL_AT + timedelta(minutes=1)):
            self.assertTrue(invite_data(self.client.get('/'))['board'])
            self.assertTrue(invite_data(self.client.get('/?name=Someone+Else'))['board'])

    def test_the_plain_invitation_never_asks_the_database(self):
        with self.assertNumQueries(0):
            self.client.get('/')

    def test_the_invitation_still_opens_if_the_tables_cannot_be_read(self):
        with mock.patch('guests.seating.for_guest', side_effect=DatabaseError('down')):
            response = self.client.get(f'/{self.sunil.code}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(invite_data(response)['mode'], 'general')


class DownloadTests(TablesTestCase):
    def setUp(self):
        super().setUp()
        save(self.client, self.seat_plan(seats={str(self.sunil.pk): 't1', str(self.perera.pk): 't2', str(self.nimal.pk): 'couple'}))

    def test_for_the_hotel(self):
        page = self.client.get(reverse('couple:tables_hotel'))
        self.assertContains(page, 'Top table')
        self.assertContains(page, 'The Perera family')
        self.assertContains(page, '9 people at 3 tables')
        # Notes for whoever keeps the code never show on the page.
        self.assertNotContains(page, '{#')
        self.assertNotContains(page, '.m..')
        # Each table says whose side it is for, from who sits there.
        self.assertContains(page, '<p class="ptable-side">Bride’s side</p>', html=False)
        self.assertContains(page, '<p class="ptable-side">Groom’s side</p>', html=False)
        # The hotel's own plan of the hall heads the list, with whose side each table is for and how full it is.
        self.assertContains(page, 'id="plan"')
        hall = json.loads(page.content.decode().split('<script id="hall" type="application/json">')[1].split('</script>')[0])
        self.assertEqual(hall, {'0': {'side': '', 'count': 3, 'seats': 2}, '1': {'side': 'bride', 'count': 2, 'seats': 10},
                                '2': {'side': 'groom', 'count': 4, 'seats': 10}})
        self.assertNotIn('Perera', json.dumps(hall))
        book = load_workbook(BytesIO(self.client.get(reverse('couple:tables_hotel_sheet')).content))
        rows = [[cell.value for cell in row] for row in book['Who sits where'].iter_rows(min_row=2)]
        self.assertEqual(rows, [['Top table', 'Naveen & Dulanjani', 2], ['Top table', 'Nimal', 1],
                                ['Table 1', 'Sunil & Kamala', 2], ['Table 2', 'The Perera family', 4]])
        totals = [[cell.value for cell in row] for row in book['Tables'].iter_rows(min_row=2)]
        self.assertEqual((totals[-1][0], totals[-1][2], totals[-1][3]), ('All tables', 22, 9))
        self.assertEqual([row[4] for row in totals[:3]], [None, 'Bride’s side', 'Groom’s side'])

    def test_the_entrance_board_goes_by_the_name_people_look_for(self):
        Guest.objects.create(name='Mr & Mrs Abeysekara', reply='yes', people=2)
        save(self.client, self.seat_plan(seats={str(Guest.objects.get(name='Mr & Mrs Abeysekara').pk): 't1'}))
        page = self.client.get(reverse('couple:tables_board')).content.decode()
        self.assertLess(page.index('Mr &amp; Mrs Abeysekara'), page.index('Nimal'))
        self.assertLess(page.index('Nimal'), page.index('The Perera family'))
        self.assertLess(page.index('The Perera family'), page.index('Sunil &amp; Kamala'))
        self.assertEqual(seating.board_key('Mr & Mrs Perera'), 'perera')
        self.assertEqual(seating.board_key('The Perera family'), 'perera family')
        self.assertEqual(seating.board_key('Mr'), 'mr')

    def test_the_guest_list_download_has_each_table(self):
        book = load_workbook(BytesIO(self.client.get(reverse('couple:export')).content))
        sheet = book.active
        header = [cell.value for cell in sheet[1]]
        self.assertEqual(header[-1], 'Table')
        tables = {row[0].value: row[-1].value for row in sheet.iter_rows(min_row=2)}
        self.assertEqual((tables['Sunil & Kamala'], tables['Nimal']), ('Table 1', 'Top table'))
        self.assertIn(tables['Bandara'], ('', None))


class SideTests(TestCase):
    def test_a_tables_side_comes_from_who_sits_there(self):
        sides = lambda *each: seating.table_side([Guest(name='Someone', side=side) for side in each])
        self.assertEqual(sides(), '')
        self.assertEqual(sides('bride', 'bride'), 'bride')
        self.assertEqual(sides('groom', ''), 'groom')
        self.assertEqual(sides('bride', 'groom', ''), 'both')
        self.assertEqual(sides('', ''), '')


class MigrationTests(TestCase):
    def test_the_new_guest_fields_can_be_left_empty(self):
        """The update adds to the guest list without changing what is there: pages from before the tables
        existed, still running for a minute while it goes live, can add guests without knowing of them."""
        for name in ('table', 'table_sent_at', 'table_sent_number'):
            self.assertTrue(Guest._meta.get_field(name).null, name)
