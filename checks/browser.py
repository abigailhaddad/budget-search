import json,sys,time
from urllib.parse import quote
from playwright.sync_api import sync_playwright
T=sys.argv[1]; brute=json.load(open(T+'/brute.json')); text={}
import os
def page_text(k):
    i,n=k.split('/'); text.setdefault(i,json.load(open(f'text/{i}.json'))['pages']); return ' '.join(text[i][int(n)-1].split())
with sync_playwright() as p:
    b=p.chromium.launch(headless=True); pg=b.new_page(viewport={'width':1100,'height':900}); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
    ids={d['url']:d['id'] for d in json.load(open('site/documents.json'))}
    pg.goto('http://127.0.0.1:8765/'); pg.wait_for_selector('details'); pg.screenshot(path=T+'/browse.png')
    for q,want in brute.items():
        t=time.time(); pg.goto('http://127.0.0.1:8765/?q='+quote(q)); pg.wait_for_function("/ page/.test(' '+document.querySelector('#count').textContent)",timeout=8000); dt=time.time()-t; total=int(pg.inner_text('#count').split()[0].replace(',','')); pg.wait_for_function('n=>document.querySelectorAll("article").length>=n',arg=min(20,total)); pg.wait_for_timeout(50)
        while pg.is_visible('#more'):
            n=pg.locator('article').count(); pg.click('#more'); pg.wait_for_function('n=>document.querySelectorAll("article").length>n',arg=n)
        try: pg.wait_for_function("document.querySelectorAll('article').length==parseInt(document.querySelector('#count').textContent.replace(',',''))",timeout=4000)
        except Exception: print('  count and cards differ')
        got=[(lambda u:ids[u[0]]+'/'+u[1])(h.split('#page=')) for h in pg.eval_on_selector_all('article h2 a','x=>x.map(a=>a.getAttribute("href"))')]
        m,e=set(want)-set(got),sorted(set(got)-set(want)); print(f"{q}: site {len(got)} ({pg.inner_text('#count')}), plain {len(want)}, missed {len(m)} {sorted(m)[:3]}, extra {len(e)} {e[:3]}, doubled {len(got)-len(set(got))}, {dt:.1f}s",flush=True)
        ag=sum(int(o.split('(')[-1].strip(')').replace(',','')) for o in pg.eval_on_selector_all('#agency option','x=>x.slice(1).map(o=>o.textContent)'));
        if ag!=len(got): print('  agency counts add to',ag)
    for name,u in (('search','?q=%22Head+Start%22'),('filtered','?q=%22Head+Start%22&agency=Department+of+Agriculture')):
        pg.goto('http://127.0.0.1:8765/'+u); pg.wait_for_selector('article',timeout=5000); pg.screenshot(path=f'{T}/{name}.png'); print(name,pg.inner_text('#count'))
    pg.set_viewport_size({'width':390,'height':800}); pg.screenshot(path=T+'/phone.png'); print('width',pg.evaluate('document.documentElement.scrollWidth'),'errors',errs); b.close()
