# SalaGest — Roteiro de testes finais

Use a homologação com dados fictícios. Antes de começar, confirme com o responsável pelo banco que a versão em teste inclui a migração `ActivityRequirementOverrides`. Anote a versão, a data, o navegador e quem executou os testes.

Abra três sessões independentes, uma de administrador e duas de instrutor (A e B). Use perfis de navegador separados. Faça primeiro o roteiro em desktop. Depois repita os fluxos de planejamento, reserva e agenda em celular, nos temas claro e escuro.

Marque cada item depois de comparar o resultado. Em caso de falha, registre o perfil, os passos, o resultado esperado e o que apareceu na tela. Use capturas sem senhas ou dados pessoais.

## 1. Primeiro acesso e permissões

- [ ] Como administrador, abra **Usuários → Cadastrar usuário** e crie os instrutores A e B. Confira que cada um recebeu uma senha temporária diferente.
- [ ] Entre como A. Defina uma nova senha. Saia e teste as duas senhas. Só a nova deve funcionar. Repita com B.
- [ ] Como administrador, abra o cadastro de B e use **Redefinir senha**. Confira que B precisa trocar a senha novamente. No seu próprio cadastro, a opção de redefinição deve estar ausente.
- [ ] Como instrutor, tente acessar a gestão de usuários e a aprovação de planejamentos. As ações administrativas devem ficar indisponíveis.

## 2. Semestre, turma e instrutores

- [ ] Em **Turmas e semestres**, cadastre um semestre com datas futuras. Confira o turno da manhã em **Turnos institucionais** e anote a duração de um encontro.
- [ ] No **Catálogo Pedagógico**, prepare um curso, um módulo e duas UCs com uma capacidade cada. Use uma carga que corresponda a dois encontros presenciais na primeira capacidade.
- [ ] Em **Nova turma**, cadastre a turma A com 20 alunos, turno da manhã e o módulo criado. Crie a turma B para o segundo instrutor.
- [ ] Abra a turma A, clique no nome de uma UC, marque as duas e use **Escolher instrutor**. Selecione A e confirme. Reabra a turma e confira os dois responsáveis. Atribua a turma B ao instrutor B.
- [ ] Em **Minhas turmas**, confira que cada instrutor vê sua turma e consegue selecionar as UCs atribuídas.

## 3. Ambientes e inventário

- [ ] Em **Ambientes → Novo ambiente**, crie o laboratório A com 30 lugares, 20 PCs operacionais, 16 GB de RAM, dois equipamentos do mesmo tipo e um software com licenças. Salve e reabra para conferir.
- [ ] Cadastre um laboratório B com 30 lugares, 10 PCs operacionais, 8 GB de RAM, um equipamento do mesmo tipo e sem o software. Configure o mesmo turno em **Turnos oferecidos** para os dois.
- [ ] Busque pelo nome do equipamento e pelo software. Confira que o filtro por software encontra A. Abra os detalhes para conferir o inventário.
- [ ] Em **Requisitos da capacidade** da primeira UC, configure 20 PCs, 16 GB, dois equipamentos e o software. Salve e reabra. O modal deve fechar ao salvar e os valores devem persistir.

## 4. Visão geral do administrador

- [ ] Entre novamente como administrador. Confira o semestre atual. Se nenhum estiver em andamento, confira o próximo a começar. Com 2027/1 e 2028/2 futuros, deve abrir em 2027/1.
- [ ] Troque o semestre manualmente, filtre um ambiente e abra **Comparar semestres**. Escolha outro período e confira os nomes e os valores dos dois. Feche a comparação e confira o filtro original.
- [ ] Anote as horas ocupadas no semestre de teste. Use esse valor para comparar depois da publicação.

## 5. Rascunho e requisitos do planejamento

- [ ] Como A, abra **Planejamento semestral → Criar planejamento**. Selecione a turma A e a primeira UC. Confira o turno da manhã e clique em **Continuar**.
- [ ] Edite a capacidade. Confira os valores do item 3. Troque para 10 PCs, 8 GB e um equipamento. Remova o software. Salve a capacidade.
- [ ] Clique em **Salvar rascunho**, saia e entre novamente. Use **Continuar rascunho**. Os valores alterados devem aparecer. Confira que o rascunho está ausente na conta B e que a agenda ainda está livre.
- [ ] Como administrador, reabra os requisitos do catálogo. Devem continuar com os valores originais.

## 6. Envio, devolução e aprovação

- [ ] Como A, escolha dias livres e use **Conferir aulas e salas**. Abra os detalhes do laboratório B. Confira que os requisitos reduzidos permitem usá-lo. Escolha B e clique em **Enviar para revisão**.
- [ ] Como administrador, filtre pelo instrutor A e abra a proposta. Use **Devolver para correção**, informe um motivo e confirme.
- [ ] Como A, confira o motivo, ajuste a proposta e envie novamente. Como administrador, aprove a proposta e confira que ela aguarda publicação. Antes de publicar, a agenda deve continuar livre.

## 7. Publicação e agendas

- [ ] Como administrador, clique em **Conferir publicação**. Revise turma, instrutor, datas, sala e horas. Selecione a proposta de teste e clique em **Confirmar publicação**.
- [ ] Compare **Agenda dos ambientes**, **Agenda dos Instrutores** e **Minha Agenda** de A. Cada encontro deve aparecer uma vez, no laboratório B, no mesmo dia e turno.
- [ ] Confira os modos semana, mês e semestre. Filtre pelo instrutor A e depois por B. Confira que os horários correspondem ao perfil escolhido.
- [ ] Volte à **Visão Geral**. Confira o aumento das horas ocupadas pelo total dos encontros publicados. Em **Oportunidades de Ambientes**, faça uma consulta e confira que ela preservou a agenda.

## 8. Reserva simples e avisos

- [ ] Como A, abra **Minhas reservas → Nova reserva**. Selecione turma, UC, capacidade e uma data livre. Confira que os valores originais de 20 PCs, 16 GB, dois equipamentos e o software reaparecem.
- [ ] Clique em **Escolher sala**. Compare os detalhes de A e B. O laboratório B deve indicar as limitações do inventário.
- [ ] Escolha B, avance até o aviso e cancele. Confira que a data continua livre. Escolha A e confirme. Reabra a reserva e confira data, sala e turma.
- [ ] Em outra data, altere os requisitos para 10 PCs, 8 GB e um equipamento, remova o software e confirme em B. Confira que a primeira reserva e o catálogo mantiveram os valores originais.

## 9. Conflitos e concorrência

- [ ] Como B, tente reservar a sala de A no mesmo horário. A sala deve aparecer ocupada. Teste também o conflito de turma e de instrutor com outra sala.
- [ ] Em duas sessões, prepare reservas de turmas e instrutores diferentes para o mesmo ambiente, dia e turno livres. Confirme as duas quase ao mesmo tempo. Só uma deve ocupar a sala. Atualize ambas as agendas e confira.
- [ ] Repita com uma sala tecnicamente inadequada, porém livre. O aceite técnico deve valer apenas para os avisos apresentados. Uma sala ocupada deve continuar bloqueada.

## 10. Recorrência e liberação de uma data

- [ ] Como A, crie uma reserva semanal com três datas livres. Confira as datas antes de confirmar. Confira cada ocorrência na agenda.
- [ ] Em outra série, inclua uma data ocupada. Confira o aviso e as datas que podem ser confirmadas. Se aceitar apenas as disponíveis, confira que a ocupada ficou de fora.
- [ ] Abra uma ocorrência da primeira série e use **Liberar data**. Confira que só a data escolhida ficou livre e que as outras duas continuam na agenda.

## 11. Transferência pelo instrutor

- [ ] Como A, abra uma ocupação da reserva com 20 PCs. Em **Transferir para outra sala → Escolher sala**, selecione B. Confira que os avisos refletem os requisitos da reserva. Cancele e confira a origem.
- [ ] Abra uma aula publicada com 10 PCs. Compare as opções com as da reserva anterior. Confira que a avaliação usa os requisitos do planejamento.
- [ ] Transfira apenas uma ocorrência para uma sala livre. Confira que as demais datas permanecem na origem. Como B, confira que a aula de A está fora das suas ações de transferência.

## 12. Remanejamento, desfazer e refazer

- [ ] Como administrador, abra **Agenda dos ambientes → Detalhes da ocupação → Gerenciar alocação**. Escolha a reserva que exige 20 PCs e tente mover de A para B no mesmo horário.
- [ ] Confira os avisos em **Revisar e aceitar avisos**. Cancele e confirme que a sala continua A. Repita e aceite. Confira a nova sala na agenda do instrutor.
- [ ] Em **Histórico de alterações**, use **Desfazer movimentação**. Confira a origem e o destino. Confirme e verifique o retorno a A.
- [ ] Use **Refazer movimentação**. Confira os avisos de B, cancele e verifique que a aula permanece em A. Repita, aceite os avisos e confira B e o histórico.
- [ ] Ocupe a sala de origem com outra turma. Tente desfazer novamente. A reversão deve ser bloqueada e as duas aulas devem permanecer em seus ambientes.

## 13. Calendário e operações adicionais

- [ ] Cadastre um feriado no semestre de teste. Confira que a data aparece no calendário e que o planejamento presencial respeita o feriado.
- [ ] Se a instituição usar movimentação de blocos, teste um bloco com uma data em conflito. Confira que nenhuma aula mudou. Repita com todas as datas livres e confira as agendas e os indicadores.
- [ ] Se empréstimos estiverem habilitados, teste oferta, aceite e histórico com os dois instrutores. Se estiverem desativados, confira que o fluxo está indisponível.

## 14. Exportação

- [ ] Em **Relatórios e exportações**, selecione o semestre de teste e use **Exportar Excel** para ocupações, planejamento e softwares.
- [ ] Abra cada arquivo. Compare as datas, turmas, instrutores, salas e horas com a agenda. Confira instalações, versões, licenças e vencimentos com o inventário.
- [ ] Teste a comparação de semestres. Remova o segundo período e confira que a nova exportação usa apenas o semestre escolhido.

## 15. Importação por último

- [ ] Em **Importar Dados**, use um arquivo fictício com uma linha válida, uma duplicada e uma inválida. Confira os estados na prévia. Cancele e confirme que os cadastros continuam iguais.
- [ ] Corrija o arquivo, confira a prévia e use **Confirmar importação**. Compare o resultado com os cadastros. Reimporte o mesmo arquivo e confira que os registros permanecem únicos.

## 16. Validação técnica com a equipe responsável

- [ ] Conferir as migrações, o HTTPS, as permissões de serviço e o primeiro acesso administrativo no ambiente de implantação. Verificar `/health/live` e `/health/ready`.
- [ ] Ensaiar a restauração do backup em outro banco isolado autorizado. Registrar o tempo e verificar os dados restaurados.
- [ ] Repetir os testes automatizados, conferir as falhas restantes e medir consultas e exportações com volume representativo. Registrar a versão do runtime com suporte.
- [ ] Anotar os itens aprovados, falhas, responsáveis e pendências. Encaminhar o resultado para aprovação institucional.

Use o [checklist de implantação](checklist.md) para a parte técnica e o [relatório de validação](validacao-entrega.md) para consultar os resultados anteriores.
