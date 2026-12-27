import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SOURCES_HTML,licenceHtml,CONTACT_HTML,skrCredit} from '../site/src/credits.js';

const page=name=>fs.readFileSync(new URL('../site/src/'+name,import.meta.url),'utf8');

test('both pages carry the same sources, licence and contact in the footer',()=>{
  for(const name of ['index.html','utjamning.html']){
    const footer=page(name).match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0]??'';
    assert.ok(footer.includes(SOURCES_HTML),name+': sources');
    assert.ok(footer.includes(licenceHtml()),name+': licence');
    assert.ok(footer.includes(CONTACT_HTML),name+': contact');
  }
});

test('SKR credit follows the vintage of the revenue path',()=>{
  assert.match(skrCredit('2026-10-06'),/Prognosunderlag K 2026-2033 \(cirkulär 26:28\)/);
  assert.match(skrCredit('2021-09-30'),/Cirkulär 21:35/);
  assert.equal(skrCredit(null),'Källa: SKR.');
});

test('new credit texts use no dashes as punctuation',()=>{
  for(const text of [SOURCES_HTML,licenceHtml(),CONTACT_HTML]) assert.doesNotMatch(text,/[–—]/);
});
