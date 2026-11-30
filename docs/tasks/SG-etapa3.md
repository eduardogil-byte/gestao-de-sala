# Etapa 3 — Planejamento Semestral do MVP

## Escopo implementado

- Seleção das turmas/UCs atribuídas; CH inicial e saldo por capacidade vindos do catálogo e das propostas existentes. Sugestão da próxima data para complementações.
- Capacidades sequenciais, dias úteis selecionáveis (atribuições com dia fixo preservam esse dia), horas pedagógicas por turno e término calculado pelo calendário. CH positiva, até duas casas; requisitos do catálogo não são alterados pelo instrutor.
- Recursos adicionais e computadores por aluno. Sugestões e publicação reutilizam `BookingEnvironment`, requisitos da capacidade/UC/atribuição e `ReservationRules`. Alternativas inadequadas ou ocupadas são explicadas e não confirmáveis.
- Conferência antes de salvar/enviar; envio das capacidades em uma transação. Rascunhos estruturados são corrigidos por substituição auditada, sem apagar o original.
- Admin decide com motivo na rejeição; rejeitadas/rascunhos podem ser retirados. Publicação revalida calendário, estado, compatibilidade, conflitos, revisão e assinatura. Somente novas aprovadas criam encontros e ocupações; publicadas são preservadas.
- EAD com horário ou sem horário aparece na agenda separadamente das ocupações físicas, para ambos os perfis. Encontros on-line com horário bloqueiam professor/turma nos outros fluxos de reserva.
- Publicação única na interface. Grade semanal continua disponível como visualização da agenda; geração avançada simula a distribuição e direciona ao Planejamento. Compatibilidade HTTP antiga mantida apenas para semestres sem planejamento; com planejamento, a publicação antiga retorna 409.
- CH inconsistente permanece aviso, conforme D-02. Horas pedagógicas e ocupação física por turno continuam distintas; não há teto docente inventado.

## Complemento de UX — 30/11/2026

- Novo planejamento com menos textos, encontros e dias abaixo da CH, recursos recolhidos e escolha de sala em cartões com busca, disponibilidade e avisos.
- Calendário reutiliza `SemesterCalendar` e a prévia letiva existente. Datas avulsas são opcionais no contrato; recorrência continua disponível. O cálculo usa as horas pedagógicas do turno e admite CH parcial no último encontro.
- Início por capacidade e dias da semana sempre visíveis. A prévia `prepare?includeRooms=false` calcula as datas durante o preenchimento, sem consultar salas. O calendário abre nas datas sugeridas e permite selecionar/desselecionar; respostas antigas são descartadas após uma edição.
- Datas explícitas ficam em `PlanProposalMeeting` no rascunho, sem ocupações. Envio/aprovação/publicação revalidam a seleção; publicação utiliza somente essas datas, preservando a sequência e os conflitos. Sem migration. Consulte DC-22.
- Validação: builds frontend/backend aprovados; 44 testes de planejamento e 40 de calendário/remanejamento passaram em SQLite. Sete testes de navegador passaram com respostas sintéticas; calendário e salas verificados em claro/escuro, desktop, celular e paisagem, com capturas revisadas. Integração com API e SQL Server permanece pendente.

## Banco e preservação

Migration `20261129181815_MvpSemesterPlanning`, gerada pelo EF Core. Acrescenta CH, dias, modalidade, recursos e encontros às propostas; RoomId passa a aceitar nulo para EAD. As propostas antigas mantêm seus intervalos e comportamento, sem conversão ou exclusão de dados. Snapshot atualizado exclusivamente pela ferramenta oficial.

`appsettings.json`, configurações do sistema, dados existentes e processos já abertos foram preservados. Nenhuma migration foi aplicada nesta execução.

## Validação

- Backend: build na configuração `Etapa3` (saída separada porque a API aberta bloqueia os binários Debug); regressão completa de 287 testes aprovada; após os ajustes finais passaram 69 testes direcionados e, na última revisão, os 18 testes de Planejamento. EF confirmou ausência de alterações de modelo pendentes desde a migration.
- Frontend: build e testes de navegador com respostas sintéticas; claro/escuro, 1440×900, 375×812 e 812×375, sem overflow da página; contraste dos seletores >= 4,5:1. Testes verificam CH inicial, sugestão, impedimento de alternativa ocupada, payload de envio e isolamento entre semestres. Não representam integração com backend.
- `npm ci --ignore-scripts` falhou porque esbuild estava em uso. Dependências recuperadas com `npm install --ignore-scripts --no-save --package-lock=false`, sem alterar os manifests; build posterior aprovado.
- Suíte frontend ampla: a execução paralela excedeu memória; em sequência, 133 testes passaram e 19 falharam. Duas falhas (dropdown de ambientes e cadastro docente sem ConfirmationProvider no teste) foram reproduzidas no HEAD original em cópia temporária. Não se afirma que todas as falhas sejam anteriores. A expectativa da grade avançada foi atualizada para a nova publicação única; os demais problemas estão fora desta etapa. Os testes essenciais do Planejamento são executados separadamente.
- Validação final: build frontend aprovado e os três testes essenciais de `planningMvp.browser.test.ts` aprovados (conferência/envio, geração avançada sem publicação paralela e EAD para Admin/Instrutor). A agenda EAD atualiza após publicação e pelo botão de atualizar. Alterações paralelas detectadas em arquivos de reservas foram preservadas.
- SQL Server: `tools/homologacao/Inspect-LocalSql.ps1` foi executado e recusado por cadeia TLS não confiável. Não foi encontrado manifesto em `SALAGEST_HML_MANIFEST`. Caminho completo frontend → API → SQL Server não executado. Não foi usado bypass de certificado nem inferido isolamento pelo nome do banco.

## Roteiro manual pelo frontend

Somente após preparar e validar o SQL Server isolado pelo procedimento da Etapa 6B, aplicar migrations com a identidade de manutenção, provisionar massa sintética e iniciar a API atualizada com a identidade de aplicação. Não apontar este ensaio para SalaGestDb nem usar migrations automáticas no startup.

1. Admin: em Turmas e semestres, confira instrutor por UC, modalidade e turno; configure horas pedagógicas em Planejamento → Preparação e cadastre um feriado pelo calendário do semestre.
2. Instrutor: abra Planejamento Semestral, selecione semestre e crie o planejamento se necessário. Em Propostas e reservas, escolha turma/UC e confira a CH das capacidades.
3. Informe início e dias; ajuste a CH e abra Recursos adicionais apenas quando necessário. Clique Conferir datas e ambientes. O feriado deve ser descontado; cada capacidade começa após a anterior.
4. Confira término, encontros, ambiente sugerido e justificativas. Um ambiente ocupado/incompatível não pode ser escolhido. Envie para revisão; a agenda ainda não recebe ocupações.
5. Admin: revise em Propostas e reservas. Rejeite uma proposta com motivo; retire-a da publicação e confirme no modal. Confira o motivo e a retirada no Histórico.
6. Aprove as demais. Em Agenda e publicação, consulte a prévia e confirme. Publicar novamente sem novas aprovadas deve ser bloqueado, sem duplicar ocupações.
7. Instrutor: acrescente uma capacidade restante ou complemente após a última data; Admin aprova e publica. As ocupações anteriores permanecem iguais.
8. Repita com UC EAD com horário e com UC EAD sem horário fixo. Confira Minha Agenda e Agenda e publicação: EAD sem sala, sem ocupação física. EAD com horário deve conflitar com uma reserva simultânea do mesmo instrutor/turma.
9. Troque para outro instrutor: ele não deve ver/alterar as propostas nem os encontros EAD do primeiro. Confira ambos os temas e teclado em desktop/celular.
10. Geração avançada: gerar uma simulação não ocupa salas; o botão conduz ao Planejamento, sem publicar a grade por um segundo caminho.

## Pendência externa

Liberar a cadeia TLS e fornecer manifesto/identidades de homologação válidos conforme `docs/tasks/SG-etapa6B.md`. Depois executar o roteiro acima no SQL Server, inclusive concorrência real e rollback. SQLite não comprova esses comportamentos no SQL Server.
