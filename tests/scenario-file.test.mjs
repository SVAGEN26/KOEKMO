// Saving and opening a scenario as JSON (site/src/scenario-file.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarioFile,readScenarioFile,checkState,FILE_KIND} from '../site/src/scenario-file.js';

const known={
  municipalities:{'0583':{name:'Motala',firstYears:[2026,2022]},'0580':{name:'Linköping',firstYears:[2026]}},
  keys:new Set(['taxRate','investment']),controlIds:['planning-enabled','revenue-mode'],presets:{base:{},adverse:{}}
};

test('a saved scenario opens as it was saved', () => {
  const file=scenarioFile({municipality:'0583',name:'Motala',startYear:2026,endYear:2033,preset:'custom',
    overrides:{taxRate:22.2},controls:{'planning-enabled':false},target:2,ai:{taxRate:'Höjd skatt bär investeringarna.'},saved:new Date('2026-12-01T10:00:00Z')});
  assert.equal(file.kind,FILE_KIND);
  assert.equal(file.saved,'2026-12-01T10:00:00.000Z');
  const opened=readScenarioFile(JSON.stringify(file),known);
  assert.deepEqual(opened,{municipality:'0583',startYear:2026,endYear:2033,o:{taxRate:22.2},c:{'planning-enabled':false},p:'custom',
    a:{taxRate:'Höjd skatt bär investeringarna.'},t:2,skipped:[]});
  assert.equal('resultTarget' in scenarioFile({municipality:'0583',startYear:2026,overrides:{},target:null}),false);
});

test('only what the model has is taken, and the rest is named', () => {
  const file={kind:FILE_KIND,version:1,municipality:'0583',startYear:2026,preset:'nope',
    assumptions:{taxRate:22.2,removedParameter:3,investment:'mycket'},options:{'old-option':true,'revenue-mode':'1'},ai:{removedParameter:'x',taxRate:7}};
  const opened=readScenarioFile(JSON.stringify(file),known);
  assert.deepEqual(opened.o,{taxRate:22.2});
  assert.deepEqual(opened.c,{'revenue-mode':'1'});
  assert.equal(opened.p,'base');
  assert.deepEqual(opened.a,{});
  assert.deepEqual(opened.skipped,['removedParameter (finns inte i modellen)','investment (inte ett tal)','old-option (okänt val)']);
});

test('the page full export opens with what it changed', () => {
  const exported={municipality:'0580',baseYear:2025,baseline:{municipality:'0580',assumptions:{taxRate:21.2,investment:900,years:8}},
    overrides:{taxRate:21.2,investment:700,years:8,internal:1},rows:[]};
  const opened=readScenarioFile(JSON.stringify(exported),known);
  assert.deepEqual([opened.municipality,opened.startYear,opened.endYear,opened.o,opened.p],['0580',2026,2033,{investment:700},'custom']);
});

test('files that are not a scenario for this page are refused plainly', () => {
  assert.throws(()=>readScenarioFile('{inte json',known),/inte JSON/);
  assert.throws(()=>readScenarioFile('[1]',known),/inte ett scenario från KOEKMO/);
  assert.throws(()=>readScenarioFile(JSON.stringify({kind:FILE_KIND,version:2}),known),/version 2/);
  assert.throws(()=>readScenarioFile(JSON.stringify({kind:FILE_KIND,version:1,municipality:'0180',startYear:2026}),known),/0180 finns inte/);
  assert.throws(()=>readScenarioFile(JSON.stringify({kind:FILE_KIND,version:1,municipality:'0580',startYear:2022}),known),/Linköping kan starta 2026, inte 2022/);
});

test('the share link is checked the same way', () => {
  assert.deepEqual(checkState({o:{taxRate:22,nope:1},p:'adverse',t:'x'},known),{o:{taxRate:22},c:{},p:'adverse',a:{},t:null,skipped:['nope (finns inte i modellen)']});
});
