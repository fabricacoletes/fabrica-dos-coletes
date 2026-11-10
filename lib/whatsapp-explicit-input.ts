import {validarColetaPublicada,resumirDadosPublicados} from "@/lib/whatsapp-published-budget-data";
import {nomeExplicitoNaMensagem,apresentacaoNaBoasVindas} from "@/lib/whatsapp-customer-name";
const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
/** Resposta aos campos publicados de um único produto já identificado.
 * Nome, modelo e quantidade precisam estar explícitos em linhas separadas. */
export function coletaCamposEmLinhas(mensagem:string,anteriores:any){
 const itens=anteriores?.itens_orcamento;
 if(!Array.isArray(itens)||itens.length!==1||!['COLETE','CAMISA','SHORT'].includes(itens[0].categoria))return null;
 const linhas=String(mensagem||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(linhas.length!==3)return null;
 let nome='',modelo='',quantidade:number|null=null;
 for(const linha of linhas){
  const t=normal(linha).replace(/[.!]$/,'');
  if(/^(?:dupla face|face unica|unica face)$/.test(t)){
   if(modelo)return null;modelo=t==='dupla face'?'DUPLA_FACE':'FACE_UNICA';continue;
  }
  const q=t.match(/^(\d{1,6})(?:\s+(?:pecas?|unidades?))?$/);
  if(q){if(quantidade!==null)return null;quantidade=Number(q[1]);continue;}
  const apresentacao=apresentacaoNaBoasVindas(linha);
  if(nome||!apresentacao||apresentacao.intencao)return null;
  nome=apresentacao.nome;
 }
 if(!nome||!modelo||!quantidade||quantidade>100000)return null;
 // Não sobrescrever campos já confirmados com dados contraditórios.
 if(anteriores.nome_cliente&&normal(anteriores.nome_cliente)!==normal(nome))return null;
 if(itens[0].modelo&&itens[0].modelo!==modelo)return null;
 if(itens[0].quantidade&&Number(itens[0].quantidade)!==quantidade)return null;
 return resumirDadosPublicados({...anteriores,nome_cliente:nome,itens_orcamento:[{...itens[0],modelo,quantidade}]});
}
/** Só atende uma gramática integral, com evidência literal. Demais entradas seguem a interpretação existente. */
/** Pedido único informado em mensagens separadas, sem inferir modelo ou nome. */
export function coletaFragmentadaExplicita(fontes:string[],nomeConhecido?:string|null){
 const linhas=fontes.map(s=>s.trim()).filter(Boolean);
 if(!linhas.length||linhas.length>25)return null;
 const produto=linhas.filter(s=>/\b(camisas?|coletes?|shorts?|abad[aá]s?)\b/i.test(s));
 const categorias=new Set(produto.map(s=>/\bcoletes?\b/i.test(s)?"COLETE":/\bcamisas?\b/i.test(s)?"CAMISA":/\bshorts?\b/i.test(s)?"SHORT":"ABADA"));
 if(categorias.size!==1)return null;
 const categoria=[...categorias][0];
 const quantidade=linhas.map(s=>s.match(/^(?:eu )?(?:vou querer|quero|preciso de|presiso de|gostaria de)\s+(\d+)\s*(?:unidades?|pe[cç]as?|camisas?|coletes?|shorts?|abad[aá]s?)?[.!]?$/i)).filter(Boolean);
 if(quantidade.length!==1)return null;
 const q=Number(quantidade[0]![1]);
 if(!Number.isSafeInteger(q)||q<1||q>100000)return null;
 const tamanho=linhas.filter(s=>/^(?:uma|um|duas|dois|tr[eê]s|\d+)\s+(?:p|m|g|gg|xg|xgg)\s+e\s+(?:uma|um|duas|dois|tr[eê]s|\d+)\s+(?:p|m|g|gg|xg|xgg)[.!]?$/i.test(s));
 if(tamanho.length>1)return null;
 const modelos=linhas.map(s=>({s,t:normal(s).replace(/[.!?]$/,"")})).filter(x=>/^(face unica|unica face|dupla face)$/.test(x.t));
 if(new Set(modelos.map(x=>x.t==="dupla face"?"DUPLA_FACE":"FACE_UNICA")).size>1)return null;
 const modelo=modelos.length?{valor:modelos[modelos.length-1].t==="dupla face"?"DUPLA_FACE":"FACE_UNICA",evidencia:modelos[modelos.length-1].s}:null;
 const nomeFonte=linhas.map(s=>({s,n:nomeExplicitoNaMensagem(s)})).filter(x=>x.n);
 // Resposta curta ao nome: usar só se o cliente escreveu exatamente o primeiro
 // nome já cadastrado. Não extrair nomes arbitrários de frases comerciais.
 if(!nomeFonte.length&&nomeConhecido){
  const primeiro=normal(nomeConhecido).split(" ")[0];
  const informados=linhas.filter(s=>{const t=normal(s).replace(/[.!?]$/,"");return t===primeiro||t===normal(nomeConhecido!);});
  if(informados.length===1&&/^[\p{L}][\p{L} .’'-]{1,99}$/u.test(informados[0]))
   nomeFonte.push({s:informados[0],n:informados[0].trim()});
 }

 if(nomeFonte.length>1)return null;
 const vazio=()=>({valor:"",evidencia:""});
 // A distribuição escrita por extenso é literal; não converter para números
 // e nem considerá-la confirmada sem conferir o total informado.
 const t=tamanho[0]||"";
 if(t){
  const valores:Record<string,number>={uma:1,um:1,duas:2,dois:2,tres:3};
  const partes=normal(t).replace(/[.!]$/,"").split(/\s+e\s+/).map(s=>s.match(/^(uma|um|duas|dois|tres|\d+)\s+(p|m|g|gg|xg|xgg)$/));
  if(partes.some(p=>!p)||partes.reduce((n,p)=>n+(valores[p![1]]||Number(p![1])),0)!==q)return null;
 }
 const match=/\b(camisas?|coletes?|shorts?|abad[aá]s?)\b/i.exec(produto[0]);
 if(!match)return null;
 return validarColetaPublicada({confianca:"ALTA",
  nome:nomeFonte[0]?{valor:nomeFonte[0].n!,evidencia:nomeFonte[0].n!}:vazio(),
  equipe:vazio(),itens:[{produto:{valor:categoria,evidencia:match[0]},
   modelo:modelo||vazio(),variacao:vazio(),quantidade:{valor:q,evidencia:quantidade[0]![1]},
   tamanhos:t?{valor:t,evidencia:t}:vazio()}]},linhas);
}
export function coletaSimplesExplicita(fontes:string[]){
 const vazio=()=>({valor:"",evidencia:""});
 let nome=vazio(),item:any=null;
 for(const fonte of fontes){
  const t=normal(fonte);
  if(/^(?:ola|oi|bom dia|boa tarde|boa noite|quero (?:um )?orcamento)[.!?]*$/.test(t))continue;
  const n=nomeExplicitoNaMensagem(fonte);
  if(n&&normal(fonte).replace(/[.!?]$/,"")===normal("Meu nome é "+n)){
   if(nome.valor&&normal(nome.valor)!==normal(n))return null;
   nome={valor:n,evidencia:n};continue;
  }
  const m=fonte.trim().match(/^(?:quero\s+)?(\d+)\s+(coletes?|camisas?|shorts?|abadás?|abadas?)(?:\s+(dupla face|face única|face unica|única face|unica face))?(?:\s+(?:tamanho|tam\.?)\s+(P|M|G|GG|XG|XGG))?[.!]?$/iu);
  if(!m)return null;
  const categoria=/^colete/.test(normal(m[2]))?"COLETE":/^camisa/.test(normal(m[2]))?"CAMISA":/^short/.test(normal(m[2]))?"SHORT":"ABADA";
  const proximo={produto:{valor:categoria,evidencia:m[2]},modelo:m[3]?{valor:normal(m[3])==="dupla face"?"DUPLA_FACE":"FACE_UNICA",evidencia:m[3]}:vazio(),variacao:vazio(),quantidade:{valor:Number(m[1]),evidencia:m[1]},tamanhos:m[4]?{valor:m[4],evidencia:m[4]}:vazio()};
  if(item&&JSON.stringify(item)!==JSON.stringify(proximo))return null;
  item=proximo;
 }
 if(!item&&!nome.valor)return null;
 return validarColetaPublicada({confianca:"ALTA",nome,equipe:vazio(),itens:item?[item]:[]},fontes);
}
export function categoriaCatalogoExplicita(texto:string){
 const t=normal(texto);
 if(/\b(?:nao|nunca|sem|dispenso)\b/.test(t))return null;
 if(!/\b(catalogo|conhecer|ver (?:os )?modelos|ver (?:os )?produtos|(?:manda|mandar|envia|enviar|quero|queria|gostaria de ver|pode mandar|pode enviar) (?:as |os |uma |umas |algumas )?(?:fotos?|modelos?|imagens?))\b/.test(t)||/\b(orcamento|preco|comprar|reposicao)\b/.test(t))return null;
 const categorias=[["CAMISA",/\bcamisas?\b/],["COLETE",/\bcoletes?\b/],["SHORT",/\bshorts?\b/],["ABADA",/\babadas?\b/]] as const;
 const encontradas=categorias.filter(([,re])=>re.test(t));
 return encontradas.length===1?encontradas[0][0]:null;
}

/** Cotação de um único item com quantidade e produto escritos literalmente. */
export function coletaCotacaoExplicita(fontes:string[]){
 const ultima=fontes.at(-1)?.trim();
 if(!ultima)return null;
 const t=normal(ultima).replace(/[?!.,]+$/g,'').trim();
 const m=t.match(/^(?:(?:quanto (?:fica|ficam|custa|custam|sai|saem)|qual (?:o )?(?:valor|preco)(?: de)?|quero|preciso de)\s+)?(\d+)\s+(coletes?|camisas?|camisetas?|shorts?|abadas?)\s*(dupla face|face unica|unica face)?(?:\s*(?:ta|fica|ficam|custa|custam|sai|saem|estao|esta))?\s*(?:quanto|qual (?:o )?(?:valor|preco))?\s*(dupla face|face unica|unica face)?$/);
 if(!m)return null;
 const categoria=/^colete/.test(m[2])?'COLETE':/^cami/.test(m[2])?'CAMISA':/^short/.test(m[2])?'SHORT':'ABADA';
 const modelos=[m[3],m[4]].filter(Boolean);
 if(new Set(modelos.map(v=>v==='dupla face'?'DUPLA_FACE':'FACE_UNICA')).size>1)return null;
 const nomes=fontes.map(s=>nomeExplicitoNaMensagem(s)).filter(Boolean);
 if(new Set(nomes.map(n=>normal(n!))).size>1)return null;
 // Outros produtos, variações ou tamanhos exigem o coletor completo, para não
 // descartar um segundo item ou sobrescrever informações do mesmo atendimento.
 const outras=fontes.slice(0,-1).map(normal).join(' ');
 const categorias=[['COLETE',/\bcoletes?\b/],['CAMISA',/\bcami(?:sa|seta)s?\b/],['SHORT',/\bshorts?\b/],['ABADA',/\babadas?\b/]] as const;
 if(categorias.some(([c,re])=>c!==categoria&&re.test(outras))||/\b(tamanho|tamanhos|personalizacao|personalizado|sublimacao|xg|xgg|gg|p|m|g|equipe|time|baba|empresa|nomes?|numeros?)\b/.test(outras)
  ||/\b\d+\s+(?:coletes?|cami(?:sa|seta)s?|shorts?|abadas?)\b/.test(outras))return null;
 const anteriores=[...outras.matchAll(/\b(dupla face|face unica|unica face)\b/g)].map(m=>m[1]==='dupla face'?'DUPLA_FACE':'FACE_UNICA');
 if(anteriores.some(v=>!modelos.length||v!==(modelos[0]==='dupla face'?'DUPLA_FACE':'FACE_UNICA')))return null;
 // A gramática não interpreta números de modelos como quantidade de peças.
 const evidencias=ultima.match(/\d+/g);
 if(evidencias?.length!==1)return null;
 const vazio=()=>({valor:'',evidencia:''});
 const modelo=modelos[0];
 return validarColetaPublicada({confianca:'ALTA',nome:nomes.length?{valor:nomes.at(-1)!,evidencia:nomes.at(-1)!}:vazio(),equipe:vazio(),itens:[{
  produto:{valor:categoria,evidencia:ultima.match(/coletes?|camisas?|camisetas?|shorts?|abad[aá]s?/i)![0]},
  quantidade:{valor:Number(m[1]),evidencia:evidencias[0]},
  modelo:modelo?{valor:modelo==='dupla face'?'DUPLA_FACE':'FACE_UNICA',evidencia:ultima.match(/dupla face|face [uú]nica|[uú]nica face/i)![0]}:vazio(),
  variacao:vazio(),tamanhos:vazio()
 }]},fontes);
}



