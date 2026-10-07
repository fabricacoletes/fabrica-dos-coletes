import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const fluxoPadrao={
  nodes:[
    {id:"inicio",type:"start",title:"Início",text:"Início do atendimento",x:80,y:90},
    {id:"boas-vindas",type:"ai",title:"Resposta da I.A.",text:"Olá! 👋 Seja bem-vindo(a) à Fábrica dos Coletes!\n\nMe diga o que você está procurando para que eu consiga seguir com seu atendimento.",choices:["Ver produtos","Quero um orçamento","Preciso de reposição","Falar com atendente"],x:310,y:80},
    {id:"catalogo",type:"catalog",title:"Conhecer produtos",text:"Qual produto você tem interesse em conhecer melhor?",choices:["Camisa","Colete","Short","Abadá","Ver catálogo completo"],x:610,y:40},
    {id:"orcamento",type:"collect",title:"Coleta do orçamento",text:"Nome do responsável\nProduto(s) desejado(s)\nModelo (face única ou dupla face)\nQuantidade de cada produto\nTamanhos (se souber)",x:610,y:310},
    {id:"modelo",type:"condition",title:"Modelo definido?",text:"Se o produto exigir modelo e ele não tiver sido informado, perguntar Face única ou Dupla face.",choices:["Face única","Dupla face","Tenho dúvida"],x:940,y:250},
    {id:"confirmar",type:"ai",title:"Confirmar informações",text:"Perfeito! Vou considerar os itens informados.\n\nPosso gerar seu orçamento?",choices:["Sim, pode gerar","Quero alterar algo"],x:1260,y:210},
    {id:"pdf",type:"pdf",title:"Gerar orçamento PDF",text:"Gera o orçamento com os preços reais do sistema e envia o PDF.",x:1570,y:210},
    {id:"negociacao",type:"label",title:"EM NEGOCIAÇÃO",text:"Após o envio do PDF.",x:1840,y:210},
    {id:"pagamento",type:"payment",title:"AGUARDANDO PAGAMENTO",text:"Após a aprovação verbal, o pedido aguarda pagamento confirmado.",x:1840,y:470},
    {id:"layout",type:"label",title:"LAYOUT EM DESENVOLVIMENTO",text:"Somente após pagamento confirmado.",x:2150,y:470},
    {id:"reposicao",type:"collect",title:"Reposição",text:"Nome da equipe/baba/empresa\nNúmero do pedido",x:610,y:610},
    {id:"humano",type:"human",title:"ATENDIMENTO HUMANIZADO",text:"Encaminha para um atendente quando houver dúvida, exceção ou validação manual necessária.",x:1260,y:610}
  ],
  edges:[
    {id:"e1",from:"inicio",to:"boas-vindas"},
    {id:"e2",from:"boas-vindas",to:"catalogo",label:"Ver produtos"},
    {id:"e3",from:"boas-vindas",to:"orcamento",label:"Quero um orçamento"},
    {id:"e4",from:"boas-vindas",to:"reposicao",label:"Reposição"},
    {id:"e5",from:"boas-vindas",to:"humano",label:"Falar com atendente"},
    {id:"e6",from:"orcamento",to:"modelo"},
    {id:"e7",from:"modelo",to:"confirmar",label:"Modelo definido"},
    {id:"e8",from:"confirmar",to:"pdf",label:"Sim, pode gerar"},
    {id:"e9",from:"pdf",to:"negociacao"},
    {id:"e10",from:"negociacao",to:"pagamento",label:"Cliente aprova"},
    {id:"e11",from:"pagamento",to:"layout",label:"Pagamento confirmado"},
    {id:"e12",from:"reposicao",to:"orcamento",label:"Pedido localizado"},
    {id:"e13",from:"reposicao",to:"humano",label:"Não localizado / dúvida"}
  ]
};

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappFlowSchema();

  const r=await db.query("SELECT id,nome,rascunho,publicado,publicado_em,atualizado_em FROM whatsapp_fluxos WHERE id=1");
  const row=r.rows[0];
  const vazio=!row?.rascunho?.nodes?.length;
  return Response.json({
    ok:true,
    fluxo:{
      id:1,
      nome:row?.nome||"Fluxo principal",
      rascunho:vazio?fluxoPadrao:row.rascunho,
      publicado:row?.publicado??null,
      publicado_em:row?.publicado_em??null,
      atualizado_em:row?.atualizado_em??null
    }
  });
}

export async function PUT(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappFlowSchema();

  const body=await request.json().catch(()=>null);
  if(!body?.rascunho||!Array.isArray(body.rascunho.nodes)||!Array.isArray(body.rascunho.edges)){
    return Response.json({ok:false,erro:"Fluxo inválido."},{status:400});
  }

  await db.query(`
    UPDATE whatsapp_fluxos
       SET nome=$1,rascunho=$2::jsonb,atualizado_em=now()
     WHERE id=1
  `,[String(body.nome||"Fluxo principal"),JSON.stringify(body.rascunho)]);

  return Response.json({ok:true});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappFlowSchema();

  const body=await request.json().catch(()=>null);
  if(body?.acao!=="publicar"){
    return Response.json({ok:false,erro:"Ação inválida."},{status:400});
  }

  const r=await db.query(`
    UPDATE whatsapp_fluxos
       SET publicado=rascunho,publicado_em=now(),atualizado_em=now()
     WHERE id=1
     RETURNING publicado_em
  `);
  return Response.json({ok:true,publicado_em:r.rows[0]?.publicado_em??null});
}
