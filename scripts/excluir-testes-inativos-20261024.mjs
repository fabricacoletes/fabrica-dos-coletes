import pg from 'pg';
import {canon} from './limpar-homologacao-20261024.mjs';
const KEEP=['557182729156','557193243540','557183474004','557192118599'];
const KEY='excluir-testes-inativos-e-reabrir-20261024';
if(!process.argv.includes('--executar'))throw Error('Exige --executar.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.NODE_ENV==='production'?{rejectUnauthorized:false}:undefined});
const c=await pool.connect();
try{
 await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='15s'");await c.query("SET LOCAL statement_timeout='90s'");
 await c.query('SELECT pg_advisory_xact_lock(237019,241024)');
 const old=await c.query("SELECT criado_em FROM manutencao_homologacao_execucoes WHERE chave='limpeza-homologacao-20261024'");
 if(old.rowCount!==1)throw Error('Limpeza inicial não confirmada.');
 const previous=await c.query('SELECT resultado FROM manutencao_homologacao_execucoes WHERE chave=$1',[KEY]);
 if(previous.rowCount){await c.query('COMMIT');console.log('MANUTENCAO_JA_EXECUTADA',JSON.stringify(previous.rows[0].resultado));}
 else{
  await c.query('LOCK TABLE processos,whatsapp_threads IN SHARE ROW EXCLUSIVE MODE');
  const threads=(await c.query('SELECT * FROM whatsapp_threads FOR UPDATE')).rows;
  const keep=threads.filter(t=>KEEP.includes(canon(t.wa_id)));
  if(keep.length!==4||new Set(keep.map(t=>canon(t.wa_id))).size!==4)throw Error('Quatro contatos protegidos sem correspondência única.');
  const processRows=(await c.query(`SELECT p.*,c.whatsapp,c.telefone FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id FOR UPDATE OF p`)).rows;
  const protectedProcesses=processRows.filter(p=>KEEP.includes(canon(p.whatsapp))||KEEP.includes(canon(p.telefone))||keep.some(t=>t.processo_id===p.id||t.cliente_id===p.cliente_id));
  const tai=protectedProcesses.filter(p=>p.ativo&&p.fase==='ORCAMENTO'&&canon(p.whatsapp)==='557193243540');
  const glau=protectedProcesses.filter(p=>p.ativo&&p.fase==='ORCAMENTO'&&canon(p.whatsapp)==='557183474004');
  if(tai.length!==1||glau.length!==1||![3054,3001].includes(Number(tai[0].numero))||![3055,3002].includes(Number(glau[0].numero)))throw Error('Orçamentos de Tainá/Glauber exigem conferência.');
  const ids=processRows.filter(p=>p.ativo===false&&!protectedProcesses.includes(p)).map(p=>p.id);
  if(ids.length>1000)throw Error('Volume fora da limpeza autorizada.');
  // Não apaga dados novos: recupera somente conversas inativadas que receberam novas entradas.
  const recoverable=threads.filter(t=>t.ativo===false&&!keep.includes(t)).map(t=>t.id);
  const reopened=await c.query(`UPDATE whatsapp_threads t SET ativo=true,modo_atendimento='AGUARDANDO',status_atendimento='ABERTO',aguardando_humano=false,motivo_humano=NULL,atualizado_em=now()
   WHERE t.id=ANY($1::uuid[]) AND EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id AND m.direcao='ENTRADA' AND m.excluido_em IS NULL AND m.criado_em>$2
    AND CASE WHEN COALESCE(m.raw_json->>'timestamp','')~'^\\d{9,12}$' THEN to_timestamp((m.raw_json->>'timestamp')::double precision)>$2 ELSE true END) RETURNING id`,[recoverable,old.rows[0].criado_em]);
  const deleted=await c.query('DELETE FROM processos WHERE id=ANY($1::uuid[]) AND ativo=false RETURNING numero',[ids]);
  if(deleted.rowCount!==ids.length)throw Error('Registros inativos mudaram durante a limpeza.');
  for(const [p,number] of [[tai[0],3001],[glau[0],3002]]){
   const conflict=await c.query('SELECT id FROM processos WHERE numero=$1 AND id<>$2',[number,p.id]);
   if(conflict.rowCount)throw Error('Número '+number+' ocupado por registro preservado.');
   await c.query('UPDATE processos SET numero=$1,atualizado_em=now() WHERE id=$2',[number,p.id]);
  }
  const keptAfter=(await c.query('SELECT * FROM whatsapp_threads WHERE id=ANY($1::uuid[])',[keep.map(t=>t.id)])).rows;
  for(const t of keptAfter)if(JSON.stringify(t)!==JSON.stringify(keep.find(x=>x.id===t.id)))throw Error('Contato protegido foi modificado.');
  const result={testes_inativos_excluidos:deleted.rowCount,conversas_recuperadas:reopened.rowCount,ia_das_conversas_recuperadas:'OFF',taina:3001,glauber:3002,contatos_preservados:4};
  await c.query('INSERT INTO manutencao_homologacao_execucoes(chave,resultado) VALUES($1,$2)',[KEY,result]);
  await c.query('COMMIT');console.log('MANUTENCAO_CONCLUIDA',JSON.stringify(result));
 }
}catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('MANUTENCAO_ABORTADA',e.message);process.exitCode=1;}finally{c.release();await pool.end();}
