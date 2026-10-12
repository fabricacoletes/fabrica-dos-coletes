# Etapa 118 — empresa: HTTP e duas abas

Preparação para testar os handlers HTTP reais de empresa e o formulário sem alterar o cadastro compartilhado. O parâmetro explícito `homologacao=UI118` só funciona na identidade fixa da homologação e usa tabela exclusiva do operador. Sem parâmetro, o caminho normal permanece no cadastro compartilhado. Namespace, marcador de dono e vínculo do operador são verificados; ausência ou identidade divergente bloqueiam, sem fallback.

O controlador cria uma tabela fictícia com UUID, registra a identidade e o hash do cadastro compartilhado, e gera dados sintéticos. As gravações válidas da fixture são contadas na mesma transação. Fluxo: preparar → HTTP → abrir duas abas antes de salvar → A vence → B antiga é rejeitada → recarregar B e salvar recuperado → verificar e limpar somente tabela/vínculo próprios.

A bateria HTTP preparada cobre ausência de sessão, versão inválida, três disputas, rejeição de versão antiga, bloqueio/503, recuperação, 404 após remover a linha própria e restauração para as abas. Ainda não executada. O teste de interface exige duas gravações válidas, campos/auditoria preservados, empresa compartilhada intacta e cleanup.

105 testes Node locais passaram, incluindo barreiras de namespace, dono, isolamento e autenticação. A primeira checagem TypeScript falhou porque a assinatura GET tinha Request opcional, incompatível com os tipos de rotas Next; evidência preservada em `evidencias118/typescript-falha-inicial.log`. Corrigida para Request obrigatório; TypeScript repetido passou. Build local e deploy ainda precisam ser concluídos. Não contar testes HTTP ou UI não executados.

Acumulado documental permanece 2.111 asserções de baterias, não contratos independentes. Main/produção não alteradas; nenhum envio ou pagamento real.
