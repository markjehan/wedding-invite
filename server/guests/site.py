"""The invitation's own files, served from SITE_DIR.

Only what the page uses is public: index.html, every file it links to, the calendar files and the
assets folder (the stylesheets and scripts also reach into assets/ by themselves). SITE_DIR is the
project folder on the laptop, which also holds the git repository and the design notes, so anything
outside that list is refused. share.py draws the same line for the quick tunnel.
"""
import mimetypes
import re
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

from django.conf import settings
from django.utils.html import escape, json_script

# Python's table misses these on a stock Windows install, and a wrong type means the browser
# refuses the font or will not play the score.
for suffix, kind in {'.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.otf': 'font/otf',
                     '.woff': 'font/woff', '.woff2': 'font/woff2', '.ics': 'text/calendar'}.items():
    mimetypes.add_type(kind, suffix)

_cache = {}
# Google Search Console's proof that the site is ours: a file it names, like google1a2b3c4d5e6f7a8b.html,
# placed at the top of the project. It is how a Safe Browsing warning gets reviewed and lifted.
GOOGLE_PROOF = re.compile(r'google[0-9a-f]{16}\.html')


def _index():
    """index.html and the files it links to, read again whenever the file changes."""
    path = Path(settings.SITE_DIR) / 'index.html'
    stamp = path.stat().st_mtime_ns
    if _cache.get('stamp') != stamp:
        text = path.read_text(encoding='utf-8')
        linked = {'index.html'}

        class References(HTMLParser):
            def handle_starttag(self, tag, attrs):
                for key, value in attrs:
                    if key in {'src', 'href'} and value:
                        url = urlsplit(value)
                        if not url.scheme and not url.netloc and url.path:
                            linked.add(url.path.removeprefix('./'))

        References().feed(text)
        _cache.update(stamp=stamp, text=text, linked=linked)
    return _cache['text'], _cache['linked']


def public_file(name):
    """The file at this address if it is one the invitation uses, otherwise None."""
    parts = PurePosixPath(name).parts
    if not parts or name.startswith('/') or '\\' in name or any(part in {'..', '.'} or part.startswith('.') for part in parts):
        return None
    _, linked = _index()
    top = len(parts) == 1
    if not (name in linked or (top and name.endswith('.ics')) or (top and GOOGLE_PROOF.fullmatch(name)) or parts[0] == 'assets'):
        return None
    root = Path(settings.SITE_DIR).resolve()
    path = (root / name).resolve()
    if not path.is_file() or not path.is_relative_to(root):
        return None
    return path


def content_type(path):
    return mimetypes.guess_type(path.name)[0] or 'application/octet-stream'


def page(data, base='', card=None, table=False, file=None):
    """index.html with what the page needs to know about this visit, as JSON for invitation.js.

    `base` is the site's address, like https://wedding-invite-mark-6689.vercel.app: the link card's
    picture is given in full, because WhatsApp will not follow a relative address to fetch it. `card`
    ({image, title, alt}) changes the link card itself: a guest's table link shows their table. With
    `table`, it is table.html instead: the small page a table message opens. `file` names another page
    of the same kind, like thank-you.html.
    """
    file = file or ('table.html' if table else None)
    text = (Path(settings.SITE_DIR) / file).read_text(encoding='utf-8') if file else _index()[0]
    if '</head>' not in text:
        raise ValueError('The page has no </head> to put the guest details before.')
    if card:
        for name, value in (('og:image', card['image']), ('og:title', card['title']), ('og:image:alt', card['alt'])):
            text = re.sub(rf'<meta property="{re.escape(name)}" content="[^"]*">',
                          f'<meta property="{name}" content="{escape(value)}">', text, count=1)
    if base:
        text = text.replace('<meta property="og:image" content="assets/', f'<meta property="og:image" content="{base}/assets/', 1)
    return text.replace('</head>', f'  {json_script(data, "invite-data")}\n</head>', 1)
