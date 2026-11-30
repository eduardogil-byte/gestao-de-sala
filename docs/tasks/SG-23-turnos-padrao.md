# SG-23 — Turnos padrão dos ambientes

Decisão confirmada pelo responsável em 30/11/2026: retirar as colunas de turnos configurados e com ocupação da listagem de ambientes, adotar Manhã, Tarde e Noite como padrão e permitir selecionar exceções na edição.

- Quando não há configuração específica para o ambiente/semestre, são usados os turnos institucionais cadastrados com nomes Manhã, Tarde e Noite, de segunda a sexta. Os horários reais dos turnos e o calendário letivo continuam determinando a capacidade. Não são criados turnos nem presumidos horários que não existam no cadastro.
- As configurações específicas existentes, incluindo dias da semana, prevalecem. O seletor da edição altera apenas o semestre informado e preserva os dias dos turnos mantidos; turnos acrescentados usam os dias úteis. A configuração detalhada de dias permanece disponível no painel gerencial.
- `RoomInput.operatingShifts` é opcional para compatibilidade. Quando informado, contém `semesterId` e `shifts` (`shiftId`, `weekdaysMask`), validados pelo backend e salvos com o ambiente na mesma transação e com auditoria. Clientes que omitem a propriedade preservam a configuração existente.
- O GET de turnos oferecidos retorna a configuração efetiva. Enviar lista vazia no PUT dedicado remove a exceção e restaura o padrão; não significa indisponibilidade total.
- Indicadores, oportunidades e movimentações de blocos usam a mesma resolução do padrão. Ocupações, reservas, empréstimos e configurações de outros semestres são preservados. Ambientes inativos continuam sem capacidade conhecida.
- Sem migration, alteração de esquema ou preenchimento em massa do banco. O padrão é resolvido na consulta.

Esta decisão substitui o comportamento anterior da SG-23 que tratava ausência de configuração como capacidade desconhecida.
