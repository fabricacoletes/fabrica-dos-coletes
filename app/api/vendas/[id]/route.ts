import {falharRespostaEdicaoFixture} from "@/lib/homologacao-edit-fault";
import {falharLeituraFixture} from "@/lib/homologacao-modal-fault";
import {aguardarFixtureModal} from "@/lib/homologacao-modal-delay";
import { validarSaldoRegistrado } from "@/lib/payment-balance";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { iniciarProducaoProcesso } from "@/lib/production-start";
import { calcularStatusFinanceiro, validarQuitacaoAposEdicaoDeTotal, validarEntradaAposEdicaoEmProducao } from "@/lib/financeiro";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { validarAvancoStatus, entrouEmProducao } from "@/lib/processo";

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
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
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
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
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

  // Bounded delay for the authenticated disposable UI49 fixture only.
  // Makes the loading-state regression reproducible without touching real orders.
  if(process.env.HOMOLOGACAO_ISOLADA==="SIM"&&process.env.RAILWAY_PROJECT_ID==="0576e009-73a6-4963-8890-5be4b3d86885"&&process.env.RAILWAY_ENVIRONMENT_ID==="f7b83f65-2649-4cec-b65e-c22f9979fb47"&&process.env.RAILWAY_SERVICE_ID==="36d533d8-792e-40ad-87f0-d8e4810624e6"&&processo.rows[0].origem==="HOMOLOG_UI49:"+session.userId&&processo.rows[0].vendedor_id===session.userId)await new Promise(resolve=>setTimeout(resolve,2500));
  await aguardarFixtureModal(id,session.userId);
  if(await falharLeituraFixture(id,session.userId,"ANEXO"))return Response.json({ok:false,erro:"Falha de leitura fictícia UI53; recarregue sem repetir a gravação."},{status:503});
  const venda={...processo.rows[0]};
  const totalPago=pagamentos.rows.reduce((s:number,p:any)=>s+Number(p.valor||0),0);
  const valorTotal=Number(venda.valor_total??0);
  const statusFinanceiro=calcularStatusFinanceiro(valorTotal,totalPago);

  // GET must not mutate financial records or overwrite concurrent payment writes.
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

  const statusAnterior=body.status_anterior;
  if(statusAnterior!==undefined&&(typeof statusAnterior!=="string"||!STATUS_VENDA.includes(statusAnterior.toUpperCase()))){
    return Response.json({ok:false,erro:"Status anterior inválido."},{status:400});
  }

  const temVendedor=Object.prototype.hasOwnProperty.call(body,"vendedor_id");
  const temEquipe=Object.prototype.hasOwnProperty.call(body,"equipe_empresa");
  const temStatus=Object.prototype.hasOwnProperty.call(body,"status");
  const temValorTotal=Object.prototype.hasOwnProperty.call(body,"valor_total");
   const temEntrada=Object.prototype.hasOwnProperty.call(body,"valor_entrada_acordado");
  const temObservacoes=Object.prototype.hasOwnProperty.call(body,"observacoes");
  const temDataPrevista=Object.prototype.hasOwnProperty.call(body,"data_prevista_entrega");
  const temCliente=body?.cliente&&typeof body.cliente==="object";
  const temItens=Array.isArray(body?.itens);
  if(!temVendedor&&!temEquipe&&!temStatus&&!temValorTotal&&!temEntrada&&!temObservacoes&&!temDataPrevista&&!temCliente&&!temItens){
    return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});
  }

  const vendedorId=temVendedor?(body.vendedor_id?String(body.vendedor_id):null):undefined;
  const equipe=temEquipe?nomeOuNull(body.equipe_empresa):undefined;
  const status=temStatus?String(body.status||"").toUpperCase():undefined;
  const valorTotal=temValorTotal?Number(body.valor_total):undefined;
   const entrada=temEntrada?(body.valor_entrada_acordado==null||body.valor_entrada_acordado===""?null:Number(body.valor_entrada_acordado)):undefined;
   if(temEntrada&&entrada!==null&&(!Number.isFinite(entrada)||Number(entrada)<=0))return Response.json({ok:false,erro:"Entrada acordada inválida."},{status:400});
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
    const vendedor=await db.query("SELECT id FROM vendedores WHERE id=$1 AND ativo=true LIMIT 1",[vendedorId]);
    if(!vendedor.rowCount)return Response.json({ok:false,erro:"Vendedor inválido ou inativo."},{status:400});
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(
      "SELECT id,vendedor_id,equipe_empresa,status,numero,cliente_id,valor_total,valor_pago,forma_pagamento,reposicao,valor_entrada_acordado,observacoes,data_prevista_entrega,data_inicio_producao,prazo_dias_uteis,estoque_baixado_em FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Venda não encontrada."},{status:404});
    }

    if(statusAnterior!==undefined&&atual.rows[0].status!==statusAnterior.toUpperCase()){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"O status foi alterado por outro atendimento. Recarregue os dados do pedido antes de salvar."},{status:409});
    }

    const novoVendedor=temVendedor?vendedorId:atual.rows[0].vendedor_id;
    const novaEquipe=temEquipe?equipe:atual.rows[0].equipe_empresa;
    const novoStatus=temStatus?status:atual.rows[0].status;
    const novoValorTotal=temValorTotal?Number(valorTotal):Number(atual.rows[0].valor_total??0);
    let totalRegistrado:number|null=null;
    if(temValorTotal||temEntrada){
      const pagamentosRegistrados=await client.query(
        "SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",
        [id]
      );
      totalRegistrado=Number(pagamentosRegistrados.rows[0]?.total??0);
      if(!Number.isFinite(totalRegistrado)){
        throw new Error("Pagamentos registrados inválidos.");
      }
      if(temValorTotal){
        if(novoValorTotal+0.005<totalRegistrado){
          throw new Error("O valor total da venda não pode ser inferior aos pagamentos registrados.");
        }
        validarQuitacaoAposEdicaoDeTotal(atual.rows[0].status,novoValorTotal,totalRegistrado);
      }
    }
    const novasObservacoes=temObservacoes?(String(body.observacoes||"").trim()||null):atual.rows[0].observacoes;
    // Limpar uma data manual durante a produção restaura a previsão automática,
    // sem apagar a entrega do Calendário. A contagem parte do início original.
    const restaurarPrevisaoAutomatica=temDataPrevista&&!dataPrevista&&
      ["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(String(novoStatus))&&
      Boolean(atual.rows[0].data_inicio_producao);
    const previsaoAutomatica=restaurarPrevisaoAutomatica
      ? calcularDataPrevistaEntrega(new Date(atual.rows[0].data_inicio_producao),Number(atual.rows[0].prazo_dias_uteis??8))
      : null;
    if(restaurarPrevisaoAutomatica&&!previsaoAutomatica)throw new Error("Não foi possível recalcular a previsão automática da entrega.");
    const novaDataPrevista=temDataPrevista?(restaurarPrevisaoAutomatica?previsaoAutomatica:dataPrevista):atual.rows[0].data_prevista_entrega;
     const mudandoStatus=novoStatus!==atual.rows[0].status;
     const entradaEfetiva=temEntrada?entrada:(atual.rows[0].valor_entrada_acordado==null?null:Number(atual.rows[0].valor_entrada_acordado));
     // Revalidate the persisted entry when the total changes, even if the entry field is omitted.
     if((temEntrada||temValorTotal)&&entradaEfetiva!==null&&(!Number.isFinite(entradaEfetiva)||entradaEfetiva<=0||entradaEfetiva>novoValorTotal)){
       throw new Error("Entrada acordada não pode superar o valor total ou ser inválida.");
     }
     if((temEntrada||temValorTotal)&&totalRegistrado!==null){
       validarEntradaAposEdicaoEmProducao({
         statusAtual:atual.rows[0].status,
         formaPagamento:atual.rows[0].forma_pagamento,
         valorTotal:novoValorTotal,
         valorPago:totalRegistrado,
         reposicao:Boolean(atual.rows[0].reposicao),
         valorEntradaAcordado:entradaEfetiva
       });
     }
     if(mudandoStatus){
       if(["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(String(novoStatus)))await validarSaldoRegistrado(client,atual.rows[0]);
       validarAvancoStatus({
         statusAtual:atual.rows[0].status,
         novoStatus:String(novoStatus),
         formaPagamento:atual.rows[0].forma_pagamento,
         valorTotal:novoValorTotal,
         valorPago:Number(atual.rows[0].valor_pago??0),
         reposicao:Boolean(atual.rows[0].reposicao),
         valorEntradaAcordado:entradaEfetiva
       });
     }
     if(temEntrada)await client.query("UPDATE processos SET valor_entrada_acordado=$1 WHERE id=$2",[entrada,id]);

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
      if(atual.rows[0].estoque_baixado_em)throw new Error("Itens não podem ser alterados após baixa de estoque. Faça o ajuste por movimentação controlada.");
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

    if(mudandoStatus&&entrouEmProducao(atual.rows[0].status,String(novoStatus))){
      await client.query(`
        UPDATE processos
           SET vendedor_id=$1,equipe_empresa=$2,valor_total=$3,observacoes=$4,data_prevista_entrega=$5,atualizado_em=now()
         WHERE id=$6
      `,[novoVendedor,novaEquipe,novoValorTotal,novasObservacoes,novaDataPrevista,id]);
      await iniciarProducaoProcesso(client,id,session.userId,
        temDataPrevista ? {dataPrevistaOverride:dataPrevista} : {}
      );
    }else{
      await client.query(`
        UPDATE processos
           SET vendedor_id=$1,equipe_empresa=$2,status=$3,valor_total=$4,observacoes=$5,data_prevista_entrega=$6,atualizado_em=now()
         WHERE id=$7
      `,[novoVendedor,novaEquipe,novoStatus,novoValorTotal,novasObservacoes,novaDataPrevista,id]);
    }

    // Ao iniciar a produção sem data manual, a rotina já calcula e cria a entrega automática.
    // Não desative esse evento por causa do campo opcional enviado como null/vazio.
    if(temDataPrevista && !(mudandoStatus && entrouEmProducao(atual.rows[0].status,String(novoStatus)) && !dataPrevista)){
      await client.query(`
        UPDATE eventos_calendario
           SET data_inicio=CASE WHEN $1::date IS NULL THEN data_inicio ELSE ($1::date + time '12:00') AT TIME ZONE 'America/Bahia' END,
               ativo=($1::date IS NOT NULL),
               origem=CASE WHEN $1::date IS NULL THEN origem WHEN $3::boolean THEN 'ENTREGA_AUTOMATICA' ELSE 'ENTREGA_AJUSTADA' END,
               atualizado_em=now()
         WHERE processo_id=$2
           AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
           AND ativo=true
      `,[novaDataPrevista,id,restaurarPrevisaoAutomatica]);
    }


    // Recriar apenas uma entrega que nunca existiu para uma venda ja em producao.
    // Eventos arquivados nao podem ser reativados nem substituidos silenciosamente.
    if(temDataPrevista && novaDataPrevista && atual.rows[0].data_inicio_producao &&
      ["PRENSA","COSTURA","MATERIAL_EM_LOJA"].includes(String(novoStatus))){
      await client.query(`
        INSERT INTO eventos_calendario
          (titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
        SELECT $1,'ENTREGA',($2::date + time '12:00') AT TIME ZONE 'America/Bahia',
               NULL,$3,$4,$5,$6,false,true
        WHERE NOT EXISTS (
          SELECT 1 FROM eventos_calendario
          WHERE processo_id=$5 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
        )
      `,[
        novaEquipe || `Pedido #${atual.rows[0].numero}`,
        novaDataPrevista,
        restaurarPrevisaoAutomatica
          ? `Entrega prevista do pedido #${atual.rows[0].numero}, recalculada a partir do inicio da producao.`
          : `Entrega prevista do pedido #${atual.rows[0].numero}, com data ajustada manualmente.`,
        atual.rows[0].cliente_id,
        id,
        restaurarPrevisaoAutomatica ? "ENTREGA_AUTOMATICA" : "ENTREGA_AJUSTADA"
      ]);
    }

    if(mudandoStatus && novoStatus==="ENTREGUE"){
      await client.query(
        `UPDATE eventos_calendario
            SET concluido=true, atualizado_em=now()
          WHERE processo_id=$1 AND ativo=true AND concluido=false
            AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')`,
        [id]
      );
    }

    const pago=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[id]);
    const valorPago=Number(pago.rows[0]?.total??0);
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
          cliente_editado:temCliente
        }
      ]
    );

    await client.query("COMMIT");
    if(await falharRespostaEdicaoFixture(id,session.userId,"EDICAO").catch(()=>false))return Response.json({ok:false,erro:"Resposta PATCH fictícia UI55 incerta; recarregue sem repetir a edição."},{status:503});
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível editar a venda."},{status:400});
  }finally{
    client.release();
  }
}


