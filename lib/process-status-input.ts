const STATUS=new Set(["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"]);
export function parseProcessStatusInput(input:unknown):{status:string;status_anterior?:string}{
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Dados de status inválidos.");
 const body=input as Record<string,unknown>;
 if(Object.keys(body).some(key=>!["status","status_anterior"].includes(key)))throw Error("Campo não permitido na alteração de status.");
 if(typeof body.status!=="string"||!STATUS.has(body.status.toUpperCase()))throw Error("Status inválido.");
 if(body.status_anterior!==undefined&&(typeof body.status_anterior!=="string"||!STATUS.has(body.status_anterior.toUpperCase())))throw Error("Status anterior inválido.");
 return {status:body.status.toUpperCase(),...(body.status_anterior===undefined?{}:{status_anterior:(body.status_anterior as string).toUpperCase()})};
}
