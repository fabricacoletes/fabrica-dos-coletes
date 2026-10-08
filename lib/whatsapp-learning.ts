import { db } from "@/lib/db";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export type LearningKind="COMANDO"|"FLUXO";
export function normalizarGatilho(v:string){
 return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
   .replace(/[^a-z0-9 ?!]/g," ").replace(/\s+/g," ").trim().replace(/[?!]+$/,"").trim();
}
const STOP=/\b(\d|cpf|cnpj|pedido|comprovante|senha|cartao|telefone|pix\s*\d)\b/i;
const RULES=[
 {comando:"/horario", words:/\b(horario|horarios|funcionamento|abre|abrem|fecha|fecham|funciona|funcionam|atendem|que horas|aberto|sabado|domingo)\b/,
  extra:/\b(loja|voces|empresa|atendimento|horario|horarios|funcionamento|abre|abrem|fecha|fecham|funcionam|atendem|aberto|sabado|domingo)\b/},
 {comando:"/pix", words:/\b(chave pix|qual o pix|mandar o pix|manda o pix|me passa o pix|dados para pagar|pagar com pix)\b/,extra:/\b(pix|pagar)\b/},
 {comando:"/retirada", words:/\b(onde retirar|retirar na loja|buscar na loja|como retirar|local de retirada|endereco para retirar)\b/,extra:/\b(retirar|retirada|buscar)\b/}
];
export function candidatoDeComando(texto:string){
 const normalized=normalizarGatilho(texto);
 if(normalized.length<12||normalized.length>90||STOP.test(normalized)||normalized.includes("/")||/\b(meu nome|me chamo|sou o|numero|quantidade|camisas|coletes|shorts|orcamento|pedido|comprovante|pagamento feito)\b/.test(normalized))
  return null;
 const found=RULES.filter(x=>x.words.test(normalized)&&x.extra.test(normalized));
 return found.length===1?{comando:found[0].comando,frase:normalized,confianca:0.99}:null;
}
export async function ensureWhatsappLearningSchema(){
 await ensureWhatsappAutomationSchema();
 await db.query(`
 CREATE TABLE IF NOT EXISTS whatsapp_aprendizados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL CHECK(tipo IN ('COMANDO','FLUXO')),
  frase text NOT NULL,
  comando text,
  ocorrencias integer NOT NULL DEFAULT 1,
  estado text NOT NULL DEFAULT 'OBSERVANDO',
  motivo text NOT NULL DEFAULT '',
  confianca numeric(4,3) NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  aprovado_em timestamptz,
  UNIQUE(tipo,frase)
 );
 CREATE TABLE IF NOT EXISTS whatsapp_aprendizado_evidencias (
  aprendizado_id uuid NOT NULL REFERENCES whatsapp_aprendizados(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(aprendizado_id,thread_id)
 );
 `);
}
export async function aprenderGatilhoSeguro(texto:string,threadId:string){
 if(!/^[a-f0-9-]{36}$/i.test(String(threadId||"")))return {estado:"THREAD_INVALIDA"};
 const c=candidatoDeComando(texto);
 if(!c)return {estado:"NAO_ELEGIVEL"};
 await ensureWhatsappLearningSchema();
 const cfg=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,comandos_ativos,mensagens_automaticas_ativas FROM whatsapp_configuracao WHERE id=1");
 const z=cfg.rows[0]||{};
 if(z.automacao_ativa!==true||z.fluxo_ia_ativo!==true||z.comandos_ativos!==true||z.mensagens_automaticas_ativas!==true)return {estado:"DESATIVADO"};
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const commands=await client.query("SELECT codigo,comando,gatilhos,automatico,ativo FROM whatsapp_respostas_automaticas WHERE ativo=true AND comando IS NOT NULL FOR UPDATE");
  const target=commands.rows.find(x=>String(x.comando).toLowerCase()===c.comando);
  if(!target||target.automatico!==true){await client.query("ROLLBACK");return {estado:"COMANDO_INATIVO"};}
  const normalize=normalizarGatilho;
  if(commands.rows.some(x=>x.gatilhos?.some((g:string)=>normalize(g)===c.frase)||normalize(x.comando)===c.frase)){
   await client.query("ROLLBACK");return {estado:"EXISTENTE"};
  }
  const conflicts=commands.rows.filter(x=>String(x.comando).toLowerCase()!==c.comando&&x.gatilhos?.some((g:string)=>{
   const old=normalize(g);return old.length>=8&&(old.includes(c.frase)||c.frase.includes(old));
  }));
  if(conflicts.length){await client.query("ROLLBACK");return {estado:"CONFLITO"};}
  const entry=await client.query(`
   INSERT INTO whatsapp_aprendizados(tipo,frase,comando,confianca,motivo)
   VALUES('COMANDO',$1,$2,$3,'Correspondência determinística forte, sujeita a repetição e ausência de conflito')
   ON CONFLICT(tipo,frase) DO UPDATE SET atualizado_em=now()
   RETURNING id,ocorrencias,estado
  `,[c.frase,c.comando,c.confianca]);
  const it=entry.rows[0];
  await client.query("INSERT INTO whatsapp_aprendizado_evidencias(aprendizado_id,thread_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[it.id,threadId]);
  const evidence=await client.query("SELECT COUNT(*)::int AS n FROM whatsapp_aprendizado_evidencias WHERE aprendizado_id=$1",[it.id]);
  it.ocorrencias=Number(evidence.rows[0]?.n||0);
  await client.query("UPDATE whatsapp_aprendizados SET ocorrencias=$1 WHERE id=$2",[it.ocorrencias,it.id]);
  if(it.estado==="APLICADO"||it.estado==="DESCARTADO"){await client.query("COMMIT");return {estado:it.estado};}
  if(it.ocorrencias<3){await client.query("COMMIT");return {estado:"OBSERVANDO",ocorrencias:it.ocorrencias};}
  const updated=await client.query(`
   UPDATE whatsapp_respostas_automaticas SET gatilhos=array_append(COALESCE(gatilhos,'{}'::text[]),$1),atualizado_em=now()
   WHERE codigo=$2 AND ativo=true AND automatico=true
   RETURNING codigo
  `,[c.frase,target.codigo]);
  if(!updated.rowCount){await client.query("ROLLBACK");return {estado:"COMANDO_INATIVO"};}
  await client.query("UPDATE whatsapp_aprendizados SET estado='APLICADO',atualizado_em=now(),aprovado_em=now() WHERE id=$1",[it.id]);
  await client.query("COMMIT");
  return {estado:"APLICADO",comando:c.comando,frase:c.frase};
 }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
}
export async function observarPossivelAjusteFluxo(texto:string,threadId:string){
 const frase=normalizarGatilho(texto);
 if(!/^[a-f0-9-]{36}$/i.test(threadId)||frase.length<12||frase.length>90||STOP.test(frase)||/\d/.test(frase)||candidatoDeComando(frase))return {estado:"IGNORADO"};
 // Apenas situações genéricas do atendimento, sem nomes, números ou dados privados.
 const assuntos=[
  {nome:"ORCAMENTO",padrao:/\b(orcamento|orcamentos|orcar|cotar|cotacao)\b/},
  {nome:"REPOSICAO",padrao:/\b(reposicao|repor)\b/},
  {nome:"ATENDIMENTO_HUMANO",padrao:/\b(atendente|falar com pessoa|atendimento humano)\b/}
 ];
 const encontrados=assuntos.filter(x=>x.padrao.test(frase));
 if(encontrados.length!==1)return {estado:"IGNORADO"};
 await ensureWhatsappLearningSchema();
 const row=await db.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1 LIMIT 1").catch(()=>({rows:[]}));
 const d=row.rows[0]?.rascunho;
 if(!d||!Array.isArray(d.nodes))return {estado:"SEM_FLUXO"};
 const handles=d.nodes.flatMap((n:any)=>[...(Array.isArray(n.examples)?n.examples:[]),...(Array.isArray(n.choices)?n.choices:[])]);
 if(handles.some((h:string)=>normalizarGatilho(h)===frase))return {estado:"JA_COBERTO"};
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const r=await client.query(`
   INSERT INTO whatsapp_aprendizados(tipo,frase,estado,motivo,confianca)
   VALUES('FLUXO',$1,'OBSERVANDO',$2,0.95)
   ON CONFLICT(tipo,frase) DO UPDATE SET atualizado_em=now()
   RETURNING id,estado
  `,[frase,"Revisar caminho para intenção "+encontrados[0].nome+" identificada em conversas distintas"]);
  if(r.rows[0].estado==="DESCARTADO"||r.rows[0].estado==="APROVADO_PARA_EDICAO"){await client.query("COMMIT");return {estado:r.rows[0].estado};}
  await client.query("INSERT INTO whatsapp_aprendizado_evidencias(aprendizado_id,thread_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[r.rows[0].id,threadId]);
  const count=await client.query("SELECT COUNT(*)::int AS n FROM whatsapp_aprendizado_evidencias WHERE aprendizado_id=$1",[r.rows[0].id]);
  const n=Number(count.rows[0]?.n||0);
  await client.query("UPDATE whatsapp_aprendizados SET ocorrencias=$1,estado=CASE WHEN $1>=3 THEN 'PENDENTE_APROVACAO' ELSE 'OBSERVANDO' END,atualizado_em=now() WHERE id=$2",[n,r.rows[0].id]);
  await client.query("COMMIT");
  return {estado:n>=3?"PENDENTE_APROVACAO":"OBSERVANDO",ocorrencias:n};
 }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
}
export async function sugerirAjusteFluxo(frase:string,motivo:string){
 const normalized=normalizarGatilho(frase);
 if(normalized.length<10||normalized.length>90||STOP.test(normalized)||/\d/.test(normalized))return {estado:"IGNORADO"};
 await ensureWhatsappLearningSchema();
 const r=await db.query(`
 INSERT INTO whatsapp_aprendizados(tipo,frase,estado,motivo)
 VALUES('FLUXO',$1,'PENDENTE_APROVACAO',$2)
 ON CONFLICT(tipo,frase) DO UPDATE SET ocorrencias=whatsapp_aprendizados.ocorrencias+1,atualizado_em=now()
 RETURNING id,estado
 `,[normalized,String(motivo).slice(0,250)]);
 return {estado:r.rows[0]?.estado,id:r.rows[0]?.id};
}
