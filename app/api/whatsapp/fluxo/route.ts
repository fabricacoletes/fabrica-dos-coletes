import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

const FLOW_TEMPLATE_VERSION=5;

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

const nodesV5:FlowNode[]=[
  {id:"inicio",type:"start",title:"Início",text:"Início do atendimento",x:60,y:100},
  {id:"cliente-inicial",type:"customer",title:"Primeira mensagem do cliente",text:"Possíveis mensagens que iniciam a conversa",examples:["Oi","Olá","Bom dia","Boa tarde","Boa noite"],x:360,y:100},
  {id:"boas-vindas",type:"ai",title:"Boas-vindas",text:"Olá! 👋 Seja bem-vindo(a) à Fábrica dos Coletes!\n\nTrabalhamos com:\n• Coletes (face única ou dupla face)\n• Camisas (face única ou dupla face)\n• Shorts (face única ou dupla face)\n• Abadás\n• Reposição\n\nMe diga o que você está procurando para que eu consiga seguir com seu atendimento.",choices:["Ver produtos","Quero um orçamento","Preciso de reposição","Falar com atendente"],x:660,y:60},

  {id:"cliente-ver-produtos",type:"customer",title:"Cliente quer conhecer produtos",text:"Possíveis mensagens do cliente",examples:["Quero ver os produtos","Quero conhecer os produtos","Gostaria de conhecer o catálogo de produtos."],x:980,y:20},
  {id:"escolher-categoria",type:"ai",title:"Escolher produto",text:"Qual produto você tem interesse em conhecer melhor?",choices:["Camisa","Colete","Short","Abadá","Ver catálogo completo"],x:1280,y:20},
  {id:"catalogo-camisa",type:"catalog",title:"Catálogo de Camisas",text:"Enviar as mídias cadastradas de Camisa Face Única e Camisa Dupla Face. Cada mídia deve seguir com legenda clara identificando o produto.",x:1580,y:0},
  {id:"catalogo-colete",type:"catalog",title:"Catálogo de Coletes",text:"Enviar as mídias cadastradas de Colete Face Única e Colete Dupla Face. Cada mídia deve seguir com legenda clara identificando o produto.",x:1580,y:160},
  {id:"catalogo-short",type:"catalog",title:"Catálogo de Shorts",text:"Enviar as mídias cadastradas de Short Face Única e Short Dupla Face. Cada mídia deve seguir com legenda clara identificando o produto.",x:1580,y:320},
  {id:"catalogo-abada",type:"catalog",title:"Catálogo de Abadás",text:"Enviar somente as mídias cadastradas de Abadá, sempre com legenda.",x:1580,y:480},
  {id:"catalogo-completo",type:"catalog",title:"Ver catálogo completo",text:"Enviar apenas as mídias das 7 categorias cadastradas, sem tabelas:\n• Camisa Face Única\n• Camisa Dupla Face\n• Colete Face Única\n• Colete Dupla Face\n• Short Face Única\n• Short Dupla Face\n• Abadá\n\nCada mídia deve seguir com sua legenda.",x:1580,y:640},
  {id:"cliente-pos-catalogo",type:"customer",title:"Cliente responde após catálogo",text:"Depois de visualizar as mídias, o cliente pode escolher um produto, pedir orçamento, fazer uma pergunta ou querer ver outra categoria.",examples:["Quero esse modelo","Quero camisa dupla face","Quanto fica 20 dessas?","Qual a diferença da dupla face?","Quero ver coletes"],x:1880,y:160},
  {id:"pos-catalogo",type:"condition",title:"Intenção após catálogo",text:"Decisão interna. A IA identifica o que o cliente deseja depois de receber as mídias.",choices:["Quero orçamento","Dúvida de produto","Ver outro produto","Falar com atendente"],x:2180,y:160},

  {id:"cliente-orcamento",type:"customer",title:"Cliente quer orçamento",text:"Possíveis mensagens do cliente",examples:["Quero um orçamento","Quero cotar 20 camisas","Quanto fica 30 coletes?","Quero 20 camisas e 20 shorts","Quero 20 camisas dupla face e 20 shorts"],x:980,y:760},
  {id:"tag-gerar",type:"label",title:"GERAR ORÇAMENTO",text:"Aplicar somente quando houver intenção comercial real.",x:1280,y:760},
  {id:"coleta",type:"collect",title:"Ler dados já informados",text:"Extrair da conversa tudo que o cliente já informou:\n• Nome do responsável\n• Produto(s)\n• Modelo de cada produto (face única ou dupla face, quando aplicável)\n• Quantidade de cada produto\n• Tamanhos (se souber)\n\nNunca perguntar novamente algo que já tenha sido informado.",x:1580,y:760},
  {id:"dados-minimos",type:"condition",title:"Dados mínimos completos?",text:"Decisão interna. Para gerar orçamento são obrigatórios: responsável, produto(s), quantidade e, para camisa/colete/short, o modelo Face Única ou Dupla Face de CADA produto. Tamanhos não são obrigatórios.",choices:["Sim","Não"],x:1880,y:760},
  {id:"perguntar-faltantes",type:"ai",title:"Perguntar somente o que falta",text:"Perfeito! Para eu preparar seu orçamento, preciso somente das informações que ainda estiverem faltando.\n\nA IA deve perguntar no máximo 3 informações por mensagem e nunca repetir dado já informado.",x:2180,y:700},
  {id:"cliente-informa-dados",type:"customer",title:"Cliente informa dados",text:"Exemplos de respostas do cliente. A resposta pode vir em texto livre.",examples:["Carlos Silva, 20 camisas dupla face","São 20 camisas e 20 shorts","20 camisas dupla face e 20 shorts face única","15 M, 10 G, 3 XG e 2 XGG"],x:2480,y:700},

  {id:"modelos-completos",type:"condition",title:"Todos os modelos obrigatórios estão definidos?",text:"Decisão interna. Para camisa, colete e short, verificar cada produto separadamente. Ex.: '20 camisas dupla face + 20 shorts' ainda está incompleto porque falta o modelo do short. Abadá não exige Face Única/Dupla Face.",choices:["Sim","Não"],x:2180,y:900},
  {id:"perguntar-modelo",type:"ai",title:"Perguntar modelo que está faltando",text:"Para eu calcular corretamente, preciso saber o modelo do produto que ficou sem definição.\n\nVocê deseja Face Única ou Dupla Face?\nSe tiver dúvida, posso te mostrar a diferença com fotos.",choices:["Face Única","Dupla Face","Tenho dúvida"],x:2480,y:900},
  {id:"cliente-modelo",type:"customer",title:"Cliente responde o modelo",text:"O cliente pode clicar em um botão ou escrever livremente.",examples:["Face única","Dupla face","Quero dupla","Pode ser face única","Tenho dúvida"],x:2780,y:900},
  {id:"cliente-duvida-modelo",type:"customer",title:"Cliente tem dúvida sobre o produto",text:"Possíveis dúvidas sobre Face Única e Dupla Face.",examples:["Tenho dúvida","Qual a diferença da face única para dupla face?","Qual a diferença da camisa dupla face?","E o short dupla face?","Qual a diferença do colete dupla face?"],x:2780,y:1080},
  {id:"explicar-modelo",type:"ai",title:"Esclarecer diferença do produto",text:"Explicar de forma curta a diferença entre Face Única e Dupla Face especificamente para o produto perguntado. Enviar as mídias correspondentes com legenda clara, por exemplo 'Camisa Face Única' e 'Camisa Dupla Face'. Depois perguntar novamente qual modelo o cliente deseja.",choices:["Face Única","Dupla Face"],x:3080,y:1080},

  {id:"tamanhos",type:"condition",title:"Tamanhos foram informados?",text:"Decisão interna. Tamanhos NÃO são obrigatórios. Se o cliente já informou, registrar e considerar no orçamento. XG +R$8/un, XGG +R$16/un e Sob Medida +R$32/un. Se não informou, seguir normalmente sem perguntar tamanhos.",choices:["Sim","Não"],x:2780,y:760},
  {id:"confirmar",type:"ai",title:"Confirmar dados antes do PDF",text:"Gerar esta mensagem dinamicamente com os dados reais da conversa.\n\nExemplo sem tamanhos:\nPerfeito! Vou considerar:\n• 20 camisas (dupla face)\n• 20 shorts (face única)\n\nPosso gerar seu orçamento?\n\nSe os tamanhos tiverem sido informados, listar os tamanhos. Se não tiverem sido informados, NÃO mencionar 'P ao GG' nesta confirmação.",choices:["Sim, pode gerar","Quero alterar algo","Tenho uma dúvida"],x:3080,y:760},
  {id:"cliente-alterar",type:"customer",title:"Cliente quer alterar antes do PDF",text:"Possíveis alterações antes da geração do orçamento.",examples:["Quero alterar algo","Quero 30 camisas em vez de 20","Troca para face única","Quero tirar os shorts","Quero acrescentar 10 coletes"],x:3380,y:900},
  {id:"ajustar",type:"ai",title:"Entender e aplicar alteração",text:"Entender a alteração solicitada, atualizar os dados e voltar para a validação. Perguntar somente o que ficar faltando depois da alteração.",x:3680,y:900},

  {id:"pdf",type:"pdf",title:"Gerar e enviar orçamento PDF",text:"Gerar usando os produtos e preços reais do banco. Nome: Orcamento_{numero}_{cliente-ou-equipe}.pdf\n\nSe os tamanhos NÃO tiverem sido informados, incluir no PDF:\n\nOs valores desse orçamento consideram peças nos tamanhos P ao GG.\n\nCaso o pedido possua peças em tamanhos especiais, haverá o seguinte acréscimo:\n• XG: +R$8,00 por unidade\n• XGG: +R$16,00 por unidade\n• Sob Medida: +R$32,00 por unidade\n\nHavendo peças nesses tamanhos o orçamento sofrerá atualização.",x:3380,y:620},
  {id:"mensagem-pdf",type:"ai",title:"Mensagem após envio do orçamento",text:"Seu orçamento está pronto! 😊\n\nEstou enviando o PDF com todos os detalhes.\n\nQualquer dúvida é só me chamar. Caso aprove o orçamento, já posso transformar em Pedido, te enviar as condições de pagamento e te dizer a previsão de entrega do seu pedido.",x:3680,y:620},
  {id:"tag-negociacao",type:"label",title:"EM NEGOCIAÇÃO",text:"Alterar automaticamente de GERAR ORÇAMENTO para EM NEGOCIAÇÃO assim que o PDF for enviado.",x:3980,y:620},

  {id:"cliente-pos-pdf",type:"customer",title:"Resposta após receber PDF",text:"Possíveis mensagens do cliente",examples:["Pode aprovar","Orçamento aprovado","Fechado","Qual o PIX?","Me manda a chave PIX","Quero alterar o orçamento","Por enquanto vou deixar para depois","Qual o prazo de entrega?"],x:4280,y:560},
  {id:"pos-pdf",type:"condition",title:"O que o cliente decidiu?",text:"Decisão interna. Classificar a intenção após o envio do orçamento.",choices:["Aprovou","Pediu PIX","Quer alterar","Desistiu","Perguntou prazo","Sem resposta após período"],x:4580,y:560},
  {id:"alterar-pos-pdf",type:"ai",title:"Alterar orçamento enviado",text:"Entender a alteração solicitada, atualizar itens/valores, revalidar os dados obrigatórios, confirmar novamente e gerar um novo PDF atualizado.",x:4880,y:300},
  {id:"cancelado",type:"label",title:"CANCELADO",text:"Aplicar somente quando o cliente desistir claramente.",x:4880,y:480},
  {id:"aguardar-sem-resposta",type:"finish",title:"Aguardar cliente",text:"Não enviar novas mensagens automáticas. Manter EM NEGOCIAÇÃO. Este caminho só pode ser acionado por temporizador configurado, nunca como interpretação imediata de uma mensagem.",x:4880,y:660},

  {id:"converter-venda",type:"collect",title:"Converter orçamento em Pedido/Venda",text:"Ação do sistema: converter o orçamento aprovado em Pedido/Venda. Aprovação verbal ou pedido de PIX indicam intenção de fechar, mas ainda NÃO iniciam o layout.",x:4880,y:820},
  {id:"aguardando",type:"label",title:"AGUARDANDO PAGAMENTO",text:"Aplicar após a aprovação do orçamento / pedido de PIX. O layout ainda não começa.",x:5180,y:820},
  {id:"aprovacao-msg",type:"ai",title:"Confirmação da aprovação",text:"Ótimo! Vou transformar seu orçamento em Pedido, te enviar as condições de pagamento. Após a confirmação do pagamento, seu pedido seguirá para o Desenvolvimento do Layout. Em breve um de nossos atendentes irá falar com você para confirmar algumas informações.",x:5480,y:700},
  {id:"condicoes-pagamento",type:"ai",title:"Condições de pagamento",text:"Condições de pagamento:\n• 60% na aprovação do orçamento e 40% na entrega;\nou\n• Em até 3x sem juros no cartão de crédito.",x:5780,y:700},
  {id:"converter-venda-pix",type:"collect",title:"Converter orçamento em Pedido/Venda (PIX)",text:"Ação do sistema: cliente pediu PIX, portanto há intenção clara de fechar. Converter o orçamento em Pedido/Venda antes de enviar a chave.",x:4880,y:980},
  {id:"aguardando-pix",type:"label",title:"AGUARDANDO PAGAMENTO",text:"Aplicar antes de enviar o PIX. O layout ainda não começa.",x:5180,y:980},
  {id:"aprovacao-pix-msg",type:"ai",title:"Confirmação + condições antes do PIX",text:"Ótimo! Vou transformar seu orçamento em Pedido.\n\nCondições de pagamento:\n• 60% na aprovação do orçamento e 40% na entrega;\nou\n• Em até 3x sem juros no cartão de crédito.\n\nComo você solicitou o PIX, seguem os dados para pagamento.",x:5480,y:980},
  {id:"pix",type:"ai",title:"Enviar dados do PIX",text:"Seguem os dados para pagamento via PIX:\n\nChave PIX: 71 98831-3337\nNome: Sttaf Sport - Fábrica dos Coletes\nCNPJ: 52.261.915/0001-54\nBanco: Bradesco\n\nApós o pagamento, envie o comprovante por aqui com o texto \"comprovante\" para anexarmos ao seu pedido por gentileza.",x:5780,y:900},

  {id:"comprovante",type:"customer",title:"Cliente envia comprovante",text:"O cliente pode enviar imagem JPG/PNG, PDF ou uma mensagem acompanhando o comprovante.",examples:["comprovante","Segue o comprovante","Envio de JPG/PNG do comprovante","Envio de PDF do comprovante"],x:6080,y:820},
  {id:"validar-pagamento",type:"payment",title:"Ler e validar comprovante",text:"Identificar se o arquivo é comprovante, tentar extrair o valor e relacionar ao Pedido/Venda. O pagamento válido pode ser 60% ou outro valor previamente negociado com vendedor.",x:6380,y:820},
  {id:"pagamento-valido",type:"condition",title:"Pagamento validado com segurança?",text:"Decisão interna. Validar vínculo com o pedido, legibilidade e valor. Nunca confirmar pagamento quando houver dúvida.",choices:["Sim","Não / dúvida"],x:6680,y:820},
  {id:"pagamento-confirmado-msg",type:"ai",title:"Pagamento confirmado",text:"Pagamento confirmado! ✅\nSeu pedido foi atualizado e agora seguirá para a etapa de desenvolvimento do layout.\nEm breve, um de nossos atendentes continuará seu atendimento por aqui para confirmar as informações necessárias do pedido.",x:6980,y:720},
  {id:"pagamento-ok",type:"label",title:"LAYOUT EM DESENVOLVIMENTO",text:"Aplicar somente depois que existir pagamento confirmado/registrado no Pedido/Venda.",x:7280,y:720},
  {id:"pagamento-duvida",type:"human",title:"Pagamento exige conferência humana",text:"Se houver valor duvidoso, comprovante ilegível, pagamento sem identificação ou valor diferente do esperado sem negociação registrada: manter AGUARDANDO PAGAMENTO e adicionar ATENDIMENTO HUMANIZADO.",x:6980,y:940},
  {id:"pagamento-manual",type:"payment",title:"Pagamento registrado pelo vendedor",text:"Entrada alternativa: se um vendedor registrar manualmente um pagamento válido no Pedido/Venda, seguir pela mesma confirmação e então mudar para LAYOUT EM DESENVOLVIMENTO.",x:6380,y:1040},

  {id:"cliente-reposicao",type:"customer",title:"Cliente pede reposição",text:"Possíveis mensagens do cliente",examples:["Preciso de uma reposição","Quero repor uma camisa","Preciso de 1 unidade do material antigo"],x:980,y:1180},
  {id:"tag-reposicao",type:"label",title:"REPOSIÇÃO",text:"Adicionar etiqueta REPOSIÇÃO.",x:1280,y:1180},
  {id:"reposicao",type:"ai",title:"Localizar pedido anterior",text:"Certo! Para localizar seu pedido anterior, me informe algumas dessas informações:\n1. Nome da equipe/baba/empresa\n2. Número do pedido\n\nCom essas informações vou buscar seu pedido anterior e você me confirma as informações, vou gerar o novo orçamento e te enviar o PDF.\n\nSe eu não localizar o seu pedido ou houver dúvidas, vou passar para um de nossos atendentes.",x:1580,y:1160},
  {id:"cliente-dados-reposicao",type:"customer",title:"Cliente informa dados da reposição",text:"O cliente pode informar o nome da equipe/baba/empresa, número do pedido ou ambos.",examples:["Baba Nova Bahia","Pedido 3005","Nova Bahia, pedido 3005"],x:1880,y:1160},
  {id:"buscar-reposicao",type:"collect",title:"Buscar pedido anterior",text:"Ação do sistema: pesquisar o pedido anterior usando os dados informados.",x:2180,y:1160},
  {id:"reposicao-encontrou",type:"condition",title:"Pedido anterior localizado?",text:"Decisão interna. Se localizar, mostrar os dados encontrados para confirmação. Se não localizar ou houver dúvida, encaminhar para humano mantendo a etiqueta REPOSIÇÃO.",choices:["Localizado","Não localizado / dúvida"],x:2480,y:1160},
  {id:"confirmar-reposicao",type:"ai",title:"Confirmar dados da reposição",text:"Encontrei o pedido anterior. Vou te mostrar as informações localizadas para você confirmar o produto/modelo que deseja repor e a quantidade. Após a confirmação, seguimos para o orçamento.",choices:["Confirmar e orçar","Quero alterar informações"],x:2780,y:1240},
  {id:"humano",type:"human",title:"ATENDIMENTO HUMANIZADO",text:"Adicionar quando o cliente pedir atendente, quando a IA não conseguir continuar com segurança, em urgência/exceção ou quando houver validação manual necessária. Quando este caminho for ativado, a IA deve parar de responder até o atendimento humano ser encerrado.",x:3080,y:1320},

  {id:"cliente-prazo",type:"customer",title:"Cliente pergunta prazo",text:"Esta intenção pode aparecer em qualquer etapa da conversa.",examples:["Qual o prazo de entrega?","Quanto tempo demora?","Quando fica pronto?","Consegue entregar antes?","Preciso para sábado"],x:4280,y:1120},
  {id:"prazo",type:"condition",title:"Prazo normal ou urgência?",text:"Decisão interna. Nunca informar data específica de entrega.",choices:["Prazo normal","Urgência / antecipação"],x:4580,y:1120},
  {id:"prazo-normal",type:"ai",title:"Resposta padrão de prazo",text:"Nosso prazo padrão de produção é de 8 dias úteis, contados a partir da aprovação do layout.",x:4880,y:1060},
  {id:"prazo-urgente",type:"human",title:"Pedido de urgência",text:"Vou encaminhar sua solicitação para um de nossos atendentes verificar a possibilidade de antecipação do prazo.",x:4880,y:1240},

  {id:"regras-globais",type:"condition",title:"INTENÇÕES GLOBAIS",text:"Regra transversal do motor: em QUALQUER etapa, antes de continuar o fluxo atual, identificar se a mensagem é: pedido de atendente, pergunta de prazo, urgência ou dúvida sobre produto. Responder/encaminhar e, quando aplicável, retornar ao ponto em que a conversa estava.",choices:["Falar com atendente","Pergunta de prazo","Urgência","Dúvida de produto"],x:3980,y:1320}
];

const edgesV5:FlowEdge[]=[
  {id:"e1",from:"inicio",to:"cliente-inicial",sourceHandle:"__default"},
  {id:"e2",from:"cliente-inicial",to:"boas-vindas",sourceHandle:"__default"},
  {id:"e3",from:"boas-vindas",to:"cliente-ver-produtos",label:"Ver produtos",sourceHandle:"Ver produtos"},
  {id:"e4",from:"boas-vindas",to:"cliente-orcamento",label:"Quero um orçamento",sourceHandle:"Quero um orçamento"},
  {id:"e5",from:"boas-vindas",to:"cliente-reposicao",label:"Preciso de reposição",sourceHandle:"Preciso de reposição"},
  {id:"e6",from:"boas-vindas",to:"humano",label:"Falar com atendente",sourceHandle:"Falar com atendente"},

  {id:"e10",from:"cliente-ver-produtos",to:"escolher-categoria",sourceHandle:"__default"},
  {id:"e11",from:"escolher-categoria",to:"catalogo-camisa",label:"Camisa",sourceHandle:"Camisa"},
  {id:"e12",from:"escolher-categoria",to:"catalogo-colete",label:"Colete",sourceHandle:"Colete"},
  {id:"e13",from:"escolher-categoria",to:"catalogo-short",label:"Short",sourceHandle:"Short"},
  {id:"e14",from:"escolher-categoria",to:"catalogo-abada",label:"Abadá",sourceHandle:"Abadá"},
  {id:"e15",from:"escolher-categoria",to:"catalogo-completo",label:"Ver catálogo completo",sourceHandle:"Ver catálogo completo"},
  {id:"e16",from:"catalogo-camisa",to:"cliente-pos-catalogo",sourceHandle:"__default"},
  {id:"e17",from:"catalogo-colete",to:"cliente-pos-catalogo",sourceHandle:"__default"},
  {id:"e18",from:"catalogo-short",to:"cliente-pos-catalogo",sourceHandle:"__default"},
  {id:"e19",from:"catalogo-abada",to:"cliente-pos-catalogo",sourceHandle:"__default"},
  {id:"e20",from:"catalogo-completo",to:"cliente-pos-catalogo",sourceHandle:"__default"},
  {id:"e21",from:"cliente-pos-catalogo",to:"pos-catalogo",sourceHandle:"__default"},
  {id:"e22",from:"pos-catalogo",to:"tag-gerar",label:"Quero orçamento",sourceHandle:"Quero orçamento"},
  {id:"e23",from:"pos-catalogo",to:"cliente-duvida-modelo",label:"Dúvida de produto",sourceHandle:"Dúvida de produto"},
  {id:"e24",from:"pos-catalogo",to:"escolher-categoria",label:"Ver outro produto",sourceHandle:"Ver outro produto"},
  {id:"e25",from:"pos-catalogo",to:"humano",label:"Falar com atendente",sourceHandle:"Falar com atendente"},

  {id:"e30",from:"cliente-orcamento",to:"tag-gerar",sourceHandle:"__default"},
  {id:"e31",from:"tag-gerar",to:"coleta",sourceHandle:"__default"},
  {id:"e32",from:"coleta",to:"dados-minimos",sourceHandle:"__default"},
  {id:"e33",from:"dados-minimos",to:"modelos-completos",label:"Sim",sourceHandle:"Sim"},
  {id:"e34",from:"dados-minimos",to:"perguntar-faltantes",label:"Não",sourceHandle:"Não"},
  {id:"e35",from:"perguntar-faltantes",to:"cliente-informa-dados",sourceHandle:"__default"},
  {id:"e36",from:"cliente-informa-dados",to:"coleta",sourceHandle:"__default"},

  {id:"e40",from:"modelos-completos",to:"tamanhos",label:"Sim",sourceHandle:"Sim"},
  {id:"e41",from:"modelos-completos",to:"perguntar-modelo",label:"Não",sourceHandle:"Não"},
  {id:"e42",from:"perguntar-modelo",to:"cliente-modelo",label:"Face Única",sourceHandle:"Face Única"},
  {id:"e43",from:"perguntar-modelo",to:"cliente-modelo",label:"Dupla Face",sourceHandle:"Dupla Face"},
  {id:"e44",from:"perguntar-modelo",to:"cliente-duvida-modelo",label:"Tenho dúvida",sourceHandle:"Tenho dúvida"},
  {id:"e45",from:"cliente-modelo",to:"coleta",sourceHandle:"__default"},
  {id:"e46",from:"cliente-duvida-modelo",to:"explicar-modelo",sourceHandle:"__default"},
  {id:"e47",from:"explicar-modelo",to:"cliente-modelo",label:"Face Única",sourceHandle:"Face Única"},
  {id:"e48",from:"explicar-modelo",to:"cliente-modelo",label:"Dupla Face",sourceHandle:"Dupla Face"},

  {id:"e50",from:"tamanhos",to:"confirmar",label:"Sim",sourceHandle:"Sim"},
  {id:"e51",from:"tamanhos",to:"confirmar",label:"Não",sourceHandle:"Não"},
  {id:"e52",from:"confirmar",to:"pdf",label:"Sim, pode gerar",sourceHandle:"Sim, pode gerar"},
  {id:"e53",from:"confirmar",to:"cliente-alterar",label:"Quero alterar algo",sourceHandle:"Quero alterar algo"},
  {id:"e54",from:"confirmar",to:"cliente-duvida-modelo",label:"Tenho uma dúvida",sourceHandle:"Tenho uma dúvida"},
  {id:"e55",from:"cliente-alterar",to:"ajustar",sourceHandle:"__default"},
  {id:"e56",from:"ajustar",to:"coleta",sourceHandle:"__default"},

  {id:"e60",from:"pdf",to:"mensagem-pdf",sourceHandle:"__default"},
  {id:"e61",from:"mensagem-pdf",to:"tag-negociacao",sourceHandle:"__default"},
  {id:"e62",from:"tag-negociacao",to:"cliente-pos-pdf",sourceHandle:"__default"},
  {id:"e63",from:"cliente-pos-pdf",to:"pos-pdf",sourceHandle:"__default"},
  {id:"e64",from:"pos-pdf",to:"converter-venda",label:"Aprovou",sourceHandle:"Aprovou"},
  {id:"e65",from:"pos-pdf",to:"converter-venda-pix",label:"Pediu PIX",sourceHandle:"Pediu PIX"},
  {id:"e66",from:"pos-pdf",to:"alterar-pos-pdf",label:"Quer alterar",sourceHandle:"Quer alterar"},
  {id:"e67",from:"pos-pdf",to:"cancelado",label:"Desistiu",sourceHandle:"Desistiu"},
  {id:"e68",from:"pos-pdf",to:"cliente-prazo",label:"Perguntou prazo",sourceHandle:"Perguntou prazo"},
  {id:"e69",from:"pos-pdf",to:"aguardar-sem-resposta",label:"Sem resposta após período",sourceHandle:"Sem resposta após período"},
  {id:"e70",from:"alterar-pos-pdf",to:"coleta",sourceHandle:"__default"},

  {id:"e80",from:"converter-venda",to:"aguardando",sourceHandle:"__default"},
  {id:"e81",from:"aguardando",to:"aprovacao-msg",sourceHandle:"__default"},
  {id:"e82",from:"aprovacao-msg",to:"condicoes-pagamento",sourceHandle:"__default"},
  {id:"e83",from:"condicoes-pagamento",to:"comprovante",sourceHandle:"__default"},
  {id:"e84",from:"pix",to:"comprovante",sourceHandle:"__default"},
  {id:"e85",from:"converter-venda-pix",to:"aguardando-pix",sourceHandle:"__default"},
  {id:"e86",from:"aguardando-pix",to:"aprovacao-pix-msg",sourceHandle:"__default"},
  {id:"e87",from:"aprovacao-pix-msg",to:"pix",sourceHandle:"__default"},

  {id:"e90",from:"comprovante",to:"validar-pagamento",sourceHandle:"__default"},
  {id:"e91",from:"validar-pagamento",to:"pagamento-valido",sourceHandle:"__default"},
  {id:"e92",from:"pagamento-valido",to:"pagamento-confirmado-msg",label:"Sim",sourceHandle:"Sim"},
  {id:"e93",from:"pagamento-valido",to:"pagamento-duvida",label:"Não / dúvida",sourceHandle:"Não / dúvida"},
  {id:"e94",from:"pagamento-confirmado-msg",to:"pagamento-ok",sourceHandle:"__default"},
  {id:"e95",from:"pagamento-manual",to:"pagamento-confirmado-msg",sourceHandle:"__default"},

  {id:"e100",from:"cliente-reposicao",to:"tag-reposicao",sourceHandle:"__default"},
  {id:"e101",from:"tag-reposicao",to:"reposicao",sourceHandle:"__default"},
  {id:"e102",from:"reposicao",to:"cliente-dados-reposicao",sourceHandle:"__default"},
  {id:"e103",from:"cliente-dados-reposicao",to:"buscar-reposicao",sourceHandle:"__default"},
  {id:"e104",from:"buscar-reposicao",to:"reposicao-encontrou",sourceHandle:"__default"},
  {id:"e105",from:"reposicao-encontrou",to:"confirmar-reposicao",label:"Localizado",sourceHandle:"Localizado"},
  {id:"e106",from:"reposicao-encontrou",to:"humano",label:"Não localizado / dúvida",sourceHandle:"Não localizado / dúvida"},
  {id:"e107",from:"confirmar-reposicao",to:"tag-gerar",label:"Confirmar e orçar",sourceHandle:"Confirmar e orçar"},
  {id:"e108",from:"confirmar-reposicao",to:"cliente-dados-reposicao",label:"Quero alterar informações",sourceHandle:"Quero alterar informações"},

  {id:"e110",from:"cliente-prazo",to:"prazo",sourceHandle:"__default"},
  {id:"e111",from:"prazo",to:"prazo-normal",label:"Prazo normal",sourceHandle:"Prazo normal"},
  {id:"e112",from:"prazo",to:"prazo-urgente",label:"Urgência / antecipação",sourceHandle:"Urgência / antecipação"},

  {id:"e120",from:"regras-globais",to:"humano",label:"Falar com atendente",sourceHandle:"Falar com atendente"},
  {id:"e121",from:"regras-globais",to:"cliente-prazo",label:"Pergunta de prazo",sourceHandle:"Pergunta de prazo"},
  {id:"e122",from:"regras-globais",to:"prazo-urgente",label:"Urgência",sourceHandle:"Urgência"},
  {id:"e123",from:"regras-globais",to:"cliente-duvida-modelo",label:"Dúvida de produto",sourceHandle:"Dúvida de produto"}
];

const fluxoPadrao={version:FLOW_TEMPLATE_VERSION,nodes:nodesV5,edges:edgesV5};

function migrateToV5(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return fluxoPadrao;
  if(Number(draft.version||0)>=FLOW_TEMPLATE_VERSION)return draft;

  const oldById=new Map<string,any>(draft.nodes.map((n:any)=>[String(n.id),n]));
  const templateById=new Map(nodesV5.map(n=>[n.id,n]));
  const nodes:FlowNode[]=[];

  // Mantém posição do usuário para nós existentes, mas atualiza conteúdo/regras dos nós oficiais.
  for(const t of nodesV5){
    const old=oldById.get(t.id);
    nodes.push(old?{...t,x:Number(old.x??t.x),y:Number(old.y??t.y)}:t);
  }

  // Preserva blocos extras criados manualmente pelo usuário.
  for(const old of draft.nodes){
    if(!templateById.has(String(old.id)))nodes.push(old);
  }

  // O fluxo oficial é reconstruído com conexões corretas; conexões extras manuais entre blocos extras são preservadas.
  const officialIds=new Set(nodesV5.map(n=>n.id));
  const extraEdges=(draft.edges as any[]).filter(e=>!officialIds.has(String(e.from))||!officialIds.has(String(e.to)));
  const edges=[...edgesV5,...extraEdges];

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
  const migrado=vazio?fluxoPadrao:migrateToV5(draft);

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
