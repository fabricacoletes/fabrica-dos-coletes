/** Choices belong to the question actually sent, never to a global menu. */
export const normalizarOpcao=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const textoSemNumero=(v:unknown)=>normalizarOpcao(v).replace(/^\d+\s*/,'').trim();
export function opcoesQueExigemConexao(no:any,edges:any[]){
 const padrao=edges.filter(e=>e.from===no.id&&(!e.sourceHandle||e.sourceHandle==='__default')&&(!e.label||e.label==='__default'));
 const livre=no.type==='customer'&&padrao.length===1;
 return [...(no.choices||[]),...(!livre&&no.type==='customer'?(no.examples||[]).filter(Boolean):[])];
}
export function significadoOpcao(v:unknown){
 const t=textoSemNumero(v).replace(/ (?:por favor|por gentileza)$/, '');
 if(/^(?:(?:eu )?(?:quero|queria|gostaria de|preciso de)(?: ver| receber| fazer| solicitar| pedir)?(?: um| o)? |(?:solicitar|pedir)(?: um| o)? )?orcamento$/.test(t))return 'ORCAMENTO';
 if(['ver produtos','conhecer produtos','quero ver os produtos','quero ver produtos'].includes(t))return 'PRODUTOS';
 if(['ver outra categoria','conhecer outros produtos','outra categoria','outros produtos'].includes(t))return 'OUTRA_CATEGORIA';
 if(['tenho uma duvida','tirar uma duvida','tenho duvida','duvida'].includes(t))return 'DUVIDA';
 if(/^(?:(?:preciso de|quero|quero uma|preciso de uma) )?reposicao$/.test(t))return 'REPOSICAO';
 if(/^(?:(?:quero |preciso |gostaria de )?falar com |chamar |chama )(?:(?:um|uma|o|a) )?(?:atendente|consultor|consultora|vendedor|vendedora|pessoa)(?: por favor)?$/.test(t)||t==='atendente')return 'HUMANO';
 if(/^(?:camisas?|camisetas?)$/.test(t))return 'CAMISA';
 if(/^coletes?$/.test(t))return 'COLETE';
 if(/^shorts?$/.test(t))return 'SHORT';
 if(/^abadas?$/.test(t))return 'ABADA';
 if(['catalogo completo','todos os produtos','todos','todas as categorias'].includes(t))return 'COMPLETO';
 if(['sim','sim pode gerar','pode gerar','sim pode seguir','sim pode gerar o orcamento'].includes(t))return 'SIM_GERAR';
 if(/^(?:(?:quero|gostaria de|preciso|vou) )?(?:alterar|mudar|corrigir)(?: (?:o|meu))?(?: orcamento| os dados)?$/.test(t))return 'ALTERAR';
 if(/^(?:(?:quero|vamos|pode) )?(?:fechar|aprovar|confirmar)(?: (?:o|meu|esse))? (?:pedido|orcamento)$/.test(t)||['orcamento aprovado','aprovou'].includes(t))return 'FECHAR';
 if(['nao vou seguir','nao quero continuar','desistir','desisti','desisto','desistiu','cancelar','nao quero o orcamento'].includes(t))return 'DESISTIR';
 if(['pix','qual o pix','chave pix','pediu pix'].includes(t))return 'PIX';
 if(['cartao','cartao de credito','credito','link do cartao'].includes(t))return 'CARTAO';
 return t;
}
export function resolverEscolhaPublicada(no:any,edges:any[],mensagem:string){
 const choices=Array.isArray(no?.choices)?no.choices.filter((v:any)=>String(v).trim()):[];
 const result=(status:string,choice:string|null=null,edge:any=null)=>({status,choice,edge});
 if(no?.type!=='ai'||!choices.length)return result('SEM_MENU');
 const text=normalizarOpcao(mensagem), numbered=text.match(/^(\d+)\s*(.*)$/);
 let candidates:string[]=[];
 if(numbered){
  const index=Number(numbered[1])-1;
  // A customer can supply quantities while a menu is on screen. Leave those
  // messages to the contextual interpreter; they are not invalid menu clicks.
  const quantidadeProduto=/\b(?:camisas?|camisetas?|coletes?|shorts?|abadas?|pecas?|unidades?)\b/.test(numbered[2]);
  if(quantidadeProduto&&(index<0||index>=choices.length||!choices.some((c:string)=>significadoOpcao(numbered[2])===significadoOpcao(c))))return result('NAO_CORRESPONDE');
  if(index<0||index>=choices.length)return result('NUMERO_INVALIDO');
  const option=choices[index];
  if(numbered[2]&&significadoOpcao(numbered[2])!==significadoOpcao(option))return result('NUMERO_TEXTO_DIVERGENTES');
  candidates=[option];
 }else candidates=choices.filter((c:any)=>significadoOpcao(c)===significadoOpcao(text));
 if(candidates.length!==1)return result(candidates.length?'AMBIGUA':'NAO_CORRESPONDE');
 const choice=candidates[0];
 const routes=edges.filter(e=>e.from===no.id&&[e.sourceHandle,e.label].some(v=>textoSemNumero(v)===textoSemNumero(choice)));
 if(routes.length!==1)return result('CONEXAO_INVALIDA',choice);
 return result('ESCOLHIDA',choice,routes[0]);
}


