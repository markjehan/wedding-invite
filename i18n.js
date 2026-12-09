/* The invitation in two languages.

   Everything a guest reads is written here twice. The English is the markup itself, read off the
   page before anything changes it, so it has one home and cannot drift from what the page shows
   without script. The Sinhala is below. Elements carry the key of their words in one of three
   attributes:

     data-i18n       the element's whole contents, for lines with a <br> or a <span> inside them;
     data-i18n-text  only the element's own text, for a button whose icon or a label whose input
                     has to survive the swap untouched;
     data-i18n-attr  attribute:key pairs, for alt text, placeholders, links and the monogram's
                     measured positions.

   Nothing here moves anything. The doors, the score and every animation are shared by both
   languages; a change of language only changes words, and the few places where the words have a
   shape of their own - the inscribed names and the initials in the mark - swap in outlines and
   positions measured for the Sinhala (see build_sinhala.py).

   It also runs the language page: it waits for the choice, applies it, watches the doors' art and
   the score arrive, and hands over to invitation.js through `chosen`. It is listed before that
   script, so the machinery exists before anything asks it for words. */
(() => {
  'use strict';
  const STORE = 'nd-language';
  const BEAT = .6;
  const root = document.documentElement;
  const $ = s => document.querySelector(s);
  // Sinhala joins some letters only when asked to: a zero-width joiner after the al-lakuna makes
  // the yansaya, rakaransaya and repaya forms (ශ්‍රී, මංගල්‍යය, ආශීර්වාදය). It is written out as J so
  // the joins are visible in the source instead of hiding in it.
  const J = '‍';

  const calendarLink = (title, note) => 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' +
    encodeURIComponent(title) + '&dates=20261207T033000Z/20261207T101500Z&location=' + encodeURIComponent('Centrium Ballroom, Avenra Gardens, Negombo, Sri Lanka') +
    '&details=' + encodeURIComponent(note);

  // The words the scripts write for themselves.
  const SAID = {
    en: {
      soundOff: 'Turn the music off',
      soundOn: 'Turn the music on',
      replay: 'Replay the opening',
      preparing: 'Preparing your invitation…',
      scratchDone: 'Monday, 7 December 2026. Find the details below.',
      today: 'Today is our wedding day!',
      after: 'Thank you for celebrating this beautiful chapter with us.',
      venueReal: 'See the real venue',
      venueSketch: 'Return to the sketch',
      nameMissing: 'Please enter your name.',
      // The reply a guest sends to the couple: a warm line that depends on the answer, the answer
      // itself, their note, and their name to close. A guest with more than one
      // seat kept for them answers as "we".
      message: (name, answer, note, yes, we) => [
        '💌 Dear Naveen & Dulanjani,',
        we ? (yes ? 'We are so happy to say yes. We will be there to celebrate with you both! 🥂'
                  : 'Thank you so much for inviting us. We are sorry we will not be able to be there, but our love and best wishes are with you both. 🤍')
           : (yes ? 'I am so happy to say yes. I will be there to celebrate with you both! 🥂'
                  : 'Thank you so much for inviting me. I am sorry I will not be able to be there, but my love and best wishes are with you both. 🤍'),
        `${yes ? '✅' : '🙏'} ${answer}`,
        note && `💬 “${note}”`,
        `${yes ? 'With love, see you there,' : 'With warm wishes,'}\n${name}`
      ].filter(Boolean).join('\n\n'),
      subject: 'RSVP — Naveen & Dulanjani, 7 December 2026',
      ready: 'Your reply is ready. Choose how to send it.',
      opening: 'WhatsApp is opening with your reply. If it does not, press Send on WhatsApp below.',
      changed: 'Details changed. Send your updated RSVP.',
      copied: 'Copied. Paste your RSVP into a message to the couple.',
      selectCopy: 'Select and copy the highlighted reply.',
      // A personal link, whose reply is saved on the server.
      welcome: name => `Welcome, ${name}, to the wedding of`,
      dear: name => `Dear ${name},`,
      send: 'Send my reply',
      update: 'Update my reply',
      sending: 'Sending your reply…',
      already: (answer, people) => `Your reply: ${answer}${people > 1 ? ` (${people} guests)` : ''}.`,
      party: (answer, people) => `${answer}${people > 1 ? ` (${people} guests)` : ''}`,
      answered: answer => answer === 'yes' ? 'Accepted' : 'Declined',
      canChange: answer => `If your plans change, you can change your reply to ${answer === 'yes' ? 'declined' : 'accepted'} here at any time.`,
      thanks: name => `Thank you, ${name}. Your reply has reached Naveen & Dulanjani.`,
      failed: 'Your reply could not be sent. Please try again in a moment.',
      closed: 'Replies have closed. Please contact Naveen & Dulanjani directly.',
      calendarTitle: 'Naveen & Dulanjani Wedding',
      calendarNote: 'Arrival of the bride & groom 9.00 am, Poruwa ceremony 9.30 am, going away 3.45 pm.',
      // Their table, on the wedding morning (the table card under the welcome).
      tableEyebrow: 'Your table',
      tableNumber: 'Table',
      tableWithCouple: 'With Naveen & Dulanjani, at their own table',
      tableSeats: people => people > 1 ? `${people} seats are kept for you here` : 'Your seat is kept for you here',
      tableMates: 'At your table',
      tableFind: 'Find your table',
      tableSteps: n => [`Every table has its number on a stand. Look for ${n}.`, 'The seating board at the entrance shows every table.', 'The hotel staff at the welcome desk will show you the way.'],
      tableCoupleStep: 'Your seats are at Naveen & Dulanjani’s own table.',
      tableHint: 'Your table glows gold on the hotel’s own plan of the hall. The doors from the corridor are at the foot of the map, and Naveen & Dulanjani sit at the curved head table.',
      tableAgain: 'Show me again',
      tableTap: 'Tap any table to see its number.',
      tableMap: 'Map of the Centrium Ballroom, with your table marked in gold.',
      tableNotSeated: 'Your table is being set. Please ask at the welcome desk at the entrance.',
      tableBoard: 'Find your table on the seating board at the entrance. The hotel staff at the welcome desk will show you the way.',
      tablePreview: when => `Only the two of you can see this now. Guests see their table from ${when}.`
    },
    si: {
      soundOff: 'සංගීතය නවත්වන්න',
      soundOn: 'සංගීතය වාදනය කරන්න',
      replay: 'ආරම්භය නැවත නරඹන්න',
      preparing: 'ඔබගේ ආරාධනාව සූදානම් වෙමින්…',
      scratchDone: '2026 දෙසැම්බර් 7, සඳුදා. විස්තර පහතින්.',
      today: 'අද අපගේ විවාහ දිනයයි!',
      after: 'මෙම සුන්දර පරිච්ඡේදය අප සමඟ සැමරීමට ඔබට ස්තූතියි.',
      venueReal: 'සැබෑ ස්ථානය බලන්න',
      venueSketch: 'සිතුවම වෙත ආපසු',
      nameMissing: 'කරුණාකර ඔබගේ නම ඇතුළත් කරන්න.',
      message: (name, answer, note, yes, we) => [
        '💌 ආදරණීය නවීන් සහ දුලංජනී,',
        we ? (yes ? `ඔබ දෙදෙනාගේ විවාහ මංගල්${J}යය සමරන්නට අපි ඉතා සතුටින් පැමිණෙන්නෙමු! 🥂`
                  : 'ආරාධනාවට බොහෝම ස්තූතියි. පැමිණීමට නොහැකි වීම ගැන අපි කණගාටු වෙමු, නමුත් අපගේ ආදරය සහ සුබ පැතුම් සැමදා ඔබ දෙදෙනා සමඟයි. 🤍')
           : (yes ? `ඔබ දෙදෙනාගේ විවාහ මංගල්${J}යය සමරන්නට මා ඉතා සතුටින් පැමිණෙමි! 🥂`
                  : 'ආරාධනාවට බොහෝම ස්තූතියි. පැමිණීමට නොහැකි වීම ගැන කණගාටුයි, නමුත් මගේ ආදරය සහ සුබ පැතුම් සැමදා ඔබ දෙදෙනා සමඟයි. 🤍'),
        `${yes ? '✅' : '🙏'} ${answer}`,
        note && `💬 “${note}”`,
        `${yes ? 'ආදරයෙන්, එදින හමුවෙමු,' : 'සුබ පැතුම් සමඟ,'}\n${name}`
      ].filter(Boolean).join('\n\n'),
      subject: 'පැමිණීම තහවුරු කිරීම — නවීන් සහ දුලංජනී, 2026 දෙසැම්බර් 7',
      ready: 'ඔබගේ පිළිතුර සූදානම්. එය යවන ආකාරය තෝරන්න.',
      opening: 'ඔබගේ පිළිතුර සමඟ WhatsApp විවෘත වේ. එය විවෘත නොවුණොත්, පහත ඇති “WhatsApp හරහා යවන්න” ඔබන්න.',
      changed: 'විස්තර වෙනස් විය. යාවත්කාලීන පිළිතුර යවන්න.',
      copied: 'පිටපත් විය. ඔබගේ පිළිතුර යුවළට යවන පණිවිඩයකට අලවන්න.',
      selectCopy: 'උද්දීපනය කළ පිළිතුර තෝරා පිටපත් කරන්න.',
      welcome: name => `${name}, විවාහ මංගල්${J}යයට සාදරයෙන් පිළිගනිමු`,
      dear: name => `ආදරණීය ${name},`,
      send: 'මගේ පිළිතුර යවන්න',
      update: 'මගේ පිළිතුර යාවත්කාලීන කරන්න',
      sending: 'ඔබගේ පිළිතුර යවමින්…',
      already: (answer, people) => `ඔබගේ පිළිතුර: ${answer}${people > 1 ? ` (අමුත්තන් ${people})` : ''}.`,
      party: (answer, people) => `${answer}${people > 1 ? ` (අමුත්තන් ${people})` : ''}`,
      answered: answer => answer === 'yes' ? 'පැමිණෙන බව දන්වා ඇත' : 'පැමිණිය නොහැකි බව දන්වා ඇත',
      canChange: answer => `ඔබගේ සැලසුම් වෙනස් වුවහොත්, ඕනෑම වේලාවක මෙතැනින් ඔබගේ පිළිතුර “${answer === 'yes' ? 'පැමිණිය නොහැක' : 'පැමිණෙමි'}” ලෙස වෙනස් කළ හැක.`,
      thanks: name => `ස්තූතියි, ${name}. ඔබගේ පිළිතුර නවීන් සහ දුලංජනී වෙත ලැබිණි.`,
      failed: 'ඔබගේ පිළිතුර යැවීමට නොහැකි විය. කරුණාකර මඳ වේලාවකින් නැවත උත්සාහ කරන්න.',
      closed: 'පිළිතුරු ලබා ගැනීම අවසන් කර ඇත. කරුණාකර නවීන් හෝ දුලංජනී අමතන්න.',
      calendarTitle: `නවීන් සහ දුලංජනීගේ විවාහ මංගල්${J}යය`,
      calendarNote: `මනාලයා සහ මනාලියගේ පැමිණීම පෙ.ව. 9.00, පෝරුව චාරිත්${J}රය පෙ.ව. 9.30, සමුගැනීම ප.ව. 3.45.`,
      tableEyebrow: 'ඔබගේ මේසය',
      tableNumber: 'මේස අංකය',
      tableWithCouple: 'නවීන් සහ දුලංජනී සමඟ, ඔවුන්ගේම මේසයේ',
      tableSeats: people => people > 1 ? `මෙහි ඔබ වෙනුවෙන් ආසන ${people}ක් වෙන් කර ඇත` : 'මෙහි ඔබ වෙනුවෙන් ආසනයක් වෙන් කර ඇත',
      tableMates: 'ඔබගේ මේසයේ',
      tableFind: 'ඔබගේ මේසය සොයා ගන්න',
      tableSteps: n => [`සෑම මේසයකම අංකය පුවරුවක සඳහන් වේ. ${n} අංකය සොයන්න.`, `ප්${J}රවේශය අසල ඇති ආසන සැලැස්මේ සියලු මේස පෙන්වා ඇත.`, 'පිළිගැනීමේ මේසයේ සිටින හෝටල් කාර්ය මණ්ඩලය ඔබට මග පෙන්වනු ඇත.'],
      tableCoupleStep: 'ඔබගේ ආසන නවීන් සහ දුලංජනීගේම මේසයේ ඇත.',
      tableHint: 'හෝටලයේම ශාලා සැලැස්මේ ඔබගේ මේසය රන්වන් පැහැයෙන් දිලිසෙයි. කොරිඩෝවේ සිට ඇතුළු වන දොරටු සිතියමේ පහළින් ඇති අතර, නවීන් සහ දුලංජනී වාඩි වන්නේ වක්‍ර ප්‍රධාන මේසයේ ය.',
      tableAgain: 'නැවත පෙන්වන්න',
      tableTap: 'ඕනෑම මේසයක් ස්පර්ශ කර එහි අංකය බලන්න.',
      tableMap: `සෙන්ට්${J}රියම් බෝල් රූම් සිතියම. ඔබගේ මේසය රන්වන් පැහැයෙන් සලකුණු කර ඇත.`,
      tableNotSeated: `ඔබගේ මේසය සූදානම් කෙරෙමින් පවතී. කරුණාකර ප්${J}රවේශයේ ඇති පිළිගැනීමේ මේසයෙන් විමසන්න.`,
      tableBoard: `ප්${J}රවේශය අසල ඇති ආසන සැලැස්මෙන් ඔබගේ මේසය සොයා ගන්න. පිළිගැනීමේ මේසයේ සිටින හෝටල් කාර්ය මණ්ඩලය ඔබට මග පෙන්වනු ඇත.`,
      tablePreview: when => `මෙය දැන් දැකිය හැක්කේ ඔබ දෙදෙනාට පමණි. අමුත්තන්ට ඔවුන්ගේ මේසය ${when} සිට පෙනේ.`
    }
  };

  // The Sinhala invitation, key for key with the markup.
  const SI = {
    title: 'නවීන් සහ දුලංජනී — 2026 දෙසැම්බර් 7',

    'door.label': `විවාහ ආරාධනාවේ ප්${J}රවේශය`,
    'door.seal': `මුද්${J}රාව බිඳ ආරාධනාව විවෘත කරන්න. ආරම්භක දර්${J}ශනය මඟහැරීමට Escape යතුර ඔබන්න.`,
    'door.press': `මුද්${J}රාව ස්පර්ශ කර ඇතුළු වන්න`,
    skip: 'ආරාධනාව වෙත යන්න',

    'welcome.wording': `විවාහ මංගල්${J}යයට සාදරයෙන් පිළිගනිමු`,
    names: 'නවීන් සහ දුලංජනී',
    'names.amp': 'සහ',
    'welcome.cue': 'ඔබට අපගේ ආරාධනාව',
    // The monogram keeps the English N and D in Sinhala too: it is the couple's mark, so it is left as it is.

    'letter.label': `දෙපවුලේ ආශීර්${J}වාදය සමඟ`,
    'letter.title': 'සොම්නස් සිතින්',
    'letter.invite': 'අප ජීවිතයේ සුන්දර නව පරිච්ඡේදයක් අරඹන මොහොතේ අපගේ සතුට බෙදාගැනීමට ඔබට ආරාධනා කරමු.',
    'letter.names': 'නවීන් <span>සහ</span> දුලංජනී',
    'letter.request': `අපගේ විවාහ මංගල්${J}යය සමරන මෙම සුබ අවස්ථාවට ඔබගේ පැමිණීම ගෞරවයෙන් ඉල්ලා සිටිමු.`,
    'letter.sign': 'ඔබගේ පැමිණීම අපට ලොවක් තරම් වටී.',
    'photos.label': 'නවීන් සහ දුලංජනීගේ ඡායාරූප',
    'photos.prev': 'පෙර ඡායාරූපය',
    'photos.next': 'ඊළඟ ඡායාරූපය',
    quote: '“සදාකාලයේ සුන්දරම දෙය එය බෙදාගන්නා අයයි — අපට නම් ඒ ඔබයි.”',

    'date.title': 'සිහියේ රැඳෙන දිනයක්',
    'date.lead': 'ඔබ වෙනුවෙන්ම, පුංචි රන්වන් විස්මයක්.',
    'date.day': 'සඳුදා',
    'date.month': 'දෙසැම්බර් 2026',
    'date.details': 'විස්තර පහතින්',
    'date.reveal': 'විවාහ දිනය හෙළි කරන්න',
    'date.scratch': 'අපගේ දිනය දැකීමට සූරන්න',
    'calendar.google': `Google දින දර්${J}ශනයට එක් කරන්න`,
    'calendar.google.href': calendarLink(SAID.si.calendarTitle, SAID.si.calendarNote),
    'calendar.apple': `Apple දින දර්${J}ශනය / iCal`,
    'calendar.ics': 'wedding-si.ics',
    'calendar.note': `ශ්${J}රී ලංකා වේලාවෙන් පෙ.ව. 9.00 සිට ප.ව. 3.45 දක්වා.`,
    'count.title': 'සුබ මොහොතට දින ගණිමින්',
    'count.label': 'විවාහ දිනය දක්වා ඉතිරි කාලය',
    'count.days': 'දින',
    'count.hours': 'පැය',
    'count.minutes': 'මිනිත්තු',
    'count.seconds': 'තත්පර',
    'count.note': `ශ්${J}රී ලංකා වේලාවෙන් දෙසැම්බර් 7 පෙ.ව. 9.00 දක්වා.`,

    'agenda.title': 'මතක දහසක් රැඳෙන දවසක්',
    'agenda.lead': 'මුල් මොහොතේ සිට සෙනෙහෙබර සමුගැනීම දක්වා, අපගේ දවස.',
    'agenda.1.time': 'පෙ.ව. 9.00',
    'agenda.1.title': 'මනාලයා සහ මනාලියගේ පැමිණීම',
    'agenda.1.text': 'අප ආදරය කරන ඔබ සැම මැද, නවීන් සහ දුලංජනී පැමිණෙන මොහොතේ ඔබගේ ආසනයේ රැඳී සිටින්න.',
    'agenda.2.time': 'පෙ.ව. 9.30',
    'agenda.2.title': `පෝරුව චාරිත්${J}රය`,
    'agenda.2.text': `සම්ප්${J}රදායේත් අපගේ පවුල්වලත් ආශීර්${J}වාදය මැද, පෝරුව මත හදවත් දෙකක් එක් වන මොහොත.`,
    'agenda.3.time': 'පෙ.ව. 11.45',
    'agenda.3.title': 'සුබ පැතුම් සහ බාර් එක විවෘත කිරීම',
    'agenda.3.text': 'ආදරයට, සිනහවට සහ සදා සතුටට අප සමඟ වීදුරුවක් ඔසවන්න.',
    'agenda.4.time': 'ප.ව. 12.30',
    'agenda.4.title': `දිවා භෝජන සංග්${J}රහය`,
    'agenda.4.text': 'මේසය වටා එක්ව, ආහාරයක්, කතාවක් සහ මේ දවසේ සතුට බෙදාගන්න.',
    'agenda.5.time': 'ප.ව. 3.45',
    'agenda.5.title': 'සුන්දර සමුගැනීම',
    'agenda.5.text': 'අපගේ සදාකාලික ගමන ඇරඹෙන විට, ඔබගේ ආදරයෙන් අපට සමු දෙන්න.',
    'agenda.note': `සියලු වේලාවන් ශ්${J}රී ලංකා වේලාවෙනි.`,

    'venue.title': 'ඇවෙන්රා ගාර්ඩ්න්ස් හිදී අපව හමුවන්න',
    'venue.lead': 'අපගේ සැමරුම පණ ලබන තැන.',
    'venue.drawing': `ඇවෙන්රා ගාර්ඩ්න්ස් හි සවිස්තර රන්වන් ගෘහනිර්${J}මාණ සිතුවම`,
    'venue.photo': 'සැබෑ ඇවෙන්රා ගාර්ඩ්න්ස් ගොඩනැගිල්ලේ ඡායාරූපය',
    'venue.redraw': 'නැවත අඳින්න',
    'venue.address': `සෙන්ට්${J}රියම් බෝල් රූම්<br>ඇවෙන්රා ගාර්ඩ්න්ස්<br>මීගමුව, ශ්${J}රී ලංකාව`,
    'venue.directions': 'මඟ පෙන්වීම ලබාගන්න',
    'venue.map': 'Google Maps හි ස්ථානය බලන්න',

    'table.title': 'ඔබගේ මේසය',
    'table.check': 'ඔබගේ මේසය බලන්න',
    'table.jump': 'ඔබගේ මේස අංකය බලන්න',
    'rsvp.title': `ඔබ නැතිව සැමරුම සම්පූර්${J}ණ නොවේ`,
    'rsvp.lead': 'ඔබ වෙනුවෙන් ආසනයක් වෙන් කර තැබීමට අපි ආශාවෙන් සිටිමු.',
    'rsvp.heading': 'ඔබගේ පැමිණීම තහවුරු කරන්න',
    'rsvp.name': `ඔබගේ සම්පූර්${J}ණ නම`,
    'rsvp.name.hint': 'නම සහ වාසගම',
    'rsvp.question': 'ඔබ අප සමඟ සැමරුමට එක්වන්නේද?',
    'rsvp.accept': 'සතුටින් පැමිණෙමි',
    'rsvp.decline': 'කණගාටුවෙන්, පැමිණිය නොහැක',
    'rsvp.note': 'යුවළට පණිවිඩයක්',
    'rsvp.optional': `(අත්${J}යවශ්${J}ය නොවේ)`,
    'rsvp.note.hint': 'ඔබගේ සුබ පැතුම් හෝ කෙටි ආයුබෝවනක්…',
    'rsvp.prepare': 'මගේ පිළිතුර WhatsApp හරහා යවන්න',
    'rsvp.whatsapp': 'WhatsApp හරහා යවන්න',
    'rsvp.email': 'ඊමේල් මගින් යවන්න',
    'rsvp.copy': 'ඒ වෙනුවට පිළිතුර පිටපත් කරන්න',
    'rsvp.people': 'ඔබ වෙනුවෙන් වෙන් කළ ආසන',
    'rsvp.yours': 'ඔබගේ පිළිතුර',
    'rsvp.change': 'මගේ පිළිතුර වෙනස් කරන්න',
    'rsvp.saved': 'ඔබගේ පිළිතුර කෙලින්ම නවීන් සහ දුලංජනී වෙත යයි. ඔබගේ පිළිතුර දැනටමත් ලියා, යුවළගේ WhatsApp අංකයට යොමු කර WhatsApp තුළ විවෘත වේ. ඔබ කළ යුත්තේ එය යැවීම පමණි. ඕනෑම වේලාවක නැවත පැමිණ මෙතැනින් එය වෙනස් කළ හැක.',
    'rsvp.general': 'පිළිතුරු යැවිය හැක්කේ ඔබට ලැබුණු ආරාධනා සබැඳිය හරහා පමණි. එය නොලැබුණේ නම්, කරුණාකර නවීන් හෝ දුලංජනී අමතන්න.',
    'rsvp.disclosure': 'ඔබගේ පිළිතුර දැනටමත් ලියා, යුවළගේ WhatsApp අංකයට යොමු කර WhatsApp තුළ විවෘත වේ. ඔබ කළ යුත්තේ එය යැවීම පමණි. මෙහි කිසිවක් ගබඩා නොකෙරේ.',

    'closing.line': '2026 දෙසැම්බර් 7 · ඇවෙන්රා ගාර්ඩ්න්ස්',
    'closing.back': 'මුලට ආපසු'
  };

  const textOf = el => [...el.childNodes].find(node => node.nodeType === 3 && node.nodeValue.trim());
  const pairs = el => el.getAttribute('data-i18n-attr').split(',').map(pair => {
    const at = pair.indexOf(':');
    return [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
  });

  // English is whatever the page says before anything has touched it. The closing's medallion is
  // cloned from the hero later, carrying the same keys, so it reads its English from here too.
  const EN = {title: document.title};
  const keep = (key, value) => { if (!(key in EN) && value != null) EN[key] = value; };
  document.querySelectorAll('[data-i18n]').forEach(el => keep(el.dataset.i18n, el.innerHTML));
  document.querySelectorAll('[data-i18n-text]').forEach(el => { const node = textOf(el); if (node) keep(el.dataset.i18nText, node.nodeValue.trim()); });
  // An attribute the English markup does not set is recorded as empty, so switching back removes it.
  document.querySelectorAll('[data-i18n-attr]').forEach(el => pairs(el).forEach(([attr, key]) => keep(key, el.getAttribute(attr) ?? '')));

  // The inscribed names are the font's outlines, so the Sinhala ones are a second set of outlines
  // rather than a second string. They wait in <template id="names-si"> and trade places with the
  // English letters; the pen and ink rules key on the same classes, so the figure is untouched.
  const heading = $('#welcome-title'), template = $('#names-si');
  let englishNames = null, sinhalaNames = null;
  function swapNames(lang) {
    if (!heading || !template) return;
    const shown = [...heading.children].filter(el => el.classList.contains('given'));
    if (!englishNames) englishNames = shown;
    if (!sinhalaNames) sinhalaNames = [...document.importNode(template.content, true).children];
    const wanted = lang === 'si' ? sinhalaNames : englishNames;
    if (shown[0] !== wanted[0]) shown.forEach((el, i) => el.replaceWith(wanted[i]));
  }

  // The faces each language uses that the other never asks for. A page read in one language has never
  // fetched the other's, so they are loaded ahead of a switch (the footer asks as it comes near, the
  // language page as the guest chooses) and the words never appear in a fallback face first.
  const FACES = {
    en: [['40px Calligraphy', 'A'], ['40px Script', 'N'], ['20px Italiana', 'A'], ['14px Manrope', 'A'], ['20px Figures', '0']],
    si: [['40px SinhalaScript', 'නදු'], ['20px SinhalaSerif', 'නදු'], ['14px NotoSinhala', 'නදු']]
  };
  // Great Vibes, the English headings' handwriting, is declared switched off in the head so that it is
  // never fetched for a guest reading in Sinhala. Asking for English is what switches it on.
  function hand() { const face = $('#hand-face'); if (face && face.media !== 'all') face.media = 'all'; }
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  function warm(lang) {
    if (lang !== 'si') hand();
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    // A face that fails on a weak signal is asked for twice more before it is given up on.
    const fetchFace = (font, text, tries) => document.fonts.load(font, text).then(found => found, () => [])
      .then(found => (found.length || tries <= 1) ? found : wait(700).then(() => fetchFace(font, text, tries - 1)));
    return Promise.all((FACES[lang] || []).map(([font, text]) => fetchFace(font, text, 3))).then(() => {});
  }

  let current = 'en';
  function apply(lang) {
    lang = lang === 'si' ? 'si' : 'en';
    const words = lang === 'si' ? SI : EN;
    if (lang === 'en') hand();
    current = lang;
    root.lang = lang;
    document.title = words.title || EN.title;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const value = words[el.dataset.i18n];
      if (value != null && el.innerHTML !== value) el.innerHTML = value;
    });
    document.querySelectorAll('[data-i18n-text]').forEach(el => {
      const node = textOf(el), value = words[el.dataset.i18nText];
      // The spaces either side belong to the markup (the gap before an icon), not to the words.
      if (node && value != null) node.nodeValue = node.nodeValue.match(/^\s*/)[0] + value + node.nodeValue.match(/\s*$/)[0];
    });
    document.querySelectorAll('[data-i18n-attr]').forEach(el => pairs(el).forEach(([attr, key]) => {
      const value = words[key];
      if (value === '') el.removeAttribute(attr);
      else if (value != null) el.setAttribute(attr, value);
    }));
    swapNames(lang);
    // Every small crest is a <use> copy of #crest. Inside those copies Chrome does not honour the
    // initials' font-family attribute: it drew them in the page's Sinhala body face, heavier and
    // wider than the face it names, which closed up the spacing around සහ. The foil, which reads the attribute
    // itself, was always right. An inline style is honoured, so in Sinhala the face also rides as
    // style (crest.face), and each <use> is replaced with a fresh clone so it is drawn from the
    // symbol as it now is.
    document.querySelectorAll('use[href="#crest"]').forEach(use => use.replaceWith(use.cloneNode(true)));
    document.dispatchEvent(new CustomEvent('invitation:language', {detail: {language: lang}}));
  }
  function say(key, ...args) {
    const value = key in SAID[current] ? SAID[current][key] : SAID.en[key];
    return typeof value === 'function' ? value(...args) : value;
  }
  function set(lang) {
    apply(lang);
    try { localStorage.setItem(STORE, lang); } catch {}
  }

  // ---------- The language page ----------
  const gate = $('#language-gate'), intro = $('#door-intro');
  let named = null, last = null;
  try { const asked = new URLSearchParams(location.search).get('lang'); if (asked === 'si' || asked === 'en') named = asked; } catch {}
  try { last = localStorage.getItem(STORE); } catch {}
  let settle;
  const chosen = new Promise(ok => { settle = ok; });

  // What the doors need before they can open well: their art decoded, the score decoded, the faces
  // loaded. invitation.js hands its two over as it starts; the page counts them in.
  const pending = [];
  let arrived = 0, started = false;
  const booted = new Promise(ok => document.readyState === 'complete' ? ok() : addEventListener('DOMContentLoaded', ok, {once: true}));
  function progress() {
    if (!gate) return;
    gate.style.setProperty('--ready', pending.length ? (arrived / pending.length).toFixed(3) : '0');
    gate.classList.toggle('is-ready', started && arrived >= pending.length);
  }
  function track(work) {
    pending.push(work);
    Promise.resolve(work).catch(() => {}).then(() => { arrived++; progress(); });
    progress();
    return work;
  }
  if (document.fonts && document.fonts.ready) track(document.fonts.ready);
  booted.then(() => { started = true; progress(); });

  let choosing = false;
  // `pressed` is when the guest's finger landed: now, or earlier if the press came before this script did.
  function choose(button, pressed = performance.now()) {
    if (choosing) return;
    choosing = true;
    const lang = button.dataset.language;
    // The words change under the guest's finger: the doors beneath are in that language at once, and
    // nothing of the other language is drawn again.
    set(lang);
    button.setAttribute('data-chosen', '');
    gate.classList.add('is-choosing');
    const status = gate.querySelector('.gate-status');
    // Nothing is said unless the wait is long enough to notice.
    const notice = setTimeout(() => { if (status) { status.lang = lang; status.textContent = say('preparing'); } }, Math.max(0, BEAT * 1500 - (performance.now() - pressed)));
    // The chosen language's faces are asked for now, not once the rest of the page has finished arriving.
    const faces = warm(lang);
    booted
      // Held until everything has arrived, however long a slow phone takes: doors let through early
      // swung with pieces of their art still missing. "Preparing your invitation" shows meanwhile.
      // Twenty seconds is the backstop for art or music that never comes at all. The faces have a
      // longer one of their own, because words shown before their face has arrived are drawn in the
      // phone's own and then change in front of the guest.
      .then(() => Promise.all([
        Promise.race([faces, wait(45000)]),
        Promise.race([Promise.all(pending.map(work => Promise.resolve(work).catch(() => {}))), wait(20000)])
      ]))
      // And never let go in under a beat, so the choice is seen to land before the page leaves.
      .then(() => wait(Math.max(0, BEAT * 1000 - (performance.now() - pressed))))
      .then(() => { clearTimeout(notice); leave(lang); });
  }
  function leave(lang) {
    if (intro) intro.inert = false;
    gate.classList.add('is-leaving');
    settle(lang);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { gate.hidden = true; }, still ? 0 : BEAT * 2000);
  }
  // Two panels and nothing else to reach: Tab and the arrow keys move between them and never leave.
  function steer(event) {
    if (!['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...gate.querySelectorAll('.gate-choice')];
    const at = buttons.indexOf(document.activeElement);
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey);
    buttons[(at + (back ? -1 : 1) + buttons.length) % buttons.length].focus();
  }

  if (named) set(named);
  if (!gate || named) {
    if (gate) gate.hidden = true;
    // No question to answer, so the page stays in the English it was written in.
    if (!named) hand();
    settle(named || 'en');
  } else {
    // The doors are set up underneath from the start, but nothing on them can be reached until the
    // question has been answered.
    if (intro) intro.inert = true;
    gate.querySelectorAll('.gate-choice').forEach(button => {
      if (button.dataset.language === last) button.setAttribute('data-last', '');
      button.addEventListener('click', () => choose(button));
    });
    document.addEventListener('keydown', event => { if (!gate.hidden && !choosing) steer(event); });
    progress();
    // A press that landed before this script arrived was taken by the small script beside the page's
    // markup (index.html). It is carried out now, counted from when the finger actually came down.
    const early = window.invitationEarlyChoice;
    const picked = early && gate.querySelector('.gate-choice[data-language="' + (early.language === 'si' ? 'si' : 'en') + '"]');
    if (picked) choose(picked, performance.now() - Math.max(0, Date.now() - early.at));
  }

  window.invitationLanguage = {
    get current() { return current; },
    other: () => (current === 'si' ? 'en' : 'si'),
    say, apply, set, track, warm, chosen
  };
})();
