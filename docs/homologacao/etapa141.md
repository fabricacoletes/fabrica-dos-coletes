# Etapa141 — Vínculos e bloqueios de exclusão de Produtos — concluída após correções
Nova bateria usa DELETEHTTPautenticado com produto/processo/item fictícios próprios, vínculo confirmado, retenção de linha eFK não confirmada em outra conexãoPG. Não alterou regras comerciais daAPI além das proteções publicadas em140.
Arquivo ativo alterado:app/api/homologacao/testes/produtos-vinculos-bloqueios/route.ts;entradaapp/homologacao/page.tsx;relatórios/evidências.
Branchsomentehomologacao-isolada. Commitsinicial17eea1ec9c8340e0b763d80228498b235678cfa2,correção72597e9fdb3f42034caaf7c6edc293003c1d4ec2,finalf13df8fc89fa08615fbd40a9dc27d1b154024f35. HEADconferido antesdepublicar.
## Falhas reais e correções
PrimeiraexecuçãoHTTP500 em2026-10-13T19:45:44.401Z:19assertivasdeproteção passaram,maslimpeza consultouprocesso_hist inexistente eprocessofictícioremanesceu. Execuçãonãoaprovada/nãoincorporadaaoacumulado. Tambémcorrigida referênciaeventos_calendario;incluídabarreira dewhatsapp_threads.
Buildb8b3b61c-40f1-4bdf-b23d-1cac6d28f036FAILED em72597e9f por previous.rowCount possivelmente nulo. Usada previous.rows.length;verificação semânticalocaldarotacomdependênciasdisponíveiszerou erros;guardas sobFORUPDATE reforçadasclienteNULL/equipe/status/ativo/valor0 e timeout.
Recuperaçãopontual apenasàtagTESTE HOMOLOG_API141:f7a08819-cd74-4291-8ccc-cb25c8bf8ba0 eproduto358d32c0-4c81-4cc1-90bf-c2ae3e39614c conhecidos. Na execuçãofinalencontrou1processodamesmaconta comidentidadeexata,zerofinanceiro,semvínculos/histórico/fiscal/eventos/conversa;removeu comprovadamente. Nãoapagaregistrodesconhecido/seestado mudou.
## Deployment e resultados finais
Deployment662a3943-ce1a-4b4a-80fd-9438759e6c56SUCCESS,web/PostgreSQLONLINE1/1;compilaçãoNext/tipos/73páginas,healthcheck/api/healthsucceeded,Ready289ms. CI38458312633job115506643247=135/135zero falhas; fora da contagem funcional. AvisosCSS/Edgepreexistentes,buildfailedhistóriconãoédeploymentativo.
Bateria141final21/21HTTP200 em2026-10-13T19:56:19.966Z;tag novaTESTE HOMOLOG_API141:5805783f-af86-473c-8b94-ba85747beda9. Relatóriointegrallido. Vínculo409 mantémproduto/item;waitspg_locksobservados;linha3015ms/FK3014msambos503semSQL;rollbackremoveinsertnãoconfirmado,retryDELETE200. Limpezaremoveprocesso/itens/produtoe hashesprodutos/processos anterioresíntegros. OFFinício/fim.
Regressão140=62/62HTTP200 em19:56:57.973Z,integral lida,cleanup/hash/OFFconfirmados. Zero reprovações finais.
83verificaçõesaprovadasembateriasconcluídas:2918→3001,incluindoreexecuções,baseline2157fornecido. Tentativa500 eCI/unidades/manuaisexcluídosdestetotalconservador;falhasregistradasseparadamente.
## Integridade e limites
Nenhum cliente, venda, estoque, pagamento, produção, campanha, Meta ou NF-e criada. ProcessoORCAMENTOinativo/itemzeroapenasemhomologação;sequênciadefixturesnãorebaixada/restaurada. Hashdeprodutos/processoscompartilhadospreservado;automaçõesdesligadas. Produção/mainintocadas.
Não certifica todos endpointsconsumidores/stockmovimentos/ediçãoconcorrente/corridas decommitemambasordens. Próxima142:bodylimite1MB/413Produtos eGETinativossóporopt-inparaocadastro. Depoisediçãoconcorrente e restante matriz. Sistema não certificado para produção.
