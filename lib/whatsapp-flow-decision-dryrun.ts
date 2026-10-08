export type Intencao="SAUDACAO"|"ORCAMENTO"|"CATALOGO"|"REPOSICAO"|"HUMANO"|"DUVIDA"|"CONFIRMACAO"|"ALTERACAO"|"PIX"|"COMPROVANTE"|"OUTRA";
export type Decisao={intencao:Intencao;motivo:string;confianca:"ALTA"|"BAIXA";bloquearGeracao:boolean;camposFaltantes:string[];followupCancelado:boolean;proximaAcao:string};
export type Contexto={etapa?:string;dados?:{nome_cliente?:string;itens_orcamento?:Array<{descricao?:string;quantidade?:number;modelo?:string}>};clienteRespondeu?:boolean};

export function normalizar(v:string){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim();}
export function classificarIntencao(texto:string,etapa=""): {intencao:Intencao;motivo:string;confianca:"ALTA"|"BAIXA"}{
 const s=normalizar(texto),fase=normalizar(etapa);
 const match=(re:RegExp)=>re.test(s);
 if(match(/\b(comprovante|segue o pix|paguei|pagamento realizado)\b/))return {intencao:"COMPROVANTE",motivo:"Menção a comprovante ou pagamento realizado.",confianca:"ALTA"};
 if(match(/\b(chave pix|qual o pix|me manda o pix|manda o pix|pagar via pix)\b/))return {intencao:"PIX",motivo:"Solicitação de dados PIX.",confianca:"ALTA"};
 if(match(/\b(reposicao|repor|pedido anterior|mais uma camisa do pedido|outras unidades do pedido)\b/))return {intencao:"REPOSICAO",motivo:"Reposição ou referência a pedido anterior.",confianca:"ALTA"};
 if(match(/\b(atendente|falar com (uma )?pessoa|quero (falar com )?(uma )?pessoa|atendimento humano|falar com (um )?vendedor|humano)\b/))return {intencao:"HUMANO",motivo:"Pedido explícito de atendimento humano.",confianca:"ALTA"};
 if(match(/\b(alterar|mudar|trocar|corrigir|quero alterar)\b/)&&/confirm|orcament|dados|alterac/.test(fase))return {intencao:"ALTERACAO",motivo:"Alteração solicitada no contexto de orçamento.",confianca:"ALTA"};
 if(match(/\b(sim pode gerar|pode gerar|pode aprovar|confirmo|aprovado)\b/)&&/confirm|orcament|dados/.test(fase))return {intencao:"CONFIRMACAO",motivo:"Confirmação contextual.",confianca:"ALTA"};
 if(match(/\b(quero|preciso|pedido de|fazer)\b.*\b[0-9]+\s*(camisas?|coletes?|shorts?|abadas?)\b/))return {intencao:"ORCAMENTO",motivo:"Quantidade de peças em pedido comercial.",confianca:"ALTA"};
 if(match(/\b(orcamento|orcar|cotar|cotacao|quanto custa|quanto custam|quanto fica|preco|valores|pdf)\b/))return {intencao:"ORCAMENTO",motivo:"Intenção comercial de orçamento/preço.",confianca:"ALTA"};
 if(match(/\b(catalogo|mostrar|mostra|ver|conhecer|modelos|produtos|camisas|coletes|shorts|abadas)\b/) && !match(/\b(quero [0-9]+|[0-9]+ camisas|[0-9]+ coletes)\b/))return {intencao:"CATALOGO",motivo:"Interesse em produtos ou catálogo.",confianca:"ALTA"};
 if(match(/\b(duvida|diferenca|face unica ou dupla face|qual o horario|como funciona)\b/))return {intencao:"DUVIDA",motivo:"Dúvida sobre produtos ou atendimento.",confianca:"ALTA"};
 if(match(/^(oi|ola|bom dia|boa tarde|boa noite|opa|e ai)[! .]*$/))return {intencao:"SAUDACAO",motivo:"Saudação.",confianca:"ALTA"};
 if(match(/\b(quero alterar|sim pode gerar)\b/))return {intencao:"OUTRA",motivo:"Confirmação/alteração depende de uma etapa conhecida.",confianca:"BAIXA"};
 return {intencao:"OUTRA",motivo:"Sem classificação determinística segura. Requer IA/contexto.",confianca:"BAIXA"};
}
export function validarOrcamento(dados:Contexto["dados"]){
 const faltantes:string[]=[];
 if(!String(dados?.nome_cliente||"").trim())faltantes.push("nome_cliente");
 const itens=dados?.itens_orcamento||[];
 if(!itens.length)faltantes.push("itens_orcamento");
 else for(let i=0;i<itens.length;i++){
  if(!String(itens[i].descricao||"").trim())faltantes.push("produto_"+(i+1));
  if(!(Number(itens[i].quantidade)>0))faltantes.push("quantidade_"+(i+1));
  const desc=normalizar(String(itens[i].descricao||""));
  if(/camisa|colete|short/.test(desc)&&!(/face unica|dupla face/.test(desc)||/face unica|dupla face/.test(normalizar(String(itens[i].modelo||"")))))faltantes.push("modelo_"+(i+1));
 }
 return [...new Set(faltantes)];
}
export function decidirFluxo(texto:string,ctx:Contexto={}):Decisao{
 const reconhecida=classificarIntencao(texto,ctx.etapa);
 const faltantes=validarOrcamento(ctx.dados);
 const bloquearGeracao=faltantes.length>0||reconhecida.intencao!=="CONFIRMACAO";
 const action:Record<Intencao,string>={
  SAUDACAO:"BOAS_VINDAS",ORCAMENTO:"INICIAR_OU_CONTINUAR_ORCAMENTO",CATALOGO:"ESCOLHER_CATALOGO",REPOSICAO:"FLUXO_REPOSICAO",
  HUMANO:"VERIFICAR_HORARIO_HUMANO",DUVIDA:"RESPONDER_DUVIDA",CONFIRMACAO:bloquearGeracao?"CONFERIR_DADOS":"GERACAO_PERMITIDA",
  ALTERACAO:"ATUALIZAR_DADOS_APOS_CONFIRMACAO",PIX:"RESPONDER_PIX",COMPROVANTE:"ANALISAR_COMPROVANTE",OUTRA:"REAVALIAR_COM_CONTEXTO"
 };
 return {...reconhecida,bloquearGeracao,camposFaltantes:faltantes,followupCancelado:ctx.clienteRespondeu===true,proximaAcao:action[reconhecida.intencao]};
}
