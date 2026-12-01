// A scenario as a small JSON file the user can save and open again: the municipality, period, changed assumptions,
// model options, result target and the AI's reasons. Opening one takes only what the page knows: an assumption the
// model no longer has, or a value of the wrong kind, is left out and named, never passed on.
// The share link carries the same scenario in short keys ({v,p,o,c,t,a}); both are checked by checkState.

export const FILE_KIND='koekmo-scenario';
export const FILE_VERSION=1;

// Keeps the known keys and plain values of a scenario; names what it left out.
export function checkState(state,{keys,controlIds,presets}) {
  const skipped=[];
  const o={};
  for(const [k,v] of Object.entries(state?.o??{})) {
    if(!keys.has(k)) skipped.push(`${k} (finns inte i modellen)`);
    else if(!Number.isFinite(v)) skipped.push(`${k} (inte ett tal)`);
    else o[k]=v;
  }
  const c={};
  for(const [k,v] of Object.entries(state?.c??{})) {
    if(controlIds.includes(k)&&['string','boolean'].includes(typeof v)) c[k]=v;
    else skipped.push(`${k} (okänt val)`);
  }
  const p=state?.p in presets||state?.p==='custom'?state.p:'base';
  const a=Object.fromEntries(Object.entries(state?.a??{}).filter(([k,v])=>k in o&&typeof v==='string').map(([k,v])=>[k,v.slice(0,300)]));
  return {o,c,p,a,t:Number.isFinite(state?.t)?state.t:null,skipped};
}

export function scenarioFile({municipality,name,startYear,endYear,preset,overrides,controls,target,ai,saved=new Date()}) {
  return {kind:FILE_KIND,version:FILE_VERSION,saved:saved.toISOString(),municipality,name,startYear,endYear,preset,
    assumptions:overrides,options:controls,...(target!=null?{resultTarget:target}:{}),...(Object.keys(ai??{}).length?{ai}:{})};
}

// Reads a saved scenario, or the page's full export ("Hämta scenario JSON"), whose assumptions are all of them:
// there the changed ones are those that differ from the export's own baseline.
export function readScenarioFile(text,{municipalities,keys,controlIds,presets}) {
  let data;
  try {data=JSON.parse(text);} catch {throw Error('Filen är inte JSON.');}
  if(!data||typeof data!=='object') throw Error('Filen är inte ett scenario.');
  let state,municipality,startYear,endYear=null;
  if(data.kind===FILE_KIND) {
    if(data.version!==FILE_VERSION) throw Error(`Scenariofilen har version ${data.version}; sidan läser version ${FILE_VERSION}.`);
    municipality=String(data.municipality??'');
    startYear=Number(data.startYear);
    endYear=Number.isFinite(data.endYear)?data.endYear:null;
    state={o:data.assumptions,c:data.options,p:data.preset,t:data.resultTarget,a:data.ai};
  } else if(data.baseline?.assumptions&&data.overrides&&Number.isFinite(data.baseYear)) {
    municipality=String(data.municipality??data.baseline.municipality??'');
    startYear=data.baseYear+1;
    endYear=Number.isFinite(data.overrides.years)?data.baseYear+data.overrides.years:null;
    const changed=Object.fromEntries(Object.entries(data.overrides).filter(([k,v])=>keys.has(k)&&v!==data.baseline.assumptions[k]));
    state={o:changed,p:Object.keys(changed).length?'custom':'base'};
  } else throw Error('Filen är inte ett scenario från KOEKMO.');
  const place=municipalities[municipality];
  if(!place) throw Error(`Kommunen ${municipality||'(saknas)'} finns inte på sidan.`);
  if(!place.firstYears.includes(startYear)) throw Error(`${place.name} kan starta ${place.firstYears.join(', ')}, inte ${data.startYear??startYear}.`);
  return {municipality,startYear,endYear,...checkState(state,{keys,controlIds,presets})};
}
