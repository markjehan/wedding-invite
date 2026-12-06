"""Build the themed welcome-screen deck from the cut-out layers.

Every slide sits on the invitation's paper (on the slide master, so any slide added later has it
too). Photographs are their own pictures, laid on a torn-edge paper print and turned with it.
Words are pictures of the invitation's own lettering, so they look the same on any computer."""
import sys, json, os
from PIL import Image
from pptx import Presentation
from pptx.util import Emu
from lxml import etree

L, PHOTOS, DEST = sys.argv[1], sys.argv[2], sys.argv[3]
meta = json.load(open(os.path.join(L, 'meta.json')))
NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
PX = 6350  # EMU per CSS pixel on a 1920-wide slide

prs = Presentation()
prs.slide_width, prs.slide_height = Emu(1920 * PX), Emu(1080 * PX)

# --- the theme: the invitation's colours and a serif for anything typed later ---
theme = [r.target_part for r in prs.slide_master.part.rels.values() if r.reltype.endswith('/theme')][0]
troot = etree.fromstring(theme.blob)
colours = {'dk1': '58452C', 'lt1': 'FFFCF5', 'dk2': '796035', 'lt2': 'F7F2E8', 'accent1': 'AC8B51',
           'accent2': '776247', 'accent3': 'CAB991', 'accent4': '8E774D', 'accent5': 'D9CDB8',
           'accent6': 'B49A68', 'hlink': '796035', 'folHlink': '776247'}
scheme = troot.find(f'.//{{{A}}}clrScheme')
scheme.set('name', 'Ivory Garden')
for el in scheme:
    tag = etree.QName(el).localname
    if tag in colours:
        for c in list(el): el.remove(c)
        etree.SubElement(el, f'{{{A}}}srgbClr', val=colours[tag])
for which in ('majorFont', 'minorFont'):
    troot.find(f'.//{{{A}}}{which}/{{{A}}}latin').set('typeface', 'Garamond')
troot.find(f'.//{{{A}}}fontScheme').set('name', 'Ivory Garden')
theme._blob = etree.tostring(troot, xml_declaration=True, encoding='UTF-8', standalone=True)

# --- the paper, on the master behind everything ---
bg = os.path.join(L, 'background.jpg')
Image.open(os.path.join(L, 'background.png')).convert('RGB').save(bg, quality=88)
master = prs.slide_master
# masters have no add_picture, so lay it on a scratch slide, then move it across with its image
tmp = prs.slides.add_slide(prs.slide_layouts[6])
pic = tmp.shapes.add_picture(bg, 0, 0, prs.slide_width, prs.slide_height)
pic.name = 'Paper'
_, rid = master.part.get_or_add_image_part(bg)
el = pic._element
el.find('.//{%s}blip' % A).set('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed', rid)
el.getparent().remove(el)
master.shapes._spTree.insert(2, el)
sid = prs.slides._sldIdLst[0]
prs.part.drop_rel(sid.rId); prs.slides._sldIdLst.remove(sid)

blank = prs.slide_layouts[6]

def place(slide, path, x, y, w, h, rot=0.0, name=None):
    s = slide.shapes.add_picture(path, Emu(round(x * PX)), Emu(round(y * PX)), Emu(round(w * PX)), Emu(round(h * PX)))
    if rot: s.rotation = rot
    if name: s.name = name
    return s

def fade_in(slide, groups, step_ms):
    """Each group fades in together, one after another, starting as the slide arrives."""
    ids = iter(range(5, 10000))
    pars = []
    for g, shapes in enumerate(groups):
        for k, sh in enumerate(shapes):
            a, b2, c = next(ids), next(ids), next(ids)
            pars.append(f'''<p:par><p:cTn id="{a}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="withEffect">
<p:stCondLst><p:cond delay="{g * step_ms}"/></p:stCondLst><p:childTnLst>
<p:set><p:cBhvr><p:cTn id="{b2}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>
<p:tgtEl><p:spTgt spid="{sh.shape_id}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>
<p:to><p:strVal val="visible"/></p:to></p:set>
<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{c}" dur="1200"/><p:tgtEl><p:spTgt spid="{sh.shape_id}"/></p:tgtEl></p:cBhvr></p:animEffect>
</p:childTnLst></p:cTn></p:par>''')
    xml = f'''<p:timing xmlns:p="{NS}"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>
<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>
<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>
<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>
{''.join(pars)}
</p:childTnLst></p:cTn></p:par>
</p:childTnLst></p:cTn></p:par>
</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>
<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>
</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'''
    slide._element.append(etree.fromstring(xml))

def transition(slide, hold_ms):
    tr = etree.Element(f'{{{NS}}}transition', spd='slow', advTm=str(hold_ms))
    etree.SubElement(tr, f'{{{NS}}}fade')
    slide._element.find(f'{{{NS}}}clrMapOvr').addnext(tr)

labels = ['Monogram', 'Welcome line', 'Names', 'Gold rule', 'Date', 'Place']
for s_meta in meta['slides']:
    slide = prs.slides.add_slide(blank)
    if s_meta.get('welcome'):
        shapes = [place(slide, os.path.join(L, f'welcome-{k}.png'), r['x'], r['y'], r['w'], r['h'], name=labels[k])
                  for k, r in enumerate(meta['welcome'])]
        transition(slide, 10000)
        fade_in(slide, [[sh] for sh in shapes], 600)       # one beat apart, as on the invitation
        continue
    groups = []
    for n, pr in enumerate(s_meta['prints']):
        kind = pr['kind']
        f, ref = meta['frame_' + kind], meta['paper_' + kind]
        px, py, pw, ph = pr['paper']
        # the frame picture is the paper plus a margin for its shadow; keep the paper where it was measured
        fx, fy = px + (f['x'] - ref[0]), py + (f['y'] - ref[1])
        # turn both about the paper's centre; the margin is even, so the picture's centre is the paper's
        frame = place(slide, os.path.join(L, f'frame-{kind}.png'), fx, fy, f['w'], f['h'], pr['tilt'], 'Print paper')
        x, y, w, h = pr['photo']
        photo = place(slide, os.path.join(PHOTOS, os.path.basename(pr['src'])), x, y, w, h, pr['tilt'], 'Photograph')
        groups.append([frame, photo])
    foot = meta['foot']
    footer = place(slide, os.path.join(L, 'foot.png'), foot['x'], foot['y'], foot['w'], foot['h'], name='Names line')
    transition(slide, 10000)
    fade_in(slide, groups, 300)
    # the names line stays put between photo slides, so it is there from the start

# play on its own and go round until Esc
prop = [r.target_part for r in prs.part.rels.values() if r.reltype.endswith('/presProps')][0]
root = etree.fromstring(prop.blob)
show = root.find(f'{{{NS}}}showPr')
if show is None:
    show = etree.Element(f'{{{NS}}}showPr'); root.insert(0, show)
show.set('loop', '1'); show.set('showNarration', '1'); show.set('useTimings', '1')
prop._blob = etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)

prs.core_properties.title = 'Welcome · Naveen & Dulanjani'
prs.save(DEST)
print(len(meta['slides']), 'slides ->', DEST)
