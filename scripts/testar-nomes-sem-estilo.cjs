const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,mocks={}){const r=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(r.diagnostics.length,0);const exports={};vm.runInNewContext(r.outputText,{exports,require:id=>{assert.ok(id in mocks,id);return mocks[id]}});return exports;}
(async()=>{
 const names=load('lib/commercial-name.ts');
 const cases=[
  ['Ｄｉｅｇｏ Ｂａｓｔｏｓ','Diego Bastos'],
  ['𝐃𝐢𝐞𝐠𝐨 𝐁𝐚𝐬𝐭𝐨𝐬','Diego Bastos'],
  ['𝒟𝒾ℯℊℴ ℬ𝒶𝓈𝓉ℴ𝓈','Diego Bastos'],
  ['𝔇𝔦𝔢𝔤𝔬 𝔅𝔞𝔰𝔱𝔬𝔰','Diego Bastos'],
  ['𝙳𝚒𝚎𝚐𝚘 𝙱𝚊𝚜𝚝𝚘𝚜','Diego Bastos'],
  ['Ⓓⓘⓔⓖⓞ Ⓑⓐⓢⓣⓞⓢ','Diego Bastos'],
  ['  JOÃO   DA CONCEIÇÃO  ','João Da Conceição'],
  ['Taina\u0301 Lopes','Tainá Lopes'],
  ['Ｆáｂｉｏ Ｄｉａｓ','Fábio Dias'],
  ['Diego\u00a0Bastos','Diego Bastos'],
  ['⚽ Diego Bastos 🏆','Diego Bastos'],
  ['Мария Иванова','Мария Иванова'],
  ['李 明','李 明'],['',''],[null,'']
 ];
 for(const [raw,expected] of cases){const actual=names.normalizarNomeCadastro(raw);assert.equal(actual,expected);assert.equal(names.normalizarNomeCadastro(actual),actual);}
 // A rotina já usada por Clientes/Orçamentos/WhatsApp corrige registros antigos.
 const updates=[];
 const db={query:async sql=>({rows:sql.includes('FROM clientes')?[{id:'client',nome:'Ｄｉｅｇｏ Ｂａｓｔｏｓ',equipe_empresa:'Equipe Normal'},{id:'normal',nome:'João Silva',equipe_empresa:null}]:sql.includes('FROM processos')?[{id:'order',equipe_empresa:'Equipe Normal'}]:[{id:'thread',nome:'Ｄｉｅｇｏ Ｂａｓｔｏｓ'}]}),connect:async()=>({query:async(sql,args)=>{updates.push({sql,args});return {rows:[]};},release(){}})};
 const migration=load('lib/ensure-commercial-names.ts',{'@/lib/db':{db},'@/lib/commercial-name':names});
 await migration.ensureCommercialNamesNormalized();
 const changed=updates.filter(q=>q.sql.startsWith('UPDATE'));
 assert.equal(changed.length,2);assert.equal(changed[0].args[0],'Diego Bastos');assert.equal(changed[0].args[2],'client');assert.equal(changed[1].args[0],'Diego Bastos');assert.equal(changed[1].args[1],'thread');assert.ok(updates.some(q=>q.sql==='COMMIT'));
 const count=updates.length;await migration.ensureCommercialNamesNormalized();assert.equal(updates.length,count);
 console.log('PASS: caracteres largos, negrito, cursivos, góticos, monoespaçados e circulados viram letras comuns; acentos e nomes comuns preservados; normalização idempotente e cadastros antigos corrigidos sem rede ou banco real.');
})().catch(e=>{console.error(e);process.exit(1)});
