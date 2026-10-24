import pg from 'pg';

// Operação única autorizada pelo responsável. Não envia mensagens nem altera o fluxo.
const KEY='limpeza-homologacao-20261024';
const KEEP=['557182729156','557193243540','557183474004','557192118599'];
export function canon(v){const n=String(v??'').replace(/\D/g,'');return n.length===13&&n.startsWith('55')&&n[4]==='9'?n.slice(0,4)+n.slice(5):n;}
export function plan(threads,processes,clients){
 const keepThreads=threads.filter(t=>KEEP.includes(canon(t.wa_id)));
 if(keepThreads.length!==4||new Set(keepThreads.map(t=>canon(t.wa_id))).size!==4)throw Error('Os quatro contatos de teste precisam ter correspondência única.');
 const keepClients=new Set(keepThreads.map(t=>t.cliente_id).filter(Boolean));
 for(const c of clients)if(KEEP.includes(canon(c.whatsapp))||KEEP.includes(canon(c.telefone)))keepClients.add(c.id);
 const keepProcesses=processes.filter(p=>keepClients.has(p.cliente_id)||keepThreads.some(t=>t.processo_id===p.id));
 if(![3000,3054,3055].every(n=>keepProcesses.some(p=>Number(p.numero)===n)))throw Error('Orçamentos de teste não encontrados.');
 return {keepThreads,keepProcesses,threads:threads.filter(t=>!keepThreads.includes(t)),processes:processes.filter(p=>!keepProcesses.includes(p))};
}
export async function run(){
 if(!process.argv.includes('--executar'))throw Error('Exige --executar.');
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.NODE_ENV==='production'?{rejectUnauthorized:false}:undefined});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout='15s'");
  await c.query("SET LOCAL statement_timeout='90s'");
  await c.query('SELECT pg_advisory_xact_lock(237019,241024)');
  await c.query(`CREATE TABLE IF NOT EXISTS manutencao_homologacao_execucoes(chave text PRIMARY KEY,criado_em timestamptz NOT NULL DEFAULT now(),resultado jsonb NOT NULL)`);
  const previous=await c.query('SELECT resultado FROM manutencao_homologacao_execucoes WHERE chave=$1',[KEY]);
  if(previous.rowCount){await c.query('COMMIT');console.log('LIMPEZA_JA_EXECUTADA',JSON.stringify(previous.rows[0].resultado));return;}
  await c.query('LOCK TABLE whatsapp_threads,processos,pagamentos,whatsapp_thread_mensagens,whatsapp_thread_etiquetas IN SHARE ROW EXCLUSIVE MODE');
  const threads=(await c.query('SELECT * FROM whatsapp_threads FOR UPDATE')).rows;
  const processes=(await c.query('SELECT * FROM processos FOR UPDATE')).rows;
  const clients=(await c.query('SELECT id,whatsapp,telefone FROM clientes')).rows;
  const p=plan(threads,processes,clients);
  if(threads.length>1000||processes.length>1000)throw Error('Volume fora do levantamento autorizado.');
  const tids=p.threads.map(t=>t.id),pids=p.processes.map(p=>p.id);
  await c.query(`CREATE TABLE IF NOT EXISTS manutencao_homologacao_backup(chave text NOT NULL,tabela text NOT NULL,registro jsonb NOT NULL,criado_em timestamptz NOT NULL DEFAULT now())`);
  const archive=async(table,where,ids)=>c.query(`INSERT INTO manutencao_homologacao_backup(chave,tabela,registro) SELECT $1,$2,to_jsonb(t) FROM "${table}" t WHERE ${where}`,[KEY,table,ids]);
  await archive('processos','id=ANY($3::uuid[])',pids);
  await archive('whatsapp_threads','id=ANY($3::uuid[])',tids);
  await archive('pagamentos','processo_id=ANY($3::uuid[])',pids);
  await archive('whatsapp_thread_etiquetas','thread_id=ANY($3::uuid[])',tids);
  await archive('whatsapp_fluxo_estados_experimentais','thread_id=ANY($3::uuid[])',tids);
  // Conteúdo e arquivos permanecem recuperáveis; só a visibilidade muda.
  await c.query(`INSERT INTO manutencao_homologacao_backup(chave,tabela,registro) SELECT $1,'whatsapp_thread_mensagens',jsonb_build_object('id',id,'excluido_em',excluido_em) FROM whatsapp_thread_mensagens WHERE thread_id=ANY($2::uuid[])`,[KEY,tids]);
  const optional=async(table,action)=>{
   const col=await c.query(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='processo_id'`,[table]);
   if(!col.rowCount)return 0;
   await archive(table,'processo_id=ANY($3::uuid[])',pids);
   return (await c.query(action,[pids])).rowCount;
  };
  const repasses=await optional('repasses_cartao','DELETE FROM repasses_cartao WHERE processo_id=ANY($1::uuid[])');
  await optional('eventos_calendario','UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=ANY($1::uuid[])');
  const payments=await c.query('DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[]) RETURNING valor',[pids]);
  const msgs=await c.query('UPDATE whatsapp_thread_mensagens SET excluido_em=COALESCE(excluido_em,now()) WHERE thread_id=ANY($1::uuid[]) AND excluido_em IS NULL',[tids]);
  await c.query('DELETE FROM whatsapp_thread_etiquetas WHERE thread_id=ANY($1::uuid[])',[tids]);
  await c.query(`INSERT INTO whatsapp_fluxo_estados_experimentais(thread_id,reiniciado_em)
    SELECT unnest($1::uuid[]),now() ON CONFLICT(thread_id) DO UPDATE SET bloco_atual=NULL,aguardando_cliente=false,reiniciado_em=now(),atualizado_em=now()`,[tids]);
  await c.query(`UPDATE whatsapp_threads SET ativo=false,modo_atendimento='AGUARDANDO',status_atendimento='ENCERRADO',aguardando_humano=false,nao_lidas=0,processo_id=NULL,erro_ia=NULL,resumo_ia=NULL,dados_coletados='{}'::jsonb,ultima_mensagem=NULL,ultima_mensagem_em=NULL,atualizado_em=now() WHERE id=ANY($1::uuid[])`,[tids]);
  await c.query('UPDATE processos SET ativo=false,valor_pago=0,atualizado_em=now() WHERE id=ANY($1::uuid[])',[pids]);
  // Conferência em banco antes do COMMIT; os testes ficam byte a byte intactos.
  const kept=(await c.query('SELECT * FROM whatsapp_threads WHERE id=ANY($1::uuid[]) ORDER BY id',[p.keepThreads.map(t=>t.id)])).rows;
  for(const t of kept)if(JSON.stringify(t)!==JSON.stringify(p.keepThreads.find(x=>x.id===t.id)))throw Error('Contato protegido foi modificado.');
  const active=(await c.query('SELECT count(*)::int n FROM whatsapp_threads WHERE ativo=true')).rows[0].n;
  if(active!==p.keepThreads.filter(t=>t.ativo).length)throw Error('Restaram conversas fora da lista.');
  const result={conversas_removidas:p.threads.filter(t=>t.ativo).length,mensagens_ocultadas:msgs.rowCount,orcamentos_removidos:p.processes.filter(x=>x.ativo&&x.fase==='ORCAMENTO').length,vendas_removidas:p.processes.filter(x=>x.ativo&&x.fase==='VENDA'&&x.status!=='ENTREGUE').length,concluidos_removidos:p.processes.filter(x=>x.ativo&&x.fase==='VENDA'&&x.status==='ENTREGUE').length,pagamentos_removidos:payments.rowCount,valor_pagamentos:payments.rows.reduce((s,x)=>s+Number(x.valor),0),repasses_removidos:repasses,conversas_preservadas:p.keepThreads.length,orcamentos_preservados:p.keepProcesses.map(x=>Number(x.numero)),recuperacao:KEY};
  await c.query('INSERT INTO manutencao_homologacao_execucoes(chave,resultado) VALUES($1,$2)',[KEY,result]);
  await c.query('COMMIT');console.log('LIMPEZA_CONCLUIDA',JSON.stringify(result));
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await pool.end();}
}
if(process.argv[1]?.endsWith('/limpar-homologacao-20261024.mjs'))run().catch(e=>{console.error('LIMPEZA_ABORTADA',e.message);process.exitCode=1;});
