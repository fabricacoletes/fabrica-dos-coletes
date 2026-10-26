export const MINIMOS_LINK={CAMISA:12,COLETE:12,SHORT:12,ABADA:20} as const;
export type CategoriaLink=keyof typeof MINIMOS_LINK;
const norm=(v:any)=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
export function categoriaLink(p:any):CategoriaLink|null{
 const n=norm(p.nome),t=norm(p.tamanho);
 if(p.ativo!==true||p.automacao_ativa!==true||p.uso_interno||!/^UN(?:D)?$/.test(norm(p.unidade))||(t&&!/^(?:(?:TAM|TAMANHO) )?P AO GG$/.test(t)))return null;
 if(/^CAMI(?:SA|SETA)\b/.test(n)&&!/JUIZ/.test(n))return 'CAMISA';
 if(/^COLETE\b/.test(n))return 'COLETE';
 if(/^SHORTS?\b/.test(n))return 'SHORT';
 if(/^ABADA\b/.test(n))return 'ABADA';
 return null;
}
export function telefoneLink(v:any){
 let n=String(v||'').replace(/\D/g,'');if(n.length===13&&n.startsWith('55'))n=n.slice(2);
 if(!/^[1-9][0-9]9[0-9]{8}$/.test(n))throw Error('Informe um WhatsApp válido com DDD.');
 return '55'+n;
}
const campo=(v:any,max:number)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max||/[\x00-\x1f<>]/.test(v))throw Error('Confira os campos de identificação.');return v.trim().replace(/\s+/g,' ');};
export function validarPedidoLink(body:any,produtos:any[]){
 const telefone=telefoneLink(body.telefone),nome=campo(body.nome,60),sobrenome=campo(body.sobrenome,100),equipe=campo(body.equipe,120);
 if(!/^[\\p{L}][\\p{L} '-]{1,59}$/u.test(nome)||!/^[\\p{L}][\\p{L} '-]{1,99}$/u.test(sobrenome))throw Error('Informe nome e sobrenome para seu cadastro.');
 if(!Array.isArray(body.itens)||!body.itens.length||body.itens.length>20)throw Error('Adicione entre 1 e 20 produtos.');
 const itens:any[]=[],vistos=new Map<string,any>();
 for(const item of body.itens){
  const p=produtos.find(p=>String(p.id)===item?.produto_id);const categoria:CategoriaLink|null=p?categoriaLink(p):null;
  if(!p||!categoria)throw Error('Selecione um produto disponível.');
  const q=item.quantidade;
  if(typeof q!=='number'||!Number.isSafeInteger(q)||q<MINIMOS_LINK[categoria]||q>10000)throw Error(p.nome+': quantidade mínima de '+MINIMOS_LINK[categoria]+' unidades.');
  const centavos=Math.round(Number(p.preco)*100);
  if(!Number.isSafeInteger(centavos*q)||!Number.isSafeInteger(centavos)||centavos<=0||Math.abs(Number(p.preco)*100-centavos)>0.00001)throw Error('Produto indisponível no momento.');
  const anterior=vistos.get(String(p.id));
  if(anterior){anterior.quantidade+=q;anterior.subtotal=anterior.quantidade*centavos/100;if(anterior.quantidade>10000)throw Error('Quantidade acima do limite por produto.');}
  else{const i={produto_id:String(p.id),descricao:String(p.nome),quantidade:q,valor_unitario:centavos/100,desconto:0,subtotal:q*centavos/100};itens.push(i);vistos.set(String(p.id),i);}
 }
 itens.sort((a,b)=>a.produto_id.localeCompare(b.produto_id));
 return {telefone,nome:nome+' '+sobrenome,primeiro_nome:nome,sobrenome,equipe,itens,total:itens.reduce((s,i)=>s+Math.round(i.subtotal*100),0)/100};
}
