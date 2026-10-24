import pg from 'pg';
import path from 'node:path';
import {lstat,realpath,unlink} from 'node:fs/promises';
import {canon} from './limpar-homologacao-20261024.mjs';

const KEY='purga-mensagens-homologacao-20261024';
const KEEP=new Set(['557182729156','557193243540','557183474004','557192118599']);
export function caminhoSeguro(file,root){
 if(typeof file!=='string'||!path.isAbsolute(file))return null;
 const resolved=path.resolve(file),rel=path.relative(root,resolved);
 return rel&&!rel.includes(path.sep)&&/^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(rel)?resolved:null;
}
// Só exclui payloads cujos participantes/eventos pertencem integralmente ao lote.
export function webhookDoLote(payload,numbers,messageIds){
 const units=[];
 for(const entry of payload?.entry||[])for(const change of entry?.changes||[]){
  const v=change?.value||{};
  for(const m of [...(v.messages||[]),...(v.message_echoes||[])])units.push({phone:m.from||m.to,id:m.id});
  for(const s of v.statuses||[])units.push({phone:s.recipient_id,id:s.id});
  for(const contact of v.contacts||[])units.push({phone:contact.wa_id});
 }
 return units.length>0&&units.every(u=>{
  const phone=canon(u.phone);
  if(KEEP.has(phone))return false;
  if(phone)return numbers.has(phone);
  return !!u.id&&messageIds.has(u.id);
 });
}
export async function run(){
 if(!process.argv.includes('--executar'))throw Error('Exige --executar.');
 const root=path.resolve(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||'/data/uploads','whatsapp');
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.NODE_ENV==='production'?{rejectUnauthorized:false}:undefined});
 const c=await pool.connect();let result;
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout='15s'");
  await c.query("SET LOCAL statement_timeout='120s'");
  await c.query('SELECT pg_advisory_xact_lock(237019,241024)');
  const old=await c.query("SELECT criado_em FROM manutencao_homologacao_execucoes WHERE chave='limpeza-homologacao-20261024'");
  if(old.rowCount!==1)throw Error('Limpeza inicial não confirmada.');
  const cutoff=old.rows[0].criado_em;
  await c.query(`CREATE TABLE IF NOT EXISTS manutencao_purga_arquivos(chave text NOT NULL,arquivo_path text NOT NULL,status text NOT NULL DEFAULT 'PENDENTE',PRIMARY KEY(chave,arquivo_path))`);
  const previous=await c.query('SELECT resultado FROM manutencao_homologacao_execucoes WHERE chave=$1',[KEY]);
  if(previous.rowCount){result=previous.rows[0].resultado;await c.query('COMMIT');}
  else{
   await c.query('LOCK TABLE whatsapp_threads,whatsapp_thread_mensagens,whatsapp_webhook_eventos IN SHARE ROW EXCLUSIVE MODE');
   const threads=(await c.query('SELECT * FROM whatsapp_threads FOR UPDATE')).rows;
   const keep=threads.filter(t=>KEEP.has(canon(t.wa_id)));
   if(keep.length!==4||new Set(keep.map(t=>canon(t.wa_id))).size!==4)throw Error('Quatro contatos protegidos sem correspondência única.');
   const protectedIds=keep.map(t=>t.id);
   const digest=async()=> (await c.query(`SELECT count(*)::int n,md5(COALESCE(string_agg(md5(to_jsonb(m)::text),'' ORDER BY id),'')) digest FROM whatsapp_thread_mensagens m WHERE thread_id=ANY($1::uuid[])`,[protectedIds])).rows[0];
   const before=await digest();
   const targets=threads.filter(t=>!KEEP.has(canon(t.wa_id))&&t.ativo===false&&new Date(t.atualizado_em)<=new Date(cutoff));
   const tids=targets.map(t=>t.id),numbers=new Set(targets.map(t=>canon(t.wa_id)));
   const removed=await c.query(`DELETE FROM whatsapp_thread_mensagens WHERE thread_id=ANY($1::uuid[]) AND excluido_em IS NOT NULL AND criado_em<=$2 RETURNING media_path,meta_message_id`,[tids,cutoff]);
   const messageIds=new Set(removed.rows.map(m=>m.meta_message_id).filter(Boolean));
   const paths=[...new Set(removed.rows.map(m=>caminhoSeguro(m.media_path,root)).filter(Boolean))];
   for(const file of paths)await c.query('INSERT INTO manutencao_purga_arquivos(chave,arquivo_path) VALUES($1,$2) ON CONFLICT DO NOTHING',[KEY,file]);
   let after=null,webhooks=0;
   for(;;){
    const batch=await c.query(`SELECT id,payload FROM whatsapp_webhook_eventos WHERE processado=true AND criado_em<=$1 AND ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT 500`,[cutoff,after]);
    if(!batch.rowCount)break;
    const ids=batch.rows.filter(r=>webhookDoLote(r.payload,numbers,messageIds)).map(r=>r.id);
    if(ids.length)webhooks+=(await c.query('DELETE FROM whatsapp_webhook_eventos WHERE id=ANY($1::uuid[])',[ids])).rowCount;
    after=batch.rows.at(-1).id;
   }
   const end=await digest();
   if(before.n!==end.n||before.digest!==end.digest)throw Error('Mensagens protegidas foram modificadas.');
   result={mensagens_apagadas:removed.rowCount,eventos_webhook_apagados:webhooks,conversas_protegidas:4,mensagens_protegidas:end.n,arquivos_candidatos:paths.length,limite:cutoff};
   await c.query('INSERT INTO manutencao_homologacao_execucoes(chave,resultado) VALUES($1,$2)',[KEY,result]);
   await c.query('COMMIT');
  }
  // Só remove arquivos após COMMIT, com nova consulta de vínculos a cada caminho.
  let deleted=0,missing=0,shared=0,failed=0;
  const jobs=await c.query("SELECT arquivo_path FROM manutencao_purga_arquivos WHERE chave=$1 AND status='PENDENTE'",[KEY]);
  const refs=['processo_anexos','whatsapp_catalogo_midias','whatsapp_respostas'];
  const existing=[];
  for(const table of refs){const r=await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='arquivo_path'",[table]);if(r.rowCount)existing.push(table);}
  let protectedDocuments='';
  for(const table of ['whatsapp_configuracao','whatsapp_fluxos','whatsapp_respostas','produtos','clientes']){
   const exists=await c.query('SELECT to_regclass($1)::text name',['public.'+table]);
   if(exists.rows[0]?.name){const docs=await c.query(`SELECT to_jsonb(t)::text data FROM "${table}" t`);protectedDocuments+=docs.rows.map(r=>r.data).join('\n');}
  }
  for(const row of jobs.rows){
   const file=caminhoSeguro(row.arquivo_path,root);let status='PENDENTE';
   try{
    if(!file)throw Error('Caminho fora da pasta de mídia.');
    let referenced=protectedDocuments.includes(file)||protectedDocuments.includes(path.basename(file))||(await c.query('SELECT 1 FROM whatsapp_thread_mensagens WHERE media_path=$1 LIMIT 1',[file])).rowCount>0;
    for(const table of existing)if(!referenced)referenced=(await c.query(`SELECT 1 FROM "${table}" WHERE arquivo_path=$1 LIMIT 1`,[file])).rowCount>0;
    if(referenced){status='COMPARTILHADO';shared++;}
    else{
     const parent=await realpath(path.dirname(file));
     if(parent!==root)throw Error('Diretório de mídia redirecionado.');
     const stat=await lstat(file);
     if(!stat.isFile()||stat.isSymbolicLink())throw Error('Arquivo não regular.');
     await unlink(file);status='APAGADO';deleted++;
    }
   }catch(e){if(e.code==='ENOENT'){status='AUSENTE';missing++;}else failed++;}
   if(status!=='PENDENTE')await c.query('UPDATE manutencao_purga_arquivos SET status=$3 WHERE chave=$1 AND arquivo_path=$2',[KEY,row.arquivo_path,status]);
  }
  const pending=(await c.query("SELECT count(*)::int n FROM manutencao_purga_arquivos WHERE chave=$1 AND status='PENDENTE'",[KEY])).rows[0].n;
  console.log('PURGA_MENSAGENS_CONCLUIDA',JSON.stringify({...result,arquivos_apagados_nesta_execucao:deleted,arquivos_ausentes:missing,arquivos_compartilhados:shared,arquivos_pendentes:pending,erros_arquivos:failed}));
  // VACUUM normal libera páginas para reutilização, sem reescrever/travar a tabela inteira.
  await c.query('VACUUM (ANALYZE) whatsapp_thread_mensagens,whatsapp_webhook_eventos').catch(e=>console.log('VACUUM_PENDENTE',e.message));
  if(pending)process.exitCode=2;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();await pool.end();}
}
if(process.argv[1]?.endsWith('/apagar-mensagens-homologacao-20261024.mjs'))run().catch(e=>{console.error('PURGA_MENSAGENS_FALHOU',e.message);process.exitCode=1;});
