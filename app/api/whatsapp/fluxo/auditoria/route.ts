import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const origem="primeira-mensagem";
const destinos=[
  {frases:["Qual o prazo de entrega?","Quando fica pronto?","Em quantos dias fica pronto?","Quanto tempo demora?","Qual o prazo?","Prazo de produção"], destino:"resposta-prazo-entrega"},
  {frases:["Tem foto?","Me manda os modelos","Me envia o catálogo","Gostaria de ver os produtos"],destino:"ai-muy7hsxy-tr0f"},
  {frases:["Quanto fica?","Faz uma cotação","Preciso de um orçamento","Quero saber o valor"],destino:"label-muzrapzk-k3rc"},
  {frases:["Quero mais uma peça","Preciso de outra camisa do mesmo pedido","Pode fazer reposição?"],destino:"tag-reposicao"},
  {frases:["Quero falar com uma pessoa","Chama um vendedor","Quero falar com a Tainá"],destino:"verificar-horario-atendimento-humano"}
];
function preparar(d:any){
  const nodes=structuredClone(d.nodes||[]),edges=structuredClone(d.edges||[]);
  const ids=new Set(nodes.map((n:any)=>String(n.id)));
  if(!ids.has(origem))throw new Error("Nó de primeira mensagem ausente; nenhuma alteração permitida.");
  const antigo=edges.filter((e:any)=>e.from===origem&&e.sourceHandle==="Qual o prazo de entrega?");
  if(antigo.some((e:any)=>e.to!=="ai-muzrf8ox-9h9m"&&e.to!=="resposta-prazo-entrega"))
    throw new Error("A saída de prazo foi personalizada; revisão manual necessária.");
  const alteracoes:string[]=[];
  if(!ids.has("resposta-prazo-entrega")){
    nodes.push({id:"resposta-prazo-entrega",type:"ai",title:"Informar prazo de entrega",
      text:"A previsão de entrega é de 8 dias úteis a partir da aprovação do layout. Posso ajudar com seu orçamento ou mostrar nossos modelos?",
      instruction:"Informar somente o prazo aprovado. Não prometer data específica sem verificar o pedido nem afirmar que a produção iniciou.",
      x:760,y:1850,choices:["Quero um orçamento","Ver produtos"]});
    ids.add("resposta-prazo-entrega");alteracoes.push("Criado bloco de prazo.");
  }
  for(const e of edges){
    if(e.from===origem&&e.sourceHandle==="Qual o prazo de entrega?"&&e.to!=="resposta-prazo-entrega"){
      e.to="resposta-prazo-entrega";alteracoes.push("Prazo desvinculado da reposição.");
    }
  }
  const first=nodes.find((n:any)=>n.id===origem);
  first.examples=Array.isArray(first.examples)?first.examples:[];
  for(const grupo of destinos){
    if(!ids.has(grupo.destino))throw new Error("Destino esperado ausente: "+grupo.destino);
    for(const frase of grupo.frases){
      const original=edges.filter((e:any)=>e.from===origem&&e.sourceHandle===frase);
      if(original.length>1)throw new Error("Gatilho duplicado: "+frase);
      if(original.length===1){
        if(original[0].to!==grupo.destino)throw new Error("Gatilho personalizado requer revisão: "+frase);
        continue;
      }
      if(!first.examples.includes(frase))first.examples.push(frase);
      edges.push({id:"auditoria-"+origem+"-"+edges.length,from:origem,to:grupo.destino,sourceHandle:frase,label:frase});
      alteracoes.push("Gatilho: "+frase);
    }
  }
  for(const [id,opcao,alvo] of [["resposta-prazo-entrega","Quero um orçamento","tag-gerar-orcamento"],["resposta-prazo-entrega","Ver produtos","escolher-categoria-produtos"]] as const){
    if(!ids.has(alvo))throw new Error("Destino final não encontrado: "+alvo);
    if(!edges.some((e:any)=>e.from===id&&e.sourceHandle===opcao)){
      edges.push({id:"auditoria-prazo-"+opcao.replaceAll(" ","-"),from:id,to:alvo,sourceHandle:opcao,label:opcao});
      alteracoes.push("Continuação do prazo: "+opcao);
    }
  }
  return {rascunho:{...d,nodes,edges},alteracoes};
}
export async function GET(){
  const session=await getSession();if(!session)return Response.json({erro:"Não autorizado"},{status:401});
  const r=await db.query("SELECT rascunho,atualizado_em FROM whatsapp_fluxos WHERE id=1");
  const d=r.rows[0]?.rascunho;
  if(!d?.nodes?.length||!Array.isArray(d.edges))return Response.json({erro:"Rascunho indisponível"},{status:422});
  try{
    const preparado=preparar(d);
    return Response.json({ok:true,somentePrevia:true,versao:r.rows[0].atualizado_em,alteracoes:preparado.alteracoes,
      blocosAntes:d.nodes.length,blocosDepois:preparado.rascunho.nodes.length,
      conexoesAntes:d.edges.length,conexoesDepois:preparado.rascunho.edges.length,
      publicadoAlterado:false},{headers:{"Cache-Control":"no-store"}});
  }catch(e:any){return Response.json({ok:false,erro:String(e.message||e)},{status:409});}
}
export async function POST(request:Request){
  const session=await getSession();if(!session)return Response.json({erro:"Não autorizado"},{status:401});
  const body=await request.json().catch(()=>({}));
  if(body.acao!=="corrigir-rascunho"||!body.versao)return Response.json({erro:"Confirmação e versão necessárias."},{status:400});
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const r=await client.query("SELECT rascunho,atualizado_em FROM whatsapp_fluxos WHERE id=1 FOR UPDATE");
    if(new Date(r.rows[0]?.atualizado_em).toISOString()!==new Date(body.versao).toISOString())
      throw new Error("Rascunho mudou; gere uma nova prévia.");
    const p=preparar(r.rows[0].rascunho);
    if(!p.alteracoes.length){await client.query("ROLLBACK");return Response.json({ok:true,alteracoes:[],publicadoAlterado:false});}
    await client.query("UPDATE whatsapp_fluxos SET rascunho=$1::jsonb,atualizado_em=now() WHERE id=1",[JSON.stringify(p.rascunho)]);
    await client.query("COMMIT");
    return Response.json({ok:true,alteracoes:p.alteracoes,publicadoAlterado:false});
  }catch(e:any){await client.query("ROLLBACK").catch(()=>{});return Response.json({ok:false,erro:String(e.message||e)},{status:409});}
  finally{client.release();}
}
