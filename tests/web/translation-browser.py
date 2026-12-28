"""Deterministic mobile UI checks. Actual model inference is checked by models.py."""
import re
import sys
from playwright.sync_api import sync_playwright,expect
from support import launch,visit,navigate,original_api_fixtures,reader_options,search_for,assert_no_overflow
with sync_playwright() as p:
 browser=launch(p)
 context=browser.new_context(viewport={'width':390,'height':844},service_workers='block')
 context.add_init_script('''
 Object.defineProperty(window,'Translator',{value:undefined,configurable:true});
 Object.defineProperty(window,'LanguageDetector',{value:undefined,configurable:true});
 window.modelStarts=[];window.modelStops=0;
 window.Worker=class {
  postMessage(data){
   window.modelStarts.push(data.source);
   this.timer=setTimeout(()=>{
    this.onmessage?.({data:{type:'line',index:0,text:'Hello world',total:3}});
    this.later=setTimeout(()=>{
      this.onmessage?.({data:{type:'line',index:1,text:'',total:3}});
      this.onmessage?.({data:{type:'line',index:2,text:'Good morning',total:3}});
      this.onmessage?.({data:{type:'complete',lines:['Hello world','','Good morning']}});
    },500);
   },100);
  }
  terminate(){clearTimeout(this.timer);clearTimeout(this.later);window.modelStops++;}
 };
 ''')
 page=context.new_page();errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 original_api_fixtures(page);visit(page)
 search_for(page,'Test Artist')
 page.get_by_role('button',name='A test song',exact=False).click()
 for code in ['es','ar','fr']:
  reader_options(page).locator('#source-language').select_option(code)
  button=page.get_by_role('button',name='Translate to English',exact=True)
  expect(button).to_be_visible()
  assert len(page.evaluate('modelStarts'))==['es','ar','fr'].index(code)
  expect(page.locator('#translation-status')).to_contain_text('140 MB')
  button.click()
  expect(page.locator('.translated').first).to_have_text('Hello world')
  expect(page.locator('.translated').last).to_have_text('Good morning')
  expect(page.locator('.verse-space')).to_have_count(1)
  expect(page.locator('#translation-status')).to_contain_text('Translated on your device.')
 assert page.evaluate('modelStarts')==['es','ar','fr']
 assert_no_overflow(page,'mobile model status')
 # In-memory translations switch instantly without another worker call.
 reader_options(page).locator('#source-language').select_option('es')
 expect(page.locator('#translation-status')).to_contain_text('Translation from this session')
 assert page.evaluate('modelStarts')==['es','ar','fr']
 # Editing lyrics invalidates translations; cancel an actual pending UI operation.
 reader_options(page)
 page.get_by_role('button',name='Paste the right lyrics',exact=True).click()
 page.locator('#manual-text').fill('Un nuevo día\n\nUn nuevo sol')
 page.get_by_role('button',name='Use lyrics',exact=True).click()
 reader_options(page).locator('#source-language').select_option('ar')
 page.get_by_role('button',name='Translate to English',exact=True).click()
 page.get_by_role('button',name='Cancel',exact=True).click()
 expect(page.locator('#translation-status')).to_contain_text('Translation stopped')
 # Without a translation the reader shows the original alone, not placeholder dashes.
 expect(page.locator('.bilingual-panel')).to_have_class(re.compile('original-only'))
 expect(page.locator('.translated').first).to_have_text('')
 navigate(page,'settings')
 # Nothing was really downloaded here, so Settings doesn't offer to remove anything.
 expect(page.locator('.model-list')).to_have_count(0)
 # A cached model (its marker and files) makes the row appear, and Remove clears it.
 page.evaluate('''async()=>{
  const {MODEL_CACHE,markerURL}=await import('./translation-models.mjs');
  const cache=await caches.open(MODEL_CACHE),keys=['./model-a','./model-b'].map(k=>new URL(k,location.href).href);
  for(const key of keys)await cache.put(key,new Response('x'));
  await cache.put(markerURL('es'),new Response(JSON.stringify(keys)));
 }''')
 navigate(page,'home');navigate(page,'settings')
 expect(page.locator('.model-list')).to_contain_text('Spanish')
 page.get_by_role('button',name='Remove',exact=True).click()
 page.get_by_role('button',name='Remove models',exact=True).click()
 expect(page.locator('dialog')).not_to_be_visible()
 expect(page.locator('.model-list')).to_have_count(0)
 assert not errors,errors
 browser.close()
 print('PASS mobile fallback: explicit per-language download, streamed aligned output, three pairs, cached switch, model removal, no overflow')
