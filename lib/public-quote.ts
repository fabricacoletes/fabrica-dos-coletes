import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {db} from '@/lib/db';
import {validarPedidoLink,categoriaLink,MINIMOS_LINK} from '@/lib/public-quote-rules';
import {renderizarOrcamentoPdf} from '@/lib/orcamento-pdf-renderer';
import {nomeArquivoOrcamento} from '@/lib/orcamento-filename';
import {enviarDocumentoWhatsapp,metaWhatsappConfigured} from '@/lib/meta-whatsapp';
import {definirEtiquetaEtapaWhatsapp} from '@/lib/whatsapp-label-flow';
let ready:Promise<void>|null=null;
export function prepararPedidosLink(){
 if(!ready)ready=db.query(`CREATE TABLE IF NOT EXISTS public_quote_requests(
  id text PRIMARY KEY,telefone text NOT NULL,ip_hash text NOT NULL,pedido jsonb NOT NULL,
  status text NOT NULL DEFAULT 'AGUARDANDO_CONTATO',processo_id uuid REFERENCES processos(id),
  thread_id uuid REFERENCES whatsapp_threads(id),criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS idx_public_quote_phone_date ON public_quote_requests(telefone,criado_em);
  CREATE INDEX IF NOT EXISTS idx_public_quote_ip_date ON public_quote_requests(ip_hash,criado_em)`)
  .then(()=>{}).catch((e:any)=>{ready=null;throw e;});return ready;
}
function assinatura(s:string){if(!process.env.AUTH_SECRET)throw Error('Serviço temporariamente indisponível.');return createHmac('sha256',process.env.AUTH_SECRET).update('orcamento-link:'+s).digest('hex');}
export function criarTokenLink(){const id=randomBytes(24).toString('hex'),data=Date.now();const corpo=id+'.'+data;return corpo+'.'+assinatura(corpo);}
export function validarTokenLink(token:string){
 const m=String(token||'').match(/^([a-f0-9]{48})\.(\d{13})\.([a-f0-9]{64})$/);
 if(!m||Date.now()-Number(m[2])>2*3600000||Number(m[2])>Date.now()+60000)throw Error('Atualize a página e tente novamente.');
 if(!timingSafeEqual(Buffer.from(m[3],'hex'),Buffer.from(assinatura(m[1]+'.'+m[2]),'hex')))throw Error('Atualize a página e tente novamente.');
 return m[1];
}
export async function catalogoLink(){
 const r=await db.query(`SELECT p.id,p.nome,p.preco,p.ativo,p.unidade,p.tamanho,pa.uso_interno,pa.ativo AS automacao_ativa
 FROM produtos p JOIN produto_automacoes pa ON pa.produto_id=p.id WHERE p.ativo=true AND pa.ativo=true ORDER BY p.nome,p.codigo`);
 return r.rows;
}
export function catalogoPublico(produtos:any[]){return produtos.filter(p=>categoriaLink(p)).map(p=>({id:p.id,nome:p.nome,categoria:categoriaLink(p),minimo:MINIMOS_LINK[categoriaLink(p)!]}));}
export async function registrarPedidoLink(id:string,body:any,ip:string){
 if(!metaWhatsappConfigured())throw Error('O serviço de orçamento está temporariamente indisponível.');
 await prepararPedidosLink();const pedido=validarPedidoLink(body,await catalogoLink());
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['orcamento-link-limite']);
  const old=(await c.query('SELECT id,status FROM public_quote_requests WHERE id=$1',[id])).rows[0];
  if(old){await c.query('COMMIT');return old.status==='ENVIADO'?{ok:true}:continuarPedidoLink(id);}
  const hash=createHash('sha256').update(ip).digest('hex');
  const limites=(await c.query(`SELECT count(*) FILTER(WHERE telefone=$1 AND criado_em>now()-interval '1 day') AS telefone,
   count(*) FILTER(WHERE ip_hash=$2 AND criado_em>now()-interval '1 day') AS ip,
   count(*) FILTER(WHERE criado_em>now()-interval '1 hour') AS geral
   FROM public_quote_requests WHERE criado_em>now()-interval '1 day'`,[pedido.telefone,hash])).rows[0];
  if(Number(limites.telefone)>=5||Number(limites.ip)>=30||Number(limites.geral)>=100)throw Error('Limite de solicitações atingido. Tente novamente mais tarde.');
  await c.query('INSERT INTO public_quote_requests(id,telefone,ip_hash,pedido) VALUES($1,$2,$3,$4)',[id,pedido.telefone,hash,pedido]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 return continuarPedidoLink(id);
}
async function linkContato(id:string){
 const e=(await db.query('SELECT whatsapp FROM empresa_configuracao WHERE id=1')).rows[0];
 let telefone=String(e?.whatsapp||'').replace(/\D/g,'');if(telefone.length===11)telefone='55'+telefone;
 if(!/^55\d{11}$/.test(telefone))throw Error('Não foi possível abrir o atendimento. Entre em contato com a empresa.');
 return {ok:false,contatoNecessario:true,url:'https://wa.me/'+telefone+'?text='+encodeURIComponent('Gerar orçamento '+id)};
}
export async function continuarPedidoLink(id:string,confirmacao?:{threadId:string;waId:string}){
 await prepararPedidosLink();
 const c=await db.connect();let envioIniciado=false;
 try{
  await c.query('BEGIN');
  const lock=await c.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS ok',['orcamento-link:'+id]);
  if(!lock.rows[0]?.ok){await c.query('ROLLBACK');return {ok:false,processando:true};}
  const req=(await c.query('SELECT * FROM public_quote_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!req||Date.now()-new Date(req.criado_em).getTime()>24*3600000)throw Error('Solicitação expirada. Gere uma nova solicitação pelo link.');
  if(req.status==='ENVIADO'){await c.query('COMMIT');return {ok:true};}
  if(req.status!=='AGUARDANDO_CONTATO'){await c.query('COMMIT');return {ok:false,revisar:true};}
  const telefone=req.telefone,alias=telefone.slice(0,4)+telefone.slice(5);
  const t=(await c.query(`SELECT t.* FROM whatsapp_threads t LEFT JOIN clientes cl ON cl.id=t.cliente_id WHERE t.ativo=true AND (cl.id IS NULL OR cl.ativo=true) AND t.wa_id=ANY($1::text[])
   AND EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id AND m.direcao='ENTRADA' AND m.excluido_em IS NULL AND m.criado_em>now()-interval '23 hours')
   ORDER BY t.atualizado_em DESC LIMIT 1 FOR UPDATE OF t`,[[telefone,alias]])).rows[0];
  if(!t){await c.query('COMMIT');return linkContato(id);}
  if(confirmacao&&(String(t.id)!==confirmacao.threadId||![telefone,alias].includes(confirmacao.waId))){await c.query('ROLLBACK');return {ok:false};}
  let clienteId=t.cliente_id;
  const pedido=req.pedido;
  // Preços são conferidos novamente no momento da emissão; não aceitar valores
  // enviados pelo navegador nem reutilizar o orçamento anterior da conversa.
  const atual=validarPedidoLink({telefone:pedido.telefone,nome:pedido.primeiro_nome,sobrenome:pedido.sobrenome,equipe:pedido.equipe,itens:pedido.itens.map((i:any)=>({produto_id:i.produto_id,quantidade:i.quantidade}))},await catalogoLink());
  if(!clienteId){
   clienteId=(await c.query(`INSERT INTO clientes(tipo_pessoa,nome,whatsapp,ativo,recebe_campanhas) VALUES('PF',$1,$2,true,false) RETURNING id`,[pedido.nome||'Cliente '+telefone.slice(-4),'+'+telefone])).rows[0].id;
   await c.query('UPDATE whatsapp_threads SET cliente_id=$2 WHERE id=$1',[t.id,clienteId]);
  }
  const p=(await c.query(`INSERT INTO processos(numero,fase,cliente_id,vendedor_id,equipe_empresa,origem,status,observacoes,valor_total,desconto_total,reposicao,ativo)
   VALUES(NULL,'ORCAMENTO',$1,$2,$3,'WHATSAPP','EM_ABERTO',$4,$5,0,false,true) RETURNING *`,[clienteId,t.responsavel_id||null,pedido.equipe||null,'Solicitado pelo link de orçamento. Responsável informado: '+(pedido.nome||'não informado')+'. Tamanhos a definir.',atual.total])).rows[0];
  for(const i of atual.itens)await c.query(`INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal) VALUES($1,$2,$3,$4,$5,0,$6)`,[p.id,i.produto_id,i.descricao,i.quantidade,i.valor_unitario,i.subtotal]);
  // Mantém orçamento, memória e IA atuais da conversa. Vincula apenas se vazia.
  await c.query('UPDATE whatsapp_threads SET processo_id=$2 WHERE id=$1 AND processo_id IS NULL',[t.id,p.id]);
  await c.query(`UPDATE public_quote_requests SET processo_id=$2,thread_id=$3,status='GERANDO',atualizado_em=now() WHERE id=$1`,[id,p.id,t.id]);
  await c.query('COMMIT');
  const empresa=await db.query('SELECT * FROM empresa_configuracao WHERE id=1');
  const itens=await db.query(`SELECT pi.*,pr.nome AS produto_nome,pr.codigo,pr.tamanho,pr.unidade FROM processo_itens pi JOIN produtos pr ON pr.id=pi.produto_id WHERE pi.processo_id=$1 ORDER BY pi.id`,[p.id]);
  const cliente=(await db.query('SELECT nome,whatsapp FROM clientes WHERE id=$1',[clienteId])).rows[0];
  const o={...p,cliente_nome:pedido.nome||cliente?.nome,cliente_whatsapp:pedido.telefone};
  const pdf=await renderizarOrcamentoPdf(o,itens,empresa,{rows:[]});
  if(!pdf.ok)throw Error('Não foi possível gerar o documento.');
  const bytes=Buffer.from(await pdf.arrayBuffer());if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Documento inválido.');
  const filename=nomeArquivoOrcamento(o);
  // Reserva durável ANTES do envio. Resultado incerto nunca provoca reenvio.
  const reserva=await db.query(`UPDATE public_quote_requests SET status='ENVIANDO',atualizado_em=now() WHERE id=$1 AND status='GERANDO' RETURNING id`,[id]);
  if(reserva.rowCount!==1)throw Error('Solicitação já está sendo processada.');envioIniciado=true;
  const envio=await enviarDocumentoWhatsapp({waId:t.wa_id,phoneNumberIdOverride:t.phone_number_id,bytes,filename,options:{automatico:false,origem:'ORCAMENTO_LINK'}});
  const metaId=envio?.messages?.[0]?.id;if(!metaId)throw Error('Envio não confirmado.');
  await db.query(`INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,mime_type,nome_arquivo,status,raw_json,media_id)
   VALUES($1,$2,'SAIDA','DOCUMENT',$3,'application/pdf',$4,'ENVIADA',$5,$6)`,[t.id,metaId,'Orçamento #'+p.numero,filename,{...envio,origem:'ORCAMENTO_LINK',processo_id:p.id,pdf_base64:bytes.toString('base64')},envio.media_id||null]);
  await db.query(`UPDATE processos SET status='EM_NEGOCIACAO',atualizado_em=now() WHERE id=$1 AND status='EM_ABERTO'`,[p.id]);
  await db.query(`UPDATE public_quote_requests SET status='ENVIADO',atualizado_em=now() WHERE id=$1`,[id]);
  if(!t.processo_id)await definirEtiquetaEtapaWhatsapp(t.id,'EM NEGOCIAÇÃO',{pdfConfirmado:true}).catch(()=>console.warn('[orcamento-link] etiqueta a conferir')); 
  return {ok:true};
 }catch(e){
  await c.query('ROLLBACK').catch(()=>{});
  await db.query(`UPDATE public_quote_requests SET status='REVISAR',atualizado_em=now() WHERE id=$1 AND status IN ('GERANDO','ENVIANDO')`,[id]).catch(()=>{});
  console.warn('[orcamento-link]',envioIniciado?'ENVIO_A_CONFERIR':'GERACAO_A_CONFERIR');throw e;
 }finally{c.release();}
}
export async function receberPedidoLink(texto:string,threadId:string,waId:string,aoRevisar?:()=>Promise<void>){
 const m=texto.trim().match(/^Gerar or[cç]amento ([a-f0-9]{48})$/i);if(!m)return false;
 try{const result=await continuarPedidoLink(m[1],{threadId,waId});if((result as any).revisar)await aoRevisar?.();}
 catch(error){await aoRevisar?.();console.warn('[orcamento-link-entrada] solicitação precisa de conferência');}
 return true;
}

