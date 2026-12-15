import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {pilotHealth} from '../src/services/server/pilotHealth.mjs';

const endpoint='https://mcp-qa.biblioteca.browns.studio/api/mcp';
const client=new Client({name:'biblioteca-qa-flows',version:'1.0.0'});
let failures=0;
async function check(label,work){
  const start=Date.now();
  try {await work();console.log('OK',label,Date.now()-start,'ms');}
  catch { failures++; console.error('FALLO',label,Date.now()-start,'ms'); }
}
const call=async(name,args={})=>{
  const response=await client.callTool({name,arguments:args},undefined,{timeout:15000});
  assert.ok(!response.isError);
  return response.structuredContent;
};
for(const c of await pilotHealth()){
  if(!c.ok) failures++;
  console.log(c.ok?'OK':'FALLO',c.label,c.ms,'ms');
}
try {
  await check('Sesión anónima MCP',()=>client.connect(new StreamableHTTPClientTransport(new URL(endpoint),{
    fetch:async(url,options)=>{
      assert.equal(String(url),endpoint);
      return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
    },
  })));
  const {tools}=await client.listTools();
  await check('Inventario y visibilidad',()=>{
    const model=['search_resources','get_resource','get_resource_content','open_library','open_my_library'];
    const panel=['list_my_prompts','get_my_prompt','save_my_prompt','list_my_skills','get_my_skill','save_my_skill','list_my_activity','record_my_activity'];
    assert.deepEqual(tools.map(t=>t.name).sort(),[...model,...panel].sort());
    for(const t of tools.filter(t=>panel.includes(t.name))) assert.deepEqual(t._meta.ui.visibility,['app']);
  });
  for(const name of ['open_library','open_my_library']) await check('Interfaz '+name,async()=>{
    const uri=tools.find(t=>t.name===name)._meta.ui.resourceUri;
    assert.ok(uri.startsWith('ui://biblioteca/'));
    const [view]=(await client.readResource({uri})).contents;
    assert.ok(view.text.includes('<html') && view._meta.ui.csp);
  });
  await check('Panel privado exige autorización',async()=>{
    const result=await client.callTool({name:'open_my_library',arguments:{}});
    assert.ok(result.isError && result._meta?.['mcp/www_authenticate']?.length && !result._meta.bibliotecaPrivate);
  });
  await check('Abrir catálogo',async()=>assert.ok((await call('open_library',{kind:'all'})).resources.length));
  for(const kind of ['prompt','skill']) await check('Buscar, abrir y recuperar '+kind,async()=>{
    const {resources}=await call('search_resources',{kind});
    assert.ok(resources.length && resources.every(r=>r.kind===kind && r.state==='published'));
    const {id}=resources[0];
    const {resource}=await call('get_resource',{id});
    assert.ok(resource.id===id && resource.submissionId);
    const result=await call('get_resource_content',{id,expectedSubmissionId:resource.submissionId});
    assert.ok(result.resource.id===id && result.resource.submissionId===resource.submissionId && result.content.text.trim());
  });
} catch {failures++;console.error('FALLO al descubrir las herramientas de QA');}
finally {await client.close();}
if(failures) process.exitCode=1;
