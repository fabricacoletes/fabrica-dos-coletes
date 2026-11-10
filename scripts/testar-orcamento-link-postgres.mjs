import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes,createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {PGlite}=await import(process.env.PGLITE_ENTRY||'@electric-sql/pglite');const pg=new PGlite();
await pg.exec(`CREATE TABLE clientes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text,whatsapp text,tipo_pessoa text,ativo boolean DEFAULT true,recebe_campanhas boolean);
 CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wa_id text,ativo boolean DEFAULT true,atualizado_em timestamptz DEFAULT now(),cliente_id uuid REFERENCES clientes,processo_id uuid,responsavel_id uuid,phone_number_id text,modo_atendimento text DEFAULT 'AGUARDANDO');
 CREATE SEQUENCE numero_orcamento START 8000;
 CREATE TABLE processos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),numero int DEFAULT nextval('numero_orcamento'),fase text,cliente_id uuid,vendedor_id uuid,equipe_empresa text,origem text,status text,observacoes text,valor_total numeric,desconto_total numeric,reposicao boolean,ativo boolean,atualizado_em timestamptz DEFAULT now());
 CREATE FUNCTION numerar() RETURNS trigger AS $$ BEGIN IF NEW.numero IS NULL THEN NEW.numero=nextval('numero_orcamento');END IF;RETURN NEW;END;$$ LANGUAGE plpgsql;
 CREATE TRIGGER numerar BEFORE INSERT ON processos FOR EACH ROW EXECUTE FUNCTION numerar();
 CREATE TABLE produtos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text,preco numeric,ativo boolean,unidade text,tamanho text,codigo text);
 CREATE TABLE produto_automacoes(produto_id uuid,uso_interno boolean DEFAULT false,ativo boolean DEFAULT true);
 CREATE TABLE processo_itens(id uuid DEFAULT gen_random_uuid(),processo_id uuid,produto_id uuid,descricao text,quantidade int,valor_unitario numeric,desconto numeric,subtotal numeric);
 CREATE TABLE whatsapp_thread_mensagens(id uuid DEFAULT gen_random_uuid(),thread_id uuid,direcao text,tipo text,texto text,meta_message_id text,status text,raw_json jsonb,media_id text,nome_arquivo text,mime_type text,excluido_em timestamptz,criado_em timestamptz DEFAULT now());
 CREATE TABLE empresa_configuracao(id int,whatsapp text);INSERT INTO empresa_configuracao VALUES(1,'71983038189');`);
const cliente=(await pg.query(`INSERT INTO clientes(nome,whatsapp) VALUES('Cliente Fictício','+5571999999999') RETURNING id`)).rows[0].id;
const thread=(await pg.query(`INSERT INTO whatsapp_threads(wa_id,cliente_id) VALUES('5571999999999',$1) RETURNING id`,[cliente])).rows[0].id;
await pg.query(`INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,tipo,texto) VALUES($1,'ENTRADA','TEXT','Teste isolado')`,[thread]);
const produto=(await pg.query(`INSERT INTO produtos(nome,preco,ativo,unidade,tamanho,codigo) VALUES('Camisa dupla face',90,true,'UND','TAMANHO P AO GG','1000') RETURNING id`)).rows[0].id;
await pg.query('INSERT INTO produto_automacoes(produto_id) VALUES($1)',[produto]);
const rules=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(fs.readFileSync('lib/public-quote-rules.ts','utf8'))).toString('base64'));
const query=async(sql,args)=>{if(sql.includes('CREATE TABLE IF NOT EXISTS public_quote_requests')){await pg.exec(sql);return {rows:[]};}const r=await pg.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};};
let sends=0;
const mocks={
 '@/lib/db':{db:{query,connect:async()=>({query,release(){}})}},'@/lib/public-quote-rules':rules,
 '@/lib/orcamento-pdf-renderer':{renderizarOrcamentoPdf:async()=>new Response('%PDF-fixture')},
 '@/lib/orcamento-filename':{nomeArquivoOrcamento:()=> '#8000 - Fictício.pdf'},
 '@/lib/meta-whatsapp':{metaWhatsappConfigured:()=>true,enviarDocumentoWhatsapp:async()=>({messages:[{id:'fixture'+(++sends)}]})},
 '@/lib/whatsapp-label-flow':{definirEtiquetaEtapaWhatsapp:async()=>{}}
};
let code=stripTypeScriptTypes(fs.readFileSync('lib/public-quote.ts','utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
const out={};vm.runInNewContext(code+'\nObject.assign(exports,{registrarPedidoLink,receberPedidoLink});',{require:p=>mocks[p]||require(p),exports:out,process:{env:{AUTH_SECRET:'isolated'}},Buffer,Date,Response,console,encodeURIComponent});
const body={telefone:'71999999999',nome:'Cliente',sobrenome:'Fictício',itens:[{produto_id:produto,quantidade:12}]};
const r=await out.registrarPedidoLink('a'.repeat(48),body,'fixture');assert.equal(r.ok,true);assert.equal(sends,1);
await out.registrarPedidoLink('a'.repeat(48),body,'fixture');assert.equal(sends,1);
const p=(await pg.query('SELECT * FROM processos')).rows;assert.equal(p.length,1);assert.equal(Number(p[0].valor_total),1080);assert.equal(p[0].status,'EM_NEGOCIACAO');
const t=(await pg.query('SELECT * FROM whatsapp_threads')).rows[0];assert.equal(t.modo_atendimento,'AGUARDANDO');
await assert.rejects(()=>out.registrarPedidoLink('b'.repeat(48),{...body,itens:[{produto_id:produto,quantidade:11}]},'fixture'));
assert.equal((await pg.query('SELECT count(*)::int AS n FROM processos')).rows[0].n,1);
let reviews=0;
await pg.query("INSERT INTO public_quote_requests(id,telefone,ip_hash,pedido,criado_em) VALUES($1,'5571999999999','fixture','{}',now()-interval '2 days')",['c'.repeat(48)]);
assert.equal(await out.receberPedidoLink('Gerar orçamento '+'c'.repeat(48),thread,'5571999999999',async()=>{reviews++;}),true);
assert.equal(reviews,1);assert.equal(sends,1);
assert.equal(await out.receberPedidoLink('Quero um orçamento',thread,'5571999999999',async()=>{reviews++;}),false);
assert.equal(reviews,1);assert.equal((await pg.query('SELECT count(*)::int AS n FROM processos')).rows[0].n,1);
console.log(JSON.stringify({postgres:'isolado',emission:'pass',deduplication:'pass',minimum:'pass',iaOff:'pass',expiredHandoff:'pass',realMessages:0}));await pg.close();

