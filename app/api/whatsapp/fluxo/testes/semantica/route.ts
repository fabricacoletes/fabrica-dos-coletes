import { getSession } from "@/lib/auth";
import { roteiros } from "@/lib/whatsapp-flow-conversation-tests";
import { openAiConfigured } from "@/lib/whatsapp-ai";
export const runtime="nodejs";
export const dynamic="force-dynamic";

const INTENCOES=["SAUDACAO","ORCAMENTO","CATALOGO","REPOSICAO","HUMANO","DUVIDA","CONFIRMACAO","ALTERACAO","PIX","COMPROVANTE","OUTRA"] as const;
function outputText(data:any){
 if(typeof data?.output_text==="string")return data.output_text;
 for(const item of data?.output||[])if(item?.type==="message")
  for(const c of item.content||[])if(c?.type==="output_text"&&typeof c.text==="string")return c.text;
 return "";
}
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 return Response.json({ok:true,configurado:openAiConfigured(),roteiros:roteiros.length,
  operacao:"executar explicitamente POST; uma requisição à OpenAI, sem escrita no banco e sem envio WhatsApp",
  ressalva:"Teste semântico isolado. Não usa o prompt integral de produção nem extrai dados reais de clientes."},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!openAiConfigured())return Response.json({ok:false,erro:"OPENAI_API_KEY ou OPENAI_MODEL não configurados."},{status:503});
 const casos=roteiros.flatMap((r,i)=>r.turnos.map((t,j)=>({
  id:(i+1)+"-"+(j+1),fala:t.fala,etapa:t.etapa||"início",
  // Apenas fatos artificiais previstos no roteiro, nunca dados comerciais reais.
  dados:t.dados||null,
  historico:r.turnos.slice(0,j).map(p=>p.fala)
 })));
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),65000);
 try{
  const response=await fetch("https://api.openai.com/v1/responses",{
   method:"POST",
   signal:controller.signal,
   headers:{"Authorization":"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},
   body:JSON.stringify({
    model:process.env.OPENAI_MODEL,
    instructions:[
     "Você classifica a intenção comercial de mensagens da Fábrica dos Coletes em português brasileiro.",
     "Para cada item, analise a mensagem, o histórico anterior e a etapa informada.",
     "Categorias válidas: "+INTENCOES.join(", ")+".",
     "SAUDACAO é cumprimento; ORCAMENTO é pedido de preço/cotação ou peças; CATALOGO é consulta de produtos; REPOSICAO é reposição de pedido anterior; HUMANO é pedido de pessoa; DUVIDA é consulta geral; CONFIRMACAO apenas para confirmação na etapa do orçamento; ALTERACAO apenas para correção na etapa do orçamento; PIX é consulta de chave PIX; COMPROVANTE é envio de comprovante; OUTRA em caso de fala sem contexto suficiente.",
     "A intenção depende da etapa atual. Na etapa início, pedidos isolados de confirmação ou alteração são OUTRA quando não existe orçamento em confirmação.",
     "Devolva somente JSON válido com chave resultados, array de objetos {id,intencao}. Não invente IDs nem omita itens.",
     "Não envie mensagens, não gere orçamento, não suponha que isto seja o atendimento em produção."
    ].join("\n"),
    input:JSON.stringify({casos}),
    text:{format:{type:"json_schema",name:"classificacoes_sandbox",strict:false,schema:{
     type:"object",additionalProperties:false,properties:{resultados:{type:"array",items:{
      type:"object",additionalProperties:false,properties:{id:{type:"string"},intencao:{type:"string",enum:[...INTENCOES]}},required:["id","intencao"]
     }}},required:["resultados"]
    }}},
    max_output_tokens:4200
   })
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(String(data?.error?.message||"Falha OpenAI").slice(0,300));
  const parsed=JSON.parse(outputText(data));
  const received=new Map<string,string>();
  for(const item of Array.isArray(parsed?.resultados)?parsed.resultados:[]){
   if(casos.some(c=>c.id===item.id)&&INTENCOES.includes(item.intencao)&&!received.has(item.id))received.set(item.id,item.intencao);
  }
  const testes=roteiros.map((r,i)=>{
   const turnos=r.turnos.map((t,j)=>{
    const id=(i+1)+"-"+(j+1),obtido=received.get(id)||null;
    return {id,fala:t.fala,esperado:t.esperado,obtido,aprovado:obtido===t.esperado};
   });
   return {numero:i+1,nome:r.nome,aprovado:turnos.every(t=>t.aprovado),turnos};
  });
  return Response.json({ok:true,tipo:"openai_semantica_isolada",modelo:process.env.OPENAI_MODEL,
   roteiros:roteiros.length,turnosEsperados:casos.length,turnosRespondidos:received.size,
   roteirosAprovados:testes.filter(t=>t.aprovado).length,turnosAprovados:testes.flatMap(t=>t.turnos).filter(t=>t.aprovado).length,
   casos:testes,mensagensEnviadas:0,orcamentosCriados:0,pdfsGerados:0,escritasBanco:0,
   aviso:"Usa a OpenAI real em uma requisição isolada, mas NÃO usa todo o prompt, contexto ou ferramentas do atendimento real. Não prova automação de ERP, PDF ou follow-ups."
  },{headers:{"Cache-Control":"no-store"}});
 }catch(error:any){
  const erro=String(error?.message||error);
  return Response.json({ok:false,erro:erro.includes("abort")?"Tempo limite de 65 segundos excedido.":erro},{status:502});
 }finally{clearTimeout(timeout);}
}
