# Gestão de salas e planejamento acadêmico

O sistema ajuda instrutores e coordenação a encontrar salas livres com os recursos necessários para cada aula. A escolha considera o horário, a quantidade de alunos, os computadores disponíveis, os equipamentos e os softwares instalados.

## Funcionalidades

- **Instrutores** podem planejar aulas, salvar rascunhos, enviar propostas para revisão, reservar salas e acompanhar a própria agenda.
- **Coordenação** pode cadastrar turmas e ambientes, atribuir unidades curriculares aos instrutores, revisar propostas e publicar o planejamento.
- **Gestão de salas** inclui reservas recorrentes, verificação de conflitos, liberação de datas e troca de sala com histórico de alterações.
- **Relatórios** permitem consultar a ocupação dos ambientes, comparar semestres e exportar dados para Excel.

## Como funciona

Uma turma de 20 alunos precisa de um laboratório com 20 computadores e um software específico. O instrutor pode buscar pelo software, consultar as salas livres no turno da aula e conferir quantos computadores estão em funcionamento.

Se o laboratório tiver apenas 15 computadores disponíveis, o sistema sinaliza a diferença antes da confirmação. O instrutor pode comparar outras salas sem sair da reserva.

## Reservas e planejamento

**Reservas** atendem aulas avulsas ou recorrentes. O instrutor escolhe as datas e confirma a sala após verificar a disponibilidade e os avisos.

**Planejamento semestral** organiza as aulas de uma unidade curricular. A coordenação revisa as propostas e publica as aprovadas. A publicação registra as aulas nas agendas dos ambientes e dos instrutores.

## Tecnologias

A interface usa React, TypeScript, Vite e Tailwind CSS. A API usa ASP.NET Core 10, Identity e Entity Framework Core com SQL Server.

[Arquitetura](docs/ARQUITETURA.md) · [Regras de negócio](docs/REGRAS_NEGOCIO.md) · [Guia de implantação](docs/deployment/README.md)
