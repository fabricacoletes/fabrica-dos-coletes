import {resolverEscolhaPublicada,textoSemNumero,opcoesQueExigemConexao} from '@/lib/whatsapp-menu-choice';
const automatico=(e:any)=>!e.sourceHandle||e.sourceHandle==='__default';
export const assinaturaFluxoConversacional=(f:any)=>JSON.stringify({...f,nodes:f.nodes.slice().sort((a:any,b:any)=>a.id.localeCompare(b.id)),edges:f.edges.slice().sort((a:any,b:any)=>a.id.localeCompare(b.id))},(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export function auditarFluxoConversacional(flow:any){
 const nodes=Array.isArray(flow?.nodes)?flow.nodes:[],edges=Array.isArray(flow?.edges)?flow.edges:[];
 const ids=new Set(nodes.map((n:any)=>n.id));const problemas:string[]=[];
 if(ids.size!==nodes.length)problemas.push('IDs de blocos repetidos.');
 for(const e of edges)if(!ids.has(e.from)||!ids.has(e.to))problemas.push('Conexão sem bloco: '+e.id);
 const reached=new Set<string>();const visitar=(id:string)=>{if(reached.has(id))return;reached.add(id);edges.filter((e:any)=>e.from===id).forEach((e:any)=>visitar(e.to))};
 const starts=nodes.filter((n:any)=>n.type==='start');if(starts.length!==1)problemas.push('O início deve ser único.');else visitar(starts[0].id);
 const blocos=nodes.map((n:any)=>{
  const saidas=edges.filter((e:any)=>e.from===n.id),entradas=edges.filter((e:any)=>e.to===n.id);
  const papel=n.type==='ai'?(n.choices?.length?'PERGUNTA_COM_OPCOES':'MENSAGEM_OU_PERGUNTA_LIVRE'):n.type==='customer'?'RESPOSTA_LIVRE':n.type==='condition'?'DECISAO_INTERNA':n.type==='finish'?'FIM':'ACAO_INTERNA';
  const erros:string[]=[];
  if(n.type!=='start'&&!entradas.length)erros.push('Sem entrada.');
  if(n.type!=='finish'&&!saidas.length)erros.push('Sem saída.');
  if(n.type==='finish'&&saidas.length)erros.push('Final com saída automática.');
  if(n.type==='ai'&&!String(n.text||'').trim())erros.push('Mensagem vazia.');
  if(n.type==='payment')erros.push('Pagamento exige conferência manual; não pode confirmar por texto.');
  for(const choice of opcoesQueExigemConexao(n,edges))if(!saidas.some((e:any)=>e.sourceHandle===choice||e.label===choice))erros.push('Opção sem conexão: '+choice);
  const menus=n.type==='ai'?(n.choices||[]).map((c:string,i:number)=>{
   const variantes=[String(i+1),textoSemNumero(c),c,String(i+1)+' '+textoSemNumero(c),String(i+1)+'\n'+textoSemNumero(c),String(i+1)+textoSemNumero(c)];
   const resultados=variantes.map(v=>resolverEscolhaPublicada(n,edges,v));
   if(resultados.some(r=>r.status!=='ESCOLHIDA')||new Set(resultados.map(r=>r.edge?.to)).size!==1)erros.push('Opção sem interpretação e destino únicos: '+c);
   return {opcao:c,variantes:variantes.length,destino:resultados[0]?.edge?.to||null,ok:resultados.every(r=>r.status==='ESCOLHIDA')};
  }):[];
  if(n.type==='customer'&&n.choices?.length)erros.push('Exemplos de texto livre não devem ser botões.');
  const padrao=saidas.filter(automatico);if(new Set(padrao.map((e:any)=>e.to)).size>1)erros.push('Saídas padrão apontam a destinos diferentes.');
  if(!reached.has(n.id))erros.push('Fora da jornada ativa.');
  erros.forEach(e=>problemas.push(n.id+': '+e));
  return {id:n.id,titulo:n.title,tipo:n.type,papel,entradas:entradas.length,saidas:saidas.length,menus,erros};
 });
 return {blocos:blocos.length,conexoes:edges.length,opcoes:blocos.reduce((s:number,n:any)=>s+n.menus.length,0),problemas,detalhes:blocos};
}

/** Keep executable journeys; archive obsolete automations in the transaction backup. */
export function organizarFluxoConversacional(original:any){
 const f=structuredClone(original);const changes:string[]=[];const get=(id:string)=>f.nodes.find((n:any)=>n.id===id);
 const edge=(from:string,to:string,opcao='__default')=>({id:'revisao-'+from+'-'+to+'-'+textoSemNumero(opcao).replace(/ /g,'-'),from,to,sourceHandle:opcao,...(opcao==='__default'?{}:{label:opcao})});
 const saidas=(id:string,novas:any[])=>{f.edges=f.edges.filter((e:any)=>e.from!==id).concat(novas)};
 const adicionar=(node:any)=>{if(!get(node.id))f.nodes.push(node)};
 const menu=['1️⃣ Quero um orçamento','2️⃣ Ver outra categoria','3️⃣ Tenho uma dúvida'];
 for(const n of f.nodes){
  if(n.type==='ai')n.text=String(n.text||'').replace(/\\n/g,'\n').replace(/\*\*/g,'*');
  if(n.type==='customer'){
   const out=f.edges.filter((e:any)=>e.from===n.id);
   if(out.length&&out.every((e:any)=>e.to===out[0].to)){
    n.examples=[...new Set([...(n.examples||[]),...out.map((e:any)=>e.label||e.sourceHandle).filter((s:any)=>s&&s!=='__default')])];
    n.choices=[];saidas(n.id,[edge(n.id,out[0].to)]);
   }
  }
  if(/^pos-catalogo(?:-(camisas|coletes|shorts|abadas))?$/.test(n.id)){
   n.choices=menu;saidas(n.id,[edge(n.id,'tag-gerar-orcamento',menu[0]),edge(n.id,'escolher-categoria-produtos',menu[1]),edge(n.id,'explicar-face-unica-dupla-face',menu[2])]);
  }
  if(n.type==='human'){
   n.title='ATENDIMENTO HUMANIZADO';saidas(n.id,[edge(n.id,'aguardar-atendimento-humano')]);
  }
  if(n.type==='finish')saidas(n.id,[]);
 }
 changes.push('Exemplos separados de botões; menus com rotas únicas; finais sem retomadas automáticas.');
 const pdf=get('enviar-orcamento-pronto');
 if(pdf){pdf.text='Seu orçamento está pronto! 😊\n\nEnviei o PDF com os detalhes. Como deseja continuar?';pdf.choices=['1️⃣ Quero fechar o pedido','2️⃣ Quero alterar','3️⃣ Não vou seguir'];
  saidas(pdf.id,[edge(pdf.id,'condicoes-pagamento-pos-pdf',pdf.choices[0]),edge(pdf.id,'tag-em-negociacao',pdf.choices[1]),edge(pdf.id,'cliente-desiste-orcamento',pdf.choices[2])]);}
 adicionar({id:'encaminhar-cartao-equipe',type:'ai',title:'Cartão: continuar com a equipe',text:'Vou encaminhar seu atendimento para nossa equipe preparar o pagamento por cartão e confirmar o pedido.'});
 adicionar({id:'human-cartao-revisado',type:'human',title:'ATENDIMENTO HUMANIZADO',text:'Preparar o link de cartão e conferir o pedido manualmente.'});
 saidas('encaminhar-cartao-equipe',[edge('encaminhar-cartao-equipe','human-cartao-revisado')]);
 saidas('human-cartao-revisado',[edge('human-cartao-revisado','aguardar-atendimento-humano')]);
 const pay=get('condicoes-pagamento-pos-pdf');if(pay){pay.choices=['1️⃣ PIX','2️⃣ Cartão de crédito'];saidas(pay.id,[edge(pay.id,'enviar-chave-pix-cadastrada',pay.choices[0]),edge(pay.id,'encaminhar-cartao-equipe',pay.choices[1])]);}
 // A desistência do orçamento não cancela uma venda nem muda sua etapa.
 saidas('cliente-desiste-orcamento',[edge('cliente-desiste-orcamento','finish-muz18nls-b75c')]);
 changes.push('Pós-PDF com escolhas claras; cartão encaminhado à equipe; sem converter venda ou confirmar pagamento por mensagem.');
 // Reposição: identificar de forma restrita ao próprio cliente, coletar itens,
 // depois obter a conferência do vendedor exigida pela política comercial.
 const rep=get('pedir-identificacao-reposicao');if(rep)rep.text='Claro! Fazemos reposição a partir de 1 unidade. 😊\n\nInforme o nome da equipe/baba/empresa ou o número do pedido anterior. Nossa equipe conferirá a reposição antes da liberação.';
 const items=get('perguntar-itens-reposicao');if(items)items.text='Localizei o pedido anterior. 😊\n\nQuais produtos e quantidades você deseja repor? Se souber os tamanhos, informe também.';
 adicionar({id:'encaminhar-reposicao-conferencia',type:'ai',title:'Reposição: conferir com vendedor',text:'Recebi suas informações. Vou encaminhar a reposição para nossa equipe conferir os itens e preparar o orçamento com os preços atuais.'});
 saidas('customer-muygy8iv-o4a5',[edge('customer-muygy8iv-o4a5','encaminhar-reposicao-conferencia')]);
 saidas('encaminhar-reposicao-conferencia',[edge('encaminhar-reposicao-conferencia','tag-humanizado-reposicao')]);
 changes.push('Reposição com busca do próprio cliente e conferência do vendedor; sem reutilizar preço antigo ou liberar material automaticamente.');
 // Layout e produção dependem exclusivamente das alterações manuais nas etiquetas/vendas.
 const info=get('explicar-face-unica-dupla-face');if(info){info.text=String(info.text).replace(/\n\n📅[^\n]*/,'\n\n📅 O prazo de entrega consta no orçamento e é confirmado pela nossa equipe.');info.title='Explicações sobre os produtos';}
 const prazo=get('resposta-prazo-entrega');if(prazo){prazo.text='O prazo de entrega é informado no orçamento. Nossa equipe confirma a previsão do seu pedido e avisa quando o material estiver pronto.\n\nComo deseja continuar?';prazo.choices=['1️⃣ Ver produtos','2️⃣ Quero um orçamento','3️⃣ Falar com atendente'];saidas(prazo.id,[edge(prazo.id,'escolher-categoria-produtos',prazo.choices[0]),edge(prazo.id,'tag-gerar-orcamento',prazo.choices[1]),edge(prazo.id,'verificar-horario-atendimento-humano',prazo.choices[2])]);}
 // Only reachable nodes remain active. Full original graph is retained in backup.
 const reachable=new Set<string>();const visit=(id:string)=>{if(reachable.has(id))return;reachable.add(id);f.edges.filter((e:any)=>e.from===id).forEach((e:any)=>visit(e.to))};visit('inicio');
 const arquivados=f.nodes.filter((n:any)=>!reachable.has(n.id)).map((n:any)=>n.id);
 f.nodes=f.nodes.filter((n:any)=>reachable.has(n.id));f.edges=f.edges.filter((e:any)=>reachable.has(e.from)&&reachable.has(e.to));
 const rows:Record<string,number>={};const depths=new Map<string,number>([['inicio',0]]),queue=['inicio'];
 const boasCatalogo=get('ai-muy7hsxy-tr0f');if(boasCatalogo)boasCatalogo.title='Boas-vindas e escolha do catálogo';
 const respostaReposicao=get('customer-muygy8iv-o4a5');if(respostaReposicao){respostaReposicao.title='Cliente informa itens da reposição';respostaReposicao.text='Resposta em texto livre com os produtos, quantidades e tamanhos desejados para a reposição.';respostaReposicao.examples=['Quero uma camisa tamanho P','Preciso de 2 coletes tamanho G'];}
 const boas=get('boas-vindas');if(boas)boas.text=String(boas.text).replace('🩳 Shorts face única ou dupla face','🩳 Shorts personalizados');
 for(let i=0;i<queue.length;i++)for(const e of f.edges.filter((e:any)=>e.from===queue[i]))if(!depths.has(e.to)){depths.set(e.to,depths.get(queue[i])!+1);queue.push(e.to)}
 for(const n of f.nodes){const col=depths.get(n.id)||0;const row=rows[col]||0;rows[col]=row+1;n.x=80+col*390;n.y=80+row*420;
  n.interaction=n.type==='ai'?(n.choices?.length?'MENU':'TEXTO_LIVRE'):n.type==='customer'?'TEXTO_LIVRE':n.type==='finish'?'FIM':'INTERNO';}
 f.revisao_conversacional=1;
 return {fluxo:f,alteracoes:changes,arquivados,antes:auditarFluxoConversacional(original),depois:auditarFluxoConversacional(f)};
}
