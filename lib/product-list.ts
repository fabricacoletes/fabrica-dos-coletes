export async function readProductList(response:Response){
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw Error(typeof data?.erro==="string"?data.erro:"Não foi possível carregar os produtos. Tente novamente.");
 const rows=data?.produtos;
 if(!Array.isArray(rows)||rows.some(p=>!p||typeof p!=="object"||typeof p.id!=="string"||typeof p.codigo!=="string"||typeof p.nome!=="string"||typeof p.ativo!=="boolean"||typeof p.versao!=="string"||!/^[0-9a-f]{32}$/i.test(p.versao))||new Set(rows.map(p=>p.id)).size!==rows.length)throw Error("Resposta de produtos inválida. Atualize a lista para tentar novamente.");
 return rows;
}
