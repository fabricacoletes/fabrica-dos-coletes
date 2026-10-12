# Continuidade da homologação — Fábrica dos Coletes

## Estado confirmado

- Branch autorizada: `homologacao-isolada`.
- Último commit de código conferido: `6c91bc22723e431faae9e854205c1258b1d08542`.
- Railway: deployment `2c3f08e1-c1d7-4d0a-a6d0-8fa93d350cf8`, SUCCESS; serviço `web-homologacao` live, uma réplica configurada.
- GitHub Actions: execução `38261859183`, concluída com success para esse commit.
- Produção e main não foram alteradas nesta retomada.
- Últimas baterias executadas confirmaram Chave Geral, fluxo de IA e follow-ups desligados. Nenhuma mensagem ou pagamento real foi enviado/registrado.

## Resultados executados e interpretados

| Etapa | Resultado | Cobertura e limites |
|---|---|---|
| 106 | 38/38 | Snapshot PostgreSQL, 20 GETs concorrentes, rollback, recuperação, PDF real e limpeza. Não garante escalonamento determinístico dentro do PDF. |
| 107 | 32/32 | POST/PUT: limite real de 1 MiB, 500 itens, textos, rejeições sem gravação, preservação e limpeza. |
| 108 | 8/8 | Descarte de conexão PostgreSQL real após falha de rollback injetada, recuperação e ausência de transação abandonada. Não interrompeu rede real. |
| 109 | 7/7 + observação de duas abas | Aba A salvou; B obsoleta foi rejeitada; reabrir B carregou vencedor e permitiu salvar. Histórico e limpeza conferidos. |
| 110 | 44/44 | Corpos inválidos da empresa rejeitados; hash do cadastro preservado. Reexecutada em 44/44 após implantação da auditoria. |
| 111 | Inspeção visual e DOM aprovados | Modal acima da lateral/topo, campos visíveis, Cancelar fecha; Clientes também conferido. Viewport 1348×928, sem cobertura de todos os dispositivos. |
| 112 | 12/12 após correção | Migração aditiva preserva dados; SQL real de edição parcial, auditoria, limpeza explícita, rejeições e registro ausente, apenas em tabela temporária própria. |
| 113 | Código implantado; QA visual pendente | Texto lateral de 20 px, 14 menus sem Vendedores, Clientes sem E-mail. Deploy e CI passaram, mas o navegador ficou indisponível antes da conferência. |
| 114 | QA visual parcial | PDF real do orçamento fictício 9202: bruto 20, desconto de item 2, geral 3, líquido 15. Uma página legível. Fixture restaurada e removida, 7/7. Extração de texto não concluída. |

As seis baterias 106, 107, 108, 109, 110 e 112 totalizam 141 asserções aprovadas nesta retomada; reexecuções foram registradas separadamente. O acumulado documental reconciliado é 2.090 asserções funcionais. Isso não representa 2.090 contratos independentes, e o histórico anterior informado de 1.669 não foi integralmente reexecutado.

A suíte local e o Actions da correção 112 executaram 63 testes Node, além dos verificadores de Clientes (6 e 4) e Orçamentos (19), com banco/sessão simulados. Não foram somados ao acumulado funcional. Também foram executados 31 GETs externos sem sessão, todos HTTP 401, sem mutações; cobertura sobreposta não foi somada.

## Falhas preservadas e correções

1. A primeira bateria 112 falhou porque o esquema não possuía `atualizado_em`. Os quatro checks de isolamento aprovados não aprovaram a etapa. A migração passou a adicionar apenas as colunas de auditoria ausentes, com transação, bloqueio/tempo de espera limitados e retentativa.
2. Os Actions antigos falharam no verificador de Orçamentos: a cópia publicada não carregava `quote-body`. A correção publicou o verificador com o helper real. A execução 38260032919 passou integralmente.
3. O relatório 110 original mencionou a data de atualização, mas a coluna ainda não existia. Essa afirmação foi corrigida; a regressão posterior à migração passou com a auditoria presente.
4. Uma checagem TypeScript local falhou com TS6053 após sobreposição com o build; foi repetida sequencialmente e passou.
5. Builds locais falharam com ENOTEMPTY ao remover a pasta temporária `.next/export`, inclusive após limpeza. Os logs foram preservados. O build local final passou com um preload temporário que acrescentava retentativa apenas à remoção dessa pasta. O preload não foi publicado; o build padrão do Railway passou.
6. O download do PDF retornou um caminho que não existia na área compartilhada nem no caminho informado. Não foi possível usar extração de texto ou Poppler; a conferência visual foi preservada.

## Bloqueio atual de acesso

A chamada de navegador que iniciaria a conferência da etapa 113 retornou:

`409 Conflict, environment_offline: Environment is not connected`

O terminal também deixou de responder à tentativa somente de leitura (`pwd`); a espera foi encerrada. GitHub e Railway continuam acessíveis pelos conectores. Nenhum teste visual da 113 foi contabilizado. Não há execução de navegador/terminal continuando em segundo plano.

## Próxima ação após reconexão

1. Conferir o estado atual de GitHub/Railway antes de qualquer alteração.
2. Abrir Clientes no ambiente implantado e confirmar texto lateral, fonte de 20 px, ausência de imagem, ordem dos 14 menus e ausência de E-mail no modal. Cancelar sem cadastrar dados.
3. Executar e interpretar regressões de Clientes e Orçamentos, incluindo concorrência e limpeza, sem somar reexecuções.
4. Retomar extração/QA do PDF quando o arquivo puder ser acessado; conferir títulos/metadados, textos longos e múltiplas páginas.
5. Prosseguir na matriz completa de módulos, segurança e integrações. Permanecem pendências conhecidas: API antiga sem versão, concorrência entre editores da empresa, limites de outras rotas, semântica de catálogo e cobertura integral dos demais módulos/dispositivos.

O sistema não foi declarado totalmente homologado. A autorização contínua permanece válida; o bloqueio é de acesso ao ambiente, não de confirmação entre etapas.
