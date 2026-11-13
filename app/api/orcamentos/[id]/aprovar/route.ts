import {validarDataPagamento} from "@/lib/payment-date";
import {sincronizarAgendaReposicao} from "@/lib/replacement-payment-calendar";
import {validarComprovante, type ComprovanteValidado} from "@/lib/payment-receipt";
import {writeStoredFile} from "@/lib/private-file-storage";
import {randomUUID} from "crypto";
import {mkdir,unlink} from "fs/promises";
import path from "path";
export const runtime="nodejs";
import {formaPagamentoValida} from "@/lib/payment-methods";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { converterOrcamento } from "@/lib/orcamento-conversao";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const { id } = await context.params;
  let body:any=null;
  let arquivo:File|null=null;
  try{
    if(request.headers.get("content-type")?.includes("multipart/form-data")){
      const form=await request.formData();
      body=JSON.parse(String(form.get("dados")||"null"));
      const anexo=form.get("comprovante");
      if(anexo instanceof File&&anexo.size>0)arquivo=anexo;
    }else body=await request.json();
  }catch{return Response.json({ok:false,erro:"Dados de aprovação inválidos."},{status:400});}
  const formaPagamento = String(body?.forma_pagamento ?? "").toUpperCase();
  const parcelas = Number(body?.parcelas_cartao ?? 1);
  const reposicao = Boolean(body?.reposicao);
  const recebido = body?.valor_recebido==null?0:body.valor_recebido;
  if(typeof recebido!=="number"||!Number.isFinite(recebido)||recebido<0||!Number.isSafeInteger(Math.round(recebido*100))||Math.abs(recebido*100-Math.round(recebido*100))>0.000001){
    return Response.json({ok:false,erro:"Informe um valor recebido válido, com até duas casas decimais."},{status:400});
  }
  if(recebido>0&&body?.recebimento_conferido!==true){
    return Response.json({ok:false,erro:"Confirme que conferiu o recebimento antes de registrar o pagamento."},{status:400});
  }

  if (!formaPagamentoValida(formaPagamento)) {
    return Response.json({ ok:false, erro:"Selecione uma forma de pagamento válida." }, { status:400 });
  }

  if (formaPagamento === "CARTAO" && (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 3)) {
    return Response.json({ ok:false, erro:"Cartão permite de 1 a 3 parcelas." }, { status:400 });
  }

  let dataPagamento:string|undefined;
  if(recebido>0){try{dataPagamento=validarDataPagamento(body.data_pagamento);}catch(e:any){return Response.json({ok:false,erro:e.message},{status:400});}}
  let comprovante:ComprovanteValidado|undefined;
  if(arquivo){
    if(recebido<=0)return Response.json({ok:false,erro:"Informe o valor recebido para vincular o comprovante ao pagamento."},{status:400});
    try{comprovante=await validarComprovante(arquivo);}
    catch(error:any){return Response.json({ok:false,erro:error.message},{status:400});}
  }
  const client = await db.connect();
  let comprovantePath:string|null=null;
  let confirmacaoIniciada=false;

  try {
    await client.query("BEGIN");

    const resultado = await converterOrcamento(client,id,session.userId,formaPagamento,parcelas,reposicao);

    if(recebido>0){
      // Conversão, recebimento e saldo são confirmados juntos. O bloqueio da
      // conversão impede que uma segunda aprovação duplique o lançamento.
      const p=(await client.query("SELECT valor_total,valor_pago FROM processos WHERE id=$1 FOR UPDATE",[id])).rows[0];
      const total=Number(p.valor_total),pago=Number(p.valor_pago);
      if(recebido>total-pago+0.005)throw new Error("O valor recebido é maior que o saldo do orçamento.");
      if(comprovante){
        const dir=path.join(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads","comprovantes",id);
        await mkdir(dir,{recursive:true});
        const destino=path.join(dir,randomUUID()+comprovante.ext);
        comprovantePath=destino;
        await writeStoredFile(destino,comprovante.bytes);
      }
      const pagamento=await client.query(`INSERT INTO pagamentos(processo_id,forma,valor,parcelas,observacao,registrado_por,comprovante_nome,comprovante_path,criado_em)
        VALUES($1,$2,$3,$4,'Recebimento conferido manualmente na aprovação do orçamento.',$5,$6,$7,$8) RETURNING id`,
        [id,formaPagamento,recebido,formaPagamento==="CARTAO"?parcelas:formaPagamento==="CARTAO_DEBITO"?1:null,session.userId,comprovante?.nome||null,comprovantePath,dataPagamento]);
      const novoPago=Math.min(total,pago+recebido);
      await client.query("UPDATE processos SET valor_pago=$2,status_financeiro=$3,atualizado_em=now() WHERE id=$1",
        [id,novoPago,calcularStatusFinanceiro(total,novoPago)]);
      await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
        VALUES($1,'PAGAMENTO_APROVACAO','Pagamento registrado na aprovação do orçamento',$2,$3)`,
        [id,session.userId,{pagamento_id:pagamento.rows[0].id,valor:recebido,forma:formaPagamento,conferido_manualmente_por:session.userId}]);
    }
    await sincronizarAgendaReposicao(client,id);
    confirmacaoIniciada=true;
    await client.query("COMMIT");

    return Response.json(resultado);
  } catch (error:any) {
    await client.query("ROLLBACK").catch(()=>{});
    if(!confirmacaoIniciada&&comprovantePath)await unlink(comprovantePath).catch(()=>{});
    if(confirmacaoIniciada)return Response.json({ok:false,resultado_incerto:true,erro:"Não foi possível confirmar a aprovação. Confira o pedido e seus pagamentos antes de tentar novamente."},{status:503});
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível aprovar." }, { status:400 });
  } finally {
    client.release();
  }
}


