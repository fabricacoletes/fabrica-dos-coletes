import {estruturaEtapaPublicada,estruturasEtapaEquivalentes} from "@/lib/whatsapp-published-step-identity";
import {planejarRespostaEstrita} from "@/lib/whatsapp-published-response-plan";
const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const saudacao=(v:any)=>/^(?:(?:oi|ola)(?: (?:bom dia|boa tarde|boa noite))?|bom dia|boa tarde|boa noite)(?: (?:tudo bem|tudo bom|como vai|como voce esta))?$/.test(norm(v));
function saudacaoBusiness(m:any){
 if(m.enviado_por||m.tipo!=="TEXT"||m.raw_json?.origem!=="WHATSAPP_BUSINESS_APP")return false;
 const t=norm(m.texto);
 return saudacao(t)||(/^seja bem vindo a fabrica dos coletes/.test(t)&&/agradecemos seu contato/.test(t)&&/por favor me (dia|diga|informe) seu nome/.test(t)&&/qual produto precisa e a quantidade/.test(t)&&!/pix|pagamento|pedido|orcamento aprovado/.test(t));
}
/** Reconstitui apenas etapas sustentadas pelas mensagens reais e pelo publicado. Não executa ações comerciais. */
export function inferirEtapaRetomada(fluxo:any,estado:any,mensagens:any[],dados:any){
 if(!fluxo.disponivel||fluxo.problemas?.length)return {erro:"Fluxo publicado indisponível para retomada."};
 // A Meta registra eventos UNSUPPORTED sem conteúdo interpretável. Um evento
 // anterior não invalida o texto real que o cliente enviou em seguida. Não
 // descartar mídias, nem uma última entrada não suportada ainda sem resposta.
 const ultimaEntradaTextual=mensagens.findLastIndex(m=>m.direcao==="ENTRADA"&&m.tipo==="TEXT"&&String(m.texto||"").trim());
 mensagens=mensagens.filter((m,i)=>!(i<ultimaEntradaTextual&&m.direcao==="ENTRADA"&&m.tipo==="UNSUPPORTED"&&!String(m.texto||"").trim()));
 const mesmaVersao=(v:any)=>v&&new Date(v).getTime()===new Date(fluxo.publicado_em).getTime();
 const validado=estado?.bloco_atual&&mesmaVersao(estado.versao_publicada_em)&&fluxo.nodes.some((n:any)=>n.id===estado.bloco_atual);
 const entradas=mensagens.filter(m=>m.direcao==="ENTRADA");
 const base=entradas.at(-1);
 const saidas=mensagens.filter(m=>m.direcao==="SAIDA"&&m.raw_json?.origem!=="ESCLARECIMENTO_IA");
 const ultima=saidas.at(-1);
 // Saudações automáticas não respondem à solicitação do cliente, inclusive
 // quando a etapa é reconstruída pelos metadados ou pelo texto publicado.
 const pendente=base&&(!ultima||mensagens.indexOf(base)>mensagens.indexOf(ultima));
 const pendenteSemBusiness=base&&saidas.filter(m=>mensagens.indexOf(m)>mensagens.indexOf(base)).every(saudacaoBusiness);
 if(validado)return {estado,pendente:Boolean(pendente||pendenteSemBusiness),base};
 const render=(n:any)=>{
  let text=String(n.text||"").replace(/\\n/g,"\n").trim();
  // Não reconstruir confirmações comerciais dinâmicas com memória sem evidência.
  if(/\{[a-z_][a-z0-9_]*\}/i.test(text))return null;
  const choices=(n.choices||[]).filter((x:any)=>String(x).trim());
  if(choices.length&&!choices.every((x:any)=>text.split("\n").some(l=>norm(l)===norm(x))))text+="\n\n"+choices.join("\n");
  return text;
 };
 const relevantes=saidas.filter(m=>!saudacaoBusiness(m));
 const ultimaRelevante=relevantes.at(-1);
 if(ultimaRelevante){
  const meta=ultimaRelevante.raw_json;
  // Metadados de saída do executor têm precedência sobre textos iguais em outros blocos.
  const porId=fluxo.nodes.filter((n:any)=>n.id===meta?.bloco&&n.type==="ai");
  const idConfiavel=!ultimaRelevante.enviado_por&&meta?.origem==="FLUXO_PUBLICADO_ESTRITO"&&porId.length===1;
  if(idConfiavel){
   const no=porId[0];
   const estrutura=estruturaEtapaPublicada(fluxo,no.id);
   const mesmaEstrutura=estruturasEtapaEquivalentes(meta.estrutura_bloco,estrutura);
   // Ponte para mensagens informativas anteriores ao registro da estrutura.
   const legadoInformativo=!meta.estrutura_bloco&&no.id==="explicar-face-unica-dupla-face"&&
    !(no.choices||[]).length&&render(no)&&estado?.bloco_atual===no.id&&estado.aguardando_cliente===true&&
    meta.publicado_em&&estado.versao_publicada_em&&
    new Date(meta.publicado_em).getTime()===new Date(estado.versao_publicada_em).getTime();
   const dinamico=/\{[a-z_][a-z0-9_]*\}/i.test(String(no.text||""))||no.id==="confirmar-dados-orcamento";
   if(mesmaVersao(meta.publicado_em)||(!dinamico&&(mesmaEstrutura||legadoInformativo)))
    return {estado:{bloco_atual:no.id,aguardando_cliente:true},pendente:Boolean(pendente||pendenteSemBusiness),base};
   // Não contornar uma mudança estrutural conhecida por coincidência de texto.
   if(meta.estrutura_bloco)return {erro:"A estrutura da etapa publicada mudou; revisar retomada."};
  }
  const candidatos=fluxo.nodes.filter((n:any)=>n.type==="ai"&&(
   (meta?.origem==="FLUXO_PUBLICADO_ESTRITO"&&mesmaVersao(meta.publicado_em)&&n.id===meta.bloco)||
   (render(n)&&norm(render(n))===norm(ultimaRelevante.texto))
  ));
  if(candidatos.length!==1){
   // Respostas humanas / WhatsApp Business não são blocos publicados.
   // Nunca usar uma saída manual para inventar a etapa da IA.
   if(ultimaRelevante.enviado_por||meta?.origem==="WHATSAPP_BUSINESS_APP"){
    const inicios=fluxo.nodes.filter((n:any)=>n.type==="start");
    const ligacoes=inicios.length===1?fluxo.edges.filter((e:any)=>e.from===inicios[0].id):[];
    const entrada=ligacoes.length===1?fluxo.nodes.find((n:any)=>n.id===ligacoes[0].to&&n.type==="customer"):null;
    if(entrada)return {estado:{bloco_atual:entrada.id,aguardando_cliente:true},pendente:false,base,
     motivo:"Histórico humano preservado. Aguardando próxima mensagem para seguir o fluxograma."};
   }
   return {erro:"Retomada sem correspondência única no fluxo publicado; encaminhar para revisão."};
  }
  return {estado:{bloco_atual:candidatos[0].id,aguardando_cliente:true},pendente:Boolean(pendente||pendenteSemBusiness),base};
 }
 // Saudação automática não equivale a uma etapa concluída do fluxograma.
 const complemento=(v:any)=>/^(tudo bem|tudo bom|como vai|como voce esta)$/.test(norm(v));
 const primeiraSaudacao=entradas.findIndex(m=>m.tipo==="TEXT"&&saudacao(m.texto));
 // Complementos não iniciam atendimento. Só acompanham uma saudação anterior
 // quando ainda não houve saída operacional nem dados comerciais.
 if(dados&&Object.keys(dados).some(k=>!k.startsWith("__")&&dados[k]))return {erro:"Dados anteriores sem etapa publicada: revisar retomada."};
 const inicios=fluxo.nodes.filter((n:any)=>n.type==="start");
 if(inicios.length!==1)return {erro:"Início publicado não é único."};
 const edges=fluxo.edges.filter((e:any)=>e.from===inicios[0].id);
 const inicio=edges.length===1&&fluxo.nodes.find((n:any)=>n.id===edges[0].to&&n.type==="customer");
 if(!inicio)return {erro:"Início publicado sem entrada de cliente única."};
 const soSaudacoes=primeiraSaudacao===0&&!entradas.some((m,i)=>m.tipo!=="TEXT"||(!saudacao(m.texto)&&!(i>0&&complemento(m.texto))));
 if(!soSaudacoes){
  // Entrada ainda não atendida: interpretar o pedido atual junto com a categoria
  // informada nas mensagens anteriores, sem exigir orçamento ou quantidade.
  if(!entradas.length||entradas.length>60||entradas.some(m=>m.tipo!=="TEXT"||!String(m.texto||"").trim()))
   return {erro:"Histórico sem entrada textual segura para retomar."};
  const atual=norm(entradas.map(m=>m.texto).join(" "));
  const pedeCatalogo=/\b(modelos?|catalogo|fotos?|produtos)\b/.test(atual)
   &&/\b(quero|queria|gostaria|sabe|saber|ver|conhecer|manda|envia|tem|ter)\b/.test(atual)
   &&!/\b(nao|cancelar|desistir|pix|pagamento|comprovante|reposicao)\b/.test(atual);
  if(pedeCatalogo){
   const texto=norm(entradas.map(m=>m.texto).join(' '));
   const categorias=[['camisas',/\bcami(?:sa|seta)s?\b/],['coletes',/\bcoletes?\b/],['shorts',/\bshorts?\b/],['abadás',/\babadas?\b/]] as const;
   const encontradas=categorias.filter(([,re])=>re.test(texto));
   const contexto='Ver modelos'+(encontradas.length?' de '+encontradas.map(([nome])=>nome).join(' e '):'');
   const estadoEntrada={bloco_atual:inicio.id,aguardando_cliente:true};
   const candidatos=fluxo.edges.filter((e:any)=>e.from===inicio.id&&/\b(modelos?|catalogo|fotos?|produtos)\b/.test(norm(e.label||e.sourceHandle)))
    .map((e:any)=>({e,plano:planejarRespostaEstrita(fluxo,estadoEntrada,String(e.label||e.sourceHandle),false,null,null,contexto)}))
    .filter(({plano}:any)=>plano.seguro&&plano.passos.length&&plano.passos.every((p:any)=>['CATALOGO','TEXTO'].includes(p.tipo)));
   const planos=new Set(candidatos.map(({plano}:any)=>JSON.stringify({passos:plano.passos,estado:plano.estado})));
   if(planos.size===1)return {estado:estadoEntrada,pendente:Boolean(pendente||pendenteSemBusiness),base,
    textoInicial:String(candidatos[0].e.label||candidatos[0].e.sourceHandle),textoContexto:contexto};
   return {erro:'Pedido de catálogo sem caminho publicado único; revisar conexões do fluxograma.'};
  }
  return {erro:"Histórico sem etapa identificável: dados do cliente precisam de revisão antes de retomar."};
 }
 return {estado:{bloco_atual:inicio.id,aguardando_cliente:true},pendente:Boolean(base),base,textoInicial:base&&!saudacao(base.texto)?entradas[0].texto:undefined};
}



