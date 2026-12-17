"""The WhatsApp messages each guest is sent with their link: the invitation, and a reminder.

On 10 November 2026 the couple asked for the message to say nothing but whose wedding it is: with the
date and place written out, a guest has no reason to open the link, and the link is where they see
their invitation and reply. On 11 November 2026 the couple gave the final wording below, greeting each
guest by the name on their invitation, and their own wording for the reminder sent to those who have
not answered. {link} is the guest's own invitation.
"""
from urllib.parse import quote

INVITATION = (
    'Dear {name},\n'
    '\n'
    'With joyful hearts, we invite you to celebrate one of the most cherished moments of our lives '
    'as we begin our forever together. ✨💍\n'
    '\n'
    'Your personal invitation is waiting for you below. We would be delighted for you to open it, '
    "explore all the details, and let us know if you'll be joining us on our special day.\n"
    '\n'
    'Your invitation 👇\n'
    '{link}\n'
    '\n'
    'Your presence would mean more to us than words can express. 🤍\n'
    '\n'
    'With love and excitement,\n'
    'Naveen & Dulanjani 🌸'
)

REMINDER = (
    '💌 Dear {name},\n'
    '\n'
    'Just a little note from us. 😊\n'
    '\n'
    "We're busy counting down to one of the happiest days of our lives, and as we finalize our plans, "
    "we realized we haven't heard back from you yet.\n"
    '\n'
    "We would absolutely love to celebrate this special moment with you. If you haven't had a chance to "
    'respond yet, please take a moment to open your invitation and let us know.\n'
    '\n'
    'Your Invitation 👇\n'
    '{link}\n'
    '\n'
    'Sending lots of love, and hoping to celebrate together soon. 🤍✨\n'
    'Naveen & Dulanjani 🌸'
)


def message(guest, link, reminder=False):
    return (REMINDER if reminder else INVITATION).format(name=guest.name, link=link)


def chat_url(guest, link, reminder=False):
    """WhatsApp, open on a chat with the guest and the message already written.

    api.whatsapp.com rather than the shorter wa.me: wa.me redirects there, and on the way it replaces
    every emoji with a "?" box, so the guest received the message without a single one of them.
    """
    return f'https://api.whatsapp.com/send?phone={guest.phone}&text={quote(message(guest, link, reminder))}'


# The table message, sent from the Tables page on the morning of the wedding (or the evening before) to
# everyone who said yes, and the short one for a guest moved after theirs went out. English only, like
# the invitation. {link} opens a small page with their table (table.html), and from it the invitation.
TABLE = (
    '{greeting}, {name}! 🌸\n'
    '\n'
    "{day}, and we can't wait to celebrate with you. ✨\n"
    '\n'
    'Your table: {where}\n'
    '{seats}\n'
    '\n'
    '{lead}\n'
    '{link}\n'
    '\n'
    'See you soon! 🤍\n'
    'Naveen & Dulanjani 💍'
)

CHANGE = (
    'Dear {name}, a small change from us: your table is now {where}. 🌸\n'
    '\n'
    '{lead}\n'
    '{link}\n'
    '\n'
    'See you soon! 🤍\n'
    'Naveen & Dulanjani'
)


def table_message(guest, table, link, *, days, hour, show_map, show_mates, change=False):
    """The words of a guest's table message. days is how many days are left until the wedding and hour
    the hour it is now, both Sri Lanka time, so the greeting fits when it is sent."""
    if change:
        where = 'with us, at our own table' if table.is_couple else f'Table {table.number}'
        lead = 'See where it is 👇' if show_map else 'Your invitation 👇'
        return CHANGE.format(name=guest.name, where=where, lead=lead, link=link)
    greeting = 'Good morning' if hour < 12 else 'Good afternoon' if hour < 17 else 'Good evening'
    day = 'Today is the day' if days <= 0 else 'Tomorrow is the day' if days == 1 else 'Our big day is almost here'
    people = guest.people or guest.seats
    seats = f"We've kept {people} seats for you there." if people > 1 else 'Your seat is waiting for you there.'
    # The message only promises a map when the guest will really see one.
    lead = ('See where it is in the Centrium Ballroom 👇' if show_map else
            'See who you’re sitting with 👇' if show_mates else 'Your table is on your invitation too 👇')
    where = 'With us, at our own table' if table.is_couple else f'Table {table.number}'
    return TABLE.format(greeting=greeting, name=guest.name, day=day, where=where, seats=seats, lead=lead, link=link)


def text_url(guest, text):
    """WhatsApp, open on a chat with the guest and these words already written."""
    return f'https://api.whatsapp.com/send?phone={guest.phone}&text={quote(text)}'


# The thank-you messages, sent after the wedding from the Thank you page. English only, like the
# invitation; the note they link to (thank-you.html) is in both languages. Each guest's words follow
# their reply: thanks for coming, thanks for their wishes from afar, or thanks for their love. {link}
# is their own thank-you note. THANKS_ALL goes with the plain link, to share in a group, a chat or
# a WhatsApp Status.
THANKS = {
    'yes': (
        'Dear {name},\n'
        '\n'
        'Thank you so much for celebrating our wedding with us. 🤍 Having you there made our day '
        'more special than words can say.\n'
        '\n'
        "We've written a little thank-you note for you 👇\n"
        '{link}\n'
        '\n'
        'With love and gratitude,\n'
        'Naveen & Dulanjani 🌸'
    ),
    'no': (
        'Dear {name},\n'
        '\n'
        'Thank you for your love and kind wishes on our wedding day. 🤍 We missed you, and we felt '
        'your blessings all the same.\n'
        '\n'
        "We've written a little thank-you note for you 👇\n"
        '{link}\n'
        '\n'
        'With love and gratitude,\n'
        'Naveen & Dulanjani 🌸'
    ),
    '': (
        'Dear {name},\n'
        '\n'
        'Thank you for all your love and blessings as we began our forever together. 🤍\n'
        '\n'
        "We've written a little thank-you note for you 👇\n"
        '{link}\n'
        '\n'
        'With love and gratitude,\n'
        'Naveen & Dulanjani 🌸'
    ),
}

THANKS_ALL = (
    'To all our dear family and friends 🤍\n'
    '\n'
    'Thank you for celebrating our wedding with us, in person and in spirit. Your love, blessings and '
    'kind wishes made our day more beautiful than we could have imagined. ✨\n'
    '\n'
    'A little thank-you note from us 👇\n'
    '{link}\n'
    '\n'
    'With love and gratitude,\n'
    'Naveen & Dulanjani 🌸'
)


def thanks_message(guest, link):
    return THANKS.get(guest.reply, THANKS['']).format(name=guest.name, link=link)


def thanks_all(link):
    return THANKS_ALL.format(link=link)


def share_url(text):
    """WhatsApp with these words written and no one chosen yet: the couple pick a chat, a group or
    their Status themselves."""
    return f'https://api.whatsapp.com/send?text={quote(text)}'
