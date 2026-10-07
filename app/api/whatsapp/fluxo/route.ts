import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=21;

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
  let edges=draft.edges.map((e:any)=>({...e}));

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

  // Sequência principal: confirmação -> PDF -> envio -> interpretação pós-orçamento.
  addNode({
    id:"gerar-orcamento-pdf",
    type:"pdf",
    title:"Gerar orçamento PDF",
    text:"Gerar o orçamento no sistema e o PDF usando somente os dados confirmados pelo cliente. Se os tamanhos não tiverem sido informados, incluir no PDF a observação padrão sobre P ao GG e acréscimos de XG, XGG e Sob Medida.",
    x:3540,y:240
  });
  addNode({
    id:"enviar-orcamento-pronto",
    type:"ai",
    title:"Enviar orçamento pronto",
    text:"Seu orçamento está pronto! 😊\n\nEstou enviando o PDF com todos os detalhes.\n\nQualquer dúvida é só me chamar. Caso aprove o orçamento, já posso transformar em Pedido, te enviar as condições de pagamento e te dizer a previsão de entrega do seu pedido.",
    instruction:"Envie esta mensagem somente depois que o orçamento e o PDF tiverem sido gerados com sucesso. Anexe o PDF gerado. Não altere valores, itens ou condições nesta etapa.",
    x:3860,y:240
  });
  addNode({
    id:"interpretar-pos-orcamento",
    type:"condition",
    title:"Interpretar resposta após o orçamento",
    text:"Decisão interna. Identifique se o cliente aprovou o orçamento, pediu alteração, desistiu, pediu PIX ou ainda não respondeu.",
    choices:["Aprovou","Pediu alteração","Desistiu","Pediu PIX","Não respondeu"],
    x:4180,y:240
  });

  // Caminho Quero alterar antes de gerar.
  addNode({
    id:"perguntar-alteracao-orcamento",
    type:"ai",
    title:"Perguntar o que deseja alterar",
    text:"Claro! O que você deseja alterar?",
    instruction:"Aguarde a resposta do cliente nesta própria etapa. Interprete somente a alteração solicitada e não mude outros dados do orçamento.",
    x:3540,y:460
  });
  addNode({
    id:"atualizar-dados-alteracao",
    type:"collect",
    title:"Atualizar dados alterados",
    text:"Atualizar somente os dados que o cliente pediu para alterar. Preservar todas as demais informações já coletadas no orçamento.",
    x:3860,y:460
  });

  // Pós-orçamento aprovado.
  addNode({
    id:"aprovar-orcamento-pedido",
    type:"ai",
    title:"Cliente aprova o orçamento",
    text:"Ótimo! Vou transformar seu orçamento em Pedido e te enviar as condições de pagamento.",
    instruction:"Considere como aprovação frases como 'pode aprovar', 'orçamento aprovado', 'fechado', 'me manda a chave pix' e 'qual o pix'. Transforme o orçamento em Pedido/Venda. Não iniciar layout ainda.",
    x:4500,y:40
  });
  addNode({
    id:"condicoes-pagamento",
    type:"ai",
    title:"Condições de pagamento",
    text:"Condições de pagamento:\n\n• 60% na aprovação do orçamento e 40% na entrega;\n\nou\n\n• Em até 3x sem juros no cartão de crédito.",
    instruction:"Enviar somente as condições aprovadas.",
    x:4820,y:40
  });
  addNode({
    id:"tag-aguardando-pagamento",
    type:"label",
    title:"AGUARDANDO PAGAMENTO",
    text:"Aplicar após a aprovação comercial do orçamento e transformação em Pedido.",
    x:5140,y:40
  });
  addNode({
    id:"enviar-pix-pos-aprovacao",
    type:"ai",
    title:"Partitura dados PIX",
    text:"Seguem os dados para pagamento via PIX:\n\nChave PIX: 71 98831-3337\nNome: Sttaf Sport - Fábrica dos Coletes\nCNPJ: 52.261.915/0001-54\nBanco: Bradesco\n\nApós o pagamento, envie o comprovante por aqui com o texto \"comprovante\" para anexarmos ao seu pedido por gentileza.",
    instruction:"Enviar quando o cliente pedir PIX ou chave PIX.",
    x:5460,y:40
  });

  // Alteração após o PDF.
  addNode({
    id:"alteracao-pos-pdf",
    type:"ai",
    title:"Cliente pede alteração após PDF",
    text:"Claro! Vou atualizar seu orçamento e já te envio o novo PDF.",
    instruction:"Atualize somente o que o cliente pedir e mantenha o orçamento em negociação.",
    x:4500,y:280
  });
  addNode({
    id:"tag-em-negociacao",
    type:"label",
    title:"EM NEGOCIAÇÃO",
    text:"Manter esta etiqueta enquanto o cliente estiver avaliando ou solicitando alterações no orçamento.",
    x:4820,y:280
  });
  addNode({
    id:"atualizar-orcamento-pos-pdf",
    type:"collect",
    title:"Atualizar orçamento solicitado",
    text:"Atualizar somente os dados solicitados pelo cliente e preservar o restante do orçamento.",
    x:5140,y:280
  });

  // Desistência e silêncio.
  addNode({
    id:"cliente-desiste-orcamento",
    type:"ai",
    title:"Desistência do cliente",
    text:"Sem problemas! Qualquer coisa é só me chamar. 😊",
    instruction:"Usar quando o cliente indicar claramente que não deseja continuar.",
    x:4500,y:500
  });
  addNode({
    id:"tag-cancelado",
    type:"label",
    title:"CANCELADO",
    text:"Aplicar quando o cliente desistir do orçamento.",
    x:4820,y:500
  });
  addNode({
    id:"cliente-nao-responde",
    type:"finish",
    title:"Cliente não responde",
    text:"Permanecer com a etiqueta EM NEGOCIAÇÃO e não enviar novas mensagens automáticas.",
    x:4500,y:700
  });

  // Remove somente conexões desse trecho para reconstruir corretamente.
  const idsTrecho=new Set([
    "confirmar-dados-orcamento","gerar-orcamento-pdf","enviar-orcamento-pronto",
    "interpretar-pos-orcamento","perguntar-alteracao-orcamento","atualizar-dados-alteracao",
    "aprovar-orcamento-pedido","condicoes-pagamento","tag-aguardando-pagamento",
    "enviar-pix-pos-aprovacao","alteracao-pos-pdf","tag-em-negociacao",
    "atualizar-orcamento-pos-pdf","cliente-desiste-orcamento","tag-cancelado",
    "cliente-nao-responde"
  ]);
  edges=edges.filter((e:any)=>!idsTrecho.has(String(e.from)));

  addEdge({id:"v21-pdf",from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"});
  addEdge({id:"v21-alterar",from:"confirmar-dados-orcamento",to:"perguntar-alteracao-orcamento",label:"Quero alterar",sourceHandle:"Quero alterar"});
  addEdge({id:"v21-atualizar",from:"perguntar-alteracao-orcamento",to:"atualizar-dados-alteracao",sourceHandle:"__default"});
  addEdge({id:"v21-reler",from:"atualizar-dados-alteracao",to:"ler-contexto-orcamento",sourceHandle:"__default"});

  addEdge({id:"v21-enviar",from:"gerar-orcamento-pdf",to:"enviar-orcamento-pronto",sourceHandle:"__default"});
  addEdge({id:"v21-interpretar",from:"enviar-orcamento-pronto",to:"interpretar-pos-orcamento",sourceHandle:"__default"});

  addEdge({id:"v21-aprovou",from:"interpretar-pos-orcamento",to:"aprovar-orcamento-pedido",label:"Aprovou",sourceHandle:"Aprovou"});
  addEdge({id:"v21-condicoes",from:"aprovar-orcamento-pedido",to:"condicoes-pagamento",sourceHandle:"__default"});
  addEdge({id:"v21-aguardando",from:"condicoes-pagamento",to:"tag-aguardando-pagamento",sourceHandle:"__default"});
  addEdge({id:"v21-pix-apos-aprovacao",from:"tag-aguardando-pagamento",to:"enviar-pix-pos-aprovacao",sourceHandle:"__default"});

  addEdge({id:"v21-pediu-alteracao",from:"interpretar-pos-orcamento",to:"alteracao-pos-pdf",label:"Pediu alteração",sourceHandle:"Pediu alteração"});
  addEdge({id:"v21-em-negociacao",from:"alteracao-pos-pdf",to:"tag-em-negociacao",sourceHandle:"__default"});
  addEdge({id:"v21-atualizar-pos-pdf",from:"tag-em-negociacao",to:"atualizar-orcamento-pos-pdf",sourceHandle:"__default"});
  addEdge({id:"v21-novo-pdf",from:"atualizar-orcamento-pos-pdf",to:"gerar-orcamento-pdf",sourceHandle:"__default"});

  addEdge({id:"v21-desistiu",from:"interpretar-pos-orcamento",to:"cliente-desiste-orcamento",label:"Desistiu",sourceHandle:"Desistiu"});
  addEdge({id:"v21-cancelado",from:"cliente-desiste-orcamento",to:"tag-cancelado",sourceHandle:"__default"});

  addEdge({id:"v21-pediu-pix",from:"interpretar-pos-orcamento",to:"enviar-pix-pos-aprovacao",label:"Pediu PIX",sourceHandle:"Pediu PIX"});
  addEdge({id:"v21-sem-resposta",from:"interpretar-pos-orcamento",to:"cliente-nao-responde",label:"Não respondeu",sourceHandle:"Não respondeu"});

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
