/** Dados extraídos com evidência literal; sem preços, IDs de produtos ou ações no ERP. */
export type CampoExtraido={valor:string;evidencia:string};
export type ItemExtraido={produto:CampoExtraido;modelo:CampoExtraido;variacao?:CampoExtraido;quantidade:{valor:number|null;evidencia:string};tamanhos:CampoExtraido};
export type ColetaExtraida={confianca:string;nome:CampoExtraido;equipe:CampoExtraido;itens:ItemExtraido[]};
const normal=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
export function validarColetaPublicada(bruto:ColetaExtraida,fontes:string[],parcial=false){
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
  if(!(parcial&&!produto&&!i.produto.evidencia)&&(!categorias[produto]||!evidencia(i.produto.evidencia)||!categorias[produto].test(normal(i.produto.evidencia))))throw Error("Produto sem evidência na conversa.");
  if(modelo&&(!["FACE_UNICA","DUPLA_FACE"].includes(modelo)||!evidencia(i.modelo.evidencia)||!(modelo==="FACE_UNICA"?/\b(face unica|unica face)\b/:/\bdupla face\b/).test(normal(i.modelo.evidencia))))throw Error("Modelo sem evidência na conversa.");
  const qtd=i.quantidade?.valor;
  if(qtd!==null&&(!Number.isSafeInteger(qtd)||Number(qtd)<=0||Number(qtd)>100000||!evidencia(i.quantidade.evidencia)||!/^\d+$/.test(i.quantidade.evidencia.trim())||Number(i.quantidade.evidencia)!==qtd))throw Error("Quantidade sem evidência numérica segura.");
  const tamanhos=literal(i.tamanhos,150);
  const variacao=i.variacao?.valor||"";
  const variacoes:Record<string,RegExp>={SEM_PERSONALIZACAO:/\bsem personalizacao\b/,PERSONALIZACAO:/\b(?:com personalizacao|colorido personalizado|colorido com personalizacao)\b/,SUBLIMACAO_TOTAL:/\bsublimacao total\b/};
  if(variacao&&(!variacoes[variacao]||!evidencia(i.variacao?.evidencia)||!variacoes[variacao].test(normal(i.variacao!.evidencia))))throw Error("Variação do produto sem evidência na conversa.");
  if(["COLETE","CAMISA","SHORT"].includes(produto)&&variacao&&variacao!=="SUBLIMACAO_TOTAL")throw Error("ATENDIMENTO_VARIACAO: Produto fora do padrão de sublimação total.");
  const descricao={COLETE:"Coletes",CAMISA:"Camisas",SHORT:"Shorts",ABADA:"Abadás"}[produto as "COLETE"|"CAMISA"|"SHORT"|"ABADA"];
  return {descricao,categoria:produto,modelo,variacao,quantidade:qtd,tamanhos};
 });
 return resumirDadosPublicados({nome_cliente:nome,equipe_empresa:equipe,itens_orcamento:itens});
}

/** Preserva a evidência original, mas normaliza distribuições por extenso
 * para o formato necessário ao orçamento e ao cálculo por tamanho. */
function normalizarTamanhosConfirmados(valor:string){
 const original=String(valor||"").trim();
 const t=original.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[.!]$/,"");
 const partes=t.split(/\s+e\s+|\s*,\s*/);
 if(partes.length<2||partes.length>6)return original;
 const numeros:Record<string,number>={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
 const vistos=new Set<string>();
 const convertidos:string[]=[];
 for(const parte of partes){
  const m=parte.match(/^(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|\d+)\s*(?:unidades?\s*)?(?:tamanho\s*)?(xgg|xg|gg|g|m|p)$/);
  if(!m||vistos.has(m[2]))return original;
  vistos.add(m[2]);
  const n=numeros[m[1]]??Number(m[1]);
  if(!Number.isSafeInteger(n)||n<=0)return original;
  convertidos.push(n+" "+m[2].toUpperCase());
 }
 return convertidos.join(", ");
}
export function resumirDadosPublicados(dados:{nome_cliente:string;equipe_empresa:string;itens_orcamento:Array<any>}){
 const nome=dados.nome_cliente,equipe=dados.equipe_empresa,itens=dados.itens_orcamento.map(i=>({...i,tamanhos:normalizarTamanhosConfirmados(i.tamanhos)}));
 for(const i of itens)if(["COLETE","CAMISA","SHORT"].includes(i.categoria)&&i.variacao&&i.variacao!=="SUBLIMACAO_TOTAL")throw Error("ATENDIMENTO_VARIACAO: Produto fora do padrão de sublimação total.");
 const faltantes:string[]=[];
 if(!nome.trim())faltantes.push("nome");
 if(!itens.length)faltantes.push("produto","modelo","quantidade");
 else{
  if(itens.some(i=>i.categoria!=="ABADA"&&!i.modelo))faltantes.push("modelo");
  if(itens.some(i=>!i.quantidade))faltantes.push("quantidade");
 }
 // A counted size distribution must account for the entire declared item.
 for(const i of itens){
  const distribuicao=[...String(i.tamanhos||"").toUpperCase().matchAll(/\b(\d+)\s*(?:(?:UNIDADES?|PECAS?|PEÇAS?)\s*)?(?:TAMANHOS?\s*)?(XGG|XG|GG|G|M|P)\b/g)];
  if(/\d/.test(String(i.tamanhos||""))&&i.quantidade&&(!distribuicao.length||distribuicao.some(m=>Number(m[1])<=0)||distribuicao.reduce((n,m)=>n+Number(m[1]),0)!==Number(i.quantidade)))faltantes.push("tamanhos");
 }
 const resumo=[nome?"Responsável: "+nome:"",equipe?"Equipe: "+equipe:"",...itens.map(i=>[i.quantidade?String(i.quantidade):"",i.descricao,i.modelo==="DUPLA_FACE"?"dupla face":i.modelo==="FACE_UNICA"?"face única":"",i.variacao==="SEM_PERSONALIZACAO"?"sem personalização":i.variacao==="PERSONALIZACAO"?"colorido com personalização":(i.variacao==="SUBLIMACAO_TOTAL"||(!i.variacao&&["COLETE","CAMISA","SHORT"].includes(i.categoria)))?"sublimação total":"",i.tamanhos?"— tamanhos: "+i.tamanhos:""].filter(Boolean).join(" "))].filter(Boolean).join("\n");
 return {dados:{...dados,itens_orcamento:itens},faltantes:[...new Set(faltantes)],resumo,completo:faltantes.length===0};
}

/** Alteração parcial validada só contra a mensagem atual. Não substituir campos omitidos. */
export function aplicarAlteracaoPublicada(anteriores:any,parcial:ReturnType<typeof validarColetaPublicada>){
 if(!anteriores?.__coleta_publicada||!Array.isArray(anteriores.itens_orcamento))throw Error("Orçamento sem dados coletados confirmados para alterar.");
 const itens=anteriores.itens_orcamento.map((i:any)=>({...i}));
 const tocados=new Set<number>();let alterou=false;
 for(const p of parcial.dados.itens_orcamento){
  const candidatos=itens.map((i:any,index:number)=>({i,index})).filter(({i}:any)=>!p.categoria||i.categoria===p.categoria);
  if(candidatos.length!==1)throw Error("Não foi possível identificar um único item para alterar.");
  const {i,index}=candidatos[0];
  if(tocados.has(index))throw Error("Alterações contraditórias para o mesmo item.");
  tocados.add(index);
  if(p.modelo){i.modelo=p.modelo;alterou=true;}
  if(p.variacao){i.variacao=p.variacao;alterou=true;}
  if(p.quantidade!==null){i.quantidade=p.quantidade;alterou=true;}
  if(p.tamanhos){i.tamanhos=p.tamanhos;alterou=true;}
 }
 const nome=parcial.dados.nome_cliente||anteriores.nome_cliente;
 const equipe=parcial.dados.equipe_empresa||anteriores.equipe_empresa;
 if(parcial.dados.nome_cliente||parcial.dados.equipe_empresa)alterou=true;
 if(!alterou)throw Error("Nenhuma alteração explícita identificada com segurança.");
 return resumirDadosPublicados({nome_cliente:nome,equipe_empresa:equipe,itens_orcamento:itens});
}

/** Gramática completa para mudança exclusiva de quantidade; não aceita instruções extras. */
export function alterarQuantidadeExplicita(anteriores:any,mensagem:string){
 const t=normal(mensagem);
 const m=t.match(/^(?:altere|alterar|mude|mudar)\s+(?:(?:apenas|somente)\s+)?(?:a\s+)?quantidade\s+para\s+(\d+)\s*(coletes?|camisas?|shorts?|abadas?|unidades?|pecas?)?\s*[.,]?\s*(?:mantenha\s+(?:os\s+)?(?:demais|outros)\s+dados[.!]?)?$/);
 if(!m)return null;
 const q=Number(m[1]);
 if(!Number.isSafeInteger(q)||q<=0||q>100000)throw Error("Quantidade inválida para alteração.");
 const palavra=m[2]||"";
 const categoria=/^colete/.test(palavra)?"COLETE":/^camisa/.test(palavra)?"CAMISA":/^short/.test(palavra)?"SHORT":/^abada/.test(palavra)?"ABADA":"";
 const vazio={valor:"",evidencia:""};
 const parcial=validarColetaPublicada({confianca:"ALTA",nome:vazio,equipe:vazio,itens:[{
  produto:categoria?{valor:categoria,evidencia:palavra}:vazio,modelo:vazio,tamanhos:vazio,quantidade:{valor:q,evidencia:m[1]}
 }]},[mensagem],true);
 return aplicarAlteracaoPublicada(anteriores,parcial);
}

/** Perguntas são selecionadas do texto publicado, nunca redigidas pelo modelo. */
export function perguntasPublicadas(texto:string,faltantes:string[],dados?:any){
 const linhas=texto.replace(/\\n/g,"\n").split("\n").filter(l=>/^\s*[1-5](?:️⃣|[.)-])/u.test(l));
 const campo=(l:string)=>{const t=normal(l);return /tamanhos/.test(t)?"tamanhos":/nome|responsavel/.test(t)?"nome":/quantidade/.test(t)?"quantidade":/modelo|face/.test(t)?"modelo":/produto/.test(t)?"produto":"";};
 if(faltantes.some(f=>!linhas.some(l=>campo(l)===f)))throw Error("Perguntas obrigatórias ausentes no bloco publicado.");
 return linhas.filter(l=>faltantes.includes(campo(l))).slice(0,5).map(l=>{
  const f=campo(l),itens=dados?.itens_orcamento;
  if(!Array.isArray(itens)||itens.length<2||!['modelo','quantidade','tamanhos'].includes(f))return l.trim().replace(/^[1-5](?:️⃣|[.)-])\s*/u,"• ");
  const pendentes=itens.filter((i:any)=>resumirDadosPublicados({...dados,itens_orcamento:[i]}).faltantes.includes(f));
  const nomes=[...new Set(pendentes.map((i:any)=>String(i.descricao||i.categoria||'').trim()).filter(Boolean))];
  return l.trim().replace(/^[1-5](?:️⃣|[.)-])\s*/u,"• ")+(nomes.length?' — '+nomes.join(', '):'');
 }).join("\n");
}

/** Complete, literal grammar for a single item's counted size revision. */
export function alterarDistribuicaoExplicita(anteriores:any,mensagem:string){
 const t=normal(mensagem);
 const m=t.match(/^(?:quero |gostaria de )?(?:alterar|altere|mudar|mude)\s+(?:(?:a\s+)?quantidade\s+|a\s+)?para\s+(\d+)\s+(coletes?|camisas?|shorts?|abadas?)\s+(dupla face|face unica|unica face)\s*:\s*(.+?)(?:[.]\s*mantenha (?:os )?demais dados[.]?)?$/);
 if(!m)return null;
 const partes=m[4].replace(/[.]$/,'').split(/\s*(?:,|\be\b)\s*/).filter(Boolean);
 const vistos=new Set<string>();
 if(!partes.length||partes.length>6)return null;
 const tamanhos=partes.map(p=>{
  const x=p.match(/^(\d+)\s*(?:unidades?\s*)?(?:tamanho\s*)?(xgg|xg|gg|g|m|p)$/);
  if(!x||vistos.has(x[2])||Number(x[1])<=0||Number(x[1])>100000)throw Error("Distribuição de tamanhos exige conferência.");
  vistos.add(x[2]);return x[1]+" "+x[2].toUpperCase();
 }).join(', ');
 const categoria=/^colete/.test(m[2])?'COLETE':/^camisa/.test(m[2])?'CAMISA':/^short/.test(m[2])?'SHORT':'ABADA';
 const quantidade=Number(m[1]);
 if(!Number.isSafeInteger(quantidade)||quantidade<=0||quantidade>100000)throw Error("Quantidade inválida para alteração.");
 return aplicarAlteracaoPublicada(anteriores,{dados:{nome_cliente:'',equipe_empresa:'',itens_orcamento:[{categoria,descricao:'',modelo:m[3]==='dupla face'?'DUPLA_FACE':'FACE_UNICA',variacao:'',quantidade,tamanhos}]}} as any);
}


