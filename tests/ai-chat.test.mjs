// The page's own chat with a local model server (site/src/ai-chat.js), against a fake OpenAI-compatible server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createChat,endpoints,withoutThinking,CHAT_TOOLS,MAX_STEPS} from '../site/src/ai-chat.js';
import {TOOLS} from '../site/src/ai-tools.js';

function fakeAdapter() {
  const rows=v=>[2025,2026,2027].map((year,i)=>({year,population:43000,tax:2300+i*50,grants:990,cost:3000,depreciation:120,result:60+i*v,investment:400,interest:25,debt:1500,cash:50}));
  const applied=[];
  return {applied,
    state:()=>({municipality:'0583',name:'Motala',baseYear:2025,forecastYears:[2026,2027],changed:{}}),
    municipalities:()=>[{code:'0583',name:'Motala',startYears:[2026]}],
    assumptions:()=>[{key:'taxRate',label:'Kommunal skattesats',unit:'%',min:19,max:24,value:21.7,default:21.7}],
    results:()=>rows(0),
    preview:async v=>rows(v.taxRate>21.7?20:0),
    apply:async v=>{applied.push(v);return rows(10);},
    reset:async()=>rows(0),select:async()=>{},series:async name=>({name,rows:[]})
  };
}

// Answers each chat request with the next scripted message, and records what the page sent.
async function fakeServer(t,script,{models=['qwen'],status=200}={}) {
  const requests=[];
  const server=createServer(async (request,response)=>{
    let body='';
    for await (const chunk of request) body+=chunk;
    requests.push({url:request.url,headers:request.headers,body:body?JSON.parse(body):null});
    response.setHeader('Access-Control-Allow-Origin','*');
    if(request.url==='/v1/models') return response.end(JSON.stringify({data:models.map(id=>({id}))}));
    if(status!==200){response.statusCode=status;return response.end(JSON.stringify({error:{message:'no tools for this model'}}));}
    const message=script.shift()??{role:'assistant',content:'slut'};
    response.end(JSON.stringify({choices:[{index:0,message}]}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  return {address:`http://127.0.0.1:${server.address().port}`,requests};
}

const call=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});

test('addresses lead to the chat and models endpoints', () => {
  for(const address of ['http://127.0.0.1:8080','http://127.0.0.1:8080/','http://127.0.0.1:8080/v1','http://127.0.0.1:8080/v1/chat/completions'])
    assert.deepEqual(endpoints(address),{chat:'http://127.0.0.1:8080/v1/chat/completions',models:'http://127.0.0.1:8080/v1/models'});
  assert.equal(endpoints('http://localhost:1234/api/v1/').chat,'http://localhost:1234/api/v1/chat/completions');
  assert.throws(()=>endpoints('ftp://x'),/http/);
  assert.equal(withoutThinking('<think>hmm</think>\nSvar.'),'Svar.');
  assert.equal(CHAT_TOOLS.length,TOOLS.length);
  assert.ok(CHAT_TOOLS.every(t=>t.type==='function'&&t.function.parameters.type==='object'));
});

test('the page runs the tool calls itself and returns the answer', async t => {
  const adapter=fakeAdapter();
  const server=await fakeServer(t,[
    {role:'assistant',content:null,tool_calls:[call('a','preview_scenario',{values:{taxRate:22.2}}),call('b','set_assumptions',{values:{taxRate:30}})]},
    {role:'assistant',content:'',tool_calls:[call('c','set_assumptions',{values:{taxRate:22.2},reason:'prov'})]},
    {role:'assistant',content:'<think>klart</think>Resultatet blir 20 mnkr bättre.'}
  ]);
  const seen=[];
  const chat=createChat({address:server.address,apiKey:'k',adapter,onTool:e=>seen.push(e)});
  const answer=await chat.send('Höj skatten');
  assert.equal(answer,'Resultatet blir 20 mnkr bättre.');
  assert.deepEqual(seen.map(e=>[e.name,Boolean(e.error)]),[['preview_scenario',false],['set_assumptions',true],['set_assumptions',false]]);
  assert.deepEqual(adapter.applied,[{taxRate:22.2}]);

  const [models,first,,third]=server.requests;
  assert.equal(models.url,'/v1/models');
  assert.equal(first.url,'/v1/chat/completions');
  assert.equal(first.headers.authorization,'Bearer k');
  assert.equal(first.body.model,'qwen');
  assert.equal(first.body.tools.length,TOOLS.length);
  assert.equal(first.body.messages[0].role,'system');
  const tools=third.body.messages.filter(m=>m.role==='tool');
  assert.deepEqual(tools.slice(0,2).map(m=>m.tool_call_id),['a','b']);
  assert.equal(JSON.parse(tools[0].content).difference[0].result,20);
  assert.match(JSON.parse(tools[1].content).error,/mellan 19 och 24/);

  // The conversation continues: the next question carries the earlier turns.
  await chat.send('Och sedan?');
  assert.equal(server.requests.at(-1).body.messages.filter(m=>m.role==='user').length,2);
  chat.reset();
  assert.equal(chat.messages.length,1);
});

test('errors are plain, and a failed turn leaves no half conversation', async t => {
  const refused=await fakeServer(t,[],{status:400});
  const chat=createChat({address:refused.address,model:'given',adapter:fakeAdapter()});
  await assert.rejects(chat.send('hej'),/svarade 400: no tools for this model/);
  assert.equal(chat.messages.length,1);
  assert.equal(refused.requests[0].url,'/v1/chat/completions'); // a given model name skips /v1/models

  const looping=await fakeServer(t,Array.from({length:MAX_STEPS+1},(_,i)=>({role:'assistant',content:'',tool_calls:[call(`x${i}`,'get_state',{})]})));
  const loop=createChat({address:looping.address,adapter:fakeAdapter()});
  await assert.rejects(loop.send('hej'),/fler än 16 verktygsanrop/);
  assert.equal(loop.messages.length,1);

  const broken=await fakeServer(t,[{role:'assistant',content:'',tool_calls:[{id:'z',type:'function',function:{name:'get_state',arguments:'{inte json'}}]},{role:'assistant',content:'ok'}]);
  const seen=[];
  assert.equal(await createChat({address:broken.address,adapter:fakeAdapter(),onTool:e=>seen.push(e)}).send('hej'),'ok');
  assert.match(seen[0].error,/inte giltig JSON/);

  const closed=createChat({address:'http://127.0.0.1:9',model:'m',adapter:fakeAdapter()});
  await assert.rejects(closed.send('hej'),/Når inte modellen/);

  const controller=new AbortController();controller.abort();
  await assert.rejects(createChat({address:refused.address,model:'m',adapter:fakeAdapter()}).send('hej',{signal:controller.signal}),{name:'AbortError'});
});
