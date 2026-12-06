import sys, json
from playwright.sync_api import sync_playwright
out = sys.argv[1]
M = 70  # room for shadows and script swashes
with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = b.new_page(viewport={'width':1920,'height':1080}, device_scale_factor=2)
    p.goto('file:///C:/Users/markj/Desktop/NW/slideshow/index.html')
    p.wait_for_timeout(2500)
    p.evaluate('paused=true; clearTimeout(timer)')
    p.add_style_tag(content='.slide.is-on .print img{scale:1!important;transition:none!important} .hint{display:none!important}')
    # 1. the paper background alone
    p.evaluate("document.querySelectorAll('.slide').forEach(s=>s.style.display='none'); document.querySelector('.foot').style.display='none'")
    p.wait_for_timeout(300); p.screenshot(path=f'{out}/background.png')
    p.evaluate("document.querySelectorAll('.slide').forEach(s=>s.style.display=''); document.querySelector('.foot').style.display=''")
    # from here on, transparent page so each piece is cut out cleanly
    p.add_style_tag(content='html,body{background:transparent!important}.stage{background:none!important}.stage::before,.stage::after{display:none!important}')
    def grab(sel, name, scope='document'):
        r = p.evaluate(f"(()=>{{const e={scope}.querySelector('{sel}');const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}})()")
        x,y,w,h = r
        clip = {'x':max(0,x-M),'y':max(0,y-M),'width':min(1920,x+w+M)-max(0,x-M),'height':min(1080,y+h+M)-max(0,y-M)}
        p.screenshot(path=f'{out}/{name}.png', clip=clip, omit_background=True)
        return {'x':clip['x'],'y':clip['y'],'w':clip['width'],'h':clip['height']}
    meta = {'welcome':[], 'slides':[]}
    # 2. welcome card, piece by piece
    p.evaluate('show(0); clearTimeout(timer)'); p.wait_for_timeout(5500)
    kids = p.evaluate("document.querySelector('.slide.is-on .welcome').children.length")
    for k in range(kids):
        p.evaluate(f"[...document.querySelector('.slide.is-on .welcome').children].forEach((c,i)=>c.style.visibility=i=={k}?'visible':'hidden')")
        meta['welcome'].append(grab(f'.slide.is-on .welcome > :nth-child({k+1})', f'welcome-{k}'))
    p.evaluate("[...document.querySelector('.slide.is-on .welcome').children].forEach(c=>c.style.visibility='')")
    # 3. the footer line and the two empty print papers
    p.evaluate('show(1); clearTimeout(timer)'); p.wait_for_timeout(4000)
    p.evaluate("document.querySelectorAll('.slide').forEach(s=>s.style.visibility='hidden')")
    meta['foot'] = grab('.foot', 'foot')
    p.evaluate("document.querySelectorAll('.slide').forEach(s=>s.style.visibility='')")
    p.add_style_tag(content='.print{rotate:0deg!important;translate:0 0!important;scale:1!important}.print img{opacity:0!important}.print .photo{background:transparent!important}')
    for kind in ['wide','tall']:
        idx = p.evaluate(f"slides.findIndex(s=>s.el.querySelector('.print.{kind}'))")
        p.evaluate(f'show({idx}); clearTimeout(timer)'); p.wait_for_timeout(4000)
        p.evaluate("document.querySelector('.foot').style.visibility='hidden'")
        p.evaluate(f"document.querySelectorAll('.slide.is-on .print').forEach((e,i)=>e.style.visibility=i==0?'visible':'hidden')")
        meta['frame_'+kind] = grab(f'.slide.is-on .print.{kind} .paper', 'frame-'+kind)
        meta['paper_'+kind] = p.evaluate(f"(()=>{{const r=document.querySelector('.slide.is-on .print.{kind} .paper').getBoundingClientRect();return [r.x,r.y,r.width,r.height]}})()")
        p.evaluate("document.querySelectorAll('.print').forEach(e=>e.style.visibility='')")
    # 4. where every print sits on every slide (measured square, the tilt kept separately)
    n = p.evaluate('slides.length')
    for i in range(n):
        p.evaluate(f'show({i}); clearTimeout(timer)'); p.wait_for_timeout(2600)
        meta['slides'].append(p.evaluate("""(()=>{const s=slides[cur]; if(s.welcome) return {welcome:true};
          return {prints:[...s.el.querySelectorAll('.print')].map(e=>{const pr=e.querySelector('.paper').getBoundingClientRect(),ph=e.querySelector('.photo').getBoundingClientRect();
          return {kind:e.classList.contains('wide')?'wide':'tall',tilt:parseFloat(e.style.getPropertyValue('--tilt')),src:e.querySelector('img').getAttribute('src'),
                  paper:[pr.x,pr.y,pr.width,pr.height],photo:[ph.x,ph.y,ph.width,ph.height]}})}})()"""))
    b.close()
json.dump(meta, open(f'{out}/meta.json','w'), indent=1)
print(n, 'slides measured')
