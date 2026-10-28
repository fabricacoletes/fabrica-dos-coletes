import { adicionarBlocosEditaveisCatalogo } from "@/lib/whatsapp-catalog-flow-blocks";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";
import {auditarFluxoConversacional} from "@/lib/whatsapp-flow-audit";

const FLOW_TEMPLATE_VERSION=32;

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
      id:"solicitar-dados-orcamento-pos-catalogo",
      type:"ai",
      title:"Solicitar informações para o orçamento",
      text:"Perfeito! Para eu preparar seu orçamento, preciso de algumas informações:\n\n1️⃣ Nome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)\n\nPode me informar?",
      instruction:"Enviar somente quando o cliente escolher “Quero um orçamento” no bloco “Próximo passo após o catálogo”. Os tamanhos são opcionais. Depois desta mensagem, aguardar a resposta do cliente antes de continuar.",
      x:2300,
      y:560
    },
    {
      id:"cliente-responde-dados-orcamento-inicial",
      type:"customer",
      title:"Cliente informa dados do orçamento",
      text:"O cliente responde às perguntas do orçamento em texto livre. O sistema deve registrar tudo o que ele informar para a próxima etapa.",
      examples:[
        "Carlos, quero 30 camisas dupla face, tamanhos P ao GG",
        "Meu nome é Ana. Quero 20 coletes face única.",
        "João, 15 camisas e 15 shorts dupla face"
      ],
      x:2600,
      y:560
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
      text:"Gerar o orçamento no sistema e o PDF usando somente os dados confirmados pelo cliente. Se os tamanhos não tiverem sido informados, incluir no PDF a observação: “Os valores deste orçamento consideram peças nos tamanhos do P ao GG. Para tamanhos especiais, serão aplicados os seguintes acréscimos por peça: XG + R$ 8,00, XGG + R$ 16,00 e Sob Medida + R$ 32,00. Caso os tamanhos já tenham sido informados no orçamento, serão considerados os valores correspondentes.”\n\nSempre incluir também no PDF, com espaço separado, a observação: “O valor do frete ou envio do material não está incluso neste orçamento e será de responsabilidade do cliente. O custo será calculado conforme a forma de envio escolhida, destino, transportadora ou serviço de entrega utilizado.”",
      x:3540,
      y:240
    },
    {
      id:"tag-em-negociacao-apos-pdf",
      type:"label",
      title:"EM NEGOCIAÇÃO",
      text:"Aplicar a etiqueta EM NEGOCIAÇÃO somente após a confirmação do envio do PDF do orçamento.",
      x:3860,
      y:240
    },
    {
      id:"enviar-orcamento-pronto",
      type:"ai",
      title:"Enviar orçamento pronto",
      text:"Seu orçamento está pronto! 😊\n\nEstou enviando o PDF com todos os detalhes.\n\nQualquer dúvida é só me chamar. Caso aprove o orçamento, já posso transformar em Pedido, te enviar as condições de pagamento e te dizer a previsão de entrega do seu pedido.",
      instruction:"Envie esta mensagem somente depois que o orçamento e o PDF tiverem sido gerados com sucesso. Anexe o PDF gerado. Não altere valores, itens ou condições nesta etapa.",
      x:4180,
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
    {id:"e20",from:"pos-catalogo",to:"solicitar-dados-orcamento-pos-catalogo",label:"Quero orçamento",sourceHandle:"Quero orçamento"},
    {id:"e20b",from:"solicitar-dados-orcamento-pos-catalogo",to:"cliente-responde-dados-orcamento-inicial",sourceHandle:"__default"},
    {id:"e20c",from:"cliente-responde-dados-orcamento-inicial",to:"tag-gerar-orcamento",sourceHandle:"__default"},
    {id:"e21",from:"tag-gerar-orcamento",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e22",from:"ler-contexto-orcamento",to:"dados-orcamento-faltando",sourceHandle:"__default"},
    {id:"e23",from:"dados-orcamento-faltando",to:"perguntar-dados-faltantes",label:"Sim",sourceHandle:"Sim"},
    {id:"e24",from:"perguntar-dados-faltantes",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e26",from:"dados-orcamento-faltando",to:"confirmar-dados-orcamento",label:"Não",sourceHandle:"Não"},
    {id:"e28",from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"},
    {id:"e30",from:"confirmar-dados-orcamento",to:"perguntar-alteracao-orcamento",label:"Quero alterar",sourceHandle:"Quero alterar"},
    {id:"e31",from:"perguntar-alteracao-orcamento",to:"atualizar-dados-alteracao",sourceHandle:"__default"},
    {id:"e32",from:"atualizar-dados-alteracao",to:"ler-contexto-orcamento",sourceHandle:"__default"},
    {id:"e29a",from:"gerar-orcamento-pdf",to:"tag-em-negociacao-apos-pdf",sourceHandle:"__default"},
    {id:"e29b",from:"tag-em-negociacao-apos-pdf",to:"enviar-orcamento-pronto",sourceHandle:"__default"}
  ] as FlowEdge[]
};

function migrateToCurrent(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return fluxoPadrao;
  if(Number(draft.version||0)>=FLOW_TEMPLATE_VERSION)return draft;
  const nodes=draft.nodes.map((n:any)=>({...n}));
  const edges=draft.edges.map((e:any)=>({...e}));
  const addNode=(node:FlowNode)=>{if(!nodes.some((n:any)=>String(n.id)===node.id))nodes.push(node);};
  const addEdge=(edge:FlowEdge)=>{
    const exists=edges.some((e:any)=>String(e.from)===edge.from&&String(e.to)===edge.to&&String(e.sourceHandle||"")===String(edge.sourceHandle||""));
    if(!exists)edges.push(edge);
  };

  addNode({id:"verificar-horario-atendimento-humano",type:"condition",title:"Está no horário de atendimento?",text:"Verificar o horário de funcionamento configurado no sistema.",choices:["Dentro do horário","Fora do horário"],x:1040,y:1500});
  addNode({id:"mensagem-atendente-horario",type:"ai",title:"Encaminhar para atendente",text:"Claro! 😊\nVou encaminhar seu atendimento para nossa equipe.\nUm de nossos atendentes continuará seu atendimento por aqui.",instruction:"Enviar quando o cliente pedir atendimento humano e estiver dentro do horário de funcionamento.",x:1360,y:1400});
  addNode({id:"mensagem-atendente-fora-horario",type:"ai",title:"Atendimento fora do horário",text:"Claro! 😊\nNo momento estamos fora do nosso horário de atendimento, mas pode continuar me enviando as informações por aqui.\nAssim que nosso atendimento for retomado, um de nossos atendentes continuará seu atendimento.",instruction:"Depois desta mensagem, apenas receber e guardar as mensagens do cliente até um atendente assumir.",x:1360,y:1620});
  addNode({id:"tag-atendimento-humanizado-inicial",type:"human",title:"ATENDIMENTO HUMANIZADO",text:"Aplicar ao escolher Falar com atendente. Marcar a conversa como AGUARDANDO HUMANO.",x:1680,y:1500});
  addNode({id:"aguardar-atendimento-humano",type:"finish",title:"AGUARDANDO HUMANO",text:"Receber e guardar novas mensagens do cliente sem resposta automática até um atendente assumir.",x:2000,y:1500});

  addNode({
    id:"solicitar-dados-orcamento-pos-catalogo",
    type:"ai",
    title:"Solicitar informações para o orçamento",
    text:"Perfeito! Para eu preparar seu orçamento, preciso de algumas informações:\n\n1️⃣ Nome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)\n\nPode me informar?",
    instruction:"Enviar somente quando o cliente escolher “Quero um orçamento” no bloco “Próximo passo após o catálogo”. Os tamanhos são opcionais. Depois desta mensagem, aguardar a resposta do cliente antes de continuar.",
    x:2300,
    y:560
  });
  addNode({
    id:"cliente-responde-dados-orcamento-inicial",
    type:"customer",
    title:"Cliente informa dados do orçamento",
    text:"O cliente responde às perguntas do orçamento em texto livre. O sistema deve registrar tudo o que ele informar para a próxima etapa.",
    examples:[
      "Carlos, quero 30 camisas dupla face, tamanhos P ao GG",
      "Meu nome é Ana. Quero 20 coletes face única.",
      "João, 15 camisas e 15 shorts dupla face"
    ],
    x:2600,
    y:560
  });

  const edgePosCatalogoOrcamento=edges.find((e:any)=>
    String(e.from)==="pos-catalogo" &&
    (String(e.sourceHandle||"")==="Quero orçamento" || String(e.label||"")==="Quero orçamento")
  );
  if(edgePosCatalogoOrcamento){
    edgePosCatalogoOrcamento.to="solicitar-dados-orcamento-pos-catalogo";
  }
  addEdge({id:"v25-solicitar-dados-para-cliente",from:"solicitar-dados-orcamento-pos-catalogo",to:"cliente-responde-dados-orcamento-inicial",sourceHandle:"__default"});
  // Preserve an existing customer route; adding another default can create a cycle.
  if(!edges.some((e:FlowEdge)=>e.from==="cliente-responde-dados-orcamento-inicial")){
    addEdge({id:"v25-cliente-dados-para-tag",from:"cliente-responde-dados-orcamento-inicial",to:"tag-gerar-orcamento",sourceHandle:"__default"});
  }

  addEdge({id:"v24-falar-atendente",from:"boas-vindas",to:"verificar-horario-atendimento-humano",label:"Falar com atendente",sourceHandle:"Falar com atendente"});
  addEdge({id:"v24-dentro-horario",from:"verificar-horario-atendimento-humano",to:"mensagem-atendente-horario",label:"Dentro do horário",sourceHandle:"Dentro do horário"});
  addEdge({id:"v24-fora-horario",from:"verificar-horario-atendimento-humano",to:"mensagem-atendente-fora-horario",label:"Fora do horário",sourceHandle:"Fora do horário"});
  addEdge({id:"v24-humanizado-dentro",from:"mensagem-atendente-horario",to:"tag-atendimento-humanizado-inicial",sourceHandle:"__default"});
  addEdge({id:"v24-humanizado-fora",from:"mensagem-atendente-fora-horario",to:"tag-atendimento-humanizado-inicial",sourceHandle:"__default"});
  addEdge({id:"v24-aguardando-humano",from:"tag-atendimento-humanizado-inicial",to:"aguardar-atendimento-humano",sourceHandle:"__default"});

  // Follow-up de clientes que pararam de responder.
  // O fluxo salvo atualmente possui dois blocos "Cliente não responde":
  // um no caminho de orçamento e outro no caminho de reposição.
  const normalizar=(v:any)=>String(v??"")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g," ")
    .trim();

  const incoming=(id:string)=>edges.filter((e:any)=>String(e.to)===id);
  const contextoAnterior=(nodeId:string,profundidade=5)=>{
    const vistos=new Set<string>();
    let fila=[nodeId];
    const partes:string[]=[];
    for(let nivel=0;nivel<profundidade&&fila.length;nivel++){
      const prox:string[]=[];
      for(const atual of fila){
        for(const e of incoming(atual)){
          const origem=nodes.find((n:any)=>String(n.id)===String(e.from));
          if(!origem||vistos.has(String(origem.id)))continue;
          vistos.add(String(origem.id));
          partes.push(String(origem.id),String(origem.title||""),String(origem.text||""));
          prox.push(String(origem.id));
        }
      }
      fila=prox;
    }
    return normalizar(partes.join(" "));
  };

  const blocoGerarPdf=nodes.find((n:any)=>String(n.id)==="gerar-orcamento-pdf");
  if(blocoGerarPdf){
    blocoGerarPdf.text="Gerar o orçamento no sistema e o PDF usando somente os dados confirmados pelo cliente. Se os tamanhos não tiverem sido informados, incluir no PDF a observação: “Os valores deste orçamento consideram peças nos tamanhos do P ao GG. Para tamanhos especiais, serão aplicados os seguintes acréscimos por peça: XG + R$ 8,00, XGG + R$ 16,00 e Sob Medida + R$ 32,00. Caso os tamanhos já tenham sido informados no orçamento, serão considerados os valores correspondentes.”\n\nSempre incluir também no PDF, com espaço separado, a observação: “O valor do frete ou envio do material não está incluso neste orçamento e será de responsabilidade do cliente. O custo será calculado conforme a forma de envio escolhida, destino, transportadora ou serviço de entrega utilizado.”";
  }

  const semResposta=nodes.filter((n:any)=>normalizar(n.title)==="cliente nao responde");
  const contextosSemResposta=semResposta.map((n:any)=>contextoAnterior(String(n.id)));
  const indiceReposicao=contextosSemResposta.findIndex((ctx:string)=>ctx.includes("reposicao"));

  for(const [idx,n] of semResposta.entries()){
    const contexto=contextosSemResposta[idx]||"";
    const ehReposicao=indiceReposicao>=0
      ? idx===indiceReposicao
      : (semResposta.length===2&&idx===1);
    const sufixo=ehReposicao?"reposicao":"orcamento";
    const tituloContexto=ehReposicao?"Reposição":"Orçamento";

    const id24="followup-24h-"+sufixo;
    const id72="followup-72h-"+sufixo;

    addNode({
      id:id24,
      type:"ai",
      title:"Mensagem após 24h — "+tituloContexto,
      text:ehReposicao
        ?"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar sua reposição.\n\nQuando puder, me envie os dados e seguimos por aqui."
        :"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar seu orçamento.\n\nQuando puder, me envie os dados e seguimos por aqui.",
      instruction:"Enviar somente se o cliente permanecer sem responder por 24 horas. Se o cliente responder antes, cancelar este lembrete.",
      x:Number(n.x||0)+320,
      y:Number(n.y||0)+(idx*20)
    });

    addNode({
      id:id72,
      type:"ai",
      title:"Mensagem após 72h — "+tituloContexto,
      text:ehReposicao
        ?"Oi! 😊 Vi que não conseguimos concluir sua solicitação de reposição.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos."
        :"Oi! 😊 Vi que não conseguimos concluir seu orçamento.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos.",
      instruction:"Enviar somente se o cliente continuar sem responder até completar 72 horas. Se o cliente responder antes, cancelar este lembrete.",
      x:Number(n.x||0)+640,
      y:Number(n.y||0)+(idx*20)
    });

    addEdge({
      id:"v27-"+sufixo+"-sem-resposta-24h",
      from:String(n.id),
      to:id24,
      label:"24h sem resposta",
      sourceHandle:"__default"
    });
    addEdge({
      id:"v27-"+sufixo+"-24h-72h",
      from:id24,
      to:id72,
      label:"72h sem resposta",
      sourceHandle:"__default"
    });
  }

  // v30: todos os blocos de PDF existentes recebem a etapa de negociação.
  // Preservar conexões já vinculadas à etiqueta canônica.
  for(const pdf of nodes.filter((n:any)=>n.type==="pdf")){
    const pdfId=String(pdf.id);
    const tagId=pdfId==="gerar-orcamento-pdf"?"tag-em-negociacao-apos-pdf":"tag-negociacao-apos-"+pdfId;
    addNode({id:tagId,type:"label",title:"EM NEGOCIAÇÃO",
      text:"Aplicar a etiqueta EM NEGOCIAÇÃO somente após a confirmação do envio do PDF.",
      x:Number(pdf.x||0)+320,y:Number(pdf.y||0)});
    const tag=nodes.find((n:any)=>String(n.id)===tagId);
    if(tag){tag.type="label";tag.title="EM NEGOCIAÇÃO";}
    for(const edge of edges){
      if(String(edge.from)===pdfId&&String(edge.to)!==tagId)edge.from=tagId;
    }
    addEdge({id:"v30-pdf-etiqueta-"+pdfId,from:pdfId,to:tagId,sourceHandle:"__default"});
  }

  // v31: criar a próxima etapa comercial sem simular recebimento ou confirmação.
  const finalPdf=nodes.find((n:any)=>n.id==="enviar-orcamento-pronto");
  if(finalPdf){
    addNode({id:"condicoes-pagamento-pos-pdf",type:"ai",title:"Condições de pagamento",
      text:"Para seguir com seu pedido, estas são nossas condições de pagamento:\\n\\nPIX: 60% de entrada e os 40% restantes antes da entrega ou retirada.\\nCartão de crédito: até 3x sem juros.\\nO material será liberado após a quitação integral do pedido.\\n\\nQual forma de pagamento deseja utilizar?",
      choices:["PIX","Cartão de crédito"],
      x:Number(finalPdf.x||0)+340,y:Number(finalPdf.y||0)});
    addNode({id:"enviar-chave-pix-cadastrada",type:"ai",title:"Enviar PIX cadastrado",
      text:"Dados de PIX cadastrados no ERP. Aguardamos o comprovante após a transferência.",
      x:Number(finalPdf.x||0)+680,y:Number(finalPdf.y||0)});
    addNode({id:"fim-pix-comprovante-pendente",type:"finish",title:"Aguardar comprovante e conferência humana",
      text:"Não registrar nem confirmar pagamento automaticamente.",x:Number(finalPdf.x||0)+1020,y:Number(finalPdf.y||0)});
    addNode({id:"fim-cartao-atendimento",type:"finish",title:"Cartão: atendimento para pagamento",
      text:"Condições de cartão confirmadas pela equipe.",x:Number(finalPdf.x||0)+680,y:Number(finalPdf.y||0)+200});
    for(let i=edges.length-1;i>=0;i--)if(edges[i].from==="condicoes-pagamento-pos-pdf"&&edges[i].to==="fim-condicoes-pagamento-pendente")edges.splice(i,1);
    for(let i=nodes.length-1;i>=0;i--)if(nodes[i].id==="fim-condicoes-pagamento-pendente")nodes.splice(i,1);
    addEdge({id:"v32-condicoes-pix",from:"condicoes-pagamento-pos-pdf",to:"enviar-chave-pix-cadastrada",label:"PIX",sourceHandle:"PIX"});
    addEdge({id:"v32-condicoes-cartao",from:"condicoes-pagamento-pos-pdf",to:"fim-cartao-atendimento",label:"Cartão de crédito",sourceHandle:"Cartão de crédito"});
    addEdge({id:"v32-pix-comprovante",from:"enviar-chave-pix-cadastrada",to:"fim-pix-comprovante-pendente",sourceHandle:"__default"});
    addEdge({id:"v31-fechamento-condicoes",from:"enviar-orcamento-pronto",
      to:"condicoes-pagamento-pos-pdf",label:"Quero fechar o pedido",sourceHandle:"Quero fechar o pedido"});
  }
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
  const migrado=adicionarBlocosEditaveisCatalogo(vazio?fluxoPadrao:migrateToCurrent(draft));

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

  const atual=await db.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1");
  const draft=atual.rows[0]?.rascunho;
  if(!Array.isArray(draft?.nodes)||!Array.isArray(draft?.edges)){
    return Response.json({ok:false,erro:"Fluxo inválido."},{status:400});
  }
  for(const node of draft.nodes){
    const destinos=new Set(draft.edges.filter((e:any)=>e.from===node.id&&
      (!e.sourceHandle||e.sourceHandle==="__default")&&!String(e.label||"").trim()).map((e:any)=>e.to));
    if(destinos.size>1){
      return Response.json({ok:false,erro:`O bloco "${node.title||node.id}" tem saídas padrão para destinos diferentes. Defina uma única saída padrão antes de publicar.`},{status:400});
    }
  }

  if(draft.revisao_conversacional===1){
    const revisao=auditarFluxoConversacional(draft);
    if(revisao.problemas.length)return Response.json({ok:false,erro:"Corrija os blocos antes de publicar: "+revisao.problemas.join(" ")},{status:400});
  }

  const r=await db.query(`
    UPDATE whatsapp_fluxos
       SET publicado=rascunho,publicado_em=now(),atualizado_em=now()
     WHERE id=1 AND rascunho=$1::jsonb
     RETURNING publicado_em
  `,[JSON.stringify(draft)]);
  if(!r.rows.length)return Response.json({ok:false,erro:"O rascunho mudou durante a publicação. Revise e publique novamente."},{status:409});
  return Response.json({ok:true,publicado_em:r.rows[0]?.publicado_em??null});
}

