import pg from 'pg';
import {pathToFileURL} from 'node:url';

const CORE=['processos','pagamentos','produtos','vendedores','fornecedores'];
async function hashes(client,names){
 const out={};
 for(const name of names){
  const exists=await client.query('SELECT to_regclass($1) AS rel',[name]);
  if(!exists.rows[0].rel){out[name]=null;continue}
  out[name]=(await client.query(`SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'[]')) AS hash FROM "${name}" t`)).rows[0].hash;
 }
 return out;
}
export async function prepararEstoque(client){
 const eventBefore=(await client.query("SELECT COALESCE(jsonb_agg(to_jsonb(e)-'criado_em'-'atualizado_em' ORDER BY id)::text,'[]') AS data FROM eventos_calendario e")).rows[0].data;
 const before=await hashes(client,[...CORE,'estoque','movimentacoes_estoque']);
 await client.query(`
 CREATE TABLE IF NOT EXISTS estoque(
  produto_id uuid PRIMARY KEY REFERENCES produtos(id),
  quantidade_atual numeric(18,3) NOT NULL DEFAULT 0,
  atualizado_em timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS movimentacoes_estoque(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  produto_id uuid NOT NULL REFERENCES produtos(id),
  tipo text NOT NULL CHECK(tipo IN ('ENTRADA','SAIDA_AUTOMATICA','AJUSTE_MANUAL')),
  quantidade numeric(18,3) NOT NULL,
  fornecedor_id uuid REFERENCES fornecedores(id) ON DELETE SET NULL,
  valor numeric(12,2),
  usuario_id uuid REFERENCES vendedores(id) ON DELETE SET NULL,
  observacao text,
  criado_em timestamptz NOT NULL DEFAULT now()
 );`);
 await client.query("ALTER TABLE eventos_calendario ADD COLUMN IF NOT EXISTS criado_em timestamptz NOT NULL DEFAULT now(); ALTER TABLE eventos_calendario ADD COLUMN IF NOT EXISTS atualizado_em timestamptz");
 const eventAfter=(await client.query("SELECT COALESCE(jsonb_agg(to_jsonb(e)-'criado_em'-'atualizado_em' ORDER BY id)::text,'[]') AS data FROM eventos_calendario e")).rows[0].data;
 if(eventBefore!==eventAfter)throw Error('Eventos prévios alterados');
 const required={estoque:['produto_id','quantidade_atual','atualizado_em'],movimentacoes_estoque:['id','produto_id','tipo','quantidade','fornecedor_id','valor','usuario_id','observacao','criado_em']};
 for(const [table,fields] of Object.entries(required)){
  const r=await client.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped",[table]);
  const cols=new Set(r.rows.map(x=>x.attname));
  for(const field of fields)if(!cols.has(field))throw Error('Schema existente incompleto: '+table+'.'+field);
 }
 const checks=await client.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='estoque'::regclass AND contype='c'");
 // Uma restrição existente precisa de revisão explícita antes de permitir saldo negativo.
 if(checks.rowCount)throw Error('Revisar CHECK existente de estoque antes de continuar');
 await client.query('CREATE INDEX IF NOT EXISTS idx_movimentacoes_estoque_produto ON movimentacoes_estoque(produto_id); CREATE INDEX IF NOT EXISTS idx_movimentacoes_estoque_criado ON movimentacoes_estoque(criado_em DESC)');
 const after=await hashes(client,[...CORE,'estoque','movimentacoes_estoque']);
 for(const [table,hash] of Object.entries(before))if(hash!==null&&hash!==after[table])throw Error('Dados prévios alterados: '+table);
 return {created:Object.keys(before).filter(x=>before[x]===null),preserved:true};
}
export async function main(env=process.env){
 if(env.FDC_PREPARE_STOCK_SCHEMA!=='1')return;
 if(env.RAILWAY_PROJECT_ID!=='0eca9c65-548e-4363-85eb-4cb19edc7d7a'||env.RAILWAY_ENVIRONMENT_ID!=='aa8a3446-da13-45e0-9f38-886743a0308a'||env.RAILWAY_SERVICE_ID!=='fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c')throw Error('Ambiente de estoque não autorizado');
 const pool=new pg.Pool({connectionString:env.DATABASE_URL});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s'; SELECT pg_advisory_xact_lock(20261016,301)");
  const users=await c.query('SELECT usuario,ativo FROM vendedores');
  if(users.rowCount!==1||users.rows[0].usuario!=='teste-isolado'||users.rows[0].ativo!==true)throw Error('Usuários de homologação divergentes');
  const flags=await c.query('SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao');
  if(flags.rows.some(x=>x.automacao_ativa||x.fluxo_ia_ativo||x.followups_ativos))throw Error('Desativar automações antes da preparação');
  const result=await prepararEstoque(c);
  const commit=await c.query('COMMIT');
  if(commit.command!=='COMMIT')throw Error('Preparação não confirmada');
  console.log('FDC_STOCK_SCHEMA_COMMIT',JSON.stringify(result));
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}
 finally{c.release();await pool.end()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main().catch(e=>{console.error('FDC_STOCK_SCHEMA_FAILED',String(e.message));process.exitCode=1});
}
