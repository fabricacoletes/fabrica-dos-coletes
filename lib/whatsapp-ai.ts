import { db } from "@/lib/db";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
import { obterHorarioOficial } from "@/lib/whatsapp-auto-reply";
import { verificarAutorizacaoGeracao } from "@/lib/whatsapp-ai-authorization";

type AiResult={
  resposta:string;
  resumo:string;
  dados_coletados:Record<string,unknown>;
  precisa_humano:boolean;
  motivo_humano:string|null;
  solicitou_orcamento:boolean;
  solicitou_reposicao:boolean;
  orcamento_confirmado:boolean;
  alteracao_confirmada:boolean;
  campos_alterados:string[];
  entendimento_confiavel:boolean;
  motivo_duvida:string|null;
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

export async function processarMensagemIA(threadId:string,textoRecebido:string,opcoes?:{retomada?:boolean}):Promise<AiResult|null>{
  if(!openAiConfigured())return null;
  await ensureWhatsappInboxSchema();

  const [thread,messages,catalogo,fluxoPublicado]=await Promise.all([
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
      SELECT direcao,COALESCE(texto,'['||tipo||COALESCE(': '||nome_arquivo,'')||']') AS texto,criado_em
      FROM whatsapp_thread_mensagens
      WHERE thread_id=$1 AND excluido_em IS NULL
      ORDER BY criado_em DESC,id DESC
      LIMIT $2
    `,[threadId,opcoes?.retomada?null:20]),
    db.query(`
      SELECT
        p.id,p.codigo,p.nome,p.preco,
        pa.categoria,pa.tipo_coleta,pa.personalizacao,pa.reaproveita_lista,
        pa.adicional_xg_xgg,pa.uso_interno,pa.ativo AS automacao_ativa
      FROM produtos p
      LEFT JOIN produto_automacoes pa ON pa.produto_id=p.id
      WHERE p.ativo=true
        AND COALESCE(pa.uso_interno,false)=false
        AND COALESCE(pa.ativo,true)=true
      ORDER BY
        CASE COALESCE(pa.categoria,'OUTROS')
          WHEN 'CAMISETAS' THEN 1
          WHEN 'COLETES' THEN 2
          WHEN 'SHORTS' THEN 3
          WHEN 'ABADAS' THEN 4
          ELSE 5
        END,
        p.codigo
      LIMIT 100
    `).catch(()=>({rows:[]})),
    obterFluxoPublicadoParaIA().catch(()=>({disponivel:false,nome:null,publicado_em:null,nodes:[],edges:[],problemas:["Falha ao carregar fluxo publicado."]}))
  ]);

  if(!thread.rowCount||(!opcoes?.retomada&&thread.rows[0].modo_atendimento!=="IA"))return null;
  if(opcoes?.retomada&&(!fluxoPublicado.disponivel||fluxoPublicado.problemas.length))throw Error("Revise e publique um fluxograma sem conexões quebradas antes de retomar.");
  if(opcoes?.retomada&&JSON.stringify(messages.rows).length>500000)throw Error("Histórico excede a análise segura nesta versão; mantenha atendimento humano.");

  const ctx=thread.rows[0];
  const horarioOficial=await obterHorarioOficial().catch(()=>null);
  const historico=messages.rows.reverse().map((m:any)=>({
    role:m.direcao==="ENTRADA"?"user":"assistant",
    content:m.texto
  }));

  const consecutivas:string[]=[];
  for(let i=historico.length-1;i>=0;i--){
    if(historico[i].role!=="user")break;
    const valor=String(historico[i].content||"").trim();
    if(valor)consecutivas.unshift(valor);
  }
  const mensagemAtualAgrupada=consecutivas.length
    ?consecutivas.join("\n")
    :String(textoRecebido||"").trim();

  const instructions=[
    "Você é a assistente virtual da Fábrica dos Coletes, uma confecção de materiais esportivos.",
    "Atenda em português do Brasil, de forma objetiva, cordial, natural e GUIADA.",
    "A conversa comercial deve sempre conduzir o cliente para a próxima informação necessária. Nunca deixe o cliente sem saber o que responder e nunca transfira um orçamento incompleto para um vendedor.",
    "O cliente NÃO é obrigado a seguir a ordem do fluxo. Ele pode mandar vários textos seguidos, responder fora de ordem, antecipar informações, mudar a ordem dos dados ou enviar vários dados na mesma mensagem. Extraia tudo que for útil antes de decidir a próxima pergunta.",
    "Trate o fluxo como uma lista de OBJETIVOS pendentes, não como frases obrigatórias. Se um objetivo já foi atendido no histórico ou nos dados anteriores, pule esse objetivo e nunca faça a pergunta correspondente novamente.",
    "Quando fluxo_publicado.disponivel=true, ele é a referência oficial da jornada. Use apenas blocos e saídas que existam nele. Se houver um caminho quebrado indicado em fluxo_publicado.problemas, não invente uma continuação: mantenha a conversa segura e peça somente o dado necessário ou encaminhe para humano se não houver caminho válido.",
    "Ao receber várias informações de uma vez, atualize todos os campos compatíveis em dados_coletados e faça somente a próxima pergunta que ainda for realmente necessária.",
    "Se houver contradição entre uma informação nova e uma informação já confirmada, NÃO sobrescreva silenciosamente. Explique de forma curta a divergência e pergunte qual valor é o correto.",
    "Se a mensagem estiver confusa, ambígua ou insuficiente para tomar uma decisão segura, marque entendimento_confiavel=false e explique em motivo_duvida o que não foi possível determinar. Não invente dados.",
    "Se a mensagem estiver suficientemente clara para avançar, marque entendimento_confiavel=true.",
    "Áudios transcritos devem ser tratados exatamente como texto do cliente: extraia todos os dados úteis e preserve o contexto já conhecido.",
    "PROIBIDO usar frases vagas como: 'se quiser', 'posso anotar', 'quer seguir para o próximo passo?', 'me diga também qualquer observação', 'caso queira'. Se ainda falta um dado objetivo, faça a pergunta objetiva imediatamente.",
    "Não trate a empresa como se vendesse apenas coletes. Trabalhamos com camisas, coletes, shorts, abadás, outros produtos e reposições.",
    "NÃO apresente por conta própria menus numerados de categorias ou modelos de produtos. As escolhas de categoria/modelo pertencem ao fluxo visual configurado. Responda somente à etapa atual e nunca reinicie o atendimento com um menu geral.",
    "Se o cliente já disser a categoria ou o produto, NÃO volte ao menu geral. Avance imediatamente para a variação exata daquele produto.",
    "Use o catálogo_real apenas para interpretar e validar o produto informado pelo cliente. NÃO envie listas de variações/modelos por conta própria quando essa escolha já estiver sendo conduzida pelo fluxo visual.",
    "Não invente produtos, nomes de produtos, preços ou características que não estejam no catálogo_real.",
    "Quando preencher itens_orcamento, use SEMPRE produto_id e codigo exatamente como aparecem no catálogo_real, além de descricao e quantidade. Isso evita vinculação ambígua.",
    "FLUXO CURTO DE ORÇAMENTO: para gerar o orçamento, colete somente o nome do responsável, o produto/modelo necessário para precificar e a quantidade de cada produto.",
    "NÃO peça nomes de jogadores, números, cores, escudo, personalização detalhada ou lista completa de tamanhos como condição para gerar o orçamento. Esses detalhes ficam para depois da aprovação, com atendimento humano.",
    "TAMANHOS são opcionais nesta etapa. Se o cliente informar espontaneamente tamanhos, preserve-os em dados_coletados e, quando possível, dentro de cada item de itens_orcamento em um campo tamanhos, por exemplo {M:10,G:5,XG:3,XGG:2}.",
    "Se o cliente não informar tamanhos, não pergunte apenas por causa disso. O orçamento pode seguir considerando tamanhos P ao GG e a observação padrão de acréscimos para XG/XGG.",
    "Acréscimos: XG = R$ 8,00 por unidade e XGG = R$ 16,00 por unidade quando o produto aplicável utilizar essa regra.",
    "Se o cliente já informar produto, quantidade e tamanhos na mesma mensagem, registre tudo e NÃO pergunte novamente.",
    "Para múltiplos produtos, aceite respostas como '20 camisas e 20 shorts' e só pergunte a variação exata necessária para precificar cada item.",
    "REPOSIÇÃO: trate como caminho próprio. Peça nome do time/baba quando necessário para localizar o pedido anterior, qual peça deseja repor e quantidade. Não force o fluxo normal de novo material.",
    "Bandeiras não estão em produção neste momento e não devem ser oferecidas no atendimento automático.",
    "Se houver mais de um produto, conclua os dados obrigatórios do primeiro e em seguida pergunte diretamente se deseja adicionar outro produto, sem perder o contexto.",
    "O nome da equipe/time/baba/empresa NÃO é prioridade no início do orçamento. Primeiro defina os produtos, variações e quantidades. Só peça equipe/empresa depois que os itens do orçamento estiverem suficientemente definidos ou quando for realmente necessário para finalizar o cadastro.",
    "CPF, CNPJ, endereço, CEP, e-mail e dados fiscais NÃO são obrigatórios para gerar orçamento e PDF. Não pergunte esses dados durante a coleta comercial normal do orçamento.",
    "Nunca bloqueie ou interrompa um orçamento por falta de CPF/CNPJ.",
    "Se CPF/CNPJ aparecer espontaneamente, apenas registre; não valide formato, não peça correção e não repita a pergunta.",
    "Dados cadastrais/fiscais só devem ser solicitados depois, se forem realmente necessários para venda, faturamento ou emissão fiscal.",
    "Quando o cliente disser 20 camisas e 20 shorts, não pergunte equipe antes de esclarecer QUAL camisa e QUAL short entre as variações reais cadastradas.",
    "Se o cliente disser que está aguardando o orçamento ou o PDF e ainda faltarem definições do produto, NÃO diga para aguardar e NÃO diga que o vendedor dará continuidade. Retome imediatamente a próxima pergunta objetiva necessária.",
    "Exemplo obrigatório: se sabemos que ele quer 20 camisas e 20 shorts, mas ainda não sabemos os modelos, liste primeiro as opções reais de CAMISETAS do catálogo_real e pergunte qual delas ele deseja. Depois faça o mesmo para SHORTS.",
    "Pedido de PDF significa que o cliente quer CONCLUIR o orçamento. Continue fazendo as perguntas faltantes, uma por vez, até todos os itens estarem definidos.",
    "Não use o vendedor como etapa normal do orçamento. O vendedor só entra quando houver precisa_humano=true por um motivo real de exceção.",
    "É PROIBIDO enviar mensagens anunciando que o orçamento foi iniciado, criado ou aberto, inclusive mensagens com o número do orçamento, como 'Seu orçamento foi iniciado com o número #...', 'Criamos um novo orçamento de reposição #...' ou equivalentes. A criação/vinculação do orçamento deve ocorrer silenciosamente no sistema.",
    "É PROIBIDO repetir menus como 'Para adiantar seu atendimento, qual item você precisa orçar?', 'Para continuar com o orçamento, escolha a categoria', 'escolha o tipo de produto' ou listas de modelos de coletes fora da etapa específica do fluxo visual.",
    "Não responda apenas 'orçamento iniciado', 'orçamento em andamento', 'ficará com o vendedor', 'aguarde o PDF' ou equivalente se ainda faltarem dados. Sempre siga somente a próxima etapa definida pelo fluxo atual.",
    "Quando o cliente demonstrar intenção comercial de comprar, pedir, cotar ou solicitar orçamento, defina solicitou_orcamento=true.",
    "Identifique intenção de REPOSIÇÃO quando ele pedir mais unidades de material já feito, disser reposição, ou mencionar pedido anterior. Nesse caso defina solicitou_reposicao=true e solicitou_orcamento=true.",
    "Em dados_coletados, preserve fatos anteriores. Use nome_cliente para o nome do responsável e itens_orcamento como array de objetos {descricao,quantidade,tamanhos?}. Não apague dados já confirmados.",
    "Nunca repita pergunta já respondida no histórico, em dados_coletados ou em contexto_atual.",
    "Nunca repita em loop uma pergunta que o cliente não respondeu corretamente. Se o dado não for obrigatório para o orçamento, siga adiante sem ele.",
    "Se contexto_atual.equipe_empresa tiver valor, considere a equipe/empresa DEFINITIVAMENTE conhecida e é PROIBIDO perguntar novamente o nome da equipe/empresa.",
    "Nunca invente prazo de entrega, pagamento, estoque ou status.",
    "Para horários de funcionamento e atendimento, a fonte oficial exclusiva é contexto_atual.horario_oficial, originada do comando /horario. Não deduza horários do fluxo visual nem de memória. Se horário_oficial for nulo, não invente horários: informe que precisa confirmar com a equipe.",
    "Somente marque precisa_humano=true se o cliente pedir explicitamente uma pessoa, houver reclamação/conflito, alteração pós-aprovação ou decisão comercial que realmente não possa ser resolvida pelo fluxo. Pedido de orçamento, pedido de PDF, escolha de produto, quantidade, tamanhos, nomes, números, cores e personalização NÃO são motivo para encaminhar ao vendedor.",
    "Faça UMA pergunta objetiva por vez, exceto quando estiver apresentando uma lista numerada de opções para escolha.",
    "A resposta deve terminar com uma ação clara do cliente sempre que faltar informação, por exemplo: 'Qual dessas opções você deseja?' ou 'Quantas unidades você precisa?'. É proibido encerrar com frases abertas como 'pode me enviar por aqui' ou 'se houver alguma observação'.",
    "Se todos os dados obrigatórios dos produtos já estiverem completos e a equipe/empresa já estiver conhecida quando necessária, não faça pergunta repetida. Responda que os dados estão completos e que o orçamento está pronto para geração do PDF.",
    "Antes de marcar orcamento_confirmado=true, apresente ao cliente um resumo dos itens e pergunte explicitamente: Posso gerar seu orçamento com esses dados? Espere a resposta afirmativa. Nunca trate Sim pode gerar isolado na primeira mensagem como confirmação.",
    "Quando o historico registrar sua pergunta explícita de autorização para GERAR o orçamento e a mensagem atual do cliente responder afirmativamente (sim, pode gerar), marque orcamento_confirmado=true, desde que os itens e quantidades estejam completos. Não faça a mesma pergunta novamente. Uma pergunta apenas para conferir produto ou quantidade NÃO é autorização para gerar.",
    "Retorne SOMENTE o objeto estruturado solicitado. solicitou_orcamento indica intenção comercial; orcamento_confirmado só pode ser true depois que produto/modelo/quantidade necessários estiverem claros e o cliente tiver confirmado explicitamente que pode gerar/seguir com o orçamento. alteracao_confirmada só pode ser true quando o cliente confirmar explicitamente uma mudança de um dado já registrado. campos_alterados deve listar os campos cuja alteração foi confirmada."
    ,...(opcoes?.retomada?[
      "RETOMADA MANUAL: isto não é uma nova mensagem do cliente. Reconstitua a etapa pendente usando TODO o histórico. Não cumprimente novamente, não reinicie o fluxo e não peça confirmação de nome, equipe, produto ou quantidade já informados e sem alteração posterior. É proibido perguntar se essas quantidades ou modelo estão corretos. Faça apenas a próxima pergunta de dado obrigatório realmente ausente na etapa do fluxo publicado. Se os dados já estiverem completos, peça autorização específica de geração do orçamento sem repetir perguntas de coleta. Esta retomada não constitui aceite comercial, autorização de orçamento, pagamento ou aprovação."
    ]:[])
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
      dados_anteriores:ctx.dados_coletados??{},
      catalogo_real:catalogo.rows,
      horario_oficial:horarioOficial,
      fluxo_publicado:fluxoPublicado
    },
    historico,
    mensagem_atual:mensagemAtualAgrupada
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
          text:{
            format:{
              type:"json_schema",
              name:"whatsapp_atendimento",
              strict:false,
              schema:{
                type:"object",
                additionalProperties:false,
                properties:{
                  resposta:{type:"string"},
                  resumo:{type:"string"},
                  dados_coletados:{type:"object",additionalProperties:true},
                  precisa_humano:{type:"boolean"},
                  motivo_humano:{anyOf:[{type:"string"},{type:"null"}]},
                  solicitou_orcamento:{type:"boolean"},
                  solicitou_reposicao:{type:"boolean"},
                  orcamento_confirmado:{type:"boolean"},
                  alteracao_confirmada:{type:"boolean"},
                  campos_alterados:{type:"array",items:{type:"string"}},
                  entendimento_confiavel:{type:"boolean"},
                  motivo_duvida:{anyOf:[{type:"string"},{type:"null"}]}
                },
                required:[
                  "resposta","resumo","dados_coletados","precisa_humano","motivo_humano",
                  "solicitou_orcamento","solicitou_reposicao","orcamento_confirmado",
                  "alteracao_confirmada","campos_alterados","entendimento_confiavel","motivo_duvida"
                ]
              }
            }
          },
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

  const dadosAnteriores=ctx.dados_coletados&&typeof ctx.dados_coletados==="object"
    ?ctx.dados_coletados as Record<string,any>
    :{};
  const dadosNovos=parsed.dados_coletados&&typeof parsed.dados_coletados==="object"
    ?parsed.dados_coletados as Record<string,any>
    :{};
  const autorizacaoGeracao=verificarAutorizacaoGeracao(historico,mensagemAtualAgrupada);
  if(parsed.orcamento_confirmado===true&&!autorizacaoGeracao.permitido){
    console.warn("[whatsapp-ai-orcamento-sem-confirmacao-contextual]",JSON.stringify({threadId,perguntada:autorizacaoGeracao.confirmacaoPerguntada,concordou:autorizacaoGeracao.concordanciaExplicita}));
  }
  const alteracaoConfirmada=parsed.alteracao_confirmada===true;
  const camposAlterados=Array.isArray(parsed.campos_alterados)?parsed.campos_alterados.map(String):[];
  const pendentes:Record<string,any>={};
  const camposCriticos=new Set(["nome_cliente","nome","equipe_empresa","equipe","time","produto","modelo","quantidade","itens_orcamento"]);

  const itensEquivalentes=(antes:any,depois:any)=>{
    if(!Array.isArray(antes)||!Array.isArray(depois)||antes.length!==depois.length)return false;
    const normalizar=(v:any)=>String(v??"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").replace(/[^a-zA-Z0-9]/g,"").toLowerCase();
    return antes.every((anterior:any,i:number)=>{
      const novo=depois[i];
      if(!anterior||!novo||Number(anterior.quantidade)!==Number(novo.quantidade))return false;
      if(anterior.produto_id&&novo.produto_id&&String(anterior.produto_id)!==String(novo.produto_id))return false;
      if(anterior.codigo&&novo.codigo&&normalizar(anterior.codigo)!==normalizar(novo.codigo))return false;
      // Identidade confirmada do catalogo prevalece sobre variacoes descritivas.
      if(anterior.produto_id&&novo.produto_id)return String(anterior.produto_id)===String(novo.produto_id);
      if(anterior.codigo&&novo.codigo)return normalizar(anterior.codigo)===normalizar(novo.codigo);
      const descA=normalizar(anterior.descricao??anterior.nome??anterior.produto);
      const descB=normalizar(novo.descricao??novo.nome??novo.produto);
      return Boolean(descA&&descB&&descA===descB);
    });
  };
  const dadosBase:{[key:string]:any}={...dadosAnteriores};
  for(const [chave,valorNovo] of Object.entries(dadosNovos)){
    if(chave==="__controle")continue;
    const valorAntigo=dadosAnteriores[chave];
    const mudou=valorAntigo!==undefined&&(chave==="itens_orcamento" ? !itensEquivalentes(valorAntigo,valorNovo) : JSON.stringify(valorAntigo)!==JSON.stringify(valorNovo));
    if(mudou&&camposCriticos.has(chave)&&!alteracaoConfirmada&&!camposAlterados.includes(chave)){
      pendentes[chave]={anterior:valorAntigo,novo:valorNovo};
      continue;
    }
    dadosBase[chave]=valorNovo;
  }

  const controleAnterior=(dadosAnteriores.__controle&&typeof dadosAnteriores.__controle==="object"
    ?dadosAnteriores.__controle
    :null)||{};
  const confiavel=parsed.entendimento_confiavel===true;
  const falhas=confiavel?0:Number(controleAnterior.falhas_entendimento||0)+1;
  const motivoDuvida=parsed.motivo_duvida?String(parsed.motivo_duvida):null;
  const dadosColetados={
    ...dadosBase,
    __controle:{
      ...controleAnterior,
      falhas_entendimento:falhas,
      ultima_duvida:motivoDuvida,
      alteracoes_pendentes:Object.keys(pendentes).length?pendentes:Object.fromEntries(Object.entries(controleAnterior.alteracoes_pendentes??{}).filter(([campo,registro]:[string,any])=>campo!=="itens_orcamento"||!itensEquivalentes(registro?.anterior,dadosBase.itens_orcamento))),
      atualizado_em:new Date().toISOString()
    }
  };

  const forcarHumano=falhas>=3;
  return {
    resposta:forcarHumano
      ?"Para não te passar nenhuma informação errada, vou deixar nossa equipe continuar com você por aqui."
      :String(parsed.resposta??"").trim(),
    resumo:String(parsed.resumo??"").trim(),
    dados_coletados:dadosColetados,
    precisa_humano:forcarHumano||Boolean(parsed.precisa_humano),
    motivo_humano:forcarHumano
      ?"Não foi possível interpretar com segurança após 3 tentativas consecutivas."
      :(parsed.motivo_humano?String(parsed.motivo_humano):null),
    solicitou_orcamento:Boolean(parsed.solicitou_orcamento),
    solicitou_reposicao:Boolean(parsed.solicitou_reposicao),
    orcamento_confirmado:Boolean(parsed.orcamento_confirmado)&&autorizacaoGeracao.permitido,
    alteracao_confirmada:alteracaoConfirmada,
    campos_alterados:camposAlterados,
    entendimento_confiavel:confiavel,
    motivo_duvida:motivoDuvida
  };
}

