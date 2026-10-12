export function clienteIdValido(id:string){return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);}
type Validacao={ok:true;body:Record<string,any>}|{ok:false;erro:string};
function objeto(input:unknown):input is Record<string,any>{return Boolean(input)&&typeof input==="object"&&!Array.isArray(input);}
function comuns(body:Record<string,any>):string|null{
 if(body.ativo!==undefined&&typeof body.ativo!=="boolean")return "Status do cliente inválido.";
 if(body.vendedor_padrao_id!==undefined&&body.vendedor_padrao_id!==null&&body.vendedor_padrao_id!==""&&(typeof body.vendedor_padrao_id!=="string"||!clienteIdValido(body.vendedor_padrao_id)))return "Vendedor inválido.";
 return null;
}
export function validarCadastroCliente(input:unknown):Validacao{
 if(!objeto(input))return {ok:false,erro:"Dados do cliente inválidos."};
 if(typeof input.nome!=="string"||!input.nome.trim())return {ok:false,erro:"Nome é obrigatório."};
 const campos=["tipo_pessoa","cpf_cnpj","email","telefone","whatsapp","equipe_empresa","endereco_tipo","cep","logradouro","numero","complemento","bairro","cidade","uf","observacoes","foto_url"];
 for(const campo of campos)if(input[campo]!==undefined&&input[campo]!==null&&typeof input[campo]!=="string")return {ok:false,erro:"Campo "+campo+" inválido."};
 const erro=comuns(input);if(erro)return {ok:false,erro};
 if(input.tipo_pessoa&&!["PF","PJ"].includes(input.tipo_pessoa.toUpperCase()))return {ok:false,erro:"Tipo de pessoa inválido."};
 if(input.endereco_tipo&&!["COMERCIAL","RESIDENCIAL"].includes(input.endereco_tipo.toUpperCase()))return {ok:false,erro:"Tipo de endereço inválido."};
 if(input.uf&&!/^[a-z]{2}$/i.test(input.uf))return {ok:false,erro:"UF inválida."};
 return {ok:true,body:{...input,tipo_pessoa:input.tipo_pessoa?.toUpperCase(),endereco_tipo:input.endereco_tipo?.toUpperCase(),uf:input.uf?.toUpperCase()}};
}
export function validarPatchCliente(input:unknown):Validacao{
 if(!objeto(input))return {ok:false,erro:"Dados do cliente inválidos."};
 if(!Object.prototype.hasOwnProperty.call(input,"ativo")&&!Object.prototype.hasOwnProperty.call(input,"vendedor_padrao_id"))return {ok:false,erro:"Nenhuma alteração informada."};
 const erro=comuns(input);return erro?{ok:false,erro}:{ok:true,body:input};
}
