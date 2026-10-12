# Etapa102 — proteger vendas na rota de Orçamentos

Commit2db1d1af6c32ef8c32ad31df7ef95ab425751659. Deployment1c8e6adb-d9b5-4e4c-8930-89471ee94af5 observado SUCCESS/Online, uma réplica ativa.

29/29 verificações HTTP reais executadas e lidas. PUT não converte orçamento em venda; statusPRENSA/ENTREGUE/CANCELADA rejeitados no orçamento; PUT/DELETE de duas vendas fictícias bloqueados409, mantendo campos, itens, valores, histórico e vínculo da conversa fictícia. PATCH de orçamento sobre venda404. GET/PUT/PATCH/DELETE rejeitam ID malformado400;PUT/PATCH rejeitam corpos nulos/arrays400. Edição válida mantém orçamento e total2; exclusão válida inativa somente orçamento. Nenhuma mensagem, pagamento, produção ou estoque. Processos, conversa e cliente próprios removidos; automações desligadas.

Uma das vendas foi artificialmente marcadaENTREGUE por SQL e tinha valor_pago0; isso testa a barreira da rota e não certifica o ciclo financeiro de entrega. A conversa fictícia foi criadaHUMANO/inativa, sem mensagens ou contato real.

Regressões: conversão manual36=21/21; autenticação operacional66=47/47; conflito de editorVendas95=18/18. Também foi executada a interface real38=8/8: fixture#9165 exibida na lista; editor aberto e confirmado sem campoFase; fechado sem salvar; botãoAprovar usado somente nessa fixture; registro saiu da lista de Orçamentos; verificação confirmouVENDA, mesmo número,total1200,entrada400,nenhum pagamento,LAYOUT_APROVACAO,uma conversão no histórico e limpeza. Os oito testes são regressão, não novas aprovações.

Implementação: retirar seletor de fase do modal; PUT faseVENDA409 orienta usarAprovar; operação transacional rejeita registro já convertido409 antes de gravações; status de orçamento limitados aos quatro previstos; DELETE só permite faseORCAMENTO; IDs e corpos validados; bloqueio de escrita limitado3s e mensagensSQL substituídas por mensagens seguras. Aprovação manual segue independente do percentual recebido; produção/entrega continuam submetidas às regras financeiras existentes.

Local:14 verificações dos handlers com sessão/banco simulados passaram;tsc e build completos passaram. Logsintegrais em evidencias102. Nenhuma falha funcional nessa etapa. Os mocks não certificam persistência ou concorrência e não foram somados ao histórico das baterias.

Acumulado de asserções de baterias, reexecuções/mocks excluídos:1.742+29=1.771. Não representa1.771 contratos independentes sem sobreposição. Main/produção inalteradas; Chave Geral,IA e follow-ups desligados. Próxima etapa103: validar tipos dos itens/metadados e reconciliar total com subtotais arredondados em centavos. Desconto global/PDF e edição concorrente permanecem pendentes.
