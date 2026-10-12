# Etapa100 — execução inicial REPROVADA

Commit db99cdc6577cb37deb7a495b3759bf698ce9b20f; deployment 5b18571e-c4c7-4b3f-84de-8a2f191a4deb SUCCESS/Online, 1/1 réplicas. A execução funcional falhou: TimeoutError: The operation was aborted due to timeout.

O painel mostrou Erro da execução — 4/4: automações desligadas antes, bloqueio próprio retido, clientes próprios removidos ao final, automações desligadas ao final. Esse 4/4 NÃO aprova a bateria: as verificações principais não foram alcançadas. Não somado ao acumulado de novas aprovações.

Causas identificadas no código: ensureClientPhotoSchema executa ALTER TABLE ainda quando todas as colunas já existem, antes do helper de gravação e sem timeout; ensureCommercialNamesNormalized pode gravar nomes antes do helper e sem lock_timeout. Fixture SQL usava nome não normalizado e sua expectativa de PUT/limpeza também não acompanhava a normalização real.

Correção: consultar existência das colunas sem DDL no esquema atualizado; usar Promise compartilhada e reinicializável em falha; limitar migração e normalização a lock_timeout de 3s; mapear falhas pré-gravação nos handlers; nome e expectativa da fixture normalizados. Testes locais: 6 do helper de escrita e 4 do helper de esquema passaram, com mocks de conexão. Tsc direcionado passou. Testes com mocks não certificam PostgreSQL ou HTTP e não foram somados ao acumulado histórico de baterias.

Próximo passo obrigatório: observar novo deploy SUCCESS/Online, repetir bateria100 e regressões 98/97/99. Preservar qualquer nova falha. Main/produção inalteradas, nenhuma mensagem ou pagamento executados, fixtures da falha removidas conforme relatório.
