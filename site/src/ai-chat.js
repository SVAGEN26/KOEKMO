// Opt-in chat from the page with a language model the user runs, over an OpenAI-compatible API
// (llama-server, LM Studio, Ollama, vLLM: POST /v1/chat/completions with tools). No bridge: the page sends the
// question and the tools, runs each tool call itself with its own model (ai-tools.js) and sends the answer back,
// until the model answers in words. The page sends only to the address the user gives.
import {TOOLS,INSTRUCTIONS,GUIDANCE,callTool} from './ai-tools.js';

export const MAX_STEPS=16;
const MAX_TOOL_TEXT=24000;

export const SYSTEM_PROMPT=`${INSTRUCTIONS}\n${GUIDANCE}\n`
  +'Svara på svenska, kort och sakligt. Räkna inte själv på det verktygen kan räkna; hämta siffrorna. Gissa inte nycklar: läs list_assumptions.';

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

// Some servers put the model's reasoning in the text itself.
export const withoutThinking=text=>String(text??'').replace(/<think>[\s\S]*?<\/think>/g,'').replace(/^[\s\S]*<\/think>/,'').trim();

function toolText(value) {
  const text=JSON.stringify(value);
  return text.length<=MAX_TOOL_TEXT?text:`${text.slice(0,MAX_TOOL_TEXT)} … [avkortat: ${text.length} tecken, visar ${MAX_TOOL_TEXT}]`;
}

export function createChat({address,apiKey='',model='',adapter,fetch:request=globalThis.fetch.bind(globalThis),onTool=()=>{}}) {
  const urls=endpoints(address);
  const headers={'Content-Type':'application/json',...(apiKey?{Authorization:`Bearer ${apiKey}`}:{})};
  let messages=[{role:'system',content:SYSTEM_PROMPT}];
  let chosenModel=model.trim();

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
    return response.json();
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

  async function send(text,{signal}={}) {
    const start=messages.length;
    messages.push({role:'user',content:String(text)});
    try {
      const name=await modelName(signal);
      for(let step=0;step<MAX_STEPS;step++) {
        const answer=await post(urls.chat,{...(name?{model:name}:{}),messages,tools:CHAT_TOOLS,tool_choice:'auto',stream:false},signal);
        const message=answer.choices?.[0]?.message;
        if(!message) throw Error('Modellservern gav inget svar.');
        const calls=message.tool_calls??[];
        messages.push({role:'assistant',content:message.content??'',...(calls.length?{tool_calls:calls}:{})});
        if(!calls.length) return withoutThinking(message.content);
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

  return {send,reset(){messages=[{role:'system',content:SYSTEM_PROMPT}];},get messages(){return messages;}};
}
