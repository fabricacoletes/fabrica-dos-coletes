import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {ensureWhatsappFlowSchema} from "@/lib/ensure-whatsapp-flow-schema";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Inspeciona o destino real sem alterar o rascunho.
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 await ensureWhatsappFlowSchema();
 const r=await db.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1");
 const draft=r.rows[0]?.rascunho;
 const saidas=Array.isArray(draft?.edges)?draft.edges.filter((e:any)=>e.from==="localizar-pedido-reposicao"):[];
 const nodes=Array.isArray(draft?.nodes)?draft.nodes:[];
 const conexao=saidas.length===1?saidas[0]:null;
 const destino=conexao?nodes.find((n:any)=>n.id===conexao.to):null;
 const finais=nodes.filter((n:any)=>n.type==="finish");
 const podePreparar=Boolean(conexao&&destino&&
  (!conexao.label||conexao.label==="__default")&&
  (!conexao.sourceHandle||conexao.sourceHandle==="__default")&&
  !["reposicao-pedido-nao-encontrado-mensagem","reposicao-pedido-nao-encontrado-humano","reposicao-sem-venda-final"].some(id=>nodes.some((n:any)=>n.id===id)));
 return Response.json({ok:true,saidas:saidas.map((e:any)=>({
  id:e.id,destino:e.to,rotulo:e.label||null,porta:e.sourceHandle||null,
  tituloDestino:nodes.find((n:any)=>n.id===e.to)?.title||null
 })),preparacao:{podePreparar,destinoEncontradoProposto:destino?.id||null,
  tituloEncontradoProposto:destino?.title||null,
  exigeConferenciaHumanaDoDestino:true,
  totalBlocosFinal:finais.length,
  conexaoOriginalConfirmar:conexao?.id||null,
  detalhe:podePreparar?"Confira se o destino atual corresponde realmente a uma venda encontrada antes de autorizar a alteração.":"Rascunho requer revisão manual antes de preparar as ramificações."},
 somenteLeitura:true,publicadoAlterado:false},{headers:{"Cache-Control":"no-store"}});
}
// Só rascunho, nunca publicado. Exige confirmação explícita do operador.
export async function POST(req:Request){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const body=await req.json().catch(()=>null);
 if(body?.confirmacao!=="CORRIGIR_RAMIFICACOES_REPOSICAO_NO_RASCUNHO")
  return Response.json({ok:false,erro:"Confirmação necessária."},{status:400});
 await ensureWhatsappFlowSchema();
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const r=await client.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1 FOR UPDATE");
  const draft=r.rows[0]?.rascunho;
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))throw new Error("Rascunho não encontrado.");
  const origin="localizar-pedido-reposicao";
  const src=draft.nodes.find((n:any)=>n.id===origin);
  if(!src)throw new Error("Bloco de localização ausente no rascunho.");
  const existing=draft.edges.filter((e:any)=>e.from===origin);
  const norm=(v:unknown)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  if(existing.length!==1||!["","__default"].includes(norm(existing[0].sourceHandle))||
    !["","__default"].includes(norm(existing[0].label)))
   throw new Error("A saída foi modificada; necessária revisão manual antes da alteração.");
  const target=draft.nodes.find((n:any)=>n.id===existing[0].to);
  if(!target)throw new Error("Destino da conexão padrão não existe.");
  if(String(body?.conexaoOriginalConfirmada||"")!==String(existing[0].id))
   throw new Error("A conexão original deve ser confirmada antes da alteração.");
  if(String(body?.destinoEncontradoConfirmado||"")!==String(target.id))
   throw new Error("Confirme explicitamente o ID do destino existente antes de atribuir Encontrado.");
  const missingId="reposicao-pedido-nao-encontrado-mensagem";
  const humanId="reposicao-pedido-nao-encontrado-humano";
  const foundId="reposicao-pedido-encontrado";
  const finalId="reposicao-sem-venda-final";
  const novosIds=["reposicao-sem-venda-1","reposicao-sem-venda-2","reposicao-sem-venda-3"];
  if(novosIds.some(id=>draft.edges.some((e:any)=>e.id===id)))
   throw new Error("Conexões de reposição já existem; revisar antes de duplicar.");
  if(String(target.id)===missingId||String(target.id)===humanId)
   throw new Error("Destino de Encontrado não pode ser o caminho de pedido ausente.");
  if([missingId,humanId,foundId,finalId].some(id=>draft.nodes.some((n:any)=>n.id===id)))
   throw new Error("Já existem blocos de reposição similares; revisar antes de duplicar.");
  // A conexão preexistente é mantida para não trocar seu destino sem revisão;
  // um novo caminho 'sem venda' é preparado em separado e explícito.
  const edges=draft.edges.map((e:any)=>e.id===existing[0].id?{...e,label:"Encontrado",sourceHandle:"Encontrado"}:e);
  const nodes=[...draft.nodes,
   {id:missingId,type:"ai",title:"Reposição — venda anterior não encontrada",text:"Não localizei uma compra anterior em seu cadastro. Vou encaminhar para nossa equipe conferir o histórico antes de preparar a reposição.",x:Number(src.x||0)+350,y:Number(src.y||0)+260,choices:[]},
   {id:humanId,type:"human",title:"ATENDIMENTO HUMANIZADO — Reposição sem histórico",text:"Aguardar conferência de venda anterior pela equipe.",x:Number(src.x||0)+680,y:Number(src.y||0)+260},
   {id:finalId,type:"finish",title:"Fim — Reposição sem histórico",text:"Encaminhado para conferência humana.",x:Number(src.x||0)+1000,y:Number(src.y||0)+260}
  ];
  edges.push({id:"reposicao-sem-venda-1",from:origin,to:missingId,label:"Não encontrado",sourceHandle:"Não encontrado"});
  edges.push({id:"reposicao-sem-venda-2",from:missingId,to:humanId,sourceHandle:"__default"});
  // Final exclusivo, sem presumir que outros caminhos partilham o mesmo fim.
  edges.push({id:"reposicao-sem-venda-3",from:humanId,to:finalId,sourceHandle:"__default"});
  await client.query("UPDATE whatsapp_fluxos SET rascunho=$1::jsonb,atualizado_em=now() WHERE id=1",[JSON.stringify({...draft,nodes,edges})]);
  await client.query("COMMIT");
  return Response.json({ok:true,rascunhoAlterado:true,publicadoAlterado:false,conexaoEncontrado:{de:origin,para:target.id},conexaoNaoEncontrado:{de:origin,para:missingId},orientacao:"Revise os destinos e a mensagem antes de publicar."});
 }catch(err:any){
  await client.query("ROLLBACK").catch(()=>{});
  return Response.json({ok:false,erro:String(err.message||err)},{status:409});
 }finally{client.release();}
}
