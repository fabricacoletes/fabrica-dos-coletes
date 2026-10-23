const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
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
