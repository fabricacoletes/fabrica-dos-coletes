export class ProductSaveUncertain extends Error{}
export class ProductEditConflict extends Error{}
export async function readProductSave(response:Response,editing:boolean){
 const d=await response.json().catch(()=>null);
 if(response.status===409&&d?.codigo==="PRODUTO_EDICAO_CONFLITO")throw new ProductEditConflict(d.erro||"Este produto mudou. Feche e reabra com os dados atuais.");
 if(response.status>=500||response.status===408||response.status===429)throw new ProductSaveUncertain("Não foi possível confirmar a gravação. Feche o formulário e confira a lista atual antes de tentar novamente.");
 if(!response.ok)throw Error(typeof d?.erro==="string"?d.erro:"Não foi possível salvar o produto.");
 if(d?.ok!==true||(editing?(typeof d?.versao!=="string"||!/^[0-9a-f]{32}$/i.test(d.versao)):(typeof d?.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id))))throw new ProductSaveUncertain("A resposta de gravação está incompleta. Feche o formulário e confira a lista atual antes de tentar novamente.");
 return d;
}
