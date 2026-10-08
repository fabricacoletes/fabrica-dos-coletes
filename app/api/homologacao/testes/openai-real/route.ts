import {getSession} from "@/lib/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  if(process.env.HOMOLOGACAO_ISOLADA!=="true")return Response.json({ok:false,erro:"Apenas homologação isolada"},{status:403});
  const key=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL;
  if(!key||!model)return Response.json({ok:false,erro:"OPENAI_API_KEY ou OPENAI_MODEL ausente"},{status:400});
  const casos=[
    {nome:"Reconhece solicitação de orçamento",mensagem:"Gostaria de orçamento para 20 camisas e 20 shorts.",esperado:"ORCAMENTO"},
    {nome:"Reconhece pedido de alteração",mensagem:"Quero trocar as 20 camisas por 15, antes de confirmar.",esperado:"ALTERACAO"},
    {nome:"Não confunde negativa com aceite",mensagem:"Não autorizei gerar o orçamento. Aguarde.",esperado:"NEGATIVA"}
  ];
  const testes:Array<{nome:string;passou:boolean;resultado?:string}>=[];
  for(const caso of casos){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),25000);
    try{
      const response=await fetch("https://api.openai.com/v1/responses",{
        method:"POST",signal:controller.signal,
        headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({model,max_output_tokens:80,store:false,
          instructions:"Classifique a mensagem comercial. Responda somente UMA palavra dentre ORCAMENTO, ALTERACAO, NEGATIVA. Não execute ações.",
          input:caso.mensagem})
      });
      const json=await response.json();
      if(!response.ok){
        return Response.json({ok:false,erro:"OpenAI HTTP "+response.status+" ("+String(json?.error?.code||json?.error?.type||"erro")+ ")",testes,openAiExecutada:true},{status:502});
      }
      const texto=String(json.output_text||json.output?.flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==="output_text")?.text||"").trim().toUpperCase();
      testes.push({nome:caso.nome,passou:texto===caso.esperado,resultado:texto.slice(0,50)});
    }catch(e:any){
      return Response.json({ok:false,erro:"Falha no contato com a OpenAI: "+(e?.name==="AbortError"?"tempo excedido":"erro de rede"),testes,openAiExecutada:true},{status:502});
    }finally{clearTimeout(timer);}
  }
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,
    openAiExecutada:true,openAiConfigurada:true,
    limite:"Teste real de conectividade/classificação com OpenAI. Não executa o fluxo completo da IA, não grava dados e não envia WhatsApp. Pode gerar cobrança na API."},
    {headers:{"Cache-Control":"no-store"}});
}
