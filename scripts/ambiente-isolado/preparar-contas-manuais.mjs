import pg from 'pg';import {readFileSync} from 'node:fs';
if(process.env.FDC_PREPARE_MANUAL_ACCOUNTS==='1'){
 const env=process.env;
 if(env.RAILWAY_PROJECT_ID!=='0eca9c65-548e-4363-85eb-4cb19edc7d7a'||env.RAILWAY_ENVIRONMENT_ID!=='aa8a3446-da13-45e0-9f38-886743a0308a'||env.RAILWAY_SERVICE_ID!=='fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c')throw Error('Ambiente não autorizado');
 const pool=new pg.Pool({connectionString:env.DATABASE_URL}),c=await pool.connect();
 try{
  await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';SELECT pg_advisory_xact_lock(20261016,302)");
  const u=await c.query('SELECT usuario,ativo FROM vendedores');
  if(u.rowCount!==1||u.rows[0].usuario!=='teste-isolado'||!u.rows[0].ativo)throw Error('Usuários de homologação divergentes');
  const f=await c.query('SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao');
  if(f.rows.some(x=>x.automacao_ativa||x.fluxo_ia_ativo||x.followups_ativos))throw Error('Automações devem permanecer desligadas');
  const tables=['contas_pagar','contas_receber','pagamentos_contas_pagar','recebimentos_manuais'];
  const snapshots=[];
  const quote=x=>'"'+x.replaceAll('"','""')+'"';
  for(const table of tables){
   const cols=(await c.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum",[table])).rows.map(x=>quote(x.attname)).join(',');
   const sql=`SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id)::text,'[]')) AS hash FROM (SELECT ${cols} FROM ${quote(table)}) t`;
   snapshots.push({sql,hash:(await c.query(sql)).rows[0].hash});
  }
  await c.query(readFileSync(new URL('../../docs/migrations/20261016-contas-manuais-idempotencia.sql',import.meta.url),'utf8'));
  for(const old of snapshots)if((await c.query(old.sql)).rows[0].hash!==old.hash)throw Error('Dados financeiros prévios alterados');
  const commit=await c.query('COMMIT');if(commit.command!=='COMMIT')throw Error('Migração não confirmada');
  console.log('FDC_MANUAL_ACCOUNTS_SCHEMA_COMMIT',JSON.stringify({tables:4,preserved:true}));
 }catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('FDC_MANUAL_ACCOUNTS_SCHEMA_FAILED',e.message);process.exitCode=1}
 finally{c.release();await pool.end()}
}
