import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({host:process.env.PGHOST,port:5432,user:process.env.PGUSER,password:process.env.PGPASSWORD,database:'homologacao_ci',max:2});
const schema='ci_catalogo_'+randomUUID().replaceAll('-',''),quoted='"'+schema+'"';let created=false;
const db={async query(sql,args){const c=await pool.connect();try{await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`);await c.query("SET LOCAL statement_timeout='10s'");const r=await c.query(sql,args);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}},
async connect(){const c=await pool.connect();return{async query(sql,args){if(sql.trim()==='BEGIN'){await c.query('BEGIN');return c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`)}return c.query(sql,args)},release(){c.release()}}}};
const compile=(file,deps)=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,URL,Request,Response,require:n=>{if(Object.hasOwn(deps,n))return deps[n];throw Error('Dependência não prevista '+n)}},{filename:file});return exports};
try{
await pool.query(`CREATE SCHEMA ${quoted}`);created=true;
await db.query(`CREATE TABLE produtos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),codigo text UNIQUE,nome text,preco numeric(12,2),ativo boolean,tipo text,tecido text,publico text,manga text,tamanho text,unidade text,ncm text,cfop_padrao text,cst_csosn text,dados_fiscais jsonb,atualizado_em timestamptz);
CREATE TABLE processo_itens(id uuid PRIMARY KEY,produto_id uuid REFERENCES produtos(id));
CREATE TABLE movimentacoes_estoque(id uuid PRIMARY KEY,produto_id uuid REFERENCES produtos(id));
INSERT INTO produtos(id,codigo,nome,preco,ativo) VALUES('00000000-0000-4000-8000-000000000001','9986','QA_CATALOGO_CLIENTE_EXISTENTE',123.45,true);
INSERT INTO processo_itens VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001');`);
const snapshot=async()=>({produtos:(await db.query('SELECT to_jsonb(p) AS data FROM produtos p ORDER BY id')).rows,itens:(await db.query('SELECT * FROM processo_itens ORDER BY id')).rows});
const before=await snapshot();
const deps={'@/lib/db':{db}};
const automation=compile('lib/ensure-produto-automacoes-schema.ts',deps);
const migration=compile('lib/migrate-product-catalog-20261005.ts',deps);
const fields=compile('lib/produto-campos.ts',deps);
const {GET,POST}=compile('app/api/produtos/route.ts',{'@/lib/db':{db},'@/lib/produto-campos':fields,'@/lib/ensure-produto-automacoes-schema':automation,'@/lib/migrate-product-catalog-20261005':migration});
for(let i=0;i<2;i++){const r=await GET(new Request('http://ci.invalid/api/produtos'));assert.equal(r.status,200);const body=await r.json();assert.equal(body.produtos.length,1);assert.equal(body.produtos[0].codigo,'9986');assert.equal(body.produtos[0].nome,'QA_CATALOGO_CLIENTE_EXISTENTE');assert.equal(Number(body.produtos[0].preco),123.45);assert.deepEqual(await snapshot(),before);}
assert.equal((await db.query("SELECT to_regclass('catalogo_migracoes') AS tabela")).rows[0].tabela,null);

const {PUT}=compile('app/api/produtos/[id]/route.ts',{'@/lib/db':{db},'@/lib/produto-campos':fields});
const send=body=>POST(new Request('http://ci.invalid/produtos',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
const edit=(id,body)=>PUT(new Request('http://ci.invalid/produtos/'+id,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{params:Promise.resolve({id})});
let passed=0;
const ok=name=>{passed++;console.log('OK_CATALOGO_ESCRITA:',name)};
const body={codigo:'9987',nome:'QA_ESCRITA',preco:100,unidade:'und',tamanho:'P AO GG'};
let response=await send({...body,ncm:'12345678',dados_fiscais:{origem:'CI'}});
assert.equal(response.status,201);const createdProduct=await response.json();
ok('Cadastro com schema legado e campos fiscais');
response=await edit(createdProduct.id,{...body,nome:'QA_EDITADO'});
assert.equal(response.status,200);
let saved=(await db.query('SELECT * FROM produtos WHERE id=$1',[createdProduct.id])).rows[0];
assert.equal(saved.ncm,'12345678');assert.deepEqual(saved.dados_fiscais,{origem:'CI'});assert.equal(saved.nome,'QA_EDITADO');
ok('Edicao simplificada preserva fiscal omitido');
assert.equal((await send(body)).status,409);ok('Codigo duplicado recusado');
assert.equal((await edit(randomUUID(),{...body,codigo:'9988'})).status,404);ok('Edicao inexistente retorna 404');
await db.query('ALTER TABLE produtos DROP COLUMN unidade,DROP COLUMN tipo,DROP COLUMN tecido,DROP COLUMN publico,DROP COLUMN manga,DROP COLUMN ncm,DROP COLUMN cfop_padrao,DROP COLUMN cst_csosn,DROP COLUMN dados_fiscais');
response=await send({...body,codigo:'9988'});
assert.equal(response.status,201);const minimal=await response.json();
ok('Cadastro em schema simplificado sem colunas antigas ou fiscais');
assert.equal((await edit(minimal.id,{...body,codigo:'9988',preco:90})).status,200);
saved=(await db.query('SELECT * FROM produtos WHERE id=$1',[minimal.id])).rows[0];
assert.equal(Number(saved.preco),90);ok('Edicao no schema simplificado');
const beforeUnsupported=await snapshot();
assert.equal((await send({...body,codigo:'9989',ncm:'12345678'})).status,400);
assert.deepEqual(await snapshot(),beforeUnsupported);ok('Fiscal sem suporte recusado sem gravacao');
assert.equal((await send({...body,codigo:'9989',ncm:'',dados_fiscais:{}})).status,201);ok('Campos fiscais vazios aceitos sem schema fiscal');
console.log('CATALOGO_ESCRITA_POSTGRES:',passed,'cenarios aprovados');


 // A listagem deve funcionar sem campos de vendedor ou timestamps legados.
 await db.query(`CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,ativo boolean);CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text,ativo boolean);
 INSERT INTO clientes VALUES('00000000-0000-4000-8000-000000000011','QA_CLIENTE',true);
 INSERT INTO vendedores VALUES('00000000-0000-4000-8000-000000000012','QA_VENDEDOR',true);`);
 // Inicializadores de outros schemas não fazem parte desta regressão SQL.
 const clientCad=compile('lib/client-cadastro.ts',{'@/lib/db':{db},'@/lib/phone':compile('lib/phone.ts',{}),'@/lib/commercial-name':compile('lib/commercial-name.ts',{})});
 const clientesRoute=compile('app/api/clientes/route.ts',{'@/lib/client-cadastro':clientCad,'@/lib/db':{db},'@/lib/ensure-client-photo-schema':{ensureClientPhotoSchema:async()=>{}},'@/lib/ensure-commercial-names':{ensureCommercialNamesNormalized:async()=>{}},'@/lib/phone':{formatPhone:()=>{throw Error('Nao utilizado no GET')}},'@/lib/commercial-name':{nomeOuNull:()=>{throw Error('Nao utilizado no GET')},normalizarNomeCadastro:()=>{throw Error('Nao utilizado no GET')}}});
 const clientsBefore=(await db.query('SELECT to_jsonb(c) AS data FROM clientes c ORDER BY id')).rows;
 let clientsResponse=await clientesRoute.GET();assert.equal(clientsResponse.status,200);let clientsBody=await clientsResponse.json();assert.equal(clientsBody.clientes.length,1);assert.equal(clientsBody.clientes[0].nome,'QA_CLIENTE');assert.equal(clientsBody.vendedores.length,1);
 console.log('OK_CLIENTES_LISTAGEM: schema sem vendedor_padrao_id e sem criado_em');
 await clientesRoute.GET();assert.deepEqual((await db.query('SELECT to_jsonb(c) AS data FROM clientes c ORDER BY id')).rows,clientsBefore);
 console.log('OK_CLIENTES_LISTAGEM: leituras repetidas preservam dados');
 await db.query('DELETE FROM clientes');clientsResponse=await clientesRoute.GET();clientsBody=await clientsResponse.json();assert.equal(clientsResponse.status,200);assert.deepEqual(clientsBody.clientes,[]);
 console.log('OK_CLIENTES_LISTAGEM: lista vazia valida');
 console.log('CLIENTES_LISTAGEM_POSTGRES: 3 cenarios aprovados');


 await db.query('ALTER TABLE clientes ALTER COLUMN id SET DEFAULT gen_random_uuid()');
 const clientDetail=compile('app/api/clientes/[id]/route.ts',{'@/lib/db':{db},'@/lib/client-cadastro':clientCad,'@/lib/ensure-client-photo-schema':{ensureClientPhotoSchema:async()=>{}}});
 const newBody={nome:'Cliente Ficticio CI',tipo_pessoa:'PF',equipe_empresa:'Equipe CI',observacoes:'QA_CLIENTE_CI',ativo:true};
 const createClient=body=>clientesRoute.POST(new Request('http://ci.invalid/clientes',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}));
 const updateClient=(method,id,body)=>clientDetail[method](new Request('http://ci.invalid/clientes/'+id,{method,body:JSON.stringify(body),headers:{'content-type':'application/json'}}),{params:Promise.resolve({id})});
 const readClients=async()=>(await db.query('SELECT to_jsonb(c) AS data FROM clientes c ORDER BY id')).rows;
 let crudPassed=0;const crudOk=name=>{crudPassed++;console.log('OK_CLIENTES_CADASTRO:',name)};
 let res=await createClient(newBody);assert.equal(res.status,201);const clientId=(await res.json()).id;assert.ok(clientId);crudOk('Cadastro em schema minimo sem colunas legadas');
 let originalClient=await readClients();await clientCad.ensureClientCadastroSchema();assert.deepEqual(await readClients(),originalClient);crudOk('Preparacao idempotente preserva cliente');
 await db.query("ALTER TABLE clientes ADD COLUMN email text,ADD COLUMN vendedor_padrao_id uuid,ADD COLUMN recebe_campanhas boolean");
 await db.query("UPDATE clientes SET email='qa@example.invalid',vendedor_padrao_id='00000000-0000-4000-8000-000000000012',recebe_campanhas=true WHERE id=$1",[clientId]);
 res=await updateClient('PUT',clientId,{...newBody,nome:'Cliente Editado CI'});assert.equal(res.status,200);
 let current=(await readClients())[0].data;assert.equal(current.email,'qa@example.invalid');assert.equal(current.vendedor_padrao_id,'00000000-0000-4000-8000-000000000012');assert.equal(current.recebe_campanhas,true);crudOk('Edicao preserva campos legados omitidos');
 res=await updateClient('PATCH',clientId,{ativo:false});assert.equal(res.status,200);current=(await readClients())[0].data;assert.equal(current.ativo,false);assert.equal(current.recebe_campanhas,true);crudOk('Inativacao usa somente status atual');
 assert.equal((await updateClient('PATCH',clientId,{ativo:true})).status,200);assert.equal((await readClients())[0].data.ativo,true);crudOk('Reativacao preserva cadastro');
 originalClient=await readClients();assert.equal((await updateClient('PATCH',clientId,{vendedor_padrao_id:null})).status,400);assert.deepEqual(await readClients(),originalClient);crudOk('Vendedor legado recusado sem efeitos');
 assert.equal((await createClient({...newBody,nome:''})).status,400);assert.deepEqual(await readClients(),originalClient);crudOk('Nome vazio recusado sem gravacao');
 assert.equal((await updateClient('PUT',randomUUID(),newBody)).status,404);assert.deepEqual(await readClients(),originalClient);crudOk('Edicao inexistente retorna 404');
 assert.equal((await updateClient('PATCH',clientId,{ativo:'false'})).status,400);assert.deepEqual(await readClients(),originalClient);crudOk('Status invalido recusado sem gravacao');
 console.log('CLIENTES_CADASTRO_POSTGRES:',crudPassed,'cenarios aprovados');


 await db.query("CREATE TABLE fornecedores(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome_razao_social text NOT NULL,ativo boolean NOT NULL DEFAULT true);INSERT INTO fornecedores(id,nome_razao_social) VALUES('00000000-0000-4000-8000-000000000021','QA_EXISTENTE')");
 const supplierSchema=compile('lib/ensure-fornecedor-schema.ts',{'@/lib/db':{db}});
 const supplierDeps={'@/lib/db':{db},'@/lib/ensure-fornecedor-schema':supplierSchema,'@/lib/phone':compile('lib/phone.ts',{})};
 const suppliers=compile('app/api/fornecedores/route.ts',supplierDeps),supplierDetail=compile('app/api/fornecedores/[id]/route.ts',supplierDeps);
 const supplierSend=(method,id,body)=>method==='POST'?suppliers.POST(new Request('http://ci.invalid/fornecedores',{method,body:JSON.stringify(body),headers:{'content-type':'application/json'}})):supplierDetail[method](new Request('http://ci.invalid/fornecedores/'+id,{method,...(method==='DELETE'?{}:{body:JSON.stringify(body),headers:{'content-type':'application/json'}})}),{params:Promise.resolve({id})});
 let supplierPassed=0;const supplierOk=name=>{supplierPassed++;console.log('OK_FORNECEDORES:',name)};
 let sr=await suppliers.GET();assert.equal(sr.status,200);assert.equal((await sr.json()).fornecedores.length,1);supplierOk('Listagem funciona sem criado_em');
 const supplierBody={nome_razao_social:'QA_FORNECEDOR',nome_fantasia:'QA',observacoes:'QA_SUPPLIER_CI'};
 sr=await supplierSend('POST',null,supplierBody);assert.equal(sr.status,201);const supplierId=(await sr.json()).id;supplierOk('Cadastro em schema minimo');
 const supplierSnapshot=async()=>(await db.query('SELECT to_jsonb(f) AS data FROM fornecedores f ORDER BY id')).rows;
 let supplierBefore=await supplierSnapshot();await supplierSchema.ensureFornecedorSchema();assert.deepEqual(await supplierSnapshot(),supplierBefore);supplierOk('Preparacao idempotente preserva dados');
 assert.equal((await supplierSend('PUT',supplierId,{...supplierBody,ativo:false})).status,200);assert.equal((await db.query('SELECT ativo FROM fornecedores WHERE id=$1',[supplierId])).rows[0].ativo,false);supplierOk('Edicao e inativacao');
 assert.equal((await supplierSend('PUT',randomUUID(),supplierBody)).status,404);supplierOk('Edicao inexistente');
 supplierBefore=await supplierSnapshot();assert.equal((await supplierSend('POST',null,{nome_razao_social:''})).status,400);assert.deepEqual(await supplierSnapshot(),supplierBefore);supplierOk('Nome vazio bloqueado');
 await db.query('ALTER TABLE movimentacoes_estoque ADD COLUMN fornecedor_id uuid REFERENCES fornecedores(id)');
 const supplierMove=randomUUID();await db.query("INSERT INTO movimentacoes_estoque(id,produto_id,fornecedor_id) VALUES($1,'00000000-0000-4000-8000-000000000001',$2)",[supplierMove,supplierId]);
 assert.equal((await supplierSend('DELETE',supplierId)).status,409);assert.deepEqual(await supplierSnapshot(),supplierBefore);await db.query('DELETE FROM movimentacoes_estoque WHERE id=$1',[supplierMove]);supplierOk('Exclusao com movimento bloqueada');
 await db.query('CREATE TABLE contas_pagar(id uuid PRIMARY KEY,fornecedor_id uuid REFERENCES fornecedores(id))');
 await db.query('INSERT INTO contas_pagar VALUES($1,$2)',[randomUUID(),supplierId]);assert.equal((await supplierSend('DELETE',supplierId)).status,409);assert.deepEqual(await supplierSnapshot(),supplierBefore);await db.query('DELETE FROM contas_pagar');supplierOk('Exclusao com conta bloqueada');
 await db.query('CREATE TABLE xml_compras(id uuid PRIMARY KEY,fornecedor_id uuid REFERENCES fornecedores(id))');
 await db.query('INSERT INTO xml_compras VALUES($1,$2)',[randomUUID(),supplierId]);assert.equal((await supplierSend('DELETE',supplierId)).status,409);assert.deepEqual(await supplierSnapshot(),supplierBefore);await db.query('DROP TABLE xml_compras');supplierOk('Exclusao com XML bloqueada');
 assert.equal((await supplierSend('DELETE',supplierId)).status,200);assert.equal((await db.query('SELECT 1 FROM fornecedores WHERE id=$1',[supplierId])).rowCount,0);assert.equal((await db.query("SELECT nome_razao_social FROM fornecedores WHERE id='00000000-0000-4000-8000-000000000021'")).rows[0].nome_razao_social,'QA_EXISTENTE');supplierOk('Exclusao sem vinculos e sem tabela opcional preserva outro fornecedor');
 assert.equal((await supplierSend('DELETE',randomUUID())).status,404);supplierOk('Exclusao inexistente');
 console.log('FORNECEDORES_POSTGRES:',supplierPassed,'cenarios aprovados');

console.log('CATALOGO_GET_POSTGRES: SUCCESS - duas leituras preservam produto, preco, atividade e vinculo; migracao de substituicao nao executada');
}finally{try{if(created){await pool.query(`DROP SCHEMA ${quoted} CASCADE`);assert.equal((await pool.query('SELECT oid FROM pg_namespace WHERE nspname=$1',[schema])).rows.length,0);console.log('CATALOGO_GET_LIMPEZA: SUCCESS')}}finally{await pool.end()}}
