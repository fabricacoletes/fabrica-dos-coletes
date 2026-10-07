import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=23;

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

  // V23: ramo independente de REPOSIÇÃO.
  // Não altera nenhum bloco existente e só se junta ao fluxo principal em AGUARDANDO PAGAMENTO.
  addNode({
    id:"tag-reposicao",
    type:"label",
    title:"REPOSIÇÃO",
    text:"Aplicar quando o cliente informar que precisa de reposição de material de um pedido anterior.",
    x:1040,y:980
  });

  addNode({
    id:"pedir-identificacao-reposicao",
    type:"ai",
    title:"Identificar pedido da reposição",
    text:"Claro! Para localizar seu material anterior, me informe por favor o nome da equipe, baba ou empresa e, se tiver, o número do pedido.",
    instruction:"Aguarde a resposta do cliente nesta própria etapa. Aproveite qualquer dado que ele já tenha informado e não repita perguntas respondidas.",
    x:1360,y:980
  });

  addNode({
    id:"localizar-pedido-reposicao",
    type:"collect",
    title:"Localizar pedido anterior",
    text:"Buscar no sistema o pedido anterior usando o nome da equipe, baba ou empresa, número do pedido quando informado, telefone do contato e demais dados reais disponíveis na conversa. Não escolher um pedido por suposição.",
    x:1680,y:980
  });

  addNode({
    id:"pedido-reposicao-encontrado",
    type:"condition",
    title:"Pedido anterior encontrado?",
    text:"Decisão interna. Só considerar encontrado quando houver correspondência segura com um pedido anterior do cliente.",
    choices:["Sim","Não"],
    x:2000,y:980
  });

  addNode({
    id:"recuperar-dados-reposicao",
    type:"collect",
    title:"Recuperar dados do pedido anterior",
    text:"Recuperar do pedido localizado os produtos, modelos, tamanhos, equipe/baba/empresa, layout relacionado e demais informações úteis. Não copiar preço antigo como preço atual sem consultar as regras e valores vigentes no sistema.",
    x:2320,y:860
  });

  addNode({
    id:"perguntar-itens-reposicao",
    type:"ai",
    title:"Perguntar itens da reposição",
    text:"Encontrei seu pedido anterior. 😊\nMe informe agora quais peças você precisa repor e as respectivas quantidades. Se quiser, pode informar também os tamanhos.",
    instruction:"Aguarde a resposta do cliente nesta própria etapa. Use os dados do pedido anterior para identificar corretamente os produtos/modelos. Pergunte somente o que ainda for necessário para montar a reposição.",
    x:2640,y:860
  });

  addNode({
    id:"montar-resumo-reposicao",
    type:"collect",
    title:"Montar dados da reposição",
    text:"Montar a reposição usando somente o pedido anterior localizado e os itens, quantidades e tamanhos informados pelo cliente. Usar preços e regras atuais cadastrados no sistema. Não inventar dados.",
    x:2960,y:860
  });

  addNode({
    id:"confirmar-reposicao",
    type:"ai",
    title:"Confirmar informações da reposição",
    text:"Perfeito! Vou considerar:\n{resumo_da_reposicao}\n\nPosso gerar seu orçamento de reposição?",
    instruction:"Preencha {resumo_da_reposicao} somente com dados reais da reposição: referência do pedido/equipe, produtos, quantidades, modelos e tamanhos quando informados. Não invente informações.",
    choices:["Sim, pode gerar","Quero alterar"],
    x:3280,y:860
  });

  addNode({
    id:"perguntar-alteracao-reposicao",
    type:"ai",
    title:"Alterar reposição",
    text:"Claro! O que você deseja alterar?",
    instruction:"Aguarde a resposta do cliente nesta própria etapa. Alterar somente o que ele pedir e preservar os demais dados da reposição.",
    x:3600,y:1080
  });

  addNode({
    id:"atualizar-reposicao",
    type:"collect",
    title:"Atualizar dados da reposição",
    text:"Atualizar somente os dados que o cliente pediu para alterar e preservar todas as demais informações já confirmadas da reposição.",
    x:3920,y:1080
  });

  addNode({
    id:"gerar-pdf-reposicao",
    type:"pdf",
    title:"Gerar orçamento de reposição",
    text:"Gerar o orçamento de reposição no sistema e criar o PDF usando somente os dados confirmados. Usar preços e regras atuais cadastrados. Após gerar, disponibilizar o PDF para envio automático ao cliente no próximo bloco.",
    x:3600,y:860
  });

  addNode({
    id:"enviar-pdf-reposicao",
    type:"ai",
    title:"Enviar orçamento de reposição",
    text:"Seu orçamento de reposição está pronto! 😊\n\nEstou enviando o PDF com todos os detalhes.\n\nSe estiver tudo certo, posso transformar este orçamento em Pedido e seguir com as condições de pagamento.",
    instruction:"Enviar esta mensagem somente depois do orçamento de reposição e do PDF terem sido gerados com sucesso. Anexar o PDF gerado na conversa do WhatsApp.",
    x:3920,y:860
  });

  addNode({
    id:"interpretar-reposicao-pos-pdf",
    type:"condition",
    title:"Interpretar resposta da reposição",
    text:"Decisão interna. Identificar se o cliente aprovou o orçamento de reposição, pediu alteração, desistiu ou ainda não respondeu.",
    choices:["Aprovou","Pediu alteração","Desistiu","Não respondeu"],
    x:4240,y:860
  });

  addNode({
    id:"aprovar-reposicao",
    type:"ai",
    title:"Aprovar orçamento de reposição",
    text:"Ótimo! Vou transformar seu orçamento de reposição em Pedido e te enviar as condições de pagamento.",
    instruction:"Transformar o orçamento de reposição em Pedido/Venda. Não iniciar layout nem produção antes da confirmação do pagamento.",
    x:4560,y:700
  });

  addNode({
    id:"condicoes-pagamento-reposicao",
    type:"ai",
    title:"Condições de pagamento da reposição",
    text:"Condições de pagamento:\n\n• 60% na aprovação do orçamento e 40% na entrega;\n\nou\n\n• Em até 3x sem juros no cartão de crédito.",
    instruction:"Enviar somente as condições de pagamento aprovadas. Depois seguir para AGUARDANDO PAGAMENTO, onde o ramo passa a usar o mesmo fluxo de pagamento já existente.",
    x:4880,y:700
  });

  addNode({
    id:"alteracao-reposicao-pos-pdf",
    type:"ai",
    title:"Alterar orçamento de reposição",
    text:"Claro! O que você deseja alterar no orçamento de reposição?",
    instruction:"Aguarde a resposta do cliente nesta própria etapa. Atualize somente o que ele solicitar e mantenha a reposição em negociação.",
    x:4560,y:900
  });

  addNode({
    id:"tag-em-negociacao-reposicao",
    type:"label",
    title:"EM NEGOCIAÇÃO",
    text:"Manter enquanto o cliente estiver avaliando ou solicitando alterações no orçamento de reposição.",
    x:4880,y:900
  });

  addNode({
    id:"atualizar-reposicao-pos-pdf",
    type:"collect",
    title:"Atualizar orçamento de reposição",
    text:"Atualizar somente as alterações solicitadas e preservar os demais dados do orçamento de reposição.",
    x:5200,y:900
  });

  addNode({
    id:"desistencia-reposicao",
    type:"ai",
    title:"Desistência da reposição",
    text:"Sem problemas! Qualquer coisa é só me chamar. 😊",
    instruction:"Usar somente quando o cliente indicar claramente que não deseja continuar com a reposição.",
    x:4560,y:1100
  });

  addNode({
    id:"tag-cancelado-reposicao",
    type:"label",
    title:"CANCELADO",
    text:"Aplicar quando o cliente desistir do orçamento de reposição.",
    x:4880,y:1100
  });

  addNode({
    id:"sem-resposta-reposicao",
    type:"finish",
    title:"Cliente não responde na reposição",
    text:"Permanecer em negociação e não enviar novas mensagens automáticas.",
    x:4560,y:1280
  });

  addNode({
    id:"reposicao-nao-localizada",
    type:"ai",
    title:"Pedido de reposição não localizado",
    text:"Não consegui localizar com segurança o pedido anterior. Vou direcionar seu atendimento para nossa equipe continuar por aqui.",
    instruction:"Não inventar pedido, produto ou histórico. Encaminhar para atendimento humano quando não houver correspondência segura.",
    x:2320,y:1180
  });

  addNode({
    id:"tag-humanizado-reposicao",
    type:"human",
    title:"ATENDIMENTO HUMANIZADO",
    text:"Aplicar junto com REPOSIÇÃO quando o pedido anterior não puder ser localizado com segurança.",
    x:2640,y:1180
  });

  addEdge({
    id:"v23-inicio-reposicao",
    from:"boas-vindas",
    to:"tag-reposicao",
    label:"Preciso de reposição",
    sourceHandle:"Preciso de reposição"
  });
  addEdge({id:"v23-identificar",from:"tag-reposicao",to:"pedir-identificacao-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-localizar",from:"pedir-identificacao-reposicao",to:"localizar-pedido-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-encontrado",from:"localizar-pedido-reposicao",to:"pedido-reposicao-encontrado",sourceHandle:"__default"});

  addEdge({id:"v23-sim-pedido",from:"pedido-reposicao-encontrado",to:"recuperar-dados-reposicao",label:"Sim",sourceHandle:"Sim"});
  addEdge({id:"v23-perguntar-itens",from:"recuperar-dados-reposicao",to:"perguntar-itens-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-montar",from:"perguntar-itens-reposicao",to:"montar-resumo-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-confirmar",from:"montar-resumo-reposicao",to:"confirmar-reposicao",sourceHandle:"__default"});

  addEdge({id:"v23-gerar",from:"confirmar-reposicao",to:"gerar-pdf-reposicao",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"});
  addEdge({id:"v23-alterar",from:"confirmar-reposicao",to:"perguntar-alteracao-reposicao",label:"Quero alterar",sourceHandle:"Quero alterar"});
  addEdge({id:"v23-atualizar",from:"perguntar-alteracao-reposicao",to:"atualizar-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-voltar-resumo",from:"atualizar-reposicao",to:"montar-resumo-reposicao",sourceHandle:"__default"});

  addEdge({id:"v23-enviar-pdf",from:"gerar-pdf-reposicao",to:"enviar-pdf-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-interpretar",from:"enviar-pdf-reposicao",to:"interpretar-reposicao-pos-pdf",sourceHandle:"__default"});

  addEdge({id:"v23-aprovou",from:"interpretar-reposicao-pos-pdf",to:"aprovar-reposicao",label:"Aprovou",sourceHandle:"Aprovou"});
  addEdge({id:"v23-condicoes",from:"aprovar-reposicao",to:"condicoes-pagamento-reposicao",sourceHandle:"__default"});
  // ÚNICO ponto de união com o fluxo existente:
  addEdge({id:"v23-uniao-pagamento",from:"condicoes-pagamento-reposicao",to:"tag-aguardando-pagamento",sourceHandle:"__default"});

  addEdge({id:"v23-pediu-alteracao",from:"interpretar-reposicao-pos-pdf",to:"alteracao-reposicao-pos-pdf",label:"Pediu alteração",sourceHandle:"Pediu alteração"});
  addEdge({id:"v23-negociacao",from:"alteracao-reposicao-pos-pdf",to:"tag-em-negociacao-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-atualizar-pos-pdf",from:"tag-em-negociacao-reposicao",to:"atualizar-reposicao-pos-pdf",sourceHandle:"__default"});
  addEdge({id:"v23-novo-pdf",from:"atualizar-reposicao-pos-pdf",to:"gerar-pdf-reposicao",sourceHandle:"__default"});

  addEdge({id:"v23-desistiu",from:"interpretar-reposicao-pos-pdf",to:"desistencia-reposicao",label:"Desistiu",sourceHandle:"Desistiu"});
  addEdge({id:"v23-cancelado",from:"desistencia-reposicao",to:"tag-cancelado-reposicao",sourceHandle:"__default"});
  addEdge({id:"v23-sem-resposta",from:"interpretar-reposicao-pos-pdf",to:"sem-resposta-reposicao",label:"Não respondeu",sourceHandle:"Não respondeu"});

  addEdge({id:"v23-nao-pedido",from:"pedido-reposicao-encontrado",to:"reposicao-nao-localizada",label:"Não",sourceHandle:"Não"});
  addEdge({id:"v23-humanizado",from:"reposicao-nao-localizada",to:"tag-humanizado-reposicao",sourceHandle:"__default"});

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
