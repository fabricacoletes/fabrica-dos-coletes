export const companyFields=["razao_social","nome_fantasia","cnpj","cep","logradouro","numero","complemento","bairro","cidade","uf","whatsapp","email"] as const;
export function validateCompanyInput(body:unknown):Record<string,string|null|undefined>{
 if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Dados da empresa inválidos.");
 const data=body as Record<string,unknown>;
 if(!companyFields.some(field=>Object.prototype.hasOwnProperty.call(data,field)))throw Error("Informe os dados da empresa.");
 for(const field of companyFields){
  const value=data[field];
  if(value!==undefined&&value!==null&&typeof value!=="string")throw Error("Os campos da empresa devem ser texto.");
 }
 return data as Record<string,string|null|undefined>;
}
