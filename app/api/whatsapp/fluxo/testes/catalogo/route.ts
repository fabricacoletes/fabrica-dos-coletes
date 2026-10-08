import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { validarItensNoCatalogoSomenteLeitura } from "@/lib/whatsapp-customer-flow";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 // Nunca chama a rotina de criar orçamento, cliente, PDF ou WhatsApp.
 const r=await db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true ORDER BY nome,codigo");
 const produtos=r.rows;
 const valido=produtos.find((p:any)=>Number.isFinite(Number(p.preco))&&Number(p.preco)>0);
 if(!valido)return Response.json({ok:true,estado:"SEM_PRODUTOS_VALIDOS",total:0,aprovados:0,casos:[],escritas:0});
 const item={produto_id:valido.id,codigo:valido.codigo,descricao:valido.nome,quantidade:20};
 const scenarios=[
  {nome:"ID, código e descrição reais",itens:[item],catalogo:produtos,esperado:true},
  {nome:"Mais de um item do catálogo",itens:[item,{...item,quantidade:2}],catalogo:produtos,esperado:true},
  {nome:"Quantidade zero",itens:[{...item,quantidade:0}],catalogo:produtos,esperado:false},
  {nome:"Quantidade negativa",itens:[{...item,quantidade:-5}],catalogo:produtos,esperado:false},
  {nome:"Quantidade inválida",itens:[{...item,quantidade:NaN}],catalogo:produtos,esperado:false},
  {nome:"Produto inexistente",itens:[{...item,produto_id:"00000000-0000-4000-8000-000000000000"}],catalogo:produtos,esperado:false},
  {nome:"Código incompatível com ID",itens:[{...item,codigo:"CODIGO-INVALIDO"}],catalogo:produtos,esperado:false},
  {nome:"Item não informado",itens:[{produto_id:null,codigo:null,descricao:"",quantidade:1}],catalogo:produtos,esperado:false},
  {nome:"Sem itens",itens:[],catalogo:produtos,esperado:false},
  {nome:"Preço zero bloqueado",itens:[item],catalogo:produtos.map((p:any)=>p.id===valido.id?{...p,preco:0}:p),esperado:false},
  {nome:"Preço negativo bloqueado",itens:[item],catalogo:produtos.map((p:any)=>p.id===valido.id?{...p,preco:-4}:p),esperado:false},
  {nome:"Produto ambíguo bloqueado",itens:[{produto_id:null,codigo:null,descricao:"TESTE DUPLICADO",quantidade:2}],catalogo:[{id:"teste-1",codigo:"A",nome:"TESTE DUPLICADO",preco:10},{id:"teste-2",codigo:"B",nome:"TESTE DUPLICADO",preco:10}],esperado:false},
  {nome:"Somente código válido",itens:[{produto_id:null,codigo:valido.codigo,descricao:"",quantidade:1}],catalogo:produtos,esperado:Boolean(valido.codigo)},
  {nome:"Preço multiplicado pelo número de unidades",itens:[item],catalogo:produtos,esperado:true,verificaTotal:Number((Number(valido.preco)*20).toFixed(2))}
 ];
 const casos=scenarios.map((scenario,i)=>{
  const result=validarItensNoCatalogoSomenteLeitura(scenario.itens,scenario.catalogo);
  const passou=result.aprovado===scenario.esperado&&
    (scenario.verificaTotal===undefined||Math.abs(result.valor_total-scenario.verificaTotal)<0.01);
  return {numero:i+1,nome:scenario.nome,resultado:passou?"APROVADO":"FALHA",esperado:scenario.esperado?"ACEITAR":"BLOQUEAR",
    obtido:result.aprovado?"ACEITOU":"BLOQUEOU",total_simulado:result.valor_total,
    motivos:result.itens.filter(x=>!x.ok).map(x=>"erro" in x?x.erro:"INVALIDO")};
 });
 return Response.json({ok:true,estado:"SIMULADO_SEM_ESCRITA",produtosAtivos:produtos.length,amostra:{codigo:valido.codigo,nome:valido.nome,preco:Number(valido.preco)},
  total:casos.length,aprovados:casos.filter(x=>x.resultado==="APROVADO").length,falhas:casos.filter(x=>x.resultado==="FALHA").length,
  casos,escritas:0,mensagensEnviadas:0,arquivosGerados:0,
  limitacao:"Valida os dados do catálogo real em memória. Não cria orçamento, não executa PDF, não grava pedidos nem simula IA real."
 },{headers:{"Cache-Control":"no-store"}});
}
