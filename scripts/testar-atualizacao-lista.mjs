import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
const source=fs.readFileSync('app/whatsapp/page.tsx','utf8');
const start=source.indexOf('  // Inbox polling must never wait');
const end=source.indexOf('\n  useEffect(()=>{\n    const el=mensagensRef.current;',start);
assert.ok(start>0&&end>start);
const timers=[],events={},snapshots=[];let calls=0,fail=false;
const setters=Object.fromEntries(['setUsuarioAtendimento','setVendedoresAtendimento','setContagemAtendimento','setErroConversas','setTemMaisConversas','setConfig','setEtiquetas','setComandos'].map(k=>[k,()=>{}]));
const ctx={...setters,useEffect:fn=>fn(),selecionada:{id:'aberta'},mensagensRef:{current:null},revisaoLista:{current:0},pedidoLista:{current:0},busca:'',filtroEtiqueta:'',somenteNaoLidas:false,filtroResponsavel:'todos',paginaConversas:1,abaAtendimento:'ORCAMENTOS',urlConversas:()=>'/lista',AbortSignal,
setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearInterval(){},
window:{addEventListener:(n,fn)=>events[n]=fn,removeEventListener(){}},document:{visibilityState:'visible',addEventListener:(n,fn)=>events[n]=fn,removeEventListener(){}},
setConversas:rows=>snapshots.push(rows),setSelecionada(){},setMensagens(){},
fetch:async url=>{if(url!=='/lista')return new Promise(()=>{});calls++;if(fail)throw Error('rede');return {ok:true,json:async()=>({conversas:[{id:'compartilhada',nao_lidas:calls===1?1:0}],contagem:{nao_lidas:calls===1?1:0}})};}};
vm.runInNewContext(ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,ctx);
const settle=()=>new Promise(r=>setImmediate(r));await settle();
assert.equal(snapshots.length,1);assert.equal(snapshots[0][0].nao_lidas,1);
// Settings and selected-thread receipt are permanently pending, but another seller's
// read still arrives in the next inbox refresh.
timers.filter(t=>t.ms===3000).forEach(t=>t.fn());await settle();
assert.equal(calls,2);assert.equal(snapshots.at(-1)[0].nao_lidas,0);
fail=true;timers.filter(t=>t.ms===3000).forEach(t=>t.fn());await settle();assert.equal(snapshots.length,2);
fail=false;events.focus();await settle();assert.equal(calls,4);assert.equal(snapshots.at(-1)[0].nao_lidas,0);
for(const path of ['app/whatsapp/page.tsx','app/api/whatsapp/webhook/route.ts','lib/whatsapp-unread.ts']){
 const r=ts.transpileModule(fs.readFileSync(path,'utf8'),{fileName:path,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});assert.equal(r.diagnostics.length,0,path);
}
console.log('OK: lista sincroniza com consultas auxiliares e recibos travados, preserva dados em falha e atualiza ao voltar à janela.');
