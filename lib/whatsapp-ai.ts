import { db } from "@/lib/db";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

type AiResult={
  resposta:string;
  resumo:string;
  dados_coletados:Record<string,unknown>;
  precisa_humano:boolean;
  motivo_humano:string|null;
  solicitou_orcamento:boolean;
  solicitou_reposicao:boolean;
};

function outputText(data:any){
  if(typeof data?.output_text==="string")return data.output_text;
  for(const item of data?.output??[]){
    if(item?.type==="message"){
      for(const c of item.content??[]){
        if(c?.type==="output_text"&&typeof c.text==="string")return c.text;
      }
    }
  }
  return "";
}

function extractJson(text:string){
  const clean=text.trim().replace(/^\`\`\`(?:json)?/i,"").replace(/\`\`\`$/,"").trim();
  return JSON.parse(clean);
}

export function openAiConfigured(){
  return Boolean(process.env.OPENAI_API_KEY&&process.env.OPENAI_MODEL);
}

export async function processarMensagemIA(threadId:string,textoRecebido:string):Promise<AiResult|null>{
  if(!openAiConfigured())return null;
  await ensureWhatsappInboxSchema();

  const [thread,messages]=await Promise.all([
    db.query(`
      SELECT t.dados_coletados,t.resumo_ia,t.modo_atendimento,
             c.nome AS cliente_nome,
             p.numero AS processo_numero,p.status AS processo_status,
             p.status_financeiro,p.equipe_empresa,p.data_prevista_entrega
      FROM whatsapp_threads t
      LEFT JOIN clientes c ON c.id=t.cliente_id
      LEFT JOIN processos p ON p.id=t.processo_id
      WHERE t.id=$1
    `,[threadId]),
    db.query(`
      SELECT direcao,texto,criado_em
      FROM whatsapp_thread_mensagens
      WHERE thread_id=$1 AND texto IS NOT NULL
      ORDER BY criado_em DESC
      LIMIT 20
    `,[threadId])
  ]);

  if(!thread.rowCount||thread.rows[0].modo_atendimento!=="IA")return null;

  const ctx=thread.rows[0];
  const historico=messages.rows.reverse().map((m:any)=>({
    role:m.direcao==="ENTRADA"?"user":"assistant",
    content:m.texto
  }));

  const instructions=[
    "Você é a assistente virtual da Fábrica dos Coletes, uma confecção de material esportivo.",
    "Atenda em português do Brasil, de forma objetiva, cordial e natural.",
    "Sua função é coletar e organizar informações para o vendedor; não feche orçamento definitivo por conta própria.",
    "Colete quando relevante: nome do cliente, equipe/time/baba/empresa, produto, quantidade, tecido, cores, tamanhos, manga, nomes e números, observações e prazo desejado.",
    "Quando o cliente demonstrar intenção comercial de comprar, pedir, cotar ou solicitar orçamento — por exemplo: quero fazer um pedido, quero orçamento, quanto fica, cotação, preciso de X camisas/coletes/shorts — defina solicitou_orcamento=true.",
    "Identifique também intenção de REPOSIÇÃO. Considere reposição quando o cliente disser, por exemplo: 'gostaria de fazer mais um colete do meu time', 'já fiz pedido com vocês', 'já temos material de vocês', 'gostaria de fazer uma reposição', usar a palavra 'reposição', ou pedir mais uma unidade/peça de um material já feito anteriormente.",
    "Quando a mensagem ATUAL indicar intenção de reposição, defina solicitou_reposicao=true e solicitou_orcamento=true. Não mantenha solicitou_reposicao=true em mensagens seguintes só porque a reposição apareceu no histórico.",
    "Em dados_coletados, use nome_cliente para o nome informado pelo cliente, equipe_empresa para nome do time/baba/empresa e itens_orcamento como array de objetos {descricao,quantidade} para itens já informados.",
    "Ao identificar pedido de orçamento, diga que o orçamento será iniciado. Peça somente os dados que realmente faltarem entre nome do cliente, nome do time/baba/empresa e itens com quantidades. Nunca repita uma pergunta sobre dado que já esteja no histórico, no contexto atual ou em dados_coletados.",
    "Nunca invente preço, prazo de entrega, estoque, pagamento ou status.",
    "Se houver status de pedido fornecido no contexto, você pode informar apenas esse dado.",
    "Se o cliente pedir PIX, essa resposta é tratada por automação separada; não invente dados bancários.",
    "Se o cliente pedir uma pessoa, fizer reclamação, demonstrar conflito, pedir alteração pós-aprovação, ou houver dúvida que exija decisão comercial, marque precisa_humano=true.",
    "Se faltar informação para entender o pedido, faça uma pergunta por vez.",
    "Retorne SOMENTE JSON válido com as chaves resposta, resumo, dados_coletados, solicitou_orcamento, solicitou_reposicao, precisa_humano, motivo_humano.",
    "dados_coletados deve preservar dados anteriores e acrescentar apenas fatos informados pelo cliente."
  ].join("\n");

  const input={
    contexto_atual:{
      cliente_nome:ctx.cliente_nome,
      processo_numero:ctx.processo_numero,
      processo_status:ctx.processo_status,
      status_financeiro:ctx.status_financeiro,
      equipe_empresa:ctx.equipe_empresa,
      data_prevista_entrega:ctx.data_prevista_entrega,
      resumo_anterior:ctx.resumo_ia,
      dados_anteriores:ctx.dados_coletados??{}
    },
    historico,
    mensagem_atual:textoRecebido
  };

  const modelos=[process.env.OPENAI_MODEL,"gpt-4.1-mini"].filter((x,i,a):x is string=>Boolean(x)&&a.indexOf(x)===i);
  let parsed:any=null;
  let ultimoErro="Falha ao processar atendimento com IA.";

  for(const model of modelos){
    try{
      const r=await fetch("https://api.openai.com/v1/responses",{
        method:"POST",
        headers:{
          "Authorization":"Bearer "+process.env.OPENAI_API_KEY,
          "Content-Type":"application/json"
        },
        body:JSON.stringify({
          model,
          instructions,
          input:JSON.stringify(input),
          max_output_tokens:1200
        })
      });

      const data=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(data?.error?.message||"Falha ao processar atendimento com IA.");

      parsed=extractJson(outputText(data));
      console.info("[whatsapp-ai-model]",model);
      break;
    }catch(error:any){
      ultimoErro=String(error?.message??error);
      console.warn("[whatsapp-ai-model-fallback]",model,ultimoErro);
    }
  }

  if(!parsed)throw new Error(ultimoErro);

  return {
    resposta:String(parsed.resposta??"").trim(),
    resumo:String(parsed.resumo??"").trim(),
    dados_coletados:parsed.dados_coletados&&typeof parsed.dados_coletados==="object"?parsed.dados_coletados:{},
    precisa_humano:Boolean(parsed.precisa_humano),
    motivo_humano:parsed.motivo_humano?String(parsed.motivo_humano):null,
    solicitou_orcamento:Boolean(parsed.solicitou_orcamento),
    solicitou_reposicao:Boolean(parsed.solicitou_reposicao)
  };
}
