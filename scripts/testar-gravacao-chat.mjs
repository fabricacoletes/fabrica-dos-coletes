import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
const page=fs.readFileSync('app/whatsapp/page.tsx','utf8');
const ast=ts.createSourceFile('page.tsx',page,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const functions=[];
function visit(node){if(ts.isFunctionDeclaration(node)&&['cancelarGravacao','alternarGravacao'].includes(node.name?.text))functions.push(node.getText(ast));ts.forEachChild(node,visit);}
visit(ast);assert.equal(functions.length,2);
assert.match(page,/useEffect\(\(\)=>\{\s*cancelarGravacao\(\);\s*return cancelarGravacao;\s*\},\[selecionada\?\.id\]\)/);
function setup(options={}){
 const records=[],sent=[],alerts=[];let accesses=0,stopped=0;
 const stream={getTracks:()=>[{stop:()=>stopped++}]};
 class Recorder{
  static isTypeSupported(type){return options.unsupported?false:type==='audio/mp4';}
  constructor(){if(options.constructorFails)throw Error('constructor');this.state='inactive';records.push(this);}
  start(){if(options.startFails)throw Error('start');this.state='recording';}
  stop(){this.state='inactive';}
  finish(){this.ondataavailable?.({data:new Blob(['fixture'])});this.onstop?.();}
 }
 const ctx={navigator:{mediaDevices:{getUserMedia:()=>{accesses++;return options.pending||Promise.resolve(stream);}}},MediaRecorder:Recorder,
  selecionada:{id:'a'},conversaAtualRetomada:{current:'a'},enviando:false,anexando:false,gravando:false,
  envioArquivoRef:{current:false},iniciandoGravacaoRef:{current:false},sessaoGravacaoRef:{current:0},
  gravadorRef:{current:null},capturaRef:{current:null},
  setGravando:value=>ctx.gravando=value,enviarArquivoChat:async f=>sent.push(f),alert:m=>alerts.push(m),File,Blob,Date};
 vm.createContext(ctx);vm.runInContext(ts.transpileModule(functions.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,ctx);
 return {ctx,records,sent,alerts,stream,accesses:()=>accesses,stopped:()=>stopped};
}
let checks=0;
for(const options of [{},{constructorFails:true},{startFails:true},{unsupported:true}]){
 const h=setup(options);await h.ctx.alternarGravacao();
 if(Object.keys(options).length){assert.ok(h.stopped()>0);assert.equal(h.ctx.capturaRef.current,null);assert.equal(h.ctx.gravando,false);assert.equal(h.sent.length,0);checks++;}
 else{
  assert.equal(h.ctx.gravando,true);await h.ctx.alternarGravacao();h.records[0].finish();
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].type,'audio/mp4');assert.ok(h.stopped()>0);assert.equal(h.ctx.gravando,false);checks++;
 }
}
for(const reason of ['conversation','unmount','error']){
 const h=setup();await h.ctx.alternarGravacao();const late=h.records[0].onstop;
 if(reason==='conversation')h.ctx.conversaAtualRetomada.current='b';
 if(reason==='error')h.records[0].onerror();else h.ctx.cancelarGravacao();
 late();assert.equal(h.sent.length,0);assert.ok(h.stopped()>0);assert.equal(h.records[0].onstop,null);assert.equal(h.ctx.gravando,false);checks++;
}
{
 let resolve;const pending=new Promise(r=>resolve=r),h=setup({pending});
 const a=h.ctx.alternarGravacao(),b=h.ctx.alternarGravacao();assert.equal(h.accesses(),1);h.ctx.cancelarGravacao();resolve(h.stream);await Promise.all([a,b]);
 assert.ok(h.stopped()>0);assert.equal(h.records.length,0);assert.equal(h.sent.length,0);checks++;
}
{
 const h=setup({pending:Promise.reject(Error('permission denied'))});await h.ctx.alternarGravacao();assert.equal(h.ctx.iniciandoGravacaoRef.current,false);assert.equal(h.sent.length,0);checks++;
}
{
 const h=setup();await h.ctx.alternarGravacao();h.ctx.conversaAtualRetomada.current='b';h.records[0].finish();assert.equal(h.sent.length,0);assert.ok(h.stopped()>0);checks++;
}
for(const field of ['enviando','anexando']){
 const h=setup();h.ctx[field]=true;await h.ctx.alternarGravacao();assert.equal(h.accesses(),0);checks++;
}
console.log(JSON.stringify({checks,result:'SUCCESS',realMicrophoneAccess:0,messagesSent:0,productionWrites:0}));
