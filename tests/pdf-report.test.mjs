import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createDirectSimulator} from '../site/src/jit-engine.js';
import {boot,staged,skip} from './support/omc-node.mjs';
import {buildScenarioReport} from '../site/src/pdf-report.js';
const read=name=>JSON.parse(fs.readFileSync(new URL('../data/'+name,import.meta.url)));
const b=read('baseline.json'),{rows:history}=read('history.json');b.planningInputs=read('planning-inputs.json');
// Runs of the model in continuous time, as the page makes them, are the report's input.
const simulate=staged?createDirectSimulator((await boot()).session):null;
function snapshot(overrides={},revenuePath=b.planningInputs.revenuePath){
 return {baseline:b,run:simulate(b,history,overrides,revenuePath),referenceRun:simulate(b,history,{},revenuePath),revenuePath,generatedAt:'2026-11-06T12:00:00Z',charts:Object.fromEntries(['result-chart','debt-chart','population-chart','demand-chart','sensitivity'].map(id=>[id,`<svg data-chart="${id}" viewBox="0 0 760 255"><path d="M0 0L10 10"/></svg>`]))};
}
test('report includes every graph with active values and distinct SKR reference',{skip},()=>{
 const state=snapshot({interestRate:5,investment:321,migrationDelta:120});
 const html=buildScenarioReport(state);
 assert.equal((html.match(/class="report-page"/g)||[]).length,7);
 for(const id of Object.keys(state.charts))assert.ok(html.includes(`data-chart="${id}"`));
 assert.match(html,/5 %/);assert.match(html,/321 mnkr/);assert.match(html,/120 personer/);
 assert.match(html,/Effektiva årsvisa antaganden/);assert.match(html,/Referens: skatt/);
 assert.match(html,/Scenario: summa/);assert.match(html,/Bättre prognosprecision än SKR är inte visad/);
 const total=state.run.rows.at(-1).result;
 const formatted=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(total);
 assert.ok(html.includes(formatted));
 assert.match(html,/1 november|1 November/);
 // Sources, licence and contact on the last page; the SKR reference is credited to circular 26:28.
 assert.match(html,/Källor, villkor och kontakt/);
 assert.match(html,/MIT-licensen gäller projektets egen kod och dokumentation/);
 assert.ok(html.includes('https://svagen26.github.io/KOEKMO/LICENSE.txt'));
 assert.match(html,/Referenskolumnerna: Källa: SKR, <a href="[^"]+26028\.xlsm">Prognosunderlag K 2026-2033 \(cirkulär 26:28\)<\/a>/);
});
test('report accurately distinguishes source-off, no revenue import and missing graphs',{skip},()=>{
 const off=structuredClone(b);delete off.planningInputs;
 const html=buildScenarioReport({baseline:off,run:simulate(off,history),referenceRun:simulate(off,history),generatedAt:'2026-11-06'});
 assert.match(html,/Illustrativ intäktsbana/);assert.match(html,/Ingen kommunal intäktsimport aktiv/);
 assert.match(html,/Grafen kunde inte hämtas/);
 assert.doesNotMatch(html,/Importerad Motala-referens, version/);
});
test('report escapes imported labels and preserves a frozen parameter snapshot',{skip},()=>{
 const state=snapshot(),before=JSON.stringify(state);
 state.revenuePath=structuredClone(state.revenuePath);state.revenuePath.populationReference='<img src=x onerror=alert(1)>';
 const frozen=JSON.stringify(state);
 const html=buildScenarioReport(state);
 assert.equal(JSON.stringify(state),frozen);
 assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.doesNotMatch(html,/<img src=x/);
 assert.equal(JSON.stringify(snapshot()),before);
 assert.throws(()=>buildScenarioReport({baseline:b}),/beräknat scenario/);
});
test('a scenario the AI set says so, with what it set and why, escaped',{skip},()=>{
 const state=snapshot({taxRate:22.2});
 const plain=buildScenarioReport(state);
 assert.doesNotMatch(plain,/AI-scenario/);assert.match(plain,/Scenariot: grön linje/);
 const html=buildScenarioReport({...state,ai:[{key:'taxRate',label:'Kommunal skattesats',value:22.2,unit:'%',reason:'Prov <b>'}]});
 assert.match(html,/<strong>AI-scenario\.<\/strong> AI har satt kommunal skattesats till 22,2 %\. Skäl: Prov &lt;b&gt;/);
 assert.match(html,/AI-scenariot: lila linje/);assert.match(html,/Lila linje: AI-scenariot/);
});
