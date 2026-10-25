import {resumirDadosPublicados} from "@/lib/whatsapp-published-budget-data";
import {planejarRespostaEstrita} from "@/lib/whatsapp-published-response-plan";
const norm=(v:any)=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
/** Reconciliação sem envio, criação de processo, alteração de preço ou inferência livre. */
export function reconciliarDadosOrcamento({fluxo,thread,processo,itens,mensagens,estado}:any){
 if(!fluxo.disponivel||fluxo.problemas?.length)throw Error('Fluxo publicado indisponível para reconciliar.');
 if(!processo?.ativo||String(processo.id)!==String(thread.processo_id)||String(processo.cliente_id)!==String(thread.cliente_id))throw Error('Orçamento e conversa não pertencem ao mesmo cliente.');
 if(estado.reiniciado_em){
  const limite=new Date(estado.reiniciado_em).getTime();
  mensagens=mensagens.filter((m:any)=>new Date(m.criado_em).getTime()>limite);
  if(!Number.isFinite(limite)||!mensagens.some((m:any)=>m.direcao==='ENTRADA'))
   return {preservado:true,motivo:'Contexto reiniciado: aguardando dados posteriores ao reinício.'};
  // Um orçamento preenchido antes do reinício não é fonte para o novo atendimento.
  if(itens.length&&(!processo.criado_em||new Date(processo.criado_em).getTime()<=limite))
   return {preservado:true,motivo:'Orçamento anterior ao reinício preservado; não reutilizar seus itens no novo contexto.'};
 }
 const pdf=mensagens.some((m:any)=>m.direcao==='SAIDA'&&m.tipo==='DOCUMENT'&&m.meta_message_id&&['ENVIADA','ENTREGUE','LIDA'].includes(m.status)
  &&(String(m.raw_json?.processo_id||'')===String(processo.id)||String(m.nome_arquivo||'').startsWith('#'+processo.numero+' - ')));
 if(pdf||processo.fase!=='ORCAMENTO'||processo.status!=='EM_ABERTO')return {preservado:true,motivo:'Etapa comercial existente preservada; nenhum PDF será recriado pela ativação.'};
 const coletaIds=['primeira-mensagem','boas-vindas','solicitar-dados-orcamento-pos-catalogo','perguntar-dados-faltantes','confirmar-dados-orcamento','ler-contexto-orcamento'];
 const ultimaSaida=mensagens.filter((m:any)=>m.direcao==='SAIDA'&&m.texto&&!/mensagem foi apagada/i.test(m.texto)).at(-1);
 if(ultimaSaida?.raw_json?.retomada_ia===true&&ultimaSaida.raw_json.origem==='FLUXO_PUBLICADO_ESTRITO'
  &&!mensagens.slice(mensagens.indexOf(ultimaSaida)+1).some((m:any)=>m.direcao==='ENTRADA'))return {preservado:true,motivo:'Retomada já enviada; aguardar resposta sem repetir a mensagem.'};
 if(estado.bloco_atual==='confirmar-dados-orcamento'&&ultimaSaida?.raw_json?.origem==='FLUXO_PUBLICADO_ESTRITO'
  &&ultimaSaida.raw_json.bloco===estado.bloco_atual&&new Date(ultimaSaida.raw_json.publicado_em).getTime()===new Date(fluxo.publicado_em).getTime())return {preservado:true,motivo:'Confirmação publicada já enviada; aguardar resposta sem repetir perguntas.'};
 if(estado.bloco_atual&&!coletaIds.includes(estado.bloco_atual))return {preservado:true,motivo:'Etapa operacional existente preservada.'};
 const anteriores=thread.dados_coletados||{};
 const dados:any={...anteriores,nome_cliente:String(anteriores.nome_cliente||''),equipe_empresa:String(anteriores.equipe_empresa||processo.equipe_empresa||''),itens_orcamento:(anteriores.itens_orcamento||[]).map((i:any)=>({...i}))};
 const entradas:any[]=mensagens.filter((m:any)=>m.direcao==='ENTRADA'&&m.tipo==='TEXT'&&String(m.texto||'').trim());
 const textos:string[]=entradas.map((m:any)=>String(m.texto));
 const categorias:Record<string,RegExp>={CAMISA:/\bcami(?:sa|seta)s?\b/,COLETE:/\bcoletes?\b/,SHORT:/\bshorts?\b/,ABADA:/\babadas?\b/};
 // A rotina pode completar um único produto explícito. Pedidos múltiplos exigem
 // o coletor existente; nunca distribuir quantidades entre produtos por suposição.
 const categoriasVistas=Object.entries(categorias).filter(([,re])=>textos.some(t=>re.test(norm(t))));
 if(!dados.itens_orcamento.length&&categoriasVistas.length===1)dados.itens_orcamento=[{categoria:categoriasVistas[0][0],descricao:({CAMISA:'Camisas',COLETE:'Coletes',SHORT:'Shorts',ABADA:'Abadás'} as Record<string,string>)[categoriasVistas[0][0]],modelo:'',variacao:'',quantidade:null,tamanhos:''}];
 if(dados.itens_orcamento.length!==1)throw Error('Reconciliação exige identificação única dos itens do orçamento.');
 const item=dados.itens_orcamento[0];
 if(!categorias[item.categoria])throw Error('Produto da memória precisa de conferência.');
 const modelos=new Set(textos.filter(t=>/^(?:modelo )?(face unica|unica face|dupla face)$/.test(norm(t))).map(t=>/dupla/.test(norm(t))?'DUPLA_FACE':'FACE_UNICA'));
 if(modelos.size>1)throw Error('Modelos conflitantes no histórico: conferir antes de retomar.');
 if(modelos.size===1){const modelo=[...modelos][0];if(item.modelo&&item.modelo!==modelo)throw Error('Modelo do histórico diverge da memória.');item.modelo=modelo;}
 const quantidades=new Set(textos.map(t=>norm(t).match(/^(?:eu )?(?:vou querer|quero|preciso de) (\d+)(?: unidades?| pecas?| camisas?| camisetas?| coletes?| shorts?| abadas?)?$/)?.[1]).filter(Boolean).map(Number));
 if(quantidades.size>1)throw Error('Quantidades conflitantes no histórico.');
 if(quantidades.size===1){const q=[...quantidades][0];if(item.quantidade&&Number(item.quantidade)!==q)throw Error('Quantidade do histórico diverge da memória.');item.quantidade=q;}
 const numero:Record<string,number>={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
 const distribuicoes=new Set<string>();
 for(const texto of textos){const partes=norm(texto).split(/ e | , /);if(partes.length<2)continue;const lista=partes.map(p=>p.match(/^(\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez) (?:tamanho )?(xgg|xg|gg|g|m|p)$/));if(lista.every(Boolean))distribuicoes.add(lista.map(m=>(numero[m![1]]??Number(m![1]))+' '+m![2].toUpperCase()).join(', '));}
 if(distribuicoes.size>1)throw Error('Distribuições conflitantes no histórico.');
 if(distribuicoes.size===1){const tamanho=[...distribuicoes][0];const old=resumirDadosPublicados({...dados,itens_orcamento:[item]}).dados.itens_orcamento[0].tamanhos;const canon=(v:string)=>norm(v).replace(/\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/g,w=>String(numero[w])).replace(/\be\b/g,'').replace(/\s+/g,' ').trim();if(old&&canon(old)!==canon(tamanho))throw Error('Tamanhos do histórico divergem da memória.');item.tamanhos=tamanho;}
 let manga='';const evidencias:any[]=[];
 for(let i=0;i<mensagens.length;i++){
  const m=mensagens[i],t=norm(m.texto);
  if(m.direcao==='ENTRADA'&&m.tipo==='TEXT'&&/\bmanga (longa|curta)\b/.test(t)){const v=t.match(/\bmanga (longa|curta)\b/)![1];if(manga&&manga!==v)throw Error('Mangas conflitantes no histórico.');manga=v;evidencias.push({campo:'manga',mensagem_id:m.id});}
  if(m.direcao==='SAIDA'&&m.enviado_por&&/\bmanga (longa|curta)\b/.test(t)&&/[?]/.test(String(m.texto))){
   const resposta=mensagens[i+1];
   if(resposta?.direcao==='ENTRADA'&&resposta.tipo==='TEXT'&&/^(sim|isso|correto|isso mesmo|confirmado)$/.test(norm(resposta.texto))){const v=t.match(/\bmanga (longa|curta)\b/)![1];if(manga&&manga!==v)throw Error('Confirmações de manga conflitantes.');manga=v;evidencias.push({campo:'manga',pergunta_id:m.id,mensagem_id:resposta.id});}
  }
 }
 if(item.categoria==='CAMISA'&&manga==='longa')item.descricao='Camiseta manga longa';
 if(item.categoria==='CAMISA'&&manga==='curta'&&/manga longa/.test(norm(item.descricao)))throw Error('Manga do histórico diverge da memória.');
 if(!dados.nome_cliente){
  const nome=entradas.find((m:any)=>/^[\p{L}][\p{L} .’'\-]{1,99}$/u.test(String(m.texto).trim())&&norm(thread.cliente_nome||thread.nome).split(' ')[0]===norm(m.texto));
  if(nome){dados.nome_cliente=String(thread.cliente_nome||thread.nome||nome.texto);evidencias.push({campo:'nome',mensagem_id:nome.id});}
 }
 if(itens.length){
  const bases=itens.filter((i:any)=>!/^adicional\b/.test(norm(i.descricao)));
  if(bases.length!==1)throw Error('Itens do orçamento exigem conferência antes de retomar.');
  const gravado=bases[0],nome=norm(gravado.descricao);
  if(!item.quantidade)item.quantidade=Number(gravado.quantidade);
  if(!item.modelo&&/\b(dupla face|face unica|unica face)\b/.test(nome))item.modelo=/dupla face/.test(nome)?'DUPLA_FACE':'FACE_UNICA';
  if(item.categoria==='CAMISA'&&!manga&&/manga longa/.test(nome))item.descricao='Camiseta manga longa';
  if(!categorias[item.categoria].test(nome)||Number(gravado.quantidade)!==Number(item.quantidade)
   ||(item.categoria==='CAMISA'&&/manga longa/.test(nome)!==/manga longa/.test(norm(item.descricao)))
   ||(item.modelo==='DUPLA_FACE'&&!/dupla face/.test(nome))||(item.modelo==='FACE_UNICA'&&/dupla face/.test(nome)))throw Error('Histórico e itens do orçamento divergem; orçamento preservado para conferência.');
 }
 const coleta=resumirDadosPublicados(dados);
 const origem=fluxo.nodes.find((n:any)=>n.id==='solicitar-dados-orcamento-pos-catalogo'&&n.type==='ai');
 if(!origem)throw Error('Coleta publicada indisponível para retomada.');
 const proximo={bloco_atual:origem.id,aguardando_cliente:true};
 const plano=planejarRespostaEstrita(fluxo,proximo,'',true,null,coleta);
 if(!plano.seguro||plano.passos.some((p:any)=>!['DADOS_COLETADOS','TEXTO'].includes(p.tipo)))throw Error('Reconciliação sem caminho publicado único para coleta ou confirmação.');
 return {preservado:false,coleta,estado:proximo,dados:{...coleta.dados,__coleta_publicada:{versao:fluxo.publicado_em,fontes:textos},__retomada_orcamento:{processo_id:String(processo.id),versao:fluxo.publicado_em,pendente:true,evidencias}},motivo:'Histórico e orçamento reconciliados; próxima mensagem seguirá para os dados pendentes ou confirmação publicada.'};
}

