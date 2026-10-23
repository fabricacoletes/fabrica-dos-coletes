/** Dados extraídos com evidência literal; sem preços, IDs de produtos ou ações no ERP. */
export type CampoExtraido={valor:string;evidencia:string};
export type ItemExtraido={produto:CampoExtraido;modelo:CampoExtraido;quantidade:{valor:number|null;evidencia:string};tamanhos:CampoExtraido};
export type ColetaExtraida={confianca:string;nome:CampoExtraido;equipe:CampoExtraido;itens:ItemExtraido[]};
const normal=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
export function validarColetaPublicada(bruto:ColetaExtraida,fontes:string[]){
 if(bruto?.confianca!=="ALTA"||!Array.isArray(bruto.itens)||bruto.itens.length>20)throw Error("Dados do orçamento sem interpretação segura.");
 const textos=fontes.map(normal);
 const evidencia=(e:any)=>typeof e==="string"&&e.trim().length>0&&textos.some(t=>t.includes(normal(e)));
 const literal=(c:CampoExtraido,max:number)=>{
  if(!c||typeof c.valor!=="string"||typeof c.evidencia!=="string")throw Error("Campo de coleta inválido.");
  if(!c.valor&&!c.evidencia)return "";
  const valor=c.valor.trim();
  if(!valor||valor.length>max||/[\n\r{}<>]/.test(valor)||!evidencia(c.evidencia)||!normal(c.evidencia).includes(normal(valor)))throw Error("Dado sem evidência literal na conversa.");
  return valor;
 };
 const nome=literal(bruto.nome,100),equipe=literal(bruto.equipe,120);
 if(nome&&!/^[\p{L}][\p{L} .’'\-]+$/u.test(nome))throw Error("Nome informado exige conferência.");
 const categorias:Record<string,RegExp>={COLETE:/\bcoletes?\b/,CAMISA:/\bcamisas?\b/,SHORT:/\bshorts?\b/,ABADA:/\babadas?\b/};
 const itens=bruto.itens.map(i=>{
  const produto=i?.produto?.valor||"",modelo=i?.modelo?.valor||"";
  if(!categorias[produto]||!evidencia(i.produto.evidencia)||!categorias[produto].test(normal(i.produto.evidencia)))throw Error("Produto sem evidência na conversa.");
  if(modelo&&(!["FACE_UNICA","DUPLA_FACE"].includes(modelo)||!evidencia(i.modelo.evidencia)||!(modelo==="FACE_UNICA"?/\b(face unica|unica face)\b/:/\bdupla face\b/).test(normal(i.modelo.evidencia))))throw Error("Modelo sem evidência na conversa.");
  const qtd=i.quantidade?.valor;
  if(qtd!==null&&(!Number.isSafeInteger(qtd)||Number(qtd)<=0||Number(qtd)>100000||!evidencia(i.quantidade.evidencia)||!/^\d+$/.test(i.quantidade.evidencia.trim())||Number(i.quantidade.evidencia)!==qtd))throw Error("Quantidade sem evidência numérica segura.");
  const tamanhos=literal(i.tamanhos,150);
  const descricao={COLETE:"Coletes",CAMISA:"Camisas",SHORT:"Shorts",ABADA:"Abadás"}[produto as "COLETE"|"CAMISA"|"SHORT"|"ABADA"];
  return {descricao,categoria:produto,modelo,quantidade:qtd,tamanhos};
 });
 const faltantes:string[]=[];
 if(!nome||nome.trim().split(/\s+/).length<2)faltantes.push("nome");
 if(!itens.length)faltantes.push("produto","modelo","quantidade");
 else{
  if(itens.some(i=>i.categoria!=="ABADA"&&!i.modelo))faltantes.push("modelo");
  if(itens.some(i=>!i.quantidade))faltantes.push("quantidade");
 }
 const resumo=[nome?"Responsável: "+nome:"",equipe?"Equipe: "+equipe:"",...itens.map(i=>[i.quantidade?String(i.quantidade):"",i.descricao,i.modelo==="DUPLA_FACE"?"dupla face":i.modelo==="FACE_UNICA"?"face única":"",i.tamanhos?"— tamanhos: "+i.tamanhos:""].filter(Boolean).join(" "))].filter(Boolean).join("\n");
 return {dados:{nome_cliente:nome,equipe_empresa:equipe,itens_orcamento:itens},faltantes:[...new Set(faltantes)],resumo,completo:faltantes.length===0};
}

/** Perguntas são selecionadas do texto publicado, nunca redigidas pelo modelo. */
export function perguntasPublicadas(texto:string,faltantes:string[]){
 const linhas=texto.replace(/\\n/g,"\n").split("\n").filter(l=>/^\s*[1-5](?:️⃣|[.)-])/u.test(l));
 const campo=(l:string)=>{const t=normal(l);return /nome|responsavel/.test(t)?"nome":/quantidade/.test(t)?"quantidade":/modelo|face/.test(t)?"modelo":/produto/.test(t)?"produto":"";};
 if(faltantes.some(f=>!linhas.some(l=>campo(l)===f)))throw Error("Perguntas obrigatórias ausentes no bloco publicado.");
 return linhas.filter(l=>faltantes.includes(campo(l))).slice(0,3).map(l=>l.trim()).join("\n");
}
