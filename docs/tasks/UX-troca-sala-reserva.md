# Troca de sala pelo instrutor em Reservas

Status: plano para implementação futura. Nenhuma mudança funcional implementada por este documento.

## Objetivo

Permitir que o instrutor troque a sala de uma ocorrência própria pela página Reservas, sem precisar criar outra reserva ou solicitar aprovação administrativa rotineira.

## O que já existe

- `Backend/Endpoints/OccupationEndpoints.cs`: `PUT /api/occupations/{id}/room` permite transferir uma ocorrência própria ou atuar como Admin. Valida destino, compatibilidade e conflitos, impede transferência com empréstimo ativo ou pendente e registra histórico em transação.
- `Backend/Endpoints/BookingEndpoints.cs`: edição e confirmação de reserva exigem situação pendente. Não servem diretamente para trocar a sala de uma reserva confirmada.
- `Frontend/src/pages/Bookings.tsx`: oferece Escolher sala para reservas pendentes; falta uma ação de troca para confirmadas.
- `Frontend/src/pages/RoomTimeline.tsx`: apresenta remanejamento para Admin.

Constatações feitas por leitura do código; não equivalem a testes de execução.

## Fluxo proposto

1. Na própria reserva confirmada, o instrutor seleciona **Trocar sala**.
2. Uma janela mostra as próximas ocorrências efetivamente confirmadas. Em reserva recorrente, o instrutor escolhe uma data; se houver apenas uma, ela já vem selecionada.
3. A janela mostra a sala atual, data e horário e lista alternativas, destacando as livres e adequadas. Opções bloqueadas devem explicar o motivo em texto.
4. Ao escolher o destino, exibir um resumo: **Sala atual → Nova sala**, data e horário, com **Cancelar** e **Confirmar troca**.
5. Na confirmação, o backend revalida autorização, disponibilidade e compatibilidade. A transferência libera a sala anterior e ocupa a nova na mesma transação.
6. Exibir **Sala alterada com sucesso** e atualizar os dados da reserva e da agenda.

Se houver falha ou conflito, preservar a sala original e explicar o problema na própria janela.

## Escopo inicial

- Troca por uma única data, mantendo turma, instrutor, UC, horário e demais encontros.
- Instrutor atua somente nas próprias ocorrências; preservar as permissões administrativas existentes.
- Não transferir uma ocorrência com empréstimo ativo ou pendente nem deslocar aulas de terceiros.
- Preservar histórico e relacionamentos, sem apagar e recriar a reserva.
- Proposta: oferecer apenas ocorrências futuras para troca. Conferir a definição de horário limite antes de implementar e garantir a mesma restrição no backend.
- Troca de várias datas de uma vez fica fora desta primeira entrega.

## Implementação prevista

1. Antes de implementar, ler `docs/REGRAS_NEGOCIO.md`, `docs/DECISOES.md` e `docs/ARQUITETURA.md` e conferir eventuais alterações no código.
2. Reaproveitar o endpoint de transferência e o seletor de ambientes existente. Verificar se as consultas atuais fornecem as ocorrências e alternativas necessárias, criando somente o que faltar.
3. Revisar a validação técnica do endpoint de transferência: ela deve considerar os requisitos efetivos da reserva, UC e capacidade e seguir a política vigente de avisos e bloqueios. Não ampliar permissões nem substituir conflitos por avisos.
4. Tratar atualização concorrente: se a ocorrência ou o destino mudar enquanto a janela estiver aberta, revalidar antes de salvar e informar quando for necessário recarregar.
5. Corrigir a apresentação de salas por ocorrência. `Booking.ApprovedRoomId` representa a escolha original e não descreve sozinho uma recorrência com salas diferentes. Exibir as salas efetivas por data e um resumo **Salas por data** quando houver mais de uma; não alterar todas as datas ao atualizar o resumo.
6. Verificar agenda, detalhes e relatórios para evitar exibição incorreta da sala original após a transferência.

## Diretrizes de UX

Planejamento orientado pela skill `ui-ux-pro-max`: reaproveitar os componentes atuais, apresentar somente os campos necessários, preservar o contexto e confirmar o resultado com mensagem curta. Usar rótulos claros, foco por teclado, botões confortáveis no celular e tokens dos temas claro e escuro. Desabilitar a confirmação durante o envio e explicar estados sem alternativas disponíveis.

## Critérios de aceite e validação

- Instrutor consegue trocar a sala de uma ocorrência própria confirmada e elegível, sem aprovação rotineira.
- Somente a data escolhida muda; o histórico e as outras ocorrências permanecem preservados.
- Sala anterior é liberada somente se a transferência for concluída; falhas não causam perda da reserva.
- Backend impede acesso a ocorrência alheia, sala inativa, conflito, destino igual ao atual e transferência com empréstimo ativo ou pendente.
- Compatibilidade e eventuais aceites explícitos seguem as regras vigentes.
- Duas operações simultâneas não geram dupla ocupação nem sobrescrevem uma troca sem validação.
- Reservas e agenda exibem a sala efetiva de cada encontro após recarregar a página.
- Testar sucesso, autorização negada, conflito surgido após a consulta, incompatibilidade, empréstimos e preservação de recorrências.
- Validar o fluxo em desktop e celular, nos temas claro e escuro. Executar build e testes proporcionais e registrar limitações reais do ambiente.

## Pendências para a implementação

- Confirmar a regra de horário limite para trocar uma ocorrência futura.
- Conferir se ocorrências provenientes de planejamento publicado devem entrar nesta tela inicial ou continuar no fluxo próprio; não ampliar o escopo por dedução.
