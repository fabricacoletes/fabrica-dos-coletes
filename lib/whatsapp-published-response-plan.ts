import {respostaInformativaPublicada} from "@/lib/whatsapp-published-step-identity";
import {categoriaCatalogoExplicita} from "@/lib/whatsapp-explicit-input";
import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
import {perguntasPublicadas} from "@/lib/whatsapp-published-budget-data";
import {resolverEscolhaPublicada,significadoOpcao,textoSemNumero} from "@/lib/whatsapp-menu-choice";
export type StrictState={bloco_atual?:string;aguardando_cliente?:boolean};
const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const opcaoSemNumero=(v:any)=>norm(v).replace(/^[1-9]\d*\s+/,"");
const opcaoDoBloco=(id:string,v:any)=>{
 const t=opcaoSemNumero(v);
 if(id!=="pos-catalogo"&&!/^pos-catalogo-(camisas|coletes|shorts|abadas)$/.test(id))return t;
 if(/^(?:(?:quero|solicitar|pedir)(?: um| o)? )?orcamento$/.test(t))return "quero um orcamento";
 if(["conhecer outros produtos","ver outra categoria"].includes(t))return "ver outra categoria";
 if(["tirar uma duvida","tenho uma duvida"].includes(t))return "tenho uma duvida";
 return t;
};
/** A escolha abre a coleta; o número do menu não é um dado do orçamento. */
export function entradaMenuOrcamentoPublicada(fluxo:FlowRuntimeSnapshot,estado:StrictState,texto:string){
 const no=fluxo.nodes.find(n=>n.id===estado.bloco_atual);
 if(!estado.aguardando_cliente||no?.type!=="ai"||!no.choices?.length)return false;
 const escolha=resolverEscolhaPublicada(no,fluxo.edges,texto);
 if(escolha.status!=="ESCOLHIDA"||significadoOpcao(escolha.choice)!=="ORCAMENTO")return false;
 let destino=escolha.edge.to;
 if(["tag-gerar-orcamento","label-muzrapzk-k3rc"].includes(destino)){
  const seguintes=fluxo.edges.filter(e=>e.from===destino);
  if(seguintes.length!==1||![null,undefined,"","__default"].includes(seguintes[0].sourceHandle)||![null,undefined,"","__default"].includes(seguintes[0].label))return false;
  destino=seguintes[0].to;
 }
 return destino==="solicitar-dados-orcamento-pos-catalogo";
}
export function fontesSomenteNavegacaoPublicada(fluxo:FlowRuntimeSnapshot,fontes:string[]){
 const escolhas=fluxo.nodes.filter(n=>n.type==="ai").flatMap(n=>n.choices||[]).map(opcaoSemNumero);
 return fontes.every(t=>{
  const s=norm(t);
  const menu=fluxo.nodes.some(n=>n.type==="ai"&&resolverEscolhaPublicada(n,fluxo.edges,t).status==="ESCOLHIDA");
  return significadoOpcao(t)==='ORCAMENTO'||/^(?:[1-5]|oi|ola|bom dia|boa tarde|boa noite|tudo bem|tudo bom|sim|ok|orcamento)$/.test(s)
   ||escolhas.includes(opcaoSemNumero(t))||menu
   ||/^(?:gostaria de conhecer o catalogo de produtos|quero conhecer os produtos|quero ver (?:os produtos|o catalogo))$/.test(s);
 });
}
const opcaoConfirmacao=(v:any)=>{
 const t=textoSemNumero(v);
 // Confirmações afirmativas completas no bloco de confirmação equivalem à opção
 // publicada de gerar, sem aceitar pedidos mistos, negativos ou alterações.
 if(/^(?:sim|sim (?:eu )?(?:quero|desejo)(?: (?:o|um|meu))? orcamento|sim (?:pode|podemos) (?:gerar|seguir)(?: com (?:o|meu) orcamento)?)$/.test(t))return "sim pode gerar";
 return t;
};
/** Recupera uma cotação ainda sem resposta após o próprio bloco de catálogo. */
export function cotacaoPendentePublicada(fluxo:any,estado:StrictState,mensagens:any[]){
 const id=String(estado.bloco_atual||'');
 if(!estado.aguardando_cliente||!(id==='pos-catalogo'||id.startsWith('pos-catalogo-'))||mensagens.length>100)return null;
 const ancora=mensagens.findLastIndex((m:any)=>m.direcao==='SAIDA'&&m.raw_json?.origem==='FLUXO_PUBLICADO_ESTRITO'&&m.raw_json?.bloco===id
  &&new Date(m.raw_json.publicado_em).getTime()===new Date(fluxo.publicado_em).getTime());
 if(ancora<0)return null;
 const pendentes=mensagens.slice(ancora+1);
 // Uma nova saída automática representa avanço: nunca recuperar uma cotação
 // atravessando outra resposta do fluxo ou um PDF já enviado.
 if(pendentes.some((m:any)=>m.direcao==='SAIDA'&&(!m.enviado_por||m.tipo==='DOCUMENT')))return null;
 const entradas=pendentes.filter((m:any)=>m.direcao==='ENTRADA'&&m.tipo==='TEXT'&&String(m.texto||'').trim());
 if(entradas.some((m:any)=>/\b(?:cancelar|cancela|desistir|desisto|nao quero (?:mais )?(?:o |um )?orcamento|nao precisa (?:mais )?(?:do |de )?orcamento|ja paguei|comprovante|reposicao)\b/.test(norm(m.texto))))return null;
 const cotacoes=entradas.filter((m:any)=>planejarRespostaEstrita(fluxo,estado,String(m.texto),true).motivo==='Coleta de orçamento necessária.');
 return cotacoes.at(-1)?.texto||null;
}
export function planejarRespostaEstrita(fluxo:FlowRuntimeSnapshot,estado:StrictState,texto:string,temHistorico:boolean,dentroHorario:boolean|null=null,coleta:any=null,textoContexto:string=texto,reposicao:any=null){
 const fail=(motivo:string)=>({seguro:false as const,motivo,passos:[] as any[],estado});
 if(!fluxo.disponivel||fluxo.problemas.length)return fail("Fluxo publicado ausente ou com problemas.");
 const nos=new Map(fluxo.nodes.map(n=>[String(n.id),n]));
 const menuAtual=resolverEscolhaPublicada(nos.get(estado.bloco_atual||""),fluxo.edges,texto);
 if(["NUMERO_INVALIDO","NUMERO_TEXTO_DIVERGENTES","AMBIGUA","CONEXAO_INVALIDA"].includes(menuAtual.status))return fail("Resposta de menu inválida: "+menuAtual.status+".");
 if(menuAtual.status==="ESCOLHIDA")textoContexto=textoSemNumero(menuAtual.choice);
 const entrada=norm(texto);
 const escolher=(id:string)=>{
  const saidas=fluxo.edges.filter(e=>e.from===id);
  const no=nos.get(id);
  const opcoes=Array.isArray(no?.choices)?no.choices.filter((v:any)=>String(v).trim()):[];
  if(no?.type==="ai"&&opcoes.length){
   const resolvida=resolverEscolhaPublicada(no,saidas,texto);
   if(resolvida.status==="ESCOLHIDA")return resolvida.edge;
   if(resolvida.status!=="NAO_CORRESPONDE")return null;
  }
  const numero=/^[1-9]\d*$/.test(entrada)?Number(entrada)-1:-1;
  const escolha=numero>=0?opcoes[numero]:null;
  const comparar=id==="confirmar-dados-orcamento"?opcaoConfirmacao:opcoes.length?(v:any)=>opcaoDoBloco(id,v):(v:any)=>significadoOpcao(v)==="ORCAMENTO"?"ORCAMENTO":norm(v);
  const exatas=saidas.filter(e=>[e.label,e.sourceHandle].some(v=>comparar(v)&&comparar(v)===comparar(escolha||texto)));
  if(exatas.length===1)return exatas[0];
  if(exatas.length>1)return null;
  // Perguntar preço após ver modelos é um pedido de orçamento, mesmo sem
  // copiar o texto do menu. Percorrer apenas a opção realmente publicada.
  const cotacao=/\b(?:quanto|valores?|precos?|orcamentos?|cotacoes|cotacao)\b/.test(norm(textoContexto))
   &&!/\b(?:nao|cancelar|desistir|reposicao|pix|pagamento|comprovante)\b/.test(norm(textoContexto));
  if((id==='pos-catalogo'||id.startsWith('pos-catalogo-'))&&cotacao){
   const orcamento=saidas.filter(e=>[e.label,e.sourceHandle].some(v=>/^(?:solicitar|quero|pedir)(?: um| o)? orcamento$/.test(opcaoSemNumero(v)))
    &&opcoes.some((v:any)=>opcaoSemNumero(v)===opcaoSemNumero(e.label||e.sourceHandle)));
   if(orcamento.length===1)return orcamento[0];
   return null;
  }
  if(opcoes.length)return null;
  // Em blocos de entrada livre, exemplos convergentes não são escolhas obrigatórias.
  // Exigir um único padrão e que todos os exemplos apontem para o mesmo destino.
  if(no?.type==="customer"){
   const padrao=saidas.filter(e=>(!e.sourceHandle||e.sourceHandle==="__default")&&(!e.label||e.label==="__default"));
   // Duas ligações idênticas para o mesmo destino não são caminhos ambíguos.
   // Continua bloqueando destinos diferentes, opções distintas e conexões sem saída.
   if(padrao.length>0&&padrao.length===saidas.length&&
      saidas.every(e=>e.to===padrao[0].to))return padrao[0];
   // Alguns fluxos publicados possuem conexões antigas equivalentes com rótulos
   // diferentes. Em entrada livre SEM opções, um destino único não é ambíguo.
   if(!opcoes.length&&saidas.length>0&&saidas.every(e=>e.to===saidas[0].to)
      &&nos.has(saidas[0].to))return saidas[0];
  }
  return saidas.length===1&&(!saidas[0].sourceHandle||saidas[0].sourceHandle==="__default")&&(!saidas[0].label||saidas[0].label==="__default")?saidas[0]:null;
 };
 let atual:any;
 const pedidoHumano=significadoOpcao(textoContexto)==="HUMANO"
  ||fluxo.edges.some(e=>e.to==="verificar-horario-atendimento-humano"&&[e.label,e.sourceHandle].some(v=>norm(v)===norm(textoContexto)))
  ||/^(?:quero|preciso|gostaria de) falar com (?:um |uma |o |a )?(?:atendente|consultor|consultora|vendedor|vendedora|pessoa)(?: por favor)?$/.test(norm(textoContexto));
 // Após receber o PDF, fechar o pedido exige conferência humana; não converter
 // orçamento em venda por interpretação de uma mensagem de texto.
 const intencaoFechamento=(mensagem:string)=>{
  const t=norm(mensagem).replace(/[.!?]+$/,"");
  return /^(?:(?:eu )?(?:quero|gostaria de|preciso|desejo|vou|podemos|vamos|pode|poderia) )?(?:fechar|finalizar|concluir|confirmar|aprovar|aceitar|seguir com|prosseguir com)(?: (?:o|a|meu|minha|esse|essa|este|esta))? (?:pedido|orcamento|proposta|compra)(?: agora| por favor)?$/.test(t)
   || /^(?:orcamento|proposta) (?:aprovado|aprovada|aceito|aceita)$/.test(t)
   || /^(?:pode|podemos) (?:seguir|prosseguir|fechar)(?: com (?:o|esse|este))? (?:pedido|orcamento)$/.test(t);
 };
 const fecharPedido=estado.bloco_atual==="enviar-orcamento-pronto"&&intencaoFechamento(textoContexto);
 const categoriaSolicitada=categoriaCatalogoExplicita(textoContexto);
 const emColeta=["solicitar-dados-orcamento-pos-catalogo","perguntar-dados-faltantes","cliente-responde-dados-orcamento-inicial"].includes(String(estado.bloco_atual));
 if(emColeta&&estado.aguardando_cliente&&categoriaSolicitada){
  // Interrupção explícita: usar o catálogo já publicado, preservando os dados coletados.
  const ids:Record<string,string>={CAMISA:"catalogo-camisas",COLETE:"catalogo-coletes",SHORT:"catalogo-shorts",ABADA:"catalogo-abadas"};
  const menu=nos.get("escolher-categoria-produtos");
  const ligacoes=fluxo.edges.filter(e=>e.from===menu?.id&&e.to===ids[categoriaSolicitada]
   &&(menu?.choices||[]).some((v:string)=>norm(v)===norm(e.label||e.sourceHandle)));
  // Shorts and abadás may be nested under the published "Outros produtos" menu.
  for(const ponte of fluxo.edges.filter(e=>e.from===menu?.id
   &&(menu?.choices||[]).some((v:string)=>norm(v)===norm(e.label||e.sourceHandle)))){
   const submenu=nos.get(ponte.to);
   if(submenu?.type!=="ai"||!submenu.choices?.length)continue;
   ligacoes.push(...fluxo.edges.filter(e=>e.from===submenu.id&&e.to===ids[categoriaSolicitada]
    &&submenu.choices!.some((v:string)=>norm(v)===norm(e.label||e.sourceHandle))));
  }
  if(ligacoes.length!==1||nos.get(ligacoes[0].to)?.type!=="catalog")return fail("Catálogo solicitado sem conexão publicada única.");
  atual=nos.get(ligacoes[0].to);
 }else if(pedidoHumano&&estado.bloco_atual&&estado.aguardando_cliente&&nos.get(estado.bloco_atual)?.type==="ai"){
  // Reuse the explicitly published human-service entry, at any waiting AI step.
  const saidas=fluxo.edges.filter(e=>{
   const origem=nos.get(e.from);
   return e.to==="verificar-horario-atendimento-humano"
    &&[e.label,e.sourceHandle].some(v=>significadoOpcao(v)==="HUMANO")
    &&(origem?.type==="customer"||origem?.type==="ai"&&(origem.choices||[]).some((v:string)=>v===(e.label||e.sourceHandle)));
  });
  // Several published phrases may converge to the same human-service entry.
  // Do not require a button that may have been removed from the welcome menu.
  if(!saidas.length||nos.get(saidas[0].to)?.type!=="condition"
    ||saidas.some(e=>fluxo.edges.some(other=>other.from===e.from&&other.id!==e.id
      &&(other.label||other.sourceHandle)===(e.label||e.sourceHandle)&&other.to!==e.to)))
   return fail("Atendimento humano sem entrada publicada única.");
  atual=nos.get(saidas[0].to);
 }else if(estado.bloco_atual){
  atual=nos.get(estado.bloco_atual);
  if(!atual)return fail("Etapa salva não existe no publicado.");
  if(!estado.aguardando_cliente)return fail("Etapa salva não está aguardando resposta do cliente.");
  if(fecharPedido){
   const ligacoes=fluxo.edges.filter(e=>e.from==="enviar-orcamento-pronto"
     &&e.to==="condicoes-pagamento-pos-pdf"
     &&[e.label,e.sourceHandle].some(v=>textoSemNumero(v)==="quero fechar o pedido"));
   if(ligacoes.length!==1||nos.get("condicoes-pagamento-pos-pdf")?.type!=="ai")
    return fail("Fechamento sem etapa publicada de condições de pagamento.");
   atual=nos.get("condicoes-pagamento-pos-pdf");
  }else{
  const informacao=respostaInformativaPublicada(atual,textoContexto);
  if(informacao)return {seguro:true as const,motivo:"Informação do bloco publicado.",passos:[{tipo:"TEXTO",blocoId:atual.id,texto:informacao}],estado:{bloco_atual:atual.id,aguardando_cliente:true}};
  if(atual.type==="ai"||atual.type==="customer"){
   const aresta=escolher(atual.id);
   if(!aresta){
    // Saudação no bloco inicial: usar apenas a ligação explícita publicada
    // para boas-vindas, sem interpretar ou inventar outros caminhos.
    const saudacaoInicial=atual.id==="primeira-mensagem"
      &&/^(?:(?:oi|ola)(?: (?:bom dia|boa tarde|boa noite))?|bom dia|boa tarde|boa noite)(?: (?:tudo bem|tudo bom|como vai|como voce esta))?$/.test(norm(textoContexto));
    const boasVindas=fluxo.edges.filter(e=>e.from===atual.id&&e.to==="boas-vindas");
    if(saudacaoInicial&&boasVindas.length>0&&nos.get("boas-vindas")?.type==="ai"){
      atual=nos.get("boas-vindas");
    }else{
      // Em pós-catálogo, a categoria informada explicitamente pode percorrer
      // o caminho JÁ PUBLICADO "Ver outra categoria" -> escolha -> catálogo.
      // Não cria atalhos se qualquer uma das ligações estiver ambígua.
      const categorias:Record<string,string>={camisa:"catalogo-camisas",camisas:"catalogo-camisas",colete:"catalogo-coletes",coletes:"catalogo-coletes",short:"catalogo-shorts",shorts:"catalogo-shorts",abada:"catalogo-abadas",abadas:"catalogo-abadas"};
      const destino=categorias[norm(textoContexto)];
      const mudar=fluxo.edges.filter(e=>e.from==="pos-catalogo"&&e.to==="escolher-categoria-produtos"
        &&[e.label,e.sourceHandle].some(v=>norm(v)==="ver outra categoria"));
      const categoria=fluxo.edges.filter(e=>e.from==="escolher-categoria-produtos"&&e.to===destino);
      if(atual.id==="pos-catalogo"&&destino&&mudar.length===1&&categoria.length===1
        &&nos.get(destino)?.type==="catalog"){
        atual=nos.get(destino);
      }else return fail("Resposta sem conexão única na etapa atual: "+atual.id+".");
    }
   }else atual=nos.get(aresta.to);
  }else return fail("Etapa exige executor específico.");
  }
 }else{
  if(temHistorico)return fail("Conversa com histórico e sem etapa publicada confirmada. Preparar retomada antes de responder.");
  const inicios=fluxo.nodes.filter(n=>n.type==="start");
  if(inicios.length!==1)return fail("Início do fluxo não é único.");
  atual=inicios[0];
 }
 const passos:any[]=[],vistos=new Set<string>();
 for(let i=0;i<24;i++){
  if(!atual)return fail("Destino inexistente.");
  if(vistos.has(atual.id))return fail("Ciclo sem espera pelo cliente.");
  vistos.add(atual.id);
  if(atual.type==="pdf"&&atual.id==="gerar-orcamento-pdf"){
   const origem=nos.get(estado.bloco_atual||"");
   const opcoes=Array.isArray(origem?.choices)?origem.choices:[];
   const confirmado=resolverEscolhaPublicada(origem,fluxo.edges,texto);
   const autorizado=confirmado.status==="ESCOLHIDA"&&significadoOpcao(confirmado.choice)==="SIM_GERAR";
   if(estado.bloco_atual!=="confirmar-dados-orcamento"||!autorizado||passos.length)return fail("PDF exige confirmação explícita dos dados na etapa publicada.");
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||![null,undefined,"","__default"].includes(saidas[0].sourceHandle)||![null,undefined,"","__default"].includes(saidas[0].label)||!["ai","label"].includes(String(nos.get(saidas[0].to)?.type||"")))return fail("PDF sem próxima etapa publicada única.");
   passos.push({tipo:"ORCAMENTO_PDF",blocoId:atual.id});
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="finish")return {seguro:true as const,motivo:"Final publicado.",passos,estado:{bloco_atual:atual.id,aguardando_cliente:false}};
  if(atual.type==="collect"&&["localizar-pedido-reposicao","recuperar-dados-reposicao"].includes(atual.id)){
   if(!reposicao)return fail("Consulta de reposição necessária.");
   if(atual.id==="recuperar-dados-reposicao"){
    if(reposicao.status!=="ENCONTRADO"||!reposicao.venda?.id)return fail("Referência de reposição não confirmada.");
    passos.push({tipo:"REFERENCIA_REPOSICAO",blocoId:atual.id,pedido:reposicao.venda});
   }
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||![null,undefined,"","__default"].includes(saidas[0].sourceHandle))return fail("Reposição sem saída única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="condition"&&atual.id==="pedido-reposicao-encontrado"){
   if(!reposicao)return fail("Consulta de reposição necessária.");
   const opcao=reposicao.status==="ENCONTRADO"?"sim":"nao";
   const saidas=fluxo.edges.filter(e=>e.from===atual.id&&[e.label,e.sourceHandle].some(v=>norm(v)===opcao));
   if(saidas.length!==1)return fail("Resultado da reposição sem caminho único.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="collect"&&["ler-contexto-orcamento","atualizar-dados-alteracao"].includes(atual.id)){
   if(atual.id==="atualizar-dados-alteracao"&&!coleta)return fail("Alteração de orçamento necessária.");
   if(!coleta)return fail("Coleta de orçamento necessária.");
   if(!passos.some(p=>p.tipo==="DADOS_COLETADOS"))passos.push({tipo:"DADOS_COLETADOS",blocoId:atual.id,dados:coleta.dados,resumo:coleta.resumo});
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||(saidas[0].sourceHandle&&saidas[0].sourceHandle!=="__default")||(saidas[0].label&&saidas[0].label!=="__default"))return fail("Coleta sem saída padrão única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="condition"&&atual.id==="interpretar-pos-orcamento"){
   if(fecharPedido){
    // Usar exclusivamente a saída de fechamento efetivamente publicada.
    // Nunca desviar para atendimento humano por simples intenção de compra.
    const fechamento=fluxo.edges.filter(e=>e.from===atual.id&&[e.label,e.sourceHandle]
      .some(v=>/^(?:aprovou|aprovar|aprovado|fechar|fechamento|confirmou|confirmar|pediu fechamento|quero fechar o pedido|aceitou orcamento|aceite)$/.test(norm(v))));
    const destinos=new Set(fechamento.map(e=>e.to));
    if(destinos.size!==1||!fechamento.length)return fail("Fechamento sem caminho publicado único para pagamento; revisar fluxograma.");
    atual=nos.get(fechamento[0].to);continue;
   }
   if(!/^(?:quero |gostaria de |preciso )?(?:alterar|mudar|trocar|corrigir|altere|mude)\b/.test(norm(textoContexto)))return fail("Resposta pós-orçamento exige interpretação homologada.");
   const saidas=fluxo.edges.filter(e=>e.from===atual.id&&[e.label,e.sourceHandle].some(v=>norm(v)==="pediu alteracao"));
   if(saidas.length!==1)return fail("Alteração pós-PDF sem conexão única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="collect"&&atual.id==="atualizar-orcamento-pos-pdf"){
   if(!coleta)return fail("Alteração pós-PDF necessária.");
   if(coleta.somenteIniciarRevisao)passos.push({tipo:"DADOS_COLETADOS",blocoId:atual.id,dados:coleta.dados,resumo:coleta.resumo});
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||saidas[0].to!=="perguntar-alteracao-orcamento"||
      ![null,undefined,"","__default"].includes(saidas[0].sourceHandle)||
      ![null,undefined,"","__default"].includes(saidas[0].label))return fail("Alteração pós-PDF sem continuação publicada única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="condition"&&atual.id==="dados-orcamento-faltando"){
   if(!coleta)return fail("Coleta de orçamento necessária.");
   const opcao=coleta.completo?"nao":"sim";
   const saidas=fluxo.edges.filter(e=>e.from===atual.id&&[e.label,e.sourceHandle].some(v=>norm(v)===opcao));
   if(saidas.length!==1)return fail("Condição de dados sem saída única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="condition"&&atual.id==="verificar-horario-atendimento-humano"){
   if(dentroHorario===null)return fail("Horário humano não configurado.");
   const opcao=dentroHorario?"dentro do horario":"fora do horario";
   const saidas=fluxo.edges.filter(e=>e.from===atual.id&&[e.label,e.sourceHandle].some(v=>norm(v)===opcao));
   if(saidas.length!==1)return fail("Horário sem conexão única.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="human"){
   passos.push({tipo:"HUMANO",blocoId:atual.id});
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||nos.get(saidas[0].to)?.type!=="finish")return fail("Encaminhamento humano sem final único.");
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="ai"&&atual.id==="enviar-chave-pix-cadastrada"){
   const saidas=fluxo.edges.filter(e=>e.from===atual.id&&e.to==="fim-pix-comprovante-pendente");
   if(saidas.length!==1)return fail("PIX sem destino publicado único.");
   passos.push({tipo:"PIX_CADASTRADO",blocoId:atual.id});
   // Aguardar comprovante; não tratar uma escolha como pagamento.
   return {seguro:true as const,motivo:"PIX cadastrado enviado; aguardando comprovante.",passos,
    estado:{bloco_atual:atual.id,aguardando_cliente:true}};
  }
  if(atual.type==="ai"){
   // Carry an explicit budget choice across the informational block's menu.
   if(estado.bloco_atual==="explicar-face-unica-dupla-face"&&atual.id!==estado.bloco_atual&&
       (atual.choices||[]).some((v:any)=>norm(v)===norm(textoContexto))){
    const escolhida=escolher(atual.id);
    if(!escolhida)return fail("Escolha do próximo bloco sem conexão única.");
    atual=nos.get(escolhida.to);continue;
   }
   if(atual.id==="perguntar-alteracao-orcamento"&&coleta&&!coleta.somenteIniciarRevisao){
    const saidas=fluxo.edges.filter(e=>e.from===atual.id);
    if(saidas.length!==1||saidas[0].to!=="atualizar-dados-alteracao"||
      ![null,undefined,"","__default"].includes(saidas[0].sourceHandle)||
      ![null,undefined,"","__default"].includes(saidas[0].label))return fail("Alteração sem coletor publicado único.");
    atual=nos.get(saidas[0].to);continue;
   }
   // Para interesse em várias categorias, executar somente catálogos ligados
   // ao mesmo menu publicado e continuar pelo destino publicado do último.
   const contextoCatalogo=norm(textoContexto);
   const categoriasCatalogo=[["CAMISA","catalogo-camisas",/\bcami(?:sa|seta)s?\b/],["COLETE","catalogo-coletes",/\bcoletes?\b/],["SHORT","catalogo-shorts",/\bshorts?\b/],["ABADA","catalogo-abadas",/\babadas?\b/]] as const;
   const selecionadas=/\bver modelos\b/.test(contextoCatalogo)?categoriasCatalogo.filter(([, ,re])=>re.test(contextoCatalogo)):[];
   if(selecionadas.length>1&&fluxo.edges.some(e=>e.from===atual.id&&selecionadas.some(([,id])=>e.to===id))){
    const destinos=selecionadas.map(([categoria,id])=>{
     const conexoes=fluxo.edges.filter(e=>e.from===atual.id&&e.to===id&&(atual.choices||[]).some((v:any)=>norm(v)===norm(e.label||e.sourceHandle)));
     const seguintes=fluxo.edges.filter(e=>e.from===id);
     if(conexoes.length!==1||nos.get(id)?.type!=="catalog"||seguintes.length!==1||
      ![null,undefined,"","__default"].includes(seguintes[0].sourceHandle)||
      ![null,undefined,"","__default"].includes(seguintes[0].label)||nos.get(seguintes[0].to)?.type!=="ai")return null;
     return {categoria,id,proximo:seguintes[0].to};
    });
    if(destinos.some(d=>!d))return fail("Catálogos solicitados sem caminhos publicados únicos.");
    for(const destino of destinos)passos.push({tipo:"CATALOGO",blocoId:destino!.id,categoria:destino!.categoria});
    atual=nos.get(destinos[destinos.length-1]!.proximo);continue;
   }
   const categoria=categoriaCatalogoExplicita(textoContexto);
   if(categoria){
    const ids:Record<string,string>={CAMISA:"catalogo-camisas",COLETE:"catalogo-coletes",SHORT:"catalogo-shorts",ABADA:"catalogo-abadas"};
    const opcoes=fluxo.edges.filter(e=>e.from===atual.id&&e.to===ids[categoria]&&
     (atual.choices||[]).some((v:any)=>norm(v)===norm(e.label||e.sourceHandle)));
    if(opcoes.length===1&&nos.get(opcoes[0].to)?.type==="catalog"){atual=nos.get(opcoes[0].to);continue;}
   }
   if(atual.id==="solicitar-dados-orcamento-pos-catalogo"){
    // A primeira resposta à escolha de orçamento é a mensagem literalmente
    // publicada neste bloco, incluindo o link de orçamento online.
    // Só adaptar perguntas numa interação posterior com dados já coletados.
    const coletaVazia=coleta&&!coleta.dados?.nome_cliente
      &&(!Array.isArray(coleta.dados?.itens_orcamento)||coleta.dados.itens_orcamento.length===0);
    if(coletaVazia){
     const mensagem=String(atual.text||"").replace(/\\n/g,"\n").trim().replace(/^[ \t]*[1-5](?:️⃣|[.)-])[ \t]*/gmu,"• ");
     if(!mensagem||/\\{[a-z_][a-z0-9_]*\\}/i.test(mensagem))return fail("Mensagem publicada de orçamento indisponível.");
     const escolhas=Array.isArray(atual.choices)?atual.choices.filter((v:any)=>String(v).trim()):[];
     const incluir=escolhas.length&&!escolhas.every((v:any)=>mensagem.split("\n").some(l=>norm(l)===norm(v)));
     passos.push({tipo:"TEXTO",blocoId:atual.id,texto:mensagem+(incluir?"\n\n"+escolhas.join("\n"):"")});
     return {seguro:true as const,motivo:"Mensagem inicial do orçamento publicada.",passos,
      estado:{bloco_atual:atual.id,aguardando_cliente:true}};
    }

    // Ler dados ANTES de perguntar. Só antecipar a coleta se a própria
    // publicação liga esta pergunta a ela por entradas livres sem bifurcação.
    let cursor=atual;
    const caminho=new Set<string>();
    while(cursor?.type==="ai"||cursor?.type==="customer"){
     if(caminho.has(cursor.id))return fail("Ciclo antes da coleta publicada.");
     caminho.add(cursor.id);
     if(cursor.type==="customer"&&(cursor.choices||[]).length)return fail("Coleta depende de escolha publicada.");
     const conexoes=fluxo.edges.filter(e=>e.from===cursor.id);
     const mesmaSaida=conexoes.length>0&&conexoes.every(e=>e.to===conexoes[0].to);
     const padrao=cursor.type==="customer"||conexoes.every(e=>[null,undefined,"","__default"].includes(e.sourceHandle)&&[null,undefined,"","__default"].includes(e.label));
     if(!mesmaSaida||!padrao)return fail("Perguntas sem caminho único para a coleta publicada.");
     cursor=nos.get(conexoes[0].to);
     if(cursor?.type==="ai")return fail("Coleta exige outra mensagem publicada antes da leitura.");
    }
    if(cursor?.type!=="collect"||cursor.id!=="ler-contexto-orcamento")return fail("Perguntas sem coletor publicado homologado.");
    if(!coleta)return fail("Coleta de orçamento necessária.");
    atual=cursor;continue;
   }
   let mensagem=String(atual.text||"").replace(/\\n/g,"\n").trim();
   if(coleta&&atual.id==="confirmar-dados-orcamento"&&coleta.completo)
    mensagem=mensagem.replace("{resumo_do_orcamento}",()=>coleta.resumo);
   if(coleta&&atual.id==="perguntar-dados-faltantes"&&!coleta.completo){
    const origem=nos.get("solicitar-dados-orcamento-pos-catalogo");
    if(origem?.type!=="ai")return fail("Perguntas publicadas indisponíveis.");
    try{mensagem=mensagem.replace("{perguntas_dados_faltantes}",()=>perguntasPublicadas(String(origem.text||""),coleta.faltantes,coleta.dados));}
    catch{return fail("Perguntas obrigatórias ausentes no bloco publicado.");}
   }
   // Variáveis dinâmicas precisam de executor tipado; nunca preenchidas pelo modelo.
   if(!mensagem||/\{[a-z_][a-z0-9_]*\}/i.test(mensagem))return fail("Mensagem vazia ou com variáveis sem executor.");
   const escolhas=Array.isArray(atual.choices)?atual.choices.filter((v:any)=>String(v).trim()):[];
   const incluir=escolhas.length&&!escolhas.every((v:any)=>mensagem.split("\n").some(linha=>norm(linha)===norm(v)));
   passos.push({tipo:"TEXTO",blocoId:atual.id,texto:mensagem+(incluir?"\n\n"+escolhas.join("\n"):"")});
   const seguintes=fluxo.edges.filter(e=>e.from===atual.id);
   if(!escolhas.length&&seguintes.length===1&&(!seguintes[0].sourceHandle||seguintes[0].sourceHandle==="__default")&&(!seguintes[0].label||seguintes[0].label==="__default")&&nos.get(seguintes[0].to)?.type==="human"){
    atual=nos.get(seguintes[0].to);continue;
   }
   // Uma mensagem é um ponto de espera. A próxima entrada seguirá somente suas conexões.
   return {seguro:true as const,motivo:"Texto do próximo bloco publicado.",passos,estado:{bloco_atual:atual.id,aguardando_cliente:true}};
  }
  if(atual.type==="label"){
   if(atual.id==="tag-reposicao"&&norm(atual.title)==="reposicao"){
    const saidas=fluxo.edges.filter(e=>e.from===atual.id);
    if(saidas.length!==1||saidas[0].to!=="pedir-identificacao-reposicao")return fail("Entrada de reposição sem pergunta única.");
    passos.push({tipo:"ETIQUETA_REPOSICAO",blocoId:atual.id});atual=nos.get(saidas[0].to);continue;
   }
   const ehOrcamento=["tag-gerar-orcamento","label-muzrapzk-k3rc"].includes(atual.id)&&norm(atual.title)==="gerar orcamento";
   const ehRevisao=atual.id==="tag-em-negociacao"&&norm(atual.title)==="em negociacao"&&(vistos.has("interpretar-pos-orcamento")||(estado.bloco_atual==="enviar-orcamento-pronto"&&menuAtual.status==="ESCOLHIDA"&&significadoOpcao(menuAtual.choice)==="ALTERAR"));
   const ehNegociacao=(atual.id==="tag-em-negociacao-apos-pdf"||atual.id.startsWith("tag-negociacao-apos-"))
    &&norm(atual.title)==="em negociacao"
    &&passos.some(p=>p.tipo==="ORCAMENTO_PDF")
    &&fluxo.edges.some(e=>e.to===atual.id&&nos.get(e.from)?.type==="pdf");
   if(!ehOrcamento&&!ehNegociacao&&!ehRevisao)return fail("Etiqueta sem executor homologado: "+atual.id);
   const saidas=fluxo.edges.filter(e=>e.from===atual.id);
   if(saidas.length!==1||![null,undefined,"","__default"].includes(saidas[0].sourceHandle)||![null,undefined,"","__default"].includes(saidas[0].label))
    return fail("Etiqueta sem saída padrão única: "+atual.id);
   passos.push({tipo:"ETIQUETA",blocoId:atual.id,nome:(ehNegociacao||ehRevisao)?"EM NEGOCIAÇÃO":"GERAR ORÇAMENTO"});
   atual=nos.get(saidas[0].to);continue;
  }
  if(atual.type==="catalog"){
   const categorias:Record<string,string>={"catalogo-camisas":"CAMISA","catalogo-coletes":"COLETE","catalogo-shorts":"SHORT","catalogo-abadas":"ABADA","catalogo-completo-4":"COMPLETO"};
   if(!categorias[atual.id])return fail("Catálogo sem categoria homologada.");
   passos.push({tipo:"CATALOGO",blocoId:atual.id,categoria:categorias[atual.id]});
  }else if(atual.type!=="start"&&atual.type!=="customer")return fail("Bloco exige executor específico: "+atual.id);
  if(atual.type==="customer"&&passos.length&&!passos.some(p=>p.tipo==="DADOS_COLETADOS"))return {seguro:true as const,motivo:"Aguardando cliente.",passos,estado:{bloco_atual:atual.id,aguardando_cliente:true}};
  const aresta=escolher(atual.id);
  if(!aresta)return fail("Conexão ausente, duplicada ou ambígua: "+atual.id);
  atual=nos.get(aresta.to);
 }
 return fail("Limite de transições sem espera excedido.");
}








