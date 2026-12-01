// Opt-in chat from the page with a language model the user runs, over an OpenAI-compatible API
// (llama-server, LM Studio, Ollama, vLLM: POST /v1/chat/completions with tools). No bridge: the page sends the
// question and the tools, runs each tool call itself with its own model (ai-tools.js) and sends the answer back,
// until the model answers in words. The page sends only to the address the user gives.
// The answer streams when the server streams; each question carries what the page shows, and what the user changed
// on it since the last answer, so the model need not ask.
import {TOOLS,INSTRUCTIONS,GUIDANCE,callTool} from './ai-tools.js';

export const MAX_STEPS=16;
const MAX_TOOL_TEXT=24000;

export const SYSTEM_PROMPT=`${INSTRUCTIONS}\n${GUIDANCE}\n`
  +'Svara på svenska, kort och sakligt. Räkna inte själv på det verktygen kan räkna; hämta siffrorna. Gissa inte nycklar: läs list_assumptions. '
  +'Varje fråga har sidans läge just nu efter frågan, och vad användaren har ändrat sedan ditt förra svar.';

export const CHAT_TOOLS=TOOLS.map(({name,description,inputSchema})=>({type:'function',function:{name,description,parameters:inputSchema}}));

// http://127.0.0.1:8080, …/v1 and …/v1/chat/completions all lead to the chat endpoint; models is its sibling.
export function endpoints(address) {
  const url=new URL(address);
  if(!['http:','https:'].includes(url.protocol)) throw Error('Adressen ska börja med http:// eller https://.');
  url.search='';url.hash='';
  let path=url.pathname.replace(/\/+$/,'');
  path=path.replace(/\/chat\/completions$/,'');
  if(!/\/v1$/.test(path)) path+='/v1';
  return {chat:new URL(`${path}/chat/completions`,url.origin).href,models:new URL(`${path}/models`,url.origin).href};
}

// Some servers put the model's reasoning in the text itself; while streaming, the closing tag may not have come yet.
export const withoutThinking=text=>String(text??'').replace(/<think>[\s\S]*?(<\/think>|$)/g,'').replace(/^[\s\S]*<\/think>/,'').trim();

function toolText(value) {
  const text=JSON.stringify(value);
  return text.length<=MAX_TOOL_TEXT?text:`${text.slice(0,MAX_TOOL_TEXT)} … [avkortat: ${text.length} tecken, visar ${MAX_TOOL_TEXT}]`;
}

// What the user changed on the page between two get_state answers, in words.
export function pageChanges(before,now,labels={}) {
  if(!before) return [];
  const name=key=>labels[key]??key;
  if(before.municipality!==now.municipality||before.baseYear!==now.baseYear)
    return [now.municipality?`bytte till ${now.name}, basår ${now.baseYear}`:'gick till översikten'];
  const out=[];
  const a=before.changed??{},b=now.changed??{};
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])) {
    if(a[key]===b[key]) continue;
    out.push(key in b?`${name(key)} ${key in a?`${a[key]} → `:''}${b[key]}`:`${name(key)} tillbaka till grundvärdet`);
  }
  return out;
}

// Reads an OpenAI streaming answer (server-sent events) into one message; tool calls arrive in pieces by index.
async function readStream(response,onDelta) {
  const message={content:'',reasoning:'',tool_calls:[]};
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  const take=event=>{
    const data=event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim()).join('');
    if(!data||data==='[DONE]') return;
    const chunk=JSON.parse(data);
    if(chunk.error) throw Error(`Modellservern: ${chunk.error.message??chunk.error}`);
    const delta=chunk.choices?.[0]?.delta??{};
    if(delta.content) message.content+=delta.content;
    const thought=delta.reasoning_content??delta.reasoning;
    if(thought) message.reasoning+=thought;
    for(const piece of delta.tool_calls??[]) {
      const call=message.tool_calls[piece.index??0]??={id:'',type:'function',function:{name:'',arguments:''}};
      if(piece.id) call.id=piece.id;
      if(piece.function?.name) call.function.name+=piece.function.name;
      if(piece.function?.arguments) call.function.arguments+=piece.function.arguments;
    }
    if(delta.content||thought) onDelta({content:message.content,reasoning:message.reasoning});
  };
  for(;;) {
    const {value,done}=await reader.read();
    if(done) break;
    buffer+=value;
    let end;
    while((end=buffer.search(/\r?\n\r?\n/))>=0) {
      const event=buffer.slice(0,end);
      buffer=buffer.slice(end).replace(/^\r?\n\r?\n/,'');
      take(event);
    }
  }
  if(buffer.trim()) take(buffer);
  message.tool_calls=message.tool_calls.filter(Boolean);
  return message;
}

export function createChat({address,apiKey='',model='',adapter,stream=true,fetch:request=globalThis.fetch.bind(globalThis),
  onTool=()=>{},onDelta=()=>{},onStep=()=>{},onContext=()=>{}}) {
  const urls=endpoints(address);
  const headers={'Content-Type':'application/json',...(apiKey?{Authorization:`Bearer ${apiKey}`}:{})};
  let messages=[{role:'system',content:SYSTEM_PROMPT}];
  let chosenModel=model.trim();
  let seen=null; // the page as the model last saw it

  async function post(url,body,signal) {
    let response;
    try {response=await request(url,{method:'POST',headers,body:JSON.stringify(body),signal});}
    catch(e) {
      if(e.name==='AbortError') throw e;
      throw Error(`Når inte modellen på ${new URL(url).origin}. Kör servern, och kontrollera adress, port och att den tillåter sidan (CORS).`);
    }
    if(!response.ok) {
      const text=await response.text().catch(()=>'');
      let detail=text;
      try {detail=JSON.parse(text).error?.message??text;} catch {}
      if(response.status===401) throw Error('Modellservern godtog inte API-nyckeln.');
      throw Error(`Modellservern svarade ${response.status}${detail?`: ${String(detail).slice(0,300)}`:''}`);
    }
    return response;
  }

  // llama-server ignores the name; LM Studio and Ollama need one. Ask the server when the user gave none.
  async function modelName(signal) {
    if(chosenModel) return chosenModel;
    try {
      const response=await request(urls.models,{headers,signal});
      if(response.ok) chosenModel=(await response.json()).data?.[0]?.id??'';
    } catch(e) {if(e.name==='AbortError') throw e;}
    return chosenModel;
  }

  async function pageNow() {
    try {return await callTool(adapter,'get_state');} catch {return null;}
  }
  function labels() {
    try {return Object.fromEntries(adapter.assumptions().map(a=>[a.key,a.label]));} catch {return {};}
  }

  async function send(text,{signal}={}) {
    const start=messages.length;
    const now=await pageNow();
    const changes=pageChanges(seen,now??{},labels());
    if(changes.length) onContext(changes);
    const context=now?`\n\n[Sidan just nu: ${JSON.stringify(now)}${changes.length?`. Sedan ditt förra svar har användaren ändrat: ${changes.join('; ')}`:''}]`:'';
    messages.push({role:'user',content:String(text)+context});
    try {
      const name=await modelName(signal);
      for(let step=0;step<MAX_STEPS;step++) {
        onStep(step);
        const response=await post(urls.chat,{...(name?{model:name}:{}),messages,tools:CHAT_TOOLS,tool_choice:'auto',stream},signal);
        let message;
        if(/text\/event-stream/.test(response.headers.get('content-type')??'')) message=await readStream(response,onDelta);
        else {
          message=(await response.json()).choices?.[0]?.message;
          if(!message) throw Error('Modellservern gav inget svar.');
          if(message.content||message.reasoning_content) onDelta({content:message.content??'',reasoning:message.reasoning_content??''});
        }
        const calls=(message.tool_calls??[]).map((c,i)=>({...c,id:c.id||`call_${step}_${i}`}));
        messages.push({role:'assistant',content:message.content??'',...(calls.length?{tool_calls:calls}:{})});
        if(!calls.length) {
          seen=await pageNow();
          return withoutThinking(message.content);
        }
        for(const call of calls) {
          const tool=call.function?.name;
          let args={},result,error;
          try {
            const raw=call.function?.arguments;
            args=typeof raw==='string'?(raw.trim()?JSON.parse(raw):{}):(raw??{});
            result=await callTool(adapter,tool,args);
          } catch(e) {error=e instanceof SyntaxError?`Argumenten var inte giltig JSON: ${e.message}`:e.message;}
          onTool({name:tool,arguments:args,result,error});
          messages.push({role:'tool',tool_call_id:call.id,name:tool,content:error?toolText({error}):toolText(result)});
        }
      }
      throw Error(`Modellen gjorde fler än ${MAX_STEPS} verktygsanrop utan att svara. Fråga mer avgränsat.`);
    } catch(e) {
      messages.length=start; // a failed or stopped turn leaves no half conversation behind
      throw e;
    }
  }

  return {send,reset(){messages=[{role:'system',content:SYSTEM_PROMPT}];seen=null;},get messages(){return messages;}};
}

// A small, safe Markdown for the answers: everything is escaped first; then paragraphs, headings, lists, tables,
// code, bold and italics. No links or images: the model's text never becomes markup the page did not write.
const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function inline(s) {
  return escape(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g,'$1<em>$2</em>');
}
const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim());
export function markdown(text) {
  const lines=String(text??'').replace(/\r/g,'').split('\n');
  const out=[];
  let paragraph=[];
  const flush=()=>{if(paragraph.length)out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);paragraph=[];};
  for(let i=0;i<lines.length;i++) {
    const line=lines[i];
    if(/^\s*```/.test(line)) {
      flush();
      const code=[];
      while(++i<lines.length&&!/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${escape(code.join('\n'))}</code></pre>`);
    } else if(/^\s*\|.*\|\s*$/.test(line)&&/^\s*\|?\s*:?-{2,}/.test(lines[i+1]??'')) {
      flush();
      const head=cells(line);i++;
      const rows=[];
      while(i+1<lines.length&&/^\s*\|.*\|\s*$/.test(lines[i+1])) rows.push(cells(lines[++i]));
      out.push(`<div class="ai-table"><table><thead><tr>${head.map(c=>`<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>`
        +rows.map(r=>`<tr>${r.map(c=>`<td>${inline(c)}</td>`).join('')}</tr>`).join('')+'</tbody></table></div>');
    } else if(/^\s*#{1,6}\s+/.test(line)) {
      flush();out.push(`<h4>${inline(line.replace(/^\s*#{1,6}\s+/,''))}</h4>`);
    } else if(/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      flush();
      const ordered=/^\s*\d/.test(line),items=[];
      while(i<lines.length&&/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])&&/^\s*\d/.test(lines[i])===ordered) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/,''));
      i--;
      out.push(`<${ordered?'ol':'ul'}>${items.map(t=>`<li>${inline(t)}</li>`).join('')}</${ordered?'ol':'ul'}>`);
    } else if(!line.trim()) flush();
    else paragraph.push(line);
  }
  flush();
  return out.join('');
}
