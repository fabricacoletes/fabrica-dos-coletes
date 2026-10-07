import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=8;

type FlowNode={
  id:string;
  type:string;
  title:string;
  text:string;
  x:number;
  y:number;
  choices?:string[];
  examples?:string[];
};

type FlowEdge={
  id:string;
  from:string;
  to:string;
  label?:string;
  sourceHandle?:string;
};

const fluxoPadrao={
  version:FLOW_TEMPLATE_VERSION,
  nodes:[
    {
      id:"inicio",
      type:"start",
      title:"Início",
      text:"Início do atendimento",
      x:80,
      y:180
    },
    {
      id:"primeira-mensagem",
      type:"customer",
      title:"Primeira mensagem do cliente",
      text:"Possíveis mensagens que podem iniciar o atendimento.",
      examples:[
        "Oi",
        "Olá",
        "Bom dia",
        "Boa tarde",
        "Boa noite",
        "Gostaria de informações",
        "Quero conhecer os produtos",
        "Quero fazer um orçamento"
      ],
      x:380,
      y:150
    },
    {
      id:"boas-vindas",
      type:"ai",
      title:"Boas-vindas",
      text:"Olá! 😊 Seja bem-vindo à Fábrica dos Coletes.\nMe chamo Tainá e vou te ajudar por aqui.\n\nTrabalhamos com:\n🦺 Coletes face única ou dupla face\n👕 Camisas face única ou dupla face\n🩳 Shorts face única ou dupla face\n👚 Abadás\n🔄 Reposição\n\nMe diga o que você está procurando para que eu consiga seguir com seu atendimento.",
      choices:[
        "Ver produtos",
        "Quero um orçamento",
        "Preciso de reposição",
        "Falar com atendente"
      ],
      x:700,
      y:120
    }
  ] as FlowNode[],
  edges:[
    {id:"e1",from:"inicio",to:"primeira-mensagem",sourceHandle:"__default"},
    {id:"e2",from:"primeira-mensagem",to:"boas-vindas",sourceHandle:"__default"}
  ] as FlowEdge[]
};

function migrateToCurrent(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return fluxoPadrao;
  if(Number(draft.version||0)>=FLOW_TEMPLATE_VERSION)return draft;

  // Versão 8: início simplificado, sem perguntar o nome neste momento.
  // O nome do responsável será coletado depois, junto com os dados do orçamento/pedido.
  // A versão publicada permanece separada e não é alterada.
  return fluxoPadrao;
}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappFlowSchema();

  const r=await db.query("SELECT id,nome,rascunho,publicado,publicado_em,atualizado_em FROM whatsapp_fluxos WHERE id=1");
  const row=r.rows[0];
  const draft=row?.rascunho??{};
  const vazio=!Array.isArray(draft?.nodes)||!draft.nodes.length;
  const migrado=vazio?fluxoPadrao:migrateToCurrent(draft);

  return Response.json({
    ok:true,
    fluxo:{
      id:1,
      nome:row?.nome||"Fluxo principal",
      rascunho:migrado,
      publicado:row?.publicado??null,
      publicado_em:row?.publicado_em??null,
      atualizado_em:row?.atualizado_em??null,
      template_version:FLOW_TEMPLATE_VERSION,
      usando_template:vazio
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

  const rascunho={...body.rascunho,version:FLOW_TEMPLATE_VERSION};
  await db.query(`
    UPDATE whatsapp_fluxos
       SET nome=$1,rascunho=$2::jsonb,atualizado_em=now()
     WHERE id=1
  `,[String(body.nome||"Fluxo principal"),JSON.stringify(rascunho)]);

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
