import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import path from 'node:path';
import {db} from '@/lib/db';
import {garantirEstadoFluxo} from '@/lib/whatsapp-flow-experimental-state';
import {consolidarJogadores,somenteListaJogadores,type JogadorLista} from '@/lib/whatsapp-player-list-data';
import {gerarListaJogadoresXlsx,nomeArquivoLista} from '@/lib/whatsapp-player-list-xlsx';
let ready:Promise<void>|null=null;
function ensure(){if(!ready)ready=db.query(`
 CREATE TABLE IF NOT EXISTS whatsapp_listas_jogadores (
  thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  contexto text NOT NULL,processo_id uuid REFERENCES processos(id) ON DELETE SET NULL,
  jogadores jsonb NOT NULL DEFAULT '[]',assinatura text NOT NULL,atualizado_em timestamptz NOT NULL,
  PRIMARY KEY(thread_id,contexto));
 CREATE TABLE IF NOT EXISTS processo_anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
  nome_arquivo text NOT NULL,mime_type text,arquivo_path text NOT NULL,categoria text NOT NULL DEFAULT 'OUTRO',
  observacao text,enviado_por uuid REFERENCES vendedores(id) ON DELETE SET NULL,criado_em timestamptz NOT NULL DEFAULT now());
 ALTER TABLE processo_anexos ADD COLUMN IF NOT EXISTS assinatura_automatica text;
 CREATE UNIQUE INDEX IF NOT EXISTS idx_lista_jogadores_anexo_ia ON processo_anexos(processo_id,categoria) WHERE categoria='LISTA_JOGADORES_IA';
 `).then(()=>{}).catch((e:any)=>{ready=null;throw e;});return ready;}
/** Coleta interna: não envia mensagens, não altera itens, preços nem o total do orçamento. */
export async function capturarListaJogadores(threadId:string,mensagemAtual?:string){
 await garantirEstadoFluxo();await ensure();const c=await db.connect();let tmp:string|null=null;let anterior:string|null=null;
 try{
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['jogadores:'+threadId]);
  const t=(await c.query(`SELECT t.id,t.nome,t.processo_id,t.modo_atendimento,t.aguardando_humano,
   COALESCE(e.reiniciado_em,t.criado_em)::text AS contexto,p.numero,p.fase,p.ativo,c.nome AS cliente_nome
   FROM whatsapp_threads t LEFT JOIN whatsapp_fluxo_estados_experimentais e ON e.thread_id=t.id
   LEFT JOIN processos p ON p.id=t.processo_id LEFT JOIN clientes c ON c.id=t.cliente_id WHERE t.id=$1 FOR UPDATE OF t`,[threadId])).rows[0];
  if(!t||t.modo_atendimento!=='IA'||t.aguardando_humano){await c.query('ROLLBACK');return {capturada:false};}
  const mensagens=(await c.query(`SELECT id,texto,criado_em FROM whatsapp_thread_mensagens
   WHERE thread_id=$1 AND direcao='ENTRADA' AND excluido_em IS NULL AND (tipo='TEXT' OR (tipo='AUDIO' AND status='TRANSCRITA'))
   AND criado_em>=$2::timestamptz ORDER BY criado_em,id LIMIT 1001`,[threadId,t.contexto])).rows;
  if(mensagens.length>1000)throw Error('Lista de jogadores excede o limite de mensagens para análise.');
  const atual=mensagens.find((m:any)=>String(m.id)===mensagemAtual);
  const capturada=Boolean(atual&&somenteListaJogadores(atual.texto));
  const resultado=consolidarJogadores(mensagens.map((m:any)=>({...m,id:String(m.id),criado_em:new Date(m.criado_em).toISOString()})));
  if(!resultado.jogadores.length){await c.query('COMMIT');return {capturada:false};}
  const assinatura=createHash('sha256').update(JSON.stringify(resultado.jogadores)).digest('hex');
  const atualizado=resultado.jogadores.reduce((a:string,j:JogadorLista)=>a>j.atualizado_em?a:j.atualizado_em,'');
  const old=(await c.query('SELECT * FROM whatsapp_listas_jogadores WHERE thread_id=$1 AND contexto=$2',[threadId,t.contexto])).rows[0];
  if(old?.processo_id&&t.processo_id&&String(old.processo_id)!==String(t.processo_id)){await c.query('ROLLBACK');return {capturada:false};}
  await c.query(`INSERT INTO whatsapp_listas_jogadores(thread_id,contexto,processo_id,jogadores,assinatura,atualizado_em)
   VALUES($1,$2,$3,$4::jsonb,$5,$6) ON CONFLICT(thread_id,contexto) DO UPDATE SET
   processo_id=COALESCE(whatsapp_listas_jogadores.processo_id,EXCLUDED.processo_id),jogadores=EXCLUDED.jogadores,
   assinatura=EXCLUDED.assinatura,atualizado_em=EXCLUDED.atualizado_em`,[threadId,t.contexto,t.processo_id,JSON.stringify(resultado.jogadores),assinatura,atualizado]);
  if(t.processo_id&&t.ativo&&['ORCAMENTO','VENDA'].includes(t.fase)){
   const nome=String(t.cliente_nome||t.nome||'Cliente'),numero=String(t.numero),fileName=nomeArquivoLista(nome,numero);
   const oldFile=(await c.query("SELECT * FROM processo_anexos WHERE processo_id=$1 AND categoria='LISTA_JOGADORES_IA' FOR UPDATE",[t.processo_id])).rows[0];
   const key=assinatura+':'+fileName;
   if(oldFile?.assinatura_automatica!==key){
    const dir=path.join(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||'/data/uploads','processos',String(t.processo_id));
    await mkdir(dir,{recursive:true});const dest=path.join(dir,'lista-jogadores-'+assinatura+'.xlsx');tmp=dest+'.'+randomUUID()+'.tmp';
    const bytes=await gerarListaJogadoresXlsx({nome,numero,jogadores:resultado.jogadores,atualizadoEm:atualizado});
    await writeFile(tmp,bytes);await rename(tmp,dest);tmp=null;
    await c.query(`INSERT INTO processo_anexos(processo_id,nome_arquivo,mime_type,arquivo_path,categoria,assinatura_automatica,observacao)
     VALUES($1,$2,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',$3,'LISTA_JOGADORES_IA',$4,$5)
     ON CONFLICT(processo_id,categoria) WHERE categoria='LISTA_JOGADORES_IA' DO UPDATE SET
     nome_arquivo=EXCLUDED.nome_arquivo,arquivo_path=EXCLUDED.arquivo_path,assinatura_automatica=EXCLUDED.assinatura_automatica,observacao=EXCLUDED.observacao`,[t.processo_id,fileName,dest,key,'Lista interna de jogadores. '+resultado.jogadores.length+' itens. Última atualização: '+new Date(atualizado).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})]);
    if(oldFile?.arquivo_path!==dest&&String(oldFile?.arquivo_path||'').startsWith(dir+path.sep+'lista-jogadores-'))anterior=oldFile.arquivo_path;
   }
  }
  await c.query('COMMIT');
  if(anterior){const refs=await db.query('SELECT 1 FROM processo_anexos WHERE arquivo_path=$1 LIMIT 1',[anterior]);if(!refs.rowCount)await unlink(anterior).catch(()=>{});}
  return {capturada,quantidade:resultado.jogadores.length};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});if(tmp)await unlink(tmp).catch(()=>{});throw e;}
 finally{c.release();}
}
