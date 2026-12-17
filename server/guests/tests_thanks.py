"""Checks for the thank-you note (thank-you.html at /thank-you) and the couple's Thank you page."""
import json
import re
from urllib.parse import unquote

from django.test import TestCase
from django.urls import reverse

from .models import Guest
from .tests_admin import admin_with_two_step, one_at_every_stage


def data_of(response):
    found = re.search(r'<script id="invite-data" type="application/json">(.*?)</script>', response.content.decode(), re.S)
    return json.loads(found.group(1))


class ThankYouNoteTests(TestCase):
    def setUp(self):
        self.guests = one_at_every_stage()

    def test_the_plain_link_thanks_everyone(self):
        response = self.client.get('/thank-you')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'thank-you-card-v2.jpg')
        self.assertEqual(data_of(response), {'mode': 'thanks'})
        self.assertEqual(self.client.get('/thank-you/').status_code, 200)

    def test_a_guest_who_came_is_greeted_and_thanked_for_coming(self):
        data = data_of(self.client.get('/thank-you?name=Sunil+and+Kamala'))
        self.assertEqual((data['name'], data['came']), ('Sunil & Kamala', 'yes'))
        # "Look back at our invitation" is their own invitation.
        self.assertEqual(data['link'], '/?name=Sunil+and+Kamala')

    def test_a_guest_who_could_not_come(self):
        self.assertEqual(data_of(self.client.get('/thank-you?name=bandara'))['came'], 'no')

    def test_a_code_link(self):
        guest = self.guests['opened']
        data = data_of(self.client.get(f'/thank-you?g={guest.code}'))
        self.assertEqual((data['name'], data['came']), ('Jayasinghe', ''))

    def test_a_name_not_on_the_list_is_still_greeted(self):
        data = data_of(self.client.get('/thank-you?name=Ruwan'))
        self.assertEqual(data['name'], 'Ruwan')
        self.assertNotIn('came', data)

    def test_the_card_picture_is_published(self):
        self.assertEqual(self.client.get('/assets/couple/thank-you-card-v2.jpg').status_code, 200)


class ThankYouPageTests(TestCase):
    def setUp(self):
        self.guests = one_at_every_stage()
        self.client.force_login(admin_with_two_step())

    def test_the_page_lists_those_who_came_first(self):
        Guest.objects.filter(pk=self.guests['coming'].pk).update(phone='94770000009')
        response = self.client.get(reverse('couple:thanks'))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Next to thank')
        self.assertContains(response, '/thank-you?name=Sunil+and+Kamala')
        self.assertNotContains(response, '>Bandara<')
        self.assertContains(self.client.get(reverse('couple:thanks') + '?show=no'), 'Bandara')

    def test_general_shows_the_link_and_message_for_everyone(self):
        response = self.client.get(reverse('couple:thanks') + '?mode=general')
        self.assertContains(response, 'To all our dear family and friends')
        self.assertContains(response, 'https://api.whatsapp.com/send?text=')

    def test_send_opens_whatsapp_with_their_note_and_marks_them_thanked(self):
        guest = self.guests['coming']
        guest.phone = '94770000009'
        guest.save()
        response = self.client.post(reverse('couple:thanks_send', args=[guest.pk]))
        self.assertTrue(response['Location'].startswith('https://api.whatsapp.com/send?phone=94770000009&text='))
        text = unquote(response['Location'])
        self.assertIn('Dear Sunil & Kamala', text)
        self.assertIn('celebrating our wedding with us', text)
        self.assertIn('/thank-you?name=Sunil+and+Kamala', text)
        guest.refresh_from_db()
        self.assertIsNotNone(guest.thanked_at)

    def test_a_guest_who_could_not_come_gets_their_own_words(self):
        guest = self.guests['declined']
        guest.phone = '94770000010'
        guest.save()
        text = unquote(self.client.post(reverse('couple:thanks_send', args=[guest.pk]))['Location'])
        self.assertIn('We missed you', text)

    def test_no_number_goes_back_with_a_note(self):
        guest = self.guests['opened']
        response = self.client.post(reverse('couple:thanks_send', args=[guest.pk]), follow=True)
        self.assertContains(response, 'has no WhatsApp number')
        guest.refresh_from_db()
        self.assertIsNone(guest.thanked_at)

    def test_marked_thanked_another_way_and_back(self):
        guest = self.guests['coming']
        self.client.post(reverse('couple:thanks_mark', args=[guest.pk]), {'show': 'yes'})
        guest.refresh_from_db()
        self.assertIsNotNone(guest.thanked_at)
        self.client.post(reverse('couple:thanks_mark', args=[guest.pk]))
        guest.refresh_from_db()
        self.assertIsNone(guest.thanked_at)

    def test_signed_out_cannot_see_it(self):
        self.client.logout()
        self.assertEqual(self.client.get(reverse('couple:thanks')).status_code, 302)
