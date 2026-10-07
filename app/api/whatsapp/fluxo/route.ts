import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=22;

type FlowNode={
  id:string;
  type:string;
  title:string;
  text:string;
  x:number;
  y:number;
  choices?:string[];
  examples?:string[];
  instruction?:string;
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
    },
    {
      id:"escolher-categoria-produtos", type:"ai",
      title:"Escolher categoria de produtos",
      text:"Claro! Qual categoria você deseja conhecer?",
      choices:["Camisas","Coletes","Shorts","Abadás","Catálogo Completo"], x:1020, y:80
    },
    {id:"catalogo-camisas",type:"catalog",title:"Enviar catálogo — Camisas",text:"Enviar as mídias cadastradas na categoria Camisas, com suas respectivas legendas.",x:1340,y:0},
    {id:"catalogo-coletes",type:"catalog",title:"Enviar catálogo — Coletes",text:"Enviar as mídias cadastradas na categoria Coletes, com suas respectivas legendas.",x:1340,y:180},
    {id:"catalogo-shorts",type:"catalog",title:"Enviar catálogo — Shorts",text:"Enviar as mídias cadastradas na categoria Shorts, com suas respectivas legendas.",x:1340,y:360},
    {id:"catalogo-abadas",type:"catalog",title:"Enviar catálogo — Abadás",text:"Enviar as mídias cadastradas na categoria Abadás, com suas respectivas legendas.",x:1340,y:540},
    {
      id:"catalogo-completo-4",
      type:"catalog",
      title:"Enviar Catálogo - 4 catálogos",
      text:"Enviar, em sequência, as mídias cadastradas nas 4 categorias de produtos: Camisas, Coletes, Shorts e Abadás. Usar as respectivas legendas de cada mídia. Não incluir Informações nem Tamanhos.",
      x:1340,
      y:720
    },
    {
      id:"cliente-pos-catalogo",type:"customer",
      title:"Cliente responde após ver os produtos",
      text:"O cliente pode pedir orçamento, querer ver outra categoria, fazer uma dúvida ou pedir atendimento.",
      examples:["Gostei desse modelo","Quero um orçamento","Quero ver outra categoria","Tenho uma dúvida","Quero falar com atendente"],
      x:1660,y:180
    },
    {
      id:"interpretar-resposta-pos-catalogo",
      type:"condition",
      title:"Interpretar resposta após o catálogo",
      text:"Decisão interna. Se o cliente demonstrar intenção de orçamento — por exemplo: 'quero um orçamento', 'faz um orçamento', 'quanto fica?', 'quero cotar' — seguir direto para GERAR ORÇAMENTO. Caso contrário, seguir para Próximo passo após o catálogo.",
      choices:["Quero orçamento","Outros"],
      x:1840,
      y:180
    },
    {
      id:"pos-catalogo",type:"ai",
      title:"Próximo passo após o catálogo",
      text:"Vamos continuar seu atendimento 😊 Como você prefere seguir agora?",
      choices:["Quero um orçamento","Ver outra categoria","Tenho uma dúvida"],
      x:1980,y:180
    },
    {
      id:"explicar-face-unica-dupla-face",
      type:"ai",
      title:"Explicar Face Única x Dupla Face",
      text:"Claro! 😊\n\nA diferença principal é:\n\nFace Única: a personalização fica em um lado da peça.\n\nDupla Face: a peça pode ser usada dos dois lados, com personalizações diferentes em cada face.",
      instruction:"Explique de forma simples e objetiva a diferença entre Face Única e Dupla Face. Não invente características, preços, prazos ou condições comerciais.",
      x:2300,
      y:360
    },
    {
      id:"tag-gerar-orcamento",
      type:"label",
      title:"GERAR ORÇAMENTO",
      text:"Aplicar quando o cliente demonstrar intenção real de solicitar orçamento.",
      x:2300,
      y:120
    },
    {
      id:"ler-contexto-orcamento",
      type:"collect",
      title:"Ler dados já informados",
      text:"Antes de perguntar qualquer coisa, ler toda a conversa e aproveitar os dados já informados. Se o cliente veio do catálogo, aproveitar também a categoria visualizada. Dados necessários nesta etapa: nome do responsável, produto, quantidade e modelo Face Única ou Dupla Face quando se aplicar. Tamanhos são opcionais: se o cliente informar, registrar; se não informar, não exigir.",
      x:2600,
      y:120
    },
    {
      id:"dados-orcamento-faltando",
      type:"condition",
      title:"Faltam dados para o orçamento?",
      text:"Decisão interna. Verificar somente o que ainda está faltando. Nunca perguntar novamente uma informação que o cliente já forneceu.",
      choices:["Sim","Não"],
      x:2900,
      y:120
    },
    {
      id:"perguntar-dados-faltantes",
      type:"ai",
      title:"Perguntar somente os dados faltantes",
      text:"{perguntas_dados_faltantes}",
      instruction:"Analise toda a conversa e pergunte diretamente somente os campos obrigatórios que ainda estiverem faltando. Aguarde a resposta do cliente nesta própria etapa antes de continuar. Não use introduções como 'vou preparar seu orçamento'. Faça no máximo 3 perguntas por mensagem. Nunca repita uma pergunta já respondida. Campos obrigatórios: nome do responsável, produto, quantidade e modelo Face Única ou Dupla Face quando se aplicar. Tamanhos são opcionais e não impedem o avanço.",
      x:3200,
      y:40
    },
    {
      id:"cliente-informa-dados-orcamento",
      type:"customer",
      title:"Cliente informa os dados faltantes",
      text:"O cliente responde em texto livre. O sistema deve extrair tudo o que ele informar e voltar a conferir se ainda falta algum dado obrigatório.",
      examples:["Carlos, 30 camisas dupla face","30 unidades","Dupla face","Carlos Silva"],
      x:3500,
      y:40
    },
    {
      id:"confirmar-dados-orcamento",
      type:"ai",
      title:"Confirmar informações do orçamento",
      text:"Perfeito! Vou considerar:\n{resumo_do_orcamento}\n\nPosso seguir com seu orçamento?",
      instruction:"Preencha {resumo_do_orcamento} usando somente os dados reais já coletados na conversa. Inclua produto, quantidade, modelo Face Única ou Dupla Face quando aplicável, nome do responsável e tamanhos somente se tiverem sido informados. Não invente, não complete por suposição e não mostre esta instrução ao cliente.",
      choices:["Sim, pode gerar","Quero alterar"],
      x:3200,
      y:240
    },
    {
      id:"perguntar-alteracao-orcamento",
      type:"ai",
      title:"Perguntar o que deseja alterar",
      text:"Claro! O que você deseja alterar?",
      instruction:"Aguarde a resposta do cliente nesta própria etapa. Interprete somente a alteração solicitada e não mude outros dados do orçamento.",
      x:3540,
      y:430
    },
    {
      id:"atualizar-dados-alteracao",
      type:"collect",
      title:"Atualizar dados alterados",
      text:"Atualizar somente os dados que o cliente pediu para alterar. Preservar todas as demais informações já coletadas no orçamento.",
      x:3860,
      y:430
    },
    {
      id:"gerar-orcamento-pdf",
      type:"pdf",
      title:"Gerar orçamento PDF",
      text:"Gerar o orçamento no sistema e o PDF usando somente os dados confirmados pelo cliente. Se os tamanhos não tiverem sido informados, incluir no PDF a observação padrão sobre P ao GG e acréscimos de XG, XGG e Sob Medida.",
      x:3540,
      y:240
    },
    {
      id:"enviar-orcamento-pronto",
      type:"ai",
      title:"Enviar orçamento pronto",
      text:"Seu orçamento está pronto! 😊\n\nEstou enviando o PDF com todos os detalhes.\n\nQualquer dúvida é só me chamar. Caso aprove o orçamento, já posso transformar em Pedido, te enviar as condições de pagamento e te dizer a previsão de entrega do seu pedido.",
      instruction:"Envie esta mensagem somente depois que o orçamento e o PDF tiverem sido gerados com sucesso. Anexe o PDF gerado. Não altere valores, itens ou condições nesta etapa.",
      x:3860,
      y:240
    }
  ] as FlowNode[],
  edges:[
    {id:"e1",from:"inicio",to:"primeira-mensagem",sourceHandle:"__default"},
    {id:"e2",from:"primeira-mensagem",to:"boas-vindas",sourceHandle:"__default"},
    {id:"e3",from:"boas-vindas",to:"escolher-categoria-produtos",label:"Ver produtos",sourceHandle:"Ver produtos"},
    {id:"e4",from:"escolher-categoria-produtos",to:"catalogo-camisas",label:"Camisas",sourceHandle:"Camisas"},
    {id:"e5",from:"escolher-categoria-produtos",to:"catalogo-coletes",label:"Coletes",sourceHandle:"Coletes"},
    {id:"e6",from:"escolher-categoria-produtos",to:"catalogo-shorts",label:"Shorts",sourceHandle:"Shorts"},
    {id:"e7",from:"escolher-categoria-produtos",to:"catalogo-abadas",label:"Abadás",sourceHandle:"Abadás"},
    {id:"e14",from:"escolher-categoria-produtos",to:"catalogo-completo-4",label:"Catálogo Completo",sourceHandle:"Catálogo Completo"},
    {id:"e8",from:"catalogo-camisas",to:"cliente-pos-catalogo",sourceHandle:"__default"},
    {id:"e9",from:"catalogo-coletes",to:"cliente-pos-catalogo",sourceHandle:"__default"},
    {id:"e10",from:"catalogo-shorts",to:"cliente-pos-catalogo",sourceHandle:"__default"},
    {id:"e11",from:"catalogo-abadas",to:"cliente-pos-catalogo",sourceHandle:"__default"},
    {id:"e15",from:"catalogo-completo-4",to:"cliente-pos-catalogo",sourceHandle:"__default"},
    {id:"e12",from:"cliente-pos-catalogo",to:"interpretar-resposta-pos-catalogo",sourceHandle:"__default"},
    {id:"e16",from:"interpretar-resposta-pos-catalogo",to:"tag-gerar-orcamento",label:"Quero orçamento",sourceHandle:"Quero orçamento"},
    {id:"e17",from:"interpretar-resposta-pos-catalogo",to:"pos-catalogo",label:"Outros",sourceHandle:"Outros"},
    {id:"e13",from:"pos-catalogo",to:"escolher-categoria-produtos",label:"Ver outra categoria",sourceHandle:"Ver outra categoria"},
    {id:"e20",from:"pos-catalogo",to:"tag-gerar-orcamento",label:"Quero orçamento",sourceHandle:"Quero orçamento"},
    {id:"e21",from:"tag-gerar-orcamento",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e22",from:"ler-contexto-orcamento",to:"dados-orcamento-faltando",sourceHandle:"__default"},
    {id:"e23",from:"dados-orcamento-faltando",to:"perguntar-dados-faltantes",label:"Sim",sourceHandle:"Sim"},
    {id:"e24",from:"perguntar-dados-faltantes",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e26",from:"dados-orcamento-faltando",to:"confirmar-dados-orcamento",label:"Não",sourceHandle:"Não"},
    {id:"e28",from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"},
    {id:"e30",from:"confirmar-dados-orcamento",to:"perguntar-alteracao-orcamento",label:"Quero alterar",sourceHandle:"Quero alterar"},
    {id:"e31",from:"perguntar-alteracao-orcamento",to:"atualizar-dados-alteracao",sourceHandle:"__default"},
    {id:"e32",from:"atualizar-dados-alteracao",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e29",from:"gerar-orcamento-pdf",to:"enviar-orcamento-pronto",sourceHandle:"__default"}
  ] as FlowEdge[]
};

function migrateToCurrent(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return fluxoPadrao;
  if(Number(draft.version||0)>=FLOW_TEMPLATE_VERSION)return draft;

  const nodes=draft.nodes.map((n:any)=>({...n}));
  const edges=draft.edges.map((e:any)=>({...e}));

  const addNode=(node:FlowNode)=>{
    if(!nodes.some((n:any)=>String(n.id)===node.id))nodes.push(node);
  };
  const addEdge=(edge:FlowEdge)=>{
    const exists=edges.some((e:any)=>
      String(e.from)===edge.from &&
      String(e.to)===edge.to &&
      String(e.sourceHandle||"")===String(edge.sourceHandle||"")
    );
    if(!exists)edges.push(edge);
  };

  // V22: acrescenta SOMENTE o fluxo posterior ao envio da chave PIX.
  addNode({
    id:"receber-comprovante-pagamento",
    type:"payment",
    title:"Receber comprovante",
    text:"Aguardar o cliente enviar o comprovante de pagamento em imagem ou PDF. Anexar o arquivo ao Pedido correto e tentar identificar os dados do comprovante.",
    x:5780,
    y:40
  });

  addNode({
    id:"validar-comprovante-pagamento",
    type:"condition",
    title:"Pagamento validado?",
    text:"Decisão interna. Verificar se o comprovante recebido corresponde ao Pedido e se o pagamento pode ser confirmado com segurança. Se houver dúvida, não confirmar automaticamente.",
    choices:["Sim","Não / duvidoso","Registro manual"],
    x:6100,
    y:40
  });

  addNode({
    id:"registrar-pagamento-confirmado",
    type:"payment",
    title:"Registrar pagamento confirmado",
    text:"Registrar o pagamento no Pedido, vinculando o comprovante e o valor confirmado. Remover a etapa/etiqueta AGUARDANDO PAGAMENTO.",
    x:6420,
    y:0
  });

  addNode({
    id:"tag-layout-desenvolvimento",
    type:"label",
    title:"LAYOUT EM DESENVOLVIMENTO",
    text:"Aplicar após a confirmação do pagamento. O pedido passa para a etapa de desenvolvimento do layout.",
    x:6740,
    y:0
  });

  addNode({
    id:"mensagem-pagamento-confirmado",
    type:"ai",
    title:"Pagamento confirmado",
    text:"Pagamento confirmado! ✅\nSeu pedido foi atualizado e agora seguirá para a etapa de desenvolvimento do layout.\nEm breve, um de nossos atendentes continuará seu atendimento por aqui para confirmar as informações necessárias do pedido.",
    instruction:"Enviar somente após o pagamento estar efetivamente confirmado e registrado no Pedido.",
    x:7060,
    y:0
  });

  addNode({
    id:"tag-atendimento-humanizado-pagamento",
    type:"human",
    title:"ATENDIMENTO HUMANIZADO",
    text:"O comprovante não pôde ser validado com segurança. Manter AGUARDANDO PAGAMENTO e encaminhar para conferência manual por um atendente.",
    x:6420,
    y:220
  });

  addNode({
    id:"registro-manual-pagamento",
    type:"payment",
    title:"Validação manual do pagamento",
    text:"Aguardar o vendedor registrar manualmente no sistema o valor pago e o comprovante. Depois da confirmação manual, seguir como pagamento confirmado.",
    x:6420,
    y:420
  });

  addEdge({
    id:"v22-receber-comprovante",
    from:"enviar-pix-pos-aprovacao",
    to:"receber-comprovante-pagamento",
    sourceHandle:"__default"
  });
  addEdge({
    id:"v22-validar-comprovante",
    from:"receber-comprovante-pagamento",
    to:"validar-comprovante-pagamento",
    sourceHandle:"__default"
  });
  addEdge({
    id:"v22-pagamento-sim",
    from:"validar-comprovante-pagamento",
    to:"registrar-pagamento-confirmado",
    label:"Sim",
    sourceHandle:"Sim"
  });
  addEdge({
    id:"v22-pagamento-duvidoso",
    from:"validar-comprovante-pagamento",
    to:"tag-atendimento-humanizado-pagamento",
    label:"Não / duvidoso",
    sourceHandle:"Não / duvidoso"
  });
  addEdge({
    id:"v22-pagamento-manual",
    from:"validar-comprovante-pagamento",
    to:"registro-manual-pagamento",
    label:"Registro manual",
    sourceHandle:"Registro manual"
  });
  addEdge({
    id:"v22-manual-confirmado",
    from:"registro-manual-pagamento",
    to:"registrar-pagamento-confirmado",
    sourceHandle:"__default"
  });
  addEdge({
    id:"v22-layout",
    from:"registrar-pagamento-confirmado",
    to:"tag-layout-desenvolvimento",
    sourceHandle:"__default"
  });
  addEdge({
    id:"v22-msg-confirmado",
    from:"tag-layout-desenvolvimento",
    to:"mensagem-pagamento-confirmado",
    sourceHandle:"__default"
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
