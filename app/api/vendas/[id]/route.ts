import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { transicaoConclusao } from "@/lib/processo";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { iniciarProducaoProcesso } from "@/lib/production-start";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { notificarMaterialEmLoja } from "@/lib/material-em-loja-notification";

const STATUS_VENDA=["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"];

async function ensureProcessoAnexos(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS processo_anexos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT,
      arquivo_path TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'OUTRO',
      observacao TEXT,
      enviado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_processo_anexos_processo
      ON processo_anexos(processo_id,criado_em DESC);
  `);
}

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  if (!await getSession()) return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await Promise.all([ensureProcessLifecycleSchema(),ensureProcessoAnexos()]);
  const {id}=await context.params;

  const [processo,itens,pagamentos,anexos]=await Promise.all([
    db.query(`
      SELECT
        p.*,
        c.nome AS cliente_nome,
        c.whatsapp AS cliente_whatsapp,
        c.telefone AS cliente_telefone,
        c.email AS cliente_email,
        c.cpf_cnpj AS cliente_cpf_cnpj,
        c.equipe_empresa AS cliente_equipe,
        v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
      WHERE p.id=$1 AND p.fase='VENDA' AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT pi.id,pi.produto_id,pi.descricao,pi.quantidade,pi.valor_unitario,
             pi.desconto,pi.subtotal,p.nome AS produto_nome,p.codigo AS produto_codigo
      FROM processo_itens pi
      LEFT JOIN produtos p ON p.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.id
    `,[id]),
    db.query(`
      SELECT pg.id,pg.forma,pg.valor,pg.parcelas,pg.comprovante_nome,
             pg.observacao,pg.criado_em,v.nome AS registrado_por_nome
      FROM pagamentos pg
      LEFT JOIN vendedores v ON v.id=pg.registrado_por
      WHERE pg.processo_id=$1
      ORDER BY pg.criado_em DESC
    `,[id]),
    db.query(`
      SELECT a.id,a.nome_arquivo,a.mime_type,a.categoria,a.observacao,a.criado_em,
             v.nome AS enviado_por_nome
      FROM processo_anexos a
      LEFT JOIN vendedores v ON v.id=a.enviado_por
      WHERE a.processo_id=$1
      ORDER BY a.criado_em DESC
    `,[id])
  ]);

  if(!processo.rowCount){
    return Response.json({ok:false,erro:"Venda não encontrada."},{status:404});
  }

  const venda={...processo.rows[0]};
  const totalPago=pagamentos.rows.reduce((s:number,p:any)=>s+Number(p.valor||0),0);
  const valorTotal=Number(venda.valor_total??0);
  const statusFinanceiro=calcularStatusFinanceiro(valorTotal,totalPago);

  // Conferência somente na resposta: consultas GET nunca reconciliam o banco.
  venda.valor_pago=totalPago;
  venda.status_financeiro=statusFinanceiro;

  return Response.json({
    ok:true,
    venda,
    itens:itens.rows,
    pagamentos:pagamentos.rows,
    anexos:anexos.rows
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureProcessLifecycleSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if(!body)return Response.json({ok:false,erro:"Dados inválidos."},{status:400});

  const temVendedor=Object.prototype.hasOwnProperty.call(body,"vendedor_id");
  const temEquipe=Object.prototype.hasOwnProperty.call(body,"equipe_empresa");
  const temStatus=Object.prototype.hasOwnProperty.call(body,"status");
  const temValorTotal=Object.prototype.hasOwnProperty.call(body,"valor_total");
  const temObservacoes=Object.prototype.hasOwnProperty.call(body,"observacoes");
  const temDataPrevista=Object.prototype.hasOwnProperty.call(body,"data_prevista_entrega");
  const temCliente=body?.cliente&&typeof body.cliente==="object";
  const temItens=Array.isArray(body?.itens);
  const temEntradaAcordada=Object.prototype.hasOwnProperty.call(body,"valor_entrada_acordado");
  if(!temVendedor&&!temEquipe&&!temStatus&&!temValorTotal&&!temObservacoes&&!temDataPrevista&&!temCliente&&!temItens&&!temEntradaAcordada){
    return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});
  }

  const entradaAcordada=temEntradaAcordada?Number(body.valor_entrada_acordado):undefined;
  if(temEntradaAcordada&&(body.valor_entrada_acordado==null||body.valor_entrada_acordado===""||!Number.isFinite(entradaAcordada)||Number(entradaAcordada)<=0)){
    return Response.json({ok:false,erro:"Entrada negociada inválida."},{status:400});
  }
  const vendedorId=temVendedor?(body.vendedor_id?String(body.vendedor_id):null):undefined;
  const equipe=temEquipe?nomeOuNull(body.equipe_empresa):undefined;
  const status=temStatus?String(body.status||"").toUpperCase():undefined;
  const valorTotal=temValorTotal?Number(body.valor_total):undefined;
  const dataPrevista=temDataPrevista?(String(body.data_prevista_entrega||"").trim()||null):undefined;
  if(temDataPrevista&&dataPrevista&&!/^\d{4}-\d{2}-\d{2}$/.test(dataPrevista)){
    return Response.json({ok:false,erro:"Previsão de entrega inválida."},{status:400});
  }
  if(temValorTotal&&(!Number.isFinite(valorTotal)||Number(valorTotal)<0)){
    return Response.json({ok:false,erro:"Valor total inválido."},{status:400});
  }

  if(temStatus&&!STATUS_VENDA.includes(status!)){
    return Response.json({ok:false,erro:"Status de venda inválido."},{status:400});
  }

  if(temVendedor&&vendedorId){
    const vendedor=await db.query(`SELECT id FROM vendedores WHERE id=$1 AND ativo=true AND ${vendedorComercialSql()} LIMIT 1`,[vendedorId]);
    if(!vendedor.rowCount)return Response.json({ok:false,erro:"Vendedor inválido ou inativo."},{status:400});
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(
      "SELECT vendedor_id,equipe_empresa,status,numero,cliente_id,valor_total,observacoes,data_prevista_entrega,data_inicio_producao FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Venda não encontrada."},{status:404});
    }

    // Itens afetam a produção; alterações após início exigem
    // ajuste operacional próprio, não uma edição comercial silenciosa.
    const statusAtual=String(atual.rows[0].status||"");
    if(temItens&&(atual.rows[0].data_inicio_producao || ["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(statusAtual))){
      throw new Error("Itens de pedido com produção iniciada não podem ser alterados nesta tela; utilize procedimento específico de ajuste de produção.");
    }
    if(temValorTotal && statusAtual==="ENTREGUE" &&
       Math.abs(Number(valorTotal)-Number(atual.rows[0].valor_total??0))>0.005){
      throw new Error("Valor total de pedido entregue não pode ser alterado nesta tela.");
    }

    if(temEntradaAcordada){
      const coluna=await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='processos' AND column_name='valor_entrada_acordado'");
      if(!coluna.rowCount)throw new Error("Cadastro de entrada negociada indisponível neste banco; migração ainda não autorizada.");
      if(atual.rows[0].status!=="LAYOUT_APROVACAO")throw new Error("Entrada negociada só pode ser alterada antes do início da produção.");
      const totalFinal=temValorTotal?Number(valorTotal):Number(atual.rows[0].valor_total??0);
      if(Number(entradaAcordada)>totalFinal)throw new Error("Entrada negociada supera o valor total.");
      await client.query("UPDATE processos SET valor_entrada_acordado=$1,atualizado_em=now() WHERE id=$2",[entradaAcordada,id]);
    }
    const novoVendedor=temVendedor?vendedorId:atual.rows[0].vendedor_id;
    const novaEquipe=temEquipe?equipe:atual.rows[0].equipe_empresa;
    const novoStatus=temStatus?status:atual.rows[0].status;
    const novoValorTotal=temValorTotal?Number(valorTotal):Number(atual.rows[0].valor_total??0);
    const novasObservacoes=temObservacoes?(String(body.observacoes||"").trim()||null):atual.rows[0].observacoes;
    const novaDataPrevista=temDataPrevista?dataPrevista:atual.rows[0].data_prevista_entrega;

    if(temCliente&&atual.rows[0].cliente_id){
      const clienteBody=body.cliente||{};
      await client.query(`
        UPDATE clientes
           SET nome=COALESCE(NULLIF($1,''),nome),
               whatsapp=COALESCE(NULLIF($2,''),whatsapp),
               telefone=NULLIF($3,''),
               email=NULLIF($4,''),
               cpf_cnpj=NULLIF($5,''),
               equipe_empresa=NULLIF($6,''),
               atualizado_em=now()
         WHERE id=$7
      `,[
        String(clienteBody.nome||"").trim(),
        String(clienteBody.whatsapp||"").trim(),
        String(clienteBody.telefone||"").trim(),
        String(clienteBody.email||"").trim(),
        String(clienteBody.cpf_cnpj||"").trim(),
        String(clienteBody.equipe_empresa||"").trim(),
        atual.rows[0].cliente_id
      ]);
    }

    if(temItens){
      const itens=body.itens as any[];
      await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[id]);
      for(const item of itens){
        const quantidade=Number(item.quantidade||0);
        const valorUnitario=Number(item.valor_unitario||0);
        const desconto=Number(item.desconto||0);
        if(!Number.isFinite(quantidade)||quantidade<=0)throw new Error("Quantidade inválida em um dos itens.");
        if(!Number.isFinite(valorUnitario)||valorUnitario<0)throw new Error("Valor unitário inválido em um dos itens.");
        if(!Number.isFinite(desconto)||desconto<0)throw new Error("Desconto inválido em um dos itens.");
        const subtotal=Math.max(0,quantidade*valorUnitario-desconto);
        await client.query(`
          INSERT INTO processo_itens
            (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
        `,[
          id,
          item.produto_id||null,
          String(item.descricao||"").trim()||null,
          quantidade,
          valorUnitario,
          desconto,
          subtotal
        ]);
      }
    }

    if(temStatus&&novoStatus!==atual.rows[0].status){
      const etapas=["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"];
      const anterior=etapas.indexOf(String(atual.rows[0].status||""));
      const proxima=etapas.indexOf(String(novoStatus||""));
      const producaoIniciada=Boolean(atual.rows[0].data_inicio_producao) ||
        ["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(statusAtual);
      if(producaoIniciada && (novoStatus==="CANCELADA" || (atual.rows[0].status==="CANCELADA" && novoStatus==="LAYOUT_APROVACAO"))){
        throw new Error("Pedido com produção iniciada exige procedimento específico de cancelamento ou reativação.");
      }
      if(atual.rows[0].status==="CANCELADA"&&novoStatus!=="LAYOUT_APROVACAO"){
        throw new Error("Reative o pedido em Layout Aprovação antes de avançar.");
      }
      if(!transicaoConclusao(statusAtual,String(novoStatus))&&anterior>=0&&proxima>=0&&(proxima>anterior+1||proxima<anterior)){
        throw new Error("Altere a produção uma etapa por vez, sem retroceder.");
      }
    }

    if(novoStatus==="ENTREGUE"&&atual.rows[0].status!=="ENTREGUE"){
      const recebimentos=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[id]);
      const pago=Number(recebimentos.rows[0]?.total??0);
      if(novoValorTotal<=0||pago+0.005<novoValorTotal){
        throw new Error("O pedido precisa estar totalmente quitado antes da entrega.");
      }
    }

    if(novoStatus==="PRENSA"&&atual.rows[0].status!=="PRENSA"&&statusAtual!=="ENTREGUE"){
      await client.query(`
        UPDATE processos
           SET vendedor_id=$1,equipe_empresa=$2,valor_total=$3,observacoes=$4,data_prevista_entrega=$5,atualizado_em=now()
         WHERE id=$6
      `,[novoVendedor,novaEquipe,novoValorTotal,novasObservacoes,novaDataPrevista,id]);
      await iniciarProducaoProcesso(client,id,session.userId);
    }else{
      await client.query(`
        UPDATE processos
           SET vendedor_id=$1,equipe_empresa=$2,status=$3,valor_total=$4,observacoes=$5,data_prevista_entrega=$6,atualizado_em=now()
         WHERE id=$7
      `,[novoVendedor,novaEquipe,novoStatus,novoValorTotal,novasObservacoes,novaDataPrevista,id]);
    }

    if(temDataPrevista){
      await client.query(`
        UPDATE eventos_calendario
           SET data_inicio=CASE WHEN $1::date IS NULL THEN data_inicio ELSE ($1::date + time '12:00') AT TIME ZONE 'America/Bahia' END,
               origem=CASE WHEN $1::date IS NULL THEN origem ELSE 'ENTREGA_AJUSTADA' END,
               atualizado_em=now()
         WHERE processo_id=$2
           AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
           AND ativo=true
      `,[novaDataPrevista,id]);
    }

    const pago=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[id]);
    const valorPago=Number(pago.rows[0]?.total??0);
    if(novoValorTotal+0.005<valorPago){
      throw new Error("O valor total não pode ser inferior aos pagamentos já registrados.");
    }
    const statusFinanceiro=calcularStatusFinanceiro(novoValorTotal,valorPago);
    await client.query(
      "UPDATE processos SET valor_pago=$1,status_financeiro=$2 WHERE id=$3",
      [valorPago,statusFinanceiro,id]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
       VALUES ($1,'EDICAO','Venda editada',$2,$3,$4)`,
      [
        id,session.userId,
        {
          vendedor_id:atual.rows[0].vendedor_id,
          equipe_empresa:atual.rows[0].equipe_empresa,
          status:atual.rows[0].status,
          valor_total:atual.rows[0].valor_total,
          data_prevista_entrega:atual.rows[0].data_prevista_entrega
        },
        {
          vendedor_id:novoVendedor,
          equipe_empresa:novaEquipe,
          status:novoStatus,
          valor_total:novoValorTotal,
          data_prevista_entrega:novaDataPrevista,
          itens_editados:temItens,
          cliente_editado:temCliente,
          entrada_acordada_editada:temEntradaAcordada
        }
      ]
    );

    if(novoStatus==="ENTREGUE"&&atual.rows[0].status!=="ENTREGUE"){
      await client.query(`
        UPDATE eventos_calendario SET concluido=true,atualizado_em=now()
        WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
          AND ativo=true AND concluido=false
      `,[id]);
    }
    if(statusAtual==="ENTREGUE" && ["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA"].includes(String(novoStatus))){
      await client.query(`UPDATE eventos_calendario SET concluido=false,atualizado_em=now()
        WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true`,[id]);
    }
    await client.query("COMMIT");
    let avisoRetirada:any=null;
    if(novoStatus==="MATERIAL_EM_LOJA"&&atual.rows[0].status!=="MATERIAL_EM_LOJA"&&statusAtual!=="ENTREGUE"){
      avisoRetirada=await notificarMaterialEmLoja(id,session.userId,session.nome)
        .catch((error:any)=>({ok:false,error:error?.message??"Falha no aviso"}));
    }
    return Response.json({ok:true,aviso_retirada:avisoRetirada});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível editar a venda."},{status:400});
  }finally{
    client.release();
  }
}

