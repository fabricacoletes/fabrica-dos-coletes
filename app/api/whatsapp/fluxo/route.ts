import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=4;

const fluxoPadrao={
  version:FLOW_TEMPLATE_VERSION,
  nodes:[
    {id:"inicio",type:"start",title:"Início",text:"Início do atendimento",x:60,y:80},
    {id:"cliente-inicial",type:"customer",title:"Primeira mensagem do cliente",text:"Possíveis mensagens que iniciam a conversa",examples:["Oi","Olá","Bom dia","Boa tarde","Boa noite"],x:340,y:80},
    {id:"boas-vindas",type:"ai",title:"Boas-vindas",text:"Olá! 👋 Seja bem-vindo(a) à Fábrica dos Coletes!\n\nTrabalhamos com:\n• Coletes (face única ou dupla face)\n• Camisas (face única ou dupla face)\n• Shorts (face única ou dupla face)\n• Abadás\n• Reposição\n\nMe diga o que você está procurando para que eu consiga seguir com seu atendimento.",choices:["Ver produtos","Quero um orçamento","Preciso de reposição","Falar com atendente"],x:660,y:40},
    {id:"cliente-ver-produtos",type:"customer",title:"Cliente quer conhecer produtos",text:"Possíveis mensagens do cliente",examples:["Quero ver os produtos","Quero conhecer os produtos","Gostaria de conhecer o catálogo de produtos."],x:980,y:20},
    {id:"escolher-categoria",type:"ai",title:"Escolher produto",text:"Qual produto você tem interesse em conhecer melhor?",choices:["Camisa","Colete","Short","Abadá","Ver catálogo completo"],x:1280,y:20},
    {id:"catalogo-categorias",type:"catalog",title:"Enviar mídias da categoria",text:"Enviar somente as mídias cadastradas na categoria escolhida. Cada mídia deve ser enviada com legenda clara identificando o produto.",choices:["Camisa Face Única","Camisa Dupla Face","Colete Face Única","Colete Dupla Face","Short Face Única","Short Dupla Face","Abadá"],x:1580,y:20},
    {id:"catalogo-completo",type:"catalog",title:"Ver catálogo completo",text:"Enviar as mídias das 7 categorias cadastradas, sem tabelas:\nCamisa Face Única\nCamisa Dupla Face\nColete Face Única\nColete Dupla Face\nShort Face Única\nShort Dupla Face\nAbadá\n\nCada mídia segue com sua legenda.",x:1580,y:260},

    {id:"cliente-orcamento",type:"customer",title:"Cliente quer orçamento",text:"Possíveis mensagens do cliente",examples:["Quero um orçamento","Quero cotar 20 camisas","Quanto fica 30 coletes?","Quero 20 camisas e 20 shorts"],x:980,y:360},
    {id:"tag-gerar",type:"label",title:"GERAR ORÇAMENTO",text:"Aplicar quando houver intenção comercial real.",x:1280,y:360},
    {id:"coleta",type:"collect",title:"Coleta do orçamento",text:"Nome do responsável\nProduto(s) desejado(s)\nModelo (face única ou dupla face, quando aplicável)\nQuantidade de cada produto\nTamanhos (se souber)",x:1580,y:520},
    {id:"modelo",type:"condition",title:"Produto sem definição de modelo?",text:"Se o cliente disser apenas '30 coletes', '20 camisas' ou '10 shorts', é obrigatório descobrir se é Face Única ou Dupla Face antes de gerar o orçamento.",choices:["Face Única","Dupla Face","Tenho dúvida"],x:1880,y:420},
    {id:"cliente-duvida-modelo",type:"customer",title:"Cliente tem dúvida",text:"Possíveis mensagens do cliente",examples:["Tenho dúvida","Qual a diferença da face única para dupla face?","Qual a diferença da camisa dupla face?","E o short dupla face?","Qual a diferença do colete dupla face?"],x:2180,y:300},
    {id:"explicar-modelo",type:"ai",title:"Esclarecer dúvida do produto",text:"Explicar de forma curta a diferença entre Face Única e Dupla Face para o produto solicitado. Enviar as mídias correspondentes com legenda clara, por exemplo 'Camisa Face Única' e 'Camisa Dupla Face'. Depois retornar para a escolha do modelo.",choices:["Face Única","Dupla Face"],x:2480,y:300},
    {id:"tamanhos",type:"condition",title:"Tamanhos informados?",text:"Tamanhos NÃO são obrigatórios para gerar orçamento. Se forem informados, registrar e considerar no cálculo. Acréscimos: XG +R$8/un, XGG +R$16/un, Sob Medida +R$32/un.",choices:["Sim, foram informados","Não foram informados"],x:2180,y:580},
    {id:"confirmar",type:"ai",title:"Confirmar informações",text:"Perfeito! Vou considerar:\n- 20 camisas (dupla face)\n- 20 shorts (face única)\n\nPosso gerar seu orçamento?",choices:["Sim, pode gerar","Quero alterar algo"],x:2480,y:560},
    {id:"cliente-alterar",type:"customer",title:"Cliente quer alterar antes do PDF",text:"Possíveis mensagens do cliente",examples:["Quero alterar algo","Quero 30 camisas em vez de 20","Troca para face única","Quero tirar os shorts","Quero acrescentar 10 coletes"],x:2460,y:760},
    {id:"ajustar",type:"ai",title:"Ajustar informações",text:"Claro! O que você deseja alterar no orçamento?\nPode me informar o produto, modelo, quantidade ou tamanho que deseja modificar.",x:2760,y:760},

    {id:"pdf",type:"pdf",title:"Gerar e enviar orçamento PDF",text:"Gerar com produtos e preços reais do banco. Nome sugerido: Orcamento_{numero}_{cliente-ou-equipe}.pdf\n\nSe os tamanhos NÃO tiverem sido informados, incluir no PDF:\n'Os valores desse orçamento consideram peças nos tamanhos P ao GG. Caso o pedido possua peças em tamanhos especiais, haverá o seguinte acréscimo: XG +R$8,00 por unidade; XGG +R$16,00 por unidade; Sob Medida +R$32,00 por unidade. Havendo peças nesses tamanhos o orçamento sofrerá atualização.'",x:2460,y:420},
    {id:"tag-negociacao",type:"label",title:"EM NEGOCIAÇÃO",text:"Alterar automaticamente de GERAR ORÇAMENTO para EM NEGOCIAÇÃO assim que o PDF for enviado.",x:2760,y:420},

    {id:"cliente-pos-pdf",type:"customer",title:"Resposta após receber PDF",text:"Possíveis mensagens do cliente",examples:["Pode aprovar","Orçamento aprovado","Fechado","Qual o PIX?","Me manda a chave PIX","Quero alterar o orçamento","Por enquanto vou deixar para depois"],x:3060,y:400},
    {id:"pos-pdf",type:"condition",title:"O que o cliente decidiu?",text:"Classificar a intenção após o envio do orçamento.",choices:["Aprovou","Pediu PIX","Quer alterar","Desistiu","Não respondeu"],x:3360,y:400},
    {id:"alterar-pos-pdf",type:"ai",title:"Alterar orçamento enviado",text:"Entender a alteração solicitada, atualizar os itens/valores, pedir somente dados obrigatórios que tenham ficado faltando, confirmar e gerar um novo PDF.",x:3660,y:180},
    {id:"cancelado",type:"label",title:"CANCELADO",text:"Aplicar quando o cliente desistir claramente.",x:3660,y:400},
    {id:"aguardando",type:"label",title:"AGUARDANDO PAGAMENTO",text:"A aprovação verbal ou pedido de PIX transforma o orçamento em Pedido/Venda, mas NÃO inicia o layout. Aguardar pagamento confirmado.",x:3660,y:620},
    {id:"pix",type:"ai",title:"Enviar dados do PIX",text:"Seguem os dados para pagamento via PIX:\n\nChave PIX: 71 98831-3337\nNome: Sttaf Sport - Fábrica dos Coletes\nCNPJ: 52.261.915/0001-54\nBanco: Bradesco\n\nApós o pagamento, envie o comprovante por aqui com o texto \"comprovante\" para anexarmos ao seu pedido por gentileza.",x:3960,y:620},
    {id:"aprovacao-msg",type:"ai",title:"Confirmação da aprovação",text:"Ótimo! Vou transformar seu orçamento em Pedido, te enviar as condições de pagamento e iniciar o processo do Desenvolvimento do Layout. Em breve um de nossos atendentes irá falar com você para confirmar algumas informações.",x:3960,y:400},
    {id:"comprovante",type:"customer",title:"Cliente envia comprovante",text:"Possíveis entradas",examples:["comprovante","Segue o comprovante","Envio de JPG/PNG do comprovante","Envio de PDF do comprovante"],x:4260,y:600},
    {id:"validar-pagamento",type:"payment",title:"Validar comprovante",text:"Identificar imagem/PDF como comprovante, extrair valor e relacionar ao pedido. Pagamento pode ser 60% ou valor negociado com vendedor.",x:4560,y:600},
    {id:"pagamento-ok",type:"label",title:"LAYOUT EM DESENVOLVIMENTO",text:"Aplicar somente após existir pagamento confirmado/registrado no pedido.",x:4860,y:500},
    {id:"pagamento-duvida",type:"human",title:"Pagamento exige conferência",text:"Se valor duvidoso, comprovante ilegível, pagamento sem identificação ou valor diferente sem negociação registrada: manter AGUARDANDO PAGAMENTO e adicionar ATENDIMENTO HUMANIZADO.",x:4860,y:740},

    {id:"cliente-reposicao",type:"customer",title:"Cliente pede reposição",text:"Possíveis mensagens do cliente",examples:["Preciso de uma reposição","Quero repor uma camisa","Preciso de 1 unidade do material antigo"],x:980,y:920},
    {id:"tag-reposicao",type:"label",title:"REPOSIÇÃO",text:"Adicionar etiqueta REPOSIÇÃO.",x:1280,y:920},
    {id:"reposicao",type:"ai",title:"Localizar pedido anterior",text:"Certo! Para localizar seu pedido anterior, me informe algumas dessas informações:\n1. Nome da equipe/baba/empresa\n2. Número do pedido\n\nCom essas informações vou buscar seu pedido anterior e você me confirma as informações, vou gerar o novo orçamento e te enviar o PDF.\n\nSe eu não localizar o seu pedido ou houver dúvidas, vou passar para um de nossos atendentes.",x:1580,y:900},
    {id:"reposicao-encontrou",type:"condition",title:"Pedido anterior localizado?",text:"Se localizado, confirmar as informações existentes e retornar à coleta do orçamento. Se não localizar ou houver dúvida, encaminhar para humano.",choices:["Localizado","Não localizado / dúvida"],x:1880,y:920},
    {id:"humano",type:"human",title:"ATENDIMENTO HUMANIZADO",text:"Adicionar quando o cliente pedir atendente, quando a IA não conseguir continuar com segurança, em urgência/exceção ou quando houver validação manual necessária.",x:2180,y:1040},

    {id:"cliente-prazo",type:"customer",title:"Cliente pergunta prazo",text:"Possíveis mensagens do cliente",examples:["Qual o prazo de entrega?","Quanto tempo demora?","Quando fica pronto?","Consegue entregar antes?","Preciso para sábado"],x:3060,y:940},
    {id:"prazo",type:"condition",title:"Prazo normal ou urgência?",text:"Nunca informar data específica de entrega.",choices:["Prazo normal","Urgência / antecipação"],x:3360,y:940},
    {id:"prazo-normal",type:"ai",title:"Resposta padrão de prazo",text:"Nosso prazo padrão de produção é de 8 dias úteis, contados a partir da aprovação do layout.",x:3660,y:900},
    {id:"prazo-urgente",type:"human",title:"Pedido de urgência",text:"Vou encaminhar sua solicitação para um de nossos atendentes verificar a possibilidade de antecipação do prazo.",x:3660,y:1080}
  ],
  edges:[
    {id:"e1",from:"inicio",to:"cliente-inicial"},
    {id:"e1b",from:"cliente-inicial",to:"boas-vindas"},
    {id:"e2",from:"boas-vindas",to:"cliente-ver-produtos",label:"Ver produtos",sourceHandle:"Ver produtos"},
    {id:"e3",from:"cliente-ver-produtos",to:"escolher-categoria"},
    {id:"e4",from:"escolher-categoria",to:"catalogo-categorias",label:"Camisa / Colete / Short / Abadá",sourceHandle:"Camisa"},
    {id:"e5",from:"escolher-categoria",to:"catalogo-completo",label:"Ver catálogo completo",sourceHandle:"Ver catálogo completo"},
    {id:"e6",from:"boas-vindas",to:"cliente-orcamento",label:"Quero um orçamento",sourceHandle:"Quero um orçamento"},
    {id:"e7",from:"cliente-orcamento",to:"tag-gerar"},
    {id:"e8",from:"tag-gerar",to:"coleta"},
    {id:"e9",from:"coleta",to:"modelo"},
    {id:"e10",from:"modelo",to:"cliente-duvida-modelo",label:"Tenho dúvida",sourceHandle:"Tenho dúvida"},
    {id:"e11",from:"cliente-duvida-modelo",to:"explicar-modelo"},
    {id:"e12",from:"explicar-modelo",to:"modelo",label:"Volta para escolha",sourceHandle:"Face Única"},
    {id:"e13",from:"modelo",to:"tamanhos",label:"Modelo definido",sourceHandle:"Face Única"},
    {id:"e14",from:"tamanhos",to:"confirmar"},
    {id:"e15",from:"confirmar",to:"cliente-alterar",label:"Quero alterar algo",sourceHandle:"Quero alterar algo"},
    {id:"e16",from:"cliente-alterar",to:"ajustar"},
    {id:"e17",from:"ajustar",to:"modelo",label:"Revalidar dados"},
    {id:"e18",from:"confirmar",to:"pdf",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"},
    {id:"e19",from:"pdf",to:"tag-negociacao"},
    {id:"e20",from:"tag-negociacao",to:"cliente-pos-pdf"},
    {id:"e21",from:"cliente-pos-pdf",to:"pos-pdf"},
    {id:"e22",from:"pos-pdf",to:"alterar-pos-pdf",label:"Quer alterar"},
    {id:"e23",from:"alterar-pos-pdf",to:"confirmar",label:"Confirmar novamente"},
    {id:"e24",from:"pos-pdf",to:"cancelado",label:"Desistiu"},
    {id:"e25",from:"pos-pdf",to:"aguardando",label:"Aprovou / pediu PIX"},
    {id:"e26",from:"aguardando",to:"aprovacao-msg",label:"Aprovou"},
    {id:"e27",from:"aguardando",to:"pix",label:"Pediu PIX"},
    {id:"e28",from:"aprovacao-msg",to:"comprovante"},
    {id:"e29",from:"pix",to:"comprovante"},
    {id:"e30",from:"comprovante",to:"validar-pagamento"},
    {id:"e31",from:"validar-pagamento",to:"pagamento-ok",label:"Pagamento válido"},
    {id:"e32",from:"validar-pagamento",to:"pagamento-duvida",label:"Dúvida / inválido"},
    {id:"e33",from:"boas-vindas",to:"cliente-reposicao",label:"Preciso de reposição",sourceHandle:"Preciso de reposição"},
    {id:"e34",from:"cliente-reposicao",to:"tag-reposicao"},
    {id:"e35",from:"tag-reposicao",to:"reposicao"},
    {id:"e36",from:"reposicao",to:"reposicao-encontrou"},
    {id:"e37",from:"reposicao-encontrou",to:"coleta",label:"Localizado"},
    {id:"e38",from:"reposicao-encontrou",to:"humano",label:"Não localizado / dúvida"},
    {id:"e39",from:"boas-vindas",to:"humano",label:"Falar com atendente",sourceHandle:"Falar com atendente"},
    {id:"e40",from:"tag-negociacao",to:"cliente-prazo",label:"Pergunta de prazo"},
    {id:"e41",from:"cliente-prazo",to:"prazo"},
    {id:"e42",from:"prazo",to:"prazo-normal",label:"Prazo normal"},
    {id:"e43",from:"prazo",to:"prazo-urgente",label:"Urgência"}
  ]
};


function migrarFluxo(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return fluxoPadrao;
  const version=Number(draft.version||0);
  if(version>=FLOW_TEMPLATE_VERSION)return draft;

  let nodes=draft.nodes.map((n:any)=>({...n}));
  let edges=draft.edges.map((e:any)=>({...e}));

  if(!nodes.some((n:any)=>n.id==="cliente-inicial")){
    const boas=nodes.find((n:any)=>n.id==="boas-vindas");
    const inicio=nodes.find((n:any)=>n.id==="inicio");
    const xInicio=Number(inicio?.x??60);
    const yInicio=Number(inicio?.y??80);
    const xBoas=Number(boas?.x??340);
    const yBoas=Number(boas?.y??40);

    // Move the welcome and all nodes to its right enough to make room.
    const deslocar=300;
    const limite=Math.min(xBoas,340)+1;
    nodes=nodes.map((n:any)=>Number(n.x)>=limite?{...n,x:Number(n.x)+deslocar}:n);

    nodes.push({
      id:"cliente-inicial",
      type:"customer",
      title:"Primeira mensagem do cliente",
      text:"Possíveis mensagens que iniciam a conversa",
      examples:["Oi","Olá","Bom dia","Boa tarde","Boa noite"],
      x:xInicio+280,
      y:yInicio
    });

    const old=edges.find((e:any)=>e.from==="inicio"&&e.to==="boas-vindas");
    edges=edges.filter((e:any)=>!(e.from==="inicio"&&e.to==="boas-vindas"));
    edges.push({id:old?.id||"e1",from:"inicio",to:"cliente-inicial"});
    edges.push({id:"e1b",from:"cliente-inicial",to:"boas-vindas"});
  }


  const norm=(s:string)=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  edges=edges.map((edge:any)=>{
    if(edge.sourceHandle)return edge;
    const node=nodes.find((n:any)=>n.id===edge.from);
    if(!node?.choices?.length)return {...edge,sourceHandle:"__default"};
    const label=norm(edge.label||"");
    let choice=node.choices.find((ch:string)=>norm(ch)===label);
    if(!choice){
      choice=node.choices.find((ch:string)=>{
        const nc=norm(ch);
        return label&&nc&&(label.includes(nc)||nc.includes(label));
      });
    }
    if(!choice&&node.id==="boas-vindas"){
      if(label.includes("produto"))choice=node.choices.find((ch:string)=>norm(ch).includes("ver produtos"));
      else if(label.includes("orcamento"))choice=node.choices.find((ch:string)=>norm(ch).includes("orcamento"));
      else if(label.includes("reposicao"))choice=node.choices.find((ch:string)=>norm(ch).includes("reposicao"));
      else if(label.includes("atendente")||label.includes("humano"))choice=node.choices.find((ch:string)=>norm(ch).includes("atendente"));
    }
    return {...edge,sourceHandle:choice||"__default"};
  });

  return {...draft,version:FLOW_TEMPLATE_VERSION,nodes,edges};
}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappFlowSchema();

  const r=await db.query("SELECT id,nome,rascunho,publicado,publicado_em,atualizado_em FROM whatsapp_fluxos WHERE id=1");
  const row=r.rows[0];
  const draft=row?.rascunho??{};
  const vazio=!Array.isArray(draft?.nodes)||!draft.nodes.length;
  const migrado=vazio?fluxoPadrao:migrarFluxo(draft);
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
