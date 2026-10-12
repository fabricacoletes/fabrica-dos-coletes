import {companyFields,validateCompanyInput} from "@/lib/company-input";
import {formatPhone} from "@/lib/phone";
export async function updateCompany(queryable:{query:(sql:string,values:any[])=>Promise<{rowCount:number|null}>},input:unknown,userId:string,version?:string){
 const body=validateCompanyInput(input);
 const fields=companyFields.filter(field=>Object.prototype.hasOwnProperty.call(body,field)&&body[field]!==undefined);
 if(!fields.length)throw Error("Informe os dados da empresa.");
 const values:any[]=fields.map(field=>field==="whatsapp"&&body[field]?formatPhone(body[field]):body[field]||null);
 values.push(userId);
 const auditIndex=values.length;
 if(version!==undefined)values.push(version);
 const assignments=fields.map((field,index)=>`${field}=$${index+1}`);
 const result=await queryable.query(`UPDATE empresa_configuracao SET ${assignments.join(",")},atualizado_por=$${auditIndex},atualizado_em=now() WHERE id=1${version===undefined?"":` AND md5(to_jsonb(empresa_configuracao)::text)=$${values.length}`} RETURNING id`,values);
 return result.rowCount===1;
}
