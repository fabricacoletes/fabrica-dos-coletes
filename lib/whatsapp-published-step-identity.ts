const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
/** Menus de catálogo aceitam só renomes equivalentes, com as mesmas rotas. */
export function estruturasEtapaEquivalentes(antes:unknown,depois:unknown){
 if(typeof antes!=="string"||typeof depois!=="string")return false;
 if(antes===depois)return true;
 try{
  const a=JSON.parse(antes),b=JSON.parse(depois);
  if(a.id!==b.id||!/^pos-catalogo(?:-(?:camisas|coletes|shorts|abadas))?$/.test(a.id)||a.tipo!=="ai"||b.tipo!=="ai")return false;
  const opcao=(v:string)=>{
   const t=norm(v).replace(/^[1-9]\d*\s+/,"");
   if(["solicitar um orcamento","quero um orcamento"].includes(t))return "orcamento";
   if(["conhecer outros produtos","ver outra categoria"].includes(t))return "categoria";
   if(["tirar uma duvida","tenho uma duvida"].includes(t))return "duvida";
   return t;
  };
  const canon=(s:any)=>({id:s.id,tipo:s.tipo,escolhas:s.escolhas.map(opcao),saidas:s.saidas.map((e:any)=>({...e,opcao:opcao(e.opcao)})).sort((x:any,y:any)=>JSON.stringify(x).localeCompare(JSON.stringify(y)))});
  return JSON.stringify(canon(a))===JSON.stringify(canon(b));
 }catch{return false;}
}
/** Identidade e conexões, sem texto/posição: uma edição editorial não troca a etapa. */
export function estruturaEtapaPublicada(fluxo:any,id:string){
 const nos=fluxo.nodes.filter((n:any)=>n.id===id);
 if(nos.length!==1)return null;
 const n=nos[0];
 const saidas=fluxo.edges.filter((e:any)=>e.from===id).map((e:any)=>({
  opcao:norm(e.sourceHandle||e.label||"__default"),destino:e.to,
  tipo:fluxo.nodes.find((d:any)=>d.id===e.to)?.type||""
 })).sort((a:any,b:any)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return JSON.stringify({id:n.id,tipo:n.type,escolhas:(n.choices||[]).map(norm),saidas});
}
/** Somente o conteúdo informativo configurado. Nunca autoriza ações ou completa dados. */
export function respostaInformativaPublicada(no:any,pergunta:string):string|null{
 if(no?.id!=="explicar-face-unica-dupla-face"||no.type!=="ai"||(no.choices||[]).length)return null;
 const t=norm(pergunta);
 if(!/^(?:(?:qual|como|quando|o que|me fale|me explique|quero saber|gostaria de saber|pode me informar)\b)/.test(t))return null;
 const temas=[
  {pergunta:/\b(prazo|dias uteis|demora|tempo de producao)\b/,secao:/^prazo de producao\b/},
  {pergunta:/\b(sublimacao|sublimado|sublimada)\b/,secao:/^sublimacao\b/},
  {pergunta:/\b(tecido|dry fit)\b/,secao:/^tecido\b/},
  {pergunta:/\b(reposicao|repor)\b/,secao:/^reposicao\b/},
 ];
 const encontrados=temas.filter(x=>x.pergunta.test(t));
 if(encontrados.length!==1)return null;
 const partes=String(no.text||"").replace(/\\n/g,"\n").split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean);
 const trechos=partes.filter(s=>encontrados[0].secao.test(norm(s)));
 if(trechos.length!==1||/\{[a-z_][a-z0-9_]*\}/i.test(trechos[0]))return null;
 return trechos[0];
}

/** Guard global: impede TEXTO sem proveniência do bloco publicado.
 * Variáveis tipadas podem substituir somente placeholders explícitos. */
export function textoPertenceAoBlocoPublicado(fluxo:any,id:string,texto:string){
 const nos=fluxo.nodes.filter((n:any)=>n.id===id&&n.type==="ai");
 if(nos.length!==1||typeof texto!=="string"||!texto.trim())return false;
 const no=nos[0];
 const original=String(no.text||"").replace(/\\n/g,"\n").trim();
 if(!original)return false;
 const choices=Array.isArray(no.choices)?no.choices.filter((x:any)=>String(x).trim()):[];
 const opcoes=choices.join("\n");
 const candidatos=[original,opcoes?original+"\n\n"+opcoes:original];
 if(candidatos.includes(texto))return true;
 if(id==="solicitar-dados-orcamento-pos-catalogo"&&!choices.length&&texto===original.replace(/^[ \t]*[1-5](?:️⃣|[.)-])[ \t]*/gmu,"• "))return true;
 // Resposta informativa = seção literal do bloco autorizado, sem reformular.
 if(id==="explicar-face-unica-dupla-face"&&original.split(/\n\s*\n/).map(s=>s.trim()).includes(texto))return true;
 // Campos substituíveis ficam delimitados por chaves no texto publicado.
 for(const modelo of candidatos){
  if(!/\{(?:resumo_do_orcamento|perguntas_dados_faltantes)\}/.test(modelo))continue;
  const partes=modelo.split(/\{(?:resumo_do_orcamento|perguntas_dados_faltantes)\}/);
  if(partes.length<2)continue;
  let cursor=0,ok=true;
  for(const parte of partes){
   if(!parte)continue;
   const at=texto.indexOf(parte,cursor);
   if(at<cursor){ok=false;break;}
   cursor=at+parte.length;
  }
  if(ok&&texto.endsWith(partes[partes.length-1]))return true;
 }
 return false;
}


