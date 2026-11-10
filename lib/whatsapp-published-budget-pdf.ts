import {ensureWhatsappOrderLinksSchema,registrarVinculoPedido} from "@/lib/whatsapp-order-links";
import {resolverItensPdfPublicado} from "@/lib/whatsapp-published-budget-products";
import {resumirDadosPublicados} from "@/lib/whatsapp-published-budget-data";

const mesmaData=(a:any,b:any)=>Number.isFinite(new Date(a).getTime())&&new Date(a).getTime()===new Date(b).getTime();
const normal=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

export function assinaturaRevisaoPublicada(p:any,itens:any[]){
 const campos=["produto_id","descricao","quantidade","valor_unitario","desconto","subtotal"];
 return JSON.stringify({processo:["id","cliente_id","fase","origem","ativo","status","reposicao","desconto_total","valor_total","equipe_empresa","observacoes"].map(k=>String(p[k]??"")),itens:itens.map(i=>campos.map(k=>String(i[k]??"")))});
}

/** Só orçamento confirmado desta conversa/publicação; não transforma em venda. */
export async function prepararOrcamentoPdfPublicado(c:any,args:{threadId:string;mensagemId:string;fluxo:any;validarAtualidade:()=>Promise<void>}){
 await ensureWhatsappOrderLinksSchema();
 await c.query("BEGIN");
 try{
  const r=await c.query("SELECT cliente_id,processo_id,dados_coletados FROM whatsapp_threads WHERE id=$1 FOR UPDATE",[args.threadId]);
  const t=r.rows[0],dados=t?.dados_coletados;
  if(!t?.cliente_id||!mesmaData(dados?.__coleta_publicada?.versao,args.fluxo.publicado_em))throw Error("Dados confirmados ausentes ou de outra publicação.");
  const coleta=resumirDadosPublicados(dados);
  if(!coleta.completo)throw Error("Orçamento com dados obrigatórios pendentes.");
  const no=args.fluxo.nodes.find((n:any)=>n.id==="confirmar-dados-orcamento"&&n.type==="ai");
  let esperado=String(no?.text||"").replace(/\\n/g,"\n").trim().replace("{resumo_do_orcamento}",()=>coleta.resumo);
  const escolhas=Array.isArray(no?.choices)?no.choices.filter((v:any)=>String(v).trim()):[];
  if(escolhas.length&&!escolhas.every((v:any)=>esperado.split("\n").some(l=>normal(l)===normal(v))))esperado+="\n\n"+escolhas.join("\n");
  const ultima=await c.query("SELECT texto,raw_json,status,meta_message_id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA' AND excluido_em IS NULL AND COALESCE(raw_json->>'origem','')<>'ESCLARECIMENTO_IA' ORDER BY criado_em DESC,id DESC LIMIT 1",[args.threadId]);
  const m=ultima.rows[0];
  if(!no||!esperado||/\{[a-z_][a-z0-9_]*\}/i.test(esperado)||m?.texto!==esperado||!m.meta_message_id||!["ENVIADA","ENTREGUE","LIDA"].includes(m.status)||m.raw_json?.origem!=="FLUXO_PUBLICADO_ESTRITO"||m.raw_json?.bloco!==no.id||!mesmaData(m.raw_json?.publicado_em,args.fluxo.publicado_em))throw Error("Os dados atuais não correspondem à última confirmação publicada enviada.");
  const cliente=await c.query("SELECT id,nome FROM clientes WHERE id=$1 AND ativo=true FOR SHARE",[t.cliente_id]);
  if(cliente.rows.length!==1||normal(cliente.rows[0].nome)!==normal(dados.nome_cliente))throw Error("Cliente do orçamento precisa de conferência.");
  const catalogo=await c.query(`SELECT p.id,p.codigo,p.nome,p.preco,p.ativo,p.unidade,p.tamanho,pa.uso_interno,pa.adicional_xg_xgg,COALESCE(pa.ativo,false) AS automacao_ativa
   FROM produtos p JOIN produto_automacoes pa ON pa.produto_id=p.id WHERE p.ativo=true FOR SHARE OF p,pa`);
  const resolvido=resolverItensPdfPublicado(dados,catalogo.rows);
  let processoId=t.processo_id;
  let vazio=true;
  let substituiu=false;
  if(processoId){
   const p=(await c.query("SELECT * FROM processos WHERE id=$1 FOR UPDATE",[processoId])).rows[0];
   const revisao=dados.__revisao_orcamento;
   const revisando=revisao?.processo_id===String(processoId)&&typeof revisao?.assinatura==="string";
   if(!p||!p.ativo||p.fase!=="ORCAMENTO"||p.cliente_id!==t.cliente_id||p.origem!=="WHATSAPP"||p.reposicao||(p.status!=="EM_ABERTO"&&!(revisando&&p.status==="EM_NEGOCIACAO"))||Number(p.desconto_total||0)!==0)throw Error("Orçamento vinculado não pode ser alterado automaticamente.");
   const gravados=(await c.query("SELECT produto_id,descricao,quantidade,valor_unitario,desconto,subtotal FROM processo_itens WHERE processo_id=$1 ORDER BY id FOR UPDATE",[processoId])).rows;
   vazio=gravados.length===0;
   if(vazio&&Number(p.valor_total||0)!==0)throw Error("Orçamento vazio com valor divergente exige conferência.");
   if(!vazio){
    const pendentes=[...gravados];
    for(const item of resolvido.itens){
     const idx=pendentes.findIndex((g:any)=>String(g.produto_id)===item.produto_id&&g.descricao===item.descricao&&Number(g.quantidade)===item.quantidade&&Number(g.valor_unitario)===item.valor_unitario&&Number(g.desconto||0)===0&&Number(g.subtotal)===item.subtotal);
     if(idx<0)break;
     pendentes.splice(idx,1);
    }
    const igual=pendentes.length===0&&gravados.length===resolvido.itens.length&&Number(p.valor_total)===resolvido.total&&normal(p.equipe_empresa)===normal(dados.equipe_empresa);
    if(!igual){
     if(!revisando||p.status!=="EM_NEGOCIACAO"||revisao.assinatura!==assinaturaRevisaoPublicada(p,gravados))throw Error("Orçamento mudou desde o pedido de alteração; revisar antes de substituir itens.");
     await c.query("DELETE FROM processo_itens WHERE processo_id=$1",[processoId]);
     vazio=true;substituiu=true;
    }
   }
  }else{
   const criado=await c.query(`INSERT INTO processos(numero,fase,cliente_id,vendedor_id,equipe_empresa,origem,status,observacoes,valor_total,desconto_total,reposicao,ativo)
    VALUES(NULL,'ORCAMENTO',$1,NULL,$2,'WHATSAPP','EM_ABERTO',$3,0,0,false,true) RETURNING id`,[t.cliente_id,dados.equipe_empresa||null,coleta.resumo]);
   processoId=criado.rows[0]?.id;
   if(!processoId)throw Error("Orçamento não foi criado.");
   await c.query("UPDATE whatsapp_threads SET processo_id=$2,atualizado_em=now() WHERE id=$1",[args.threadId,processoId]);
  }
  if(vazio){
   for(const item of resolvido.itens)await c.query(`INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal) VALUES($1,$2,$3,$4,$5,0,$6)`,[processoId,item.produto_id,item.descricao,item.quantidade,item.valor_unitario,item.subtotal]);
   await c.query("UPDATE processos SET valor_total=$2,equipe_empresa=$3,observacoes=concat_ws(E'\\n\\n',NULLIF(observacoes,''),$4::text),atualizado_em=now() WHERE id=$1",[processoId,resolvido.total,dados.equipe_empresa||null,"Dados confirmados no fluxo publicado:\n"+coleta.resumo]);
  }
  if(substituiu)await c.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,dados_novos)
    VALUES($1,'ORCAMENTO_ALTERADO',$2,$3)`,[processoId,"Revisão confirmada pelo cliente no fluxo publicado",{mensagem_id:args.mensagemId,resumo:coleta.resumo}]);
  await registrarVinculoPedido(c,args.threadId,String(processoId));
  await args.validarAtualidade();
  await c.query("COMMIT");
  return {processoId:String(processoId),dadosConfirmados:{...dados,itens_orcamento:resolvido.itens}};
 }catch(e){await c.query("ROLLBACK");throw e;}
}


