# Validação de entrega — 23/12/2026

Branch `eduardo-melhorias`, a partir do commit `e766313`. A validação inclui os ajustes locais de dependências, concorrência e testes.

## Resultados confirmados

| Verificação | Resultado |
| --- | --- |
| Compilação do backend e do frontend | Concluída |
| Testes automatizados do backend | 390 de 390 passaram |
| Auditoria NuGet e npm | Nenhuma vulnerabilidade conhecida apontada pelas ferramentas na data da consulta |
| SQL Server | Banco local `SalaGest_Homologacao_Entrega`, com dados fictícios e 37 migrations aplicadas |
| Modelo EF Core | Sem alterações pendentes de migration |
| Cadastro inicial e permissões | Admin e dois instrutores fictícios, acesso administrativo negado ao instrutor |
| Cadastros e inventário | Semestre, curso, módulo, UC, capacidade, turma, atribuição em lote, ambientes, requisitos, softwares e licenças |
| Planejamento | Rascunho privado, prévia, envio para revisão, notificação agrupada, aprovação, publicação e aulas na agenda |
| Reservas | Confirmação, recorrência, disponibilidade e disputa simultânea pela mesma sala |
| Exportação | Planilhas de planejamento, ocupação e softwares geradas e com estrutura XLSX válida |
| Redefinição de senha | Senha temporária exclusiva, invalidação da sessão anterior e troca obrigatória |
| Backup | Backup com checksum, `RESTORE VERIFYONLY WITH CHECKSUM` e `DBCC CHECKDB` concluídos |

O teste simultâneo encontrou uma falha de tratamento de deadlock no SQL Server. A correção passou a reconhecer o conflito mesmo quando encapsulado em uma exceção do Entity Framework. No novo ensaio, uma solicitação foi confirmada (HTTP 200) e a outra recebeu HTTP 409, sem duplicidade no banco.

O backup verificado é `SalaGest_Homologacao_Entrega_e9c5581f.bak`.

### Restauração de homologação em 26/12/2026

O histórico do SQL Server confirma a restauração do backup de 22/12/2026 em `SalaGestRestore_Homologacao_Entrega_e9c5581f`. A cópia ficou disponível cerca de 3,3 segundos após o início da restauração. O SQL Server registrou 0,521 segundo para o processamento das páginas.

A cópia está online e passou no `DBCC CHECKDB`. As 37 migrations coincidem com as da origem. A consulta encontrou 36 ambientes, 6 turmas, 3 semestres, 7 reservas, 10 ocupações e 3 planejamentos. Todas as ocupações tinham uma sala correspondente. O banco de origem já tinha 38 ambientes e 12 ocupações na data da conferência.

### Tempos observados

No ensaio local, com 36 ambientes e 10 ocupações ativas, a listagem de ambientes levou 16–112 ms, a consulta da agenda 71–83 ms e as exportações de planejamento subsequentes 29–83 ms. A primeira exportação levou cerca de 2,7 s. A disputa simultânea levou aproximadamente 3,1 s. São medições da amostra sintética em ambiente local.

## Interface

A primeira execução completa teve 215 resultados, com 141 aprovados e 74 falhas (incluindo resultados de testes agrupados). Foram identificadas expectativas antigas de textos, seletores e etapas da interface, além de datas fictícias dependentes do relógio do navegador. Os ajustes de testes concentram-se em reservas, revisão em grupo, edição de capacidades, inventário e datas dos cenários de agenda.

Na repetição dos 36 cenários prioritários, 26 passaram e 10 falharam. Após ajustar a conferência das datas da capacidade ao layout atual, esse teste também passou isoladamente. O resultado combinado é de 27 cenários aprovados e 9 pendentes nesse conjunto. Reservas, revisão em grupo, recursos das capacidades, edição de capacidades e inventário passaram nos cenários repetidos. Permanecem falhas relacionadas a filtros, seleção de instrutores, remanejamento, detalhes e retorno ao cronograma. É necessário distinguir regressões reais de expectativas antigas nesses casos. A suíte completa de 215 resultados ainda precisa ser repetida após essa revisão.

### Revisão específica das agendas

Os testes passaram a conferir a transferência individual pelo modal de gerenciamento, o retorno à data atual com os filtros preservados conforme as regras existentes, os filtros de instrutor e semestre, e os formatos atuais de semana, mês e semestre. A diferença de cor entre a barra de rolagem da página e as barras internas no tema claro foi corrigida no CSS global. A compilação de produção do frontend foi concluída.

Resultado da revisão específica: 17 de 17 testes das agendas e 3 de 3 cenários de agenda na suíte de integrações administrativas passaram. Os nove cenários pendentes da revisão prioritária foram resolvidos. A validação cobriu desktop, celular, temas claro e escuro, permissões e os estados de erro e confirmação do remanejamento. Os demais cenários da suíte completa ainda precisam de revisão e nova execução.

### Cadastro e reteste dos fluxos em 24/12/2026

- No banco fictício `SalaGest_Homologacao_Entrega`, o cadastro emitiu senhas temporárias diferentes para instrutor e administrador. A API bloqueou operações antes da troca no primeiro acesso, revogou a sessão temporária após a troca e recusou a redefinição da própria conta.
- No mesmo banco, duas aulas foram publicadas. O remanejamento com avisos foi recusado sem aceite, aceito após confirmação e desfeito. O histórico registrou origem e destino, e a agenda do instrutor voltou a mostrar a sala original.
- Por último, as planilhas XLSX de planejamento, ocupações e softwares foram geradas e passaram pela verificação de integridade do arquivo.
- A entrega da senha, com visualização e cópia, foi conferida no navegador com dados simulados em desktop e celular, nos temas claro e escuro. Os fluxos do banco foram executados via API.

## Pendências para a implantação institucional

- Revisar os testes de interface restantes e repetir os fluxos completos com os perfis de instrutor e admin, em desktop e celular nos temas claro e escuro.
- Repetir o ensaio de recuperação no ambiente institucional e medir o tempo até a aplicação voltar a atender os usuários.
- Validar a configuração definitiva de produção, HTTPS, contas de serviço com permissões restritas, provisionamento inicial e health checks no host institucional. O ensaio SQL desta rodada utilizou a API local em desenvolvimento e a identidade integrada do ambiente de teste.
- Completar os cenários institucionais de empréstimos, remanejamentos, indicadores e importação que constam do [checklist de implantação](checklist.md). A importação fica para a última etapa de usabilidade, conforme decisão anterior.
- Migrar para uma versão .NET com suporte. A migração do .NET 8 foi adiada por decisão do responsável nesta rodada; o suporte oficial terminou em novembro de 2026.

## Parecer

Os principais fluxos de negócio exercitados funcionaram no SQL Server local, e a correção de concorrência foi comprovada. A execução automatizada do backend está aprovada. A implantação institucional definitiva fica condicionada à conclusão das pendências de interface, ambiente de produção, recuperação e suporte do runtime.
