import {validarColetaPublicada} from "@/lib/whatsapp-published-budget-data";
/** Process only a complete form with individually associated models and quantities.
 * Other histories and uncertain answers remain on the existing AI route. */
export function coletaFormularioMultiplos(fontes:string[]) {
 const textos=fontes.map(t=>t.trim()).filter(Boolean);
 if(!textos.length || textos.slice(0,-1).some(t=>!/^(?:2|oi|ol[aá]|bom dia|boa tarde|boa noite|quero (?:um )?or[çc]amento)[.!?\s]*$/i.test(t)))return null;
 const linhas=textos.at(-1)!.split(/\r?\n/).map(x=>x.trim().replace(/^[1-4](?:️⃣|[.)-])\s*/u,''));
 if(linhas.length!==4)return null;
 const nome=linhas[0].match(/^nome e sobrenome do respons[aá]vel\s*:\s*([\p{L}][\p{L} .’'\-]+)$/iu)?.[1]?.trim();
 const produtos=linhas[1].match(/^produto\(s\) desejado\(s\)\s*:?\s+(.+)$/i)?.[1];
 const modelos=linhas[2].match(/^modelo\s*\(face [uú]nica ou dupla face\)\s*:?\s+(.+)$/i)?.[1];
 const quantidades=linhas[3].match(/^quantidade de cada produto\s*:\s*(.+)$/i)?.[1];
 if(!nome || nome.split(/\s+/).length<2 || !produtos || !modelos || !quantidades)return null;
 const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const cats:Record<string,string>={colete:'COLETE',coletes:'COLETE',camisa:'CAMISA',camisas:'CAMISA',short:'SHORT',shorts:'SHORT'};
 const list=norm(produtos).split(/\s*(?:,|\be\b)\s*/).map(x=>x.trim());
 if(list.length<2||list.length>3)return null;
 const itens=list.map(x=>{const m=x.match(/^(coletes?|camisas?|shorts?)(?: (machao|simples))?$/);return m?cats[m[1]]:'';});
 if(itens.some(x=>!x)||new Set(itens).size!==itens.length)return null;
 const ms=norm(modelos).split(/\s*(?:,|\be\b)\s*|\s+(?=(?:coletes?|camisas?|shorts?)\s)/).filter(Boolean);
 const qs=norm(quantidades).split(/\s*(?:,|\be\b)\s*|\s+(?=\d+\s)/).filter(Boolean);
 const modelosPorCategoria=new Map<string,{valor:string;evidencia:string}>();
 for(const part of ms){const m=part.trim().match(/^(coletes?|camisas?|shorts?) (dupla face|face unica|unica face)$/);if(!m||modelosPorCategoria.has(cats[m[1]]))return null;modelosPorCategoria.set(cats[m[1]],{valor:m[2]==='dupla face'?'DUPLA_FACE':'FACE_UNICA',evidencia:m[2]});}
 const qtdPorCategoria=new Map<string,{valor:number;evidencia:string}>();
 for(const part of qs){const m=part.trim().match(/^(\d+) (coletes?|camisas?|shorts?)$/);if(!m||qtdPorCategoria.has(cats[m[2]]))return null;const q=Number(m[1]);if(!Number.isSafeInteger(q)||q<1||q>100000)return null;qtdPorCategoria.set(cats[m[2]],{valor:q,evidencia:m[1]});}
 if(modelosPorCategoria.size!==itens.length||qtdPorCategoria.size!==itens.length||itens.some(c=>!modelosPorCategoria.has(c)||!qtdPorCategoria.has(c)))return null;
 const c=(valor='',evidencia='')=>({valor,evidencia});
 return validarColetaPublicada({confianca:'ALTA',nome:c(nome,nome),equipe:c(),itens:itens.map(categoria=>({
  produto:c(categoria,categoria.toLowerCase()),modelo:modelosPorCategoria.get(categoria)!,quantidade:qtdPorCategoria.get(categoria)!,variacao:c(),tamanhos:c()
 }))},textos);
}
