import { XMLParser } from "fast-xml-parser";

function arr<T>(v:T|T[]|undefined|null):T[]{
  if(v==null)return[];
  return Array.isArray(v)?v:[v];
}

function onlyDigits(v:any){
  return String(v??"").replace(/\D/g,"");
}

function norm(v:any){
  return String(v??"")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}

export function parseNfeXml(xml:string){
  const parser=new XMLParser({ignoreAttributes:false,attributeNamePrefix:""});
  const data=parser.parse(xml);

  const proc=data.nfeProc ?? data.NFe ?? data;
  const nfe=proc.NFe ?? proc;
  const inf=nfe.infNFe ?? {};
  const ide=inf.ide ?? {};
  const emit=inf.emit ?? {};
  const total=inf.total?.ICMSTot ?? {};
  const ender=emit.enderEmit ?? {};
  const dets=arr(inf.det);

  const chave=String(inf.Id??"").replace(/^NFe/,"") || String(proc.protNFe?.infProt?.chNFe??"");

  return {
    chave_acesso:onlyDigits(chave),
    numero_nfe:String(ide.nNF??""),
    serie:String(ide.serie??""),
    data_emissao:ide.dhEmi ?? ide.dEmi ?? null,
    fornecedor_cnpj:onlyDigits(emit.CNPJ ?? emit.CPF),
    fornecedor_nome:String(emit.xNome??""),
    fornecedor_dados:{
      nome_razao_social:String(emit.xNome??""),
      nome_fantasia:String(emit.xFant??""),
      cpf_cnpj:onlyDigits(emit.CNPJ ?? emit.CPF),
      telefone:String(ender.fone??""),
      cep:onlyDigits(ender.CEP),
      logradouro:String(ender.xLgr??""),
      numero:String(ender.nro??""),
      complemento:String(ender.xCpl??""),
      bairro:String(ender.xBairro??""),
      cidade:String(ender.xMun??""),
      uf:String(ender.UF??""),
      tipo:"FORNECEDOR_XML"
    },
    valor_total:Number(total.vNF??0),
    itens:dets.map((d:any)=>{
      const p=d.prod??{};
      return {
        codigo_fornecedor:String(p.cProd??""),
        descricao_fornecedor:String(p.xProd??"Produto"),
        ncm:String(p.NCM??""),
        cfop:String(p.CFOP??""),
        unidade:String(p.uCom??"UN"),
        quantidade:Number(p.qCom??0),
        valor_unitario:Number(p.vUnCom??0),
        valor_total:Number(p.vProd??0),
      };
    })
  };
}

export function scoreProduto(xmlItem:any, produto:any){
  const codeXml=norm(xmlItem.codigo_fornecedor);
  const codeProd=norm(produto.codigo);
  const nameXml=norm(xmlItem.descricao_fornecedor);
  const nameProd=norm(produto.nome);

  if(codeXml && codeProd && codeXml===codeProd)return 100;
  if(nameXml && nameProd && nameXml===nameProd)return 98;

  const a=new Set(nameXml.split(" ").filter((x:string)=>x.length>2));
  const b=new Set(nameProd.split(" ").filter((x:string)=>x.length>2));
  if(!a.size||!b.size)return 0;

  let common=0;
  for(const x of a)if(b.has(x))common++;
  const score=(2*common)/(a.size+b.size);
  return Math.round(score*90);
}
