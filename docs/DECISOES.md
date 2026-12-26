# SalaGest — Registro de decisões e dúvidas

## Compatibilidade de softwares na escolha da sala

- A compatibilidade considera os computadores operacionais com os softwares solicitados instalados. Quando o inventário não identifica quais computadores têm todos os programas, o sistema informa a quantidade confirmada e o limite possível.
- A quantidade e a validade das licenças permanecem no inventário administrativo e nas exportações. Esses dados deixam de gerar avisos de compatibilidade, inclusive para requisitos antigos de capacidade.

## Requisitos de informática por capacidade no planejamento

- Em capacidades presenciais, o instrutor pode informar alunos por computador, potência mínima, RAM mínima e softwares. A proposta guarda esses dados e usa os requisitos na escolha da sala e na publicação.
- Os requisitos herdados da UC, da capacidade e da atribuição aparecem no formulário. Requisitos técnicos herdados continuam aplicáveis. Propostas anteriores mantêm o padrão de um aluno por computador, sem requisitos adicionais de informática.

## Aviso de conflito da turma antes de escolher sala (2026-12-11)

- Confirmado pelo responsável: ao clicar Escolher sala em uma nova reserva ou Salvar alterações na edição de uma solicitação pendente com conflitos da turma, mostrar um modal com turma, datas, horários, UC e instrutor das aulas existentes. O usuário pode voltar e ajustar ou continuar quando houver datas presenciais sem conflito da turma; se todas estiverem ocupadas, oferecer somente o retorno. Na edição, a ação de continuidade se chama Continuar e salvar e salva somente a solicitação, sem confirmar ocupações.
- O aviso considera as datas presenciais solicitadas, excluindo o dia EAD configurado. A consulta autorizada de conflitos passa a incluir o nome da UC, respeitando o responsável efetivo dos empréstimos aprovados. Dados legados sem UC recebem indicação de não informada.
- Continuar mantém a solicitação e as verificações atuais: não confirma sala, não remove datas silenciosamente e não substitui aulas. Os avisos na escolha da sala e as validações finais do backend permanecem. Sem mudança no banco.

## Edição de reservas — instrutor e recursos (2026-12-11)

- Confirmado pelo responsável: Admin pode trocar o instrutor de uma solicitação pendente durante a edição. O novo responsável deve ter papel Professor e vínculo válido com a turma e a UC; datas e turno continuam sujeitos às validações existentes. A troca é registrada na auditoria, sem alterar reservas confirmadas, atribuições ou empréstimos.
- Criação e edição seguem as opções originais de Nova reserva: somente o checkbox Computador para alunos, com as configurações condicionais de computadores, softwares e recursos do catálogo já existentes. Os checkboxes de projetor, computador do instrutor e GPU dedicada não aparecem em nenhum dos dois modos; valores anteriores continuam preservados. A edição mantém os valores salvos e o botão Salvar alterações. Sem mudança no banco.

## Consulta do responsável pelas UCs da turma (2026-12-10)

- Confirmado pelo responsável pelo projeto: instrutores que consultam a turma podem visualizar o instrutor responsável por cada UC, inclusive quando é outro instrutor. O vínculo deixa de ser ocultado na consulta de UCs; o frontend usa o diretório de nomes já existente.
- Definir ou alterar o responsável continua exclusivo de Admin. E-mail e matrícula permanecem restritos, e a consulta exige autenticação. Sem mudança no banco.

## Seleção de datas no Calendário letivo (2026-12-10)

- Após revisão do responsável, Editar ocorrência e Editar mantêm a edição diretamente na página, usando o calendário existente, com datas selecionadas, tipo, descrição opcional e Excluir ocorrência. O modal de edição foi retirado; agrupamento de datas, confirmação de descarte e demais funcionalidades permanecem.

- Complemento solicitado: o editor de uma ocorrência existente oferece Excluir ocorrência, com confirmação das datas salvas. A exclusão é definitiva, exclusiva de Admin, vinculada ao semestre informado e auditada; remove todo o conjunto da ocorrência escolhida, preservando reservas e outros registros. Para ocorrências antigas em intervalo, exclui toda a marcação daquele intervalo.

- Confirmado pelo responsável: cadastro e edição usam o calendário para selecionar as datas, com tipo obrigatório e descrição opcional informados uma única vez para os dias selecionados. Os campos de início e fim deixam de aparecer no editor. Um dia é apresentado como Data; vários dias mostram a lista exata, sem preencher intervalos entre datas avulsas.
- Na edição, as datas atuais vêm selecionadas e podem ser marcadas/desmarcadas. Pelo menos uma data é obrigatória; datas de outras ocorrências ficam indisponíveis. Salvar substitui as datas da ocorrência editada, sem alterar outras ocorrências, reservas ou vínculos.
- O endpoint Admin `PUT /api/semesters/{semesterId}/calendar/events/{eventId}/dates` valida semestre, tipo, descrição e conflitos e grava transacionalmente as datas explícitas, mantendo o ID original na primeira data e o identificador do conjunto. Os demais registros do conjunto são reorganizados na mesma transação; outras ocorrências permanecem intactas. A alteração antiga por intervalo recusa ocorrências agrupadas com várias datas e orienta o uso da edição por datas.
- Complemento confirmado: datas selecionadas no mesmo cadastro formam uma única ocorrência na interface, inclusive datas avulsas. `GroupId` vincula os registros diários; a lista conta os conjuntos, editar carrega todas as datas e excluir remove o conjunto após confirmação. Não agrupar por tipo ou descrição. Registros anteriores sem esse identificador continuam independentes, pois não há evidência para recuperar o cadastro de origem.
- A migration aditiva `AcademicCalendarEventGroups`, gerada pelo EF Core, acrescenta `GroupId` opcional e seu índice, sem modificar os registros existentes. Deve ser aplicada antes de usar esta versão; não é aplicada automaticamente. Regras de disponibilidade continuam consultando as datas efetivamente salvas, sem ocupar dias entre datas avulsas.

## Exclusão de recursos no editor (2026-12-10)

- Pedido do responsável: retirar Desativar da listagem do Catálogo de recursos e oferecer Excluir recurso somente no modal de edição, com confirmação.
- A exclusão é definitiva e exclusiva de Admin. O backend bloqueia recursos vinculados a ambientes, requisitos de UC/capacidade, reservas ou planejamentos, incluindo referências legadas por nome nos inventários e requisitos. Não há exclusão em cascata nem migration adicional. Reativar permanece para recursos já inativos.

## Arquivamento individual do catálogo (2026-12-10)

- Confirmada pelo responsável: os modais de edição de curso, módulo e UC oferecem Arquivar, com confirmação. Somente Admin pode arquivar.
- O arquivamento é lógico e individual: retira o item da listagem do catálogo e impede novos vínculos, sem apagar filhos, turmas, reservas, habilitações ou histórico. Os dados relacionados continuam consultáveis pelos vínculos existentes. Um curso arquivado torna sua estrutura indisponível para novos cadastros; os filhos não são marcados como arquivados.
- Códigos e nomes continuam reservados pelos índices existentes. A migration aditiva `CatalogSoftDeletion` deve ser aplicada antes de usar esta versão; não é aplicada automaticamente.
- Complemento confirmado: Cursos, Módulos e UCs oferecem ao Admin Ver arquivados ao lado do botão de cadastro no topo, com cadastro primeiro. UCs usam Ver arquivadas. O botão abre um modal com busca própria e arquivados daquele contexto, preservando a lista principal. Selecionar um item fecha o modal e abre sua estrutura completa, somente para consulta; os filhos exibem a indicação de arquivado apenas quando possuem esse estado próprio. Fechar sem selecionar preserva busca e posição da página. Capacidades não recebem esse acesso, pois seu fluxo continua de exclusão definitiva. Sem restauração nesta entrega.
- As listagens aceitam `includeArchived=true` somente para Admin e retornam o indicador `isDeleted`; consultas sem esse parâmetro continuam omitindo os arquivados. Esta consulta não exige migration adicional.
- Complemento solicitado: cada item do modal de arquivados oferece Restaurar, exclusivo de Admin. A restauração é individual, mantém os mesmos IDs, dados e vínculos e devolve o item à lista atual, sem restaurar filhos arquivados separadamente nem alterar a situação Ativo/Inativo do curso. O backend exige curso e módulo pais não arquivados e registra auditoria. Sem migration adicional.

## Cadastro de instrutores e administradores (2026-12-08)

- Pedido explícito do responsável: o cadastro deve permitir matrícula e tipo Instrutor ou Administrador; a listagem deve exibir ambos os campos.
- Complementa DD-SG03: somente Admin cadastra contas, escolhendo exatamente Professor ou Admin. Clientes antigos sem tipo continuam criando Professor. Matrícula permanece opcional, única quando informada e limitada a 30 caracteres.
- O diretório administrativo `/api/accounts` inclui os dois tipos e é exclusivo de Admin. `/api/teachers` continua retornando somente instrutores para preservar atribuições e reservas. Esta alteração não permite trocar o tipo nem editar administradores existentes. Sem mudança no esquema do banco.
- Complemento solicitado: a tela **Usuários** passa a exibir **Perfil de acesso** e permite que administradores editem contas, inclusive de outros administradores, em `PUT /api/accounts/{id}`. A troca é auditada e encerra as sessões da conta. O próprio perfil e o perfil/e-mail da conta configurada para inicialização são protegidos. A promoção de instrutor com registros de atribuição, grade, reserva, ocupação ou empréstimo é bloqueada porque essas consultas dependem do diretório de instrutores. A listagem e a edição legadas de instrutores mantêm os contratos existentes.

## Turnos padrão (2026-12-08)

- Confirmado pelo responsável: Manhã 08:00–12:00, Tarde 13:30–17:30 e Noite 18:30–22:30 devem vir cadastrados.
- A migration `DefaultSchoolShifts` inclui somente os períodos ausentes, sem depender do seed de desenvolvimento. Horários personalizados, IDs e vínculos existentes são preservados.
- O rollback não remove turnos, pois podem estar vinculados a turmas e reservas. A aplicação da migration segue o procedimento explícito existente.

Este documento separa **regras confirmadas**, **propostas do coordenador** e **decisões ainda em aberto**. O Codex não deve transformar uma proposta em regra definitiva sem confirmação.

## Confirmadas nas conversas de desenvolvimento
| ID | Decisão | Consequência técnica |
| --- | --- | --- |
| DC-01 | A instituição já estabelece dias e turnos das turmas. | Não gerar grade escolar do zero. |
| DC-02 | Reservas cotidianas válidas são feitas diretamente pelo professor. | Não adicionar aprovação obrigatória em cada reserva. |
| DC-03 | O professor escolhe a sala entre opções ordenadas por adequação, inclusive ocupadas, com aviso. | Separar recomendação de autorização efetiva para reservar. |
| DC-04 | Recorrência aceita confirmação parcial somente para datas livres. | Validar cada ocorrência; solicitar confirmação. |
| DC-05 | Empréstimo de sala: destinatário aceita e titular define o destino da própria turma; sem aprovação rotineira da coordenação. | Preservar reserva original, histórico e limites temporais. |
| DC-06 | Coordenação resolve impasses e pode remanejar, com segurança e rastreabilidade. | Não mudar reservas silenciosamente. |
| DC-07 | Uma turma pode ter mais de um docente, e uma sala pode variar conforme aula/professor. | Não fixar turma→sala ou turma→professor em relação 1:1. |
| DC-08 | Para a fase inicial, a reserva é por turno inteiro. | Não implementar granularidade por hora sem nova decisão. |
| DC-09 | Preferir C#/ASP.NET Core, EF Core/SQL Server, React/TypeScript/Tailwind; mudanças pequenas. | Reutilizar backend/frontend atuais; evitar arquitetura nova. |
| DC-10 | Reservas cotidianas continuam diretas; propostas semestrais são submetidas por professores e aprovadas/publicadas por Admin. A aprovação não ocupa sala. | Separar estados das propostas da ocupação efetiva; publicar somente após revalidação integral. |

## Implementações técnicas relatadas, não decisões institucionais
- SG-07: catálogo Curso→Módulo→UC, administrador escreve, autenticados leem.
- SG-08: CH planejada opcional da UC (`decimal(9,2)`), capacidade e resumo de CH.
- SG-09: interface do catálogo no React; build completo ainda não confirmado.
- SG-10: perfil do professor reutilizando `AppUser`; migration estava pendente no último relatório.
- SG-11: tarefa em andamento. **Não registrar como pronta sem relatório de execução.**

## Decisões institucionais em aberto (escopo SENAI, seção 18.3)
| ID | Tema | O que falta decidir |
| --- | --- | --- |
| D-01 | Capacidade semestral do ambiente | 400h por turno ou 400h por ambiente? |
| D-02 | Conflito docente e CH inconsistente | Bloquear ou avisar? Bloquear publicação com UC incompleta? |
| D-04 | Carga docente | Padrão aprovado: 40 h semanais e 800 h semestrais, com limites ajustáveis por instrutor. A definição específica por vínculo continua pendente. |
| D-05 | Calendário | Datas oficiais e calendários particulares por turma? |
| D-06 | CPF e LGPD | A aplicação usa matrícula na importação de docentes. A exclusão de CPFs já gravados depende da aplicação autorizada da migration. |
| D-07 | Abrangência | Uma ou várias unidades? Integração institucional futura? |
| D-08 | Perfis futuros do planejamento | A separação definitiva entre gestor e coordenador permanece pendente; SG-22 usa Admin. |
| D-09 | Blocos | Uma oferta pode usar vários ambientes em períodos distintos? |
| D-10 | Horários | Necessidade futura de início/fim dentro do turno? |
| D-11 | EAD e reservas existentes | Marcar aula como EAD libera a sala? Até decisão institucional, SG-12 não cancela, altera nem libera reservas automaticamente. |

## Recomendações de arquitetura de produto (não aprovadas)
- Separar **reserva cotidiana direta** de eventual **aprovação/publicação de planejamento semestral**. Reconciliar com coordenação antes de implantar um segundo fluxo.
- Preservar o histórico de alterações, evitando exclusão física de registros relacionados.
- Adotar a comparação estruturada de requisitos técnicos para recomendações, com justificativas legíveis.

## DD-SG03 — Cadastro de professores por Admin (2026-11-01)

- **Situação:** decisão de desenvolvimento aprovada pelo responsável pelo projeto nesta etapa da SG-03.
- Somente um administrador autenticado pode cadastrar contas locais e escolher o perfil Instrutor ou Administrador.
- **Consequência:** `/api/auth/register` exige Admin (401 sem autenticação; 403 sem permissão). Contas existentes e login preservados; formulário administrativo reutilizado.
- **Complemento de desenvolvimento aprovado:** requisições protegidas revalidam conta, bloqueio, stamp e papéis. Troca de senha e alteração de papéis revogam tokens anteriores; bloqueio temporário somente suspende acesso. Após desbloqueio, token não expirado pode retomar se não houver outra revogação. Consultas com falha não autorizam operações.
- Em Usuários, o cadastro administrativo gera uma senha temporária exclusiva e a exibe apenas na confirmação, com opção de copiar. O sistema exige a troca no primeiro acesso. Chamadas existentes à API que fornecem uma senha continuam aceitas.
- O Admin pode redefinir a senha de outra conta na tela Usuários. A senha temporária exige troca no próximo acesso, antes de liberar as operações do sistema, e revoga as sessões anteriores. Para a própria conta, usa-se a troca de senha pelo perfil. A auditoria não registra o valor da senha.
- **Pendências institucionais:** matriz futura Gestor/Coordenador (D-08), duração de sessões, procedimento do primeiro Admin em produção e entrega de credenciais iniciais. Ver `docs/tasks/SG-03.md`.

## DC-11 — Troca confirmada do turno oficial (2026-11-25)

- Pedido explícito do responsável pelo projeto: permitir ao Admin alterar somente o turno oficial após consultar os vínculos e confirmar em um modal.
- Atribuições, reservas, ocupações, propostas e grades existentes mantêm seus horários, estados e relacionamentos; a operação não remaneja aulas nem cria reservas no novo turno.
- A operação dedicada exige confirmação e prévia atualizada, valida o turno e registra auditoria. A edição geral continua protegida contra troca direta de turno com vínculos.
- A confirmação de turno não salva alterações de nome ou código feitas no mesmo formulário.

## DC-12 — Troca de curso e módulo da turma (2026-11-26)

- Pedido explícito do responsável: permitir a troca por Admin com aviso no formulário e confirmação antes de salvar, inclusive se houver reservas ou atribuições.
- As UCs atuais passam a ser as do módulo escolhido; as capacidades continuam vinculadas às respectivas UCs do catálogo. Novas ofertas usam o padrão presencial já existente.
- O Admin pode incluir na turma uma UC ativa do módulo atual que ainda não tenha oferta. A unidade entra como presencial e sem instrutor responsável. As outras ofertas da turma são preservadas.
- Ofertas anteriores, seus instrutores, atribuições, reservas, ocupações e planejamentos são preservados. A alteração não remaneja nem cancela registros existentes. Novos planejamentos usam o módulo atual.
- O backend valida curso/módulo e confirmação e registra a alteração em auditoria. Nenhuma migration é necessária.

## DC-13 — Continuidade da turma entre semestres (2026-11-26)

- Pedido explícito do responsável: Admin pode continuar a turma em semestre posterior, inclusive no mesmo módulo, escolhendo turno e instrutores por UC.
- Cada semestre tem um registro próprio, com identidade compartilhada e referência à turma de origem. O banco impede dois registros dessa identidade no mesmo semestre; o código da turma também mantém sua unicidade por semestre.
- Nome, código, curso e alunos são copiados. As ofertas usam o módulo escolhido; modalidades existentes são mantidas para as mesmas UCs e novas ofertas usam o padrão presencial. Os instrutores são selecionados explicitamente e suas habilitações são validadas.
- Reservas, ocupações, atribuições e planejamentos não são copiados nem alterados. O histórico permite consultar os registros dos outros semestres.
- Migration `ClassContinuity` gerada com EF Core; a aplicação ao banco deve seguir o procedimento de migrations existente. `appsettings.json` preservado.

## DC-14 — Edição conjunta de turno, curso e módulo (2026-11-27)

- **Situação:** confirmada por pedido explícito do responsável pelo projeto.
- Admin pode salvar turno e curso/módulo na mesma edição, com aviso e confirmação única após consultar os vínculos da turma. Essa operação também salva nome e código editados.
- A gravação conjunta é transacional, exige confirmação de currículo e de turno, revalida a prévia dos vínculos e registra auditoria. Reservas, atribuições, ocupações, planejamentos e ofertas anteriores mantêm seus dados e horários.
- Complementa DC-11 e DC-12: o fluxo que altera somente o turno continua dedicado e não salva nome ou código. Nenhuma migration é necessária.

## DC-15 — Simplificação do catálogo pedagógico (2026-11-27)

- **Situação:** confirmada por pedido explícito do responsável pelo projeto.
- Cadastros e edições do catálogo abrem em modal. Conteúdos relacionados das capacidades são opcionais no frontend e no backend; descrição e CH positiva continuam obrigatórias.
- A interface não solicita ordem: novas entradas recebem a maior ordem do curso/UC mais 1, começando em 1. Edições preservam a ordem atual. Para compatibilidade, clientes anteriores que enviam ordem explícita continuam sujeitos às validações e índices únicos existentes.
- O catálogo mostra a comparação de CH sem selecionar turno nem simular encontros. O turno permanece na turma. O endpoint de resumo aceita ausência de duração, retornando `hoursPerShift` e `requiredMeetings` nulos; consultas antigas com duração mantêm a estimativa parametrizada.
- O PDF do coordenador, página 4, seção 3.3, define 4 h como padrão configurável, não constante universal; RN-04, página 6, usa teto(CH ÷ horas por turno). Essa parametrização é preservada.
- Exemplos de entrada usam números inteiros (12 e 40), sem restringir nem arredondar CH fracionárias válidas já suportadas. Não há migration nem alteração de reservas, turnos cadastrados, vínculos ou permissões.

## DC-16 — Turmas, instrutores e calendário do MVP (2026-11-28)

- Pedido explícito do responsável pelo projeto. A falta de habilitação gera aviso ao atribuir ou continuar uma turma. A conta deve ter o papel Professor.
- O responsável da UC usa a atribuição docente existente, com dia opcional. Datas são definidas na reserva ou proposta. Ao definir um horário pela atribuição antiga, o vínculo sem dia é encerrado e o histórico é preservado.
- A troca de responsável encerra as atribuições ativas do instrutor anterior. Ocupações confirmadas mantêm os dados originais. A continuidade cria vínculos para os instrutores escolhidos no semestre de destino.
- A mudança da UC para EAD impede novas ocupações físicas. Ocupações anteriores permanecem até decisão explícita.
- O calendário é acessível em cada semestre. Admin registra feriados, recessos, planejamento e outros dias não letivos. Instrutor consulta os semestres das próprias turmas. Complemento confirmado em 2026-12-10: a descrição da ocorrência institucional é opcional, limitada a 250 caracteres, e pode ser salva vazia sem receber o nome do tipo. A interface exibe Sem descrição quando vazia; descrições existentes são preservadas. Motivos calculados de indisponibilidade continuam exibindo o tipo quando não há descrição, sem gravá-lo nesse campo. Sem migration e sem alteração das regras das exceções individuais de turma.
- Propostas de atribuições sem dia repetem o dia da semana da primeira aula. Reservas, publicação e indicadores descontam o calendário institucional.
- Referências do escopo do coordenador, página 8, RF-P01, RF-P03 e RF-P06, e página 6, RN-15 e RN-17.

## DC-17 — Planejamento Semestral do MVP (2026-11-29)

- Complemento solicitado: no Planejamento, turno sem horas pedagógicas configuradas usa 4 h por encontro. Valores personalizados prevalecem; o padrão não altera registros existentes no banco.
- A aba Preparação foi retirada do Planejamento. A edição das horas pedagógicas por encontro fica em Turmas e semestres → Turnos institucionais, com os demais cadastros em suas telas próprias.

- Pedido explícito do responsável: instrutor distribui CH por capacidade, informa recursos adicionais, início e dias; Admin revisa, aprova, rejeita, retira rejeitadas e publica complementações.
- A CH informada pertence à proposta; não altera o catálogo. O cálculo usa as horas pedagógicas configuradas do turno e o calendário da turma. O último encontro pode ter CH pedagógica parcial, mas a ocupação física continua sendo do turno inteiro.
- Publicadas permanecem imutáveis. Novas propostas complementam o mesmo semestre; somente novas aprovadas são publicadas. Retirada e substituição preservam dados, decisões e auditoria. Uma aprovada ainda não publicada pode ser rejeitada com motivo para correção.
- Rascunhos, propostas em revisão e rejeitadas mantêm sua situação durante a publicação e não bloqueiam as aprovadas. Os conflitos de calendário, agenda e ambiente continuam sendo verificados para as propostas que serão publicadas. A prévia compara a carga horária das UCs envolvidas usando propostas aprovadas e publicadas.
- As propostas aprovadas começam selecionadas na prévia. O Admin pode desmarcar propostas para uma rodada futura; elas continuam aprovadas. Confirmação, avisos e conflitos usam a seleção atual. O Admin também pode devolver uma proposta aprovada para correção, com motivo obrigatório.
- Ao corrigir uma proposta rejeitada, o instrutor responsável reabre o rascunho. Nas propostas por capacidade, o formulário abre em Organizar as aulas. O motivo da devolução fica visível no rascunho até o reenvio. O Admin e o instrutor responsável podem retirar rascunhos ou propostas rejeitadas. O motivo da retirada é opcional e, quando informado, fica no histórico.
- Enquanto a proposta está em revisão, o instrutor responsável pode cancelar o envio. A mesma proposta retorna a rascunho, com seus dados preservados e a transição registrada no histórico.
- EAD usa encontros próprios, sem criar RoomOccupation. Horário EAD definido participa dos conflitos de instrutor/turma; EAD sem horário não bloqueia turno. Reservas anteriores não são liberadas automaticamente.
- A interface publica exclusivamente pelo Planejamento Semestral; a grade semanal é visualização e a geração é uma simulação avançada. O endpoint antigo é preservado para clientes legados somente enquanto não existir planejamento no semestre; criado o planejamento, ele recusa a publicação paralela.
- A diferença entre CH distribuída e prevista continua como aviso (D-02); conflitos permanecem bloqueantes. Não se decidiu um limite universal docente nem se alterou a metodologia dos indicadores (D-03/D-04).
- Referências: PDF do coordenador, p. 6 RN-04/05/09/17/18; p. 8 RF-P02/03/04/05, RF-I01/04; p. 25 D-02/D-03/D-08.

## DC-18 — Avisos técnicos nas reservas (2026-11-29)

- Pedido explícito do responsável: falta de recursos exigidos pela UC/capacidade, lugares, computadores ou licenças não impede a confirmação de uma reserva cotidiana após aceite explícito dos avisos.
- A classificação de compatibilidade e os detalhes das insuficiências permanecem visíveis. O aceite usa a confirmação técnica existente e é registrado na auditoria; informações de quantidade não comprovadas nesses itens também exigem aceite.
- Sala inativa, tipo de ambiente incompatível, conflitos de sala/instrutor/turma, calendário, datas e autorizações continuam sujeitos às validações existentes. A regra não altera a publicação do planejamento semestral nem o banco.

## DC-19 — Avisos técnicos também no planejamento (2026-11-29)

- Pedido explícito do responsável: reservas e planejamento permitem continuar após aceite dos avisos de recursos da UC/capacidade, lugares, computadores, configuração, softwares/licenças, tipo de ambiente e disponibilidade desconhecida de projetor/computador do instrutor.
- Complementa DC-18. O planejamento exige aceite dos avisos atuais ao salvar/enviar e novamente ao publicar, com registro na auditoria. A classificação técnica continua orientando a escolha; conflito de horário, sala inativa, calendário e autorização permanecem bloqueantes. Sem alteração no banco.

## DC-20 — Simplificação do Planejamento Semestral (2026-11-29)

- **Situação:** confirmada por solicitação explícita do responsável pelo projeto; complemento da Etapa 3.
- O semestre fica no topo e vale para toda a tela. Planejamentos são agrupados por turma, UC e instrutor; cada capacidade informa seus dias e recursos.
- Os recursos catalogados da UC/capacidade preenchem o planejamento com a maior quantidade exigida por item. O instrutor pode ajustar ou remover esses itens somente na proposta. As exigências técnicas restantes, permissões, calendário e conflitos continuam validados.
- Novas propostas guardam a escolha completa dos recursos; propostas existentes continuam herdando os requisitos anteriores até serem corrigidas. Reservas e catálogo não mudam. A migration `PlanningCapabilityResourceOverrides` acrescenta o indicador dessa escolha, com padrão falso para preservar os registros existentes.

## DC-21 — Capacidades adicionadas pelo instrutor (2026-11-29)

- **Situação:** confirmada por solicitação explícita do responsável pelo projeto; complemento da Etapa 3.
- O instrutor pode acrescentar uma capacidade com descrição e CH somente ao planejamento, inclusive quando a UC não tem capacidades cadastradas. Dias, recursos, calendário, conflitos e aprovação/publicação seguem o fluxo existente.
- Após salvar, o instrutor pode solicitar o cadastro da capacidade e sua CH na UC. Somente o Admin aprova ou recusa. O pedido fica pendente de análise, independentemente da aprovação e da publicação das aulas.
- A solicitação gera uma notificação para os administradores, que abre o planejamento do semestre correspondente e direciona o foco para a ação de adicionar a capacidade à UC.
- O Admin também pode adicionar diretamente ao catálogo uma capacidade local sem pedido pendente. O cadastro direto usa a mesma validação de descrição e CH e fica registrado no histórico. Pedidos pendentes continuam sujeitos à aprovação ou recusa.
- Na aprovação, uma capacidade com a mesma descrição normalizada e CH é reutilizada. Se a CH cadastrada for diferente, a operação é recusada sem sobrescrever o catálogo. O vínculo de cadastro não muda requisitos ou encontros de propostas existentes.
- Solicitações de propostas retiradas/substituídas não podem ser aprovadas. Auditoria e histórico são preservados. A migration aditiva `PlanningLocalCapabilities` foi gerada pelo EF; sua aplicação e a validação em SQL Server ficam pendentes do ambiente autorizado.

## DC-22 — Datas escolhidas no planejamento (2026-11-30)

- **Situação:** confirmada pelo responsável pelo projeto ao autorizar a simplificação do Novo planejamento.
- Cada capacidade pode usar datas avulsas escolhidas no calendário, com quantidade de encontros calculada pela CH e pelas horas pedagógicas do turno. A recorrência por dias da semana permanece disponível.
- Complemento solicitado: cada capacidade possui seu próprio início. Os dias da semana ficam sempre visíveis; a prévia leve do backend mostra as datas sugeridas durante o preenchimento e abre o calendário com elas marcadas, permitindo substituí-las.
- As datas devem ser letivas, pertencer ao semestre e respeitar o dia fixo da atribuição. A ordem ajustável das capacidades guia as sugestões automáticas. Datas manuais podem vir antes dos encontros de outra capacidade, desde que respeitem o início da própria capacidade e não coincidam com outra aula. O último encontro pode ter CH parcial. EAD sem horário fixo continua sem datas e sem sala.
- Ao alterar a CH, se a quantidade de encontros mudar, o sistema recalcula as datas automaticamente. Se a quantidade continuar igual, as datas selecionadas são preservadas.
- Datas explícitas ficam em `PlanProposalMeeting` desde o rascunho, sem criar ocupações. Envio, aprovação e publicação revalidam o calendário e a distribuição de horas; a publicação ocupa exatamente essas datas, sem duplicar encontros. Propostas antigas sem encontros salvos mantêm o cálculo recorrente existente.
- A escolha de sala usa cartões com disponibilidade e compatibilidade, preservando conflitos bloqueantes e aceite explícito dos avisos técnicos. Reservas cotidianas e o catálogo não mudam. Sem migration ou alteração de esquema.

## DC-23 — Disponibilidade do instrutor nas sugestões do planejamento (2026-12-01)

- **Situação:** confirmada por pedido explícito do responsável pelo projeto.
- As sugestões de datas do Planejamento Semestral desconsideram horários já ocupados pelo instrutor. A checagem usa o intervalo do turno, responsabilidades efetivas dos empréstimos aprovados e encontros EAD publicados com horário definido; reservas canceladas e encontros EAD sem horário não bloqueiam o instrutor. Conflitos de turma continuam bloqueantes.
- O calendário de escolha mantém as datas ocupadas visíveis e indisponíveis para seleção, com o motivo acessível. A consulta é vinculada à atribuição ativa e autorizada, sem expor dados de outras turmas ou instrutores.
- Datas manuais conflitantes são recusadas. A conferência não avança para a escolha de sala quando há impedimentos. As datas efetivamente conferidas são guardadas nos novos rascunhos estruturados e revalidadas no envio, aprovação e publicação; nenhuma ocupação é criada antes da publicação.
- Não altera reservas existentes, recorrências antigas nem a estrutura do banco. Usa `PlanProposalMeeting` existente, sem migration. Referência: complemento da Etapa 3 e solicitação de 01/12/2026.

## D-03 — Horas físicas nos indicadores de ocupação (2026-12-03)

- **Situação:** confirmada pelo responsável pelo projeto nesta data; pendência D-03 encerrada.
- **Decisão:** manter as horas físicas de ocupação dos ambientes como referência para os indicadores de semana, mês e semestre, considerando a duração dos turnos inteiros efetivamente ocupados no período. A carga horária pedagógica da capacidade permanece separada.
- **Exemplo:** uma capacidade de 70 h distribuída em 18 encontros de um turno de 4 h mantém 70 h pedagógicas e representa 72 h de ocupação física, mesmo que o último encontro tenha apenas 2 h pedagógicas.
- **Motivo:** o ambiente fica reservado durante o turno inteiro. O percentual de ocupação continua usando as horas físicas ocupadas dentro da oferta, divididas pela capacidade física do mesmo período; as exclusões de calendário e os turnos ofertados são preservados.
- **Impacto:** formaliza o cálculo existente dos indicadores de ocupação (SG-23), sem alteração de código, banco, reservas ou CH do catálogo. Resolve a alternativa apresentada no PDF do coordenador, páginas 19 e 25, em favor das horas físicas.

## Como registrar novas decisões

Acrescentar: data, ID, situação (`Confirmada`, `Proposta`, `Em aberto`), responsável pela decisão, regra, motivo e Issues afetadas. **Não mudar o status para Confirmada por dedução.**

## Matrícula do docente

- Data: 2026-11-30. Situação: **Proposta** (aguarda confirmação do responsável pelo produto).
- A edição de nome, e-mail e matrícula do docente é restrita ao Admin. A matrícula é opcional (pedido do produto em 2026-11-30), texto de até 30 caracteres e única quando informada. Trocar o e-mail muda o login e encerra as sessões do docente.
- A importação de docentes exige a matrícula já cadastrada e atualiza a conta correspondente. Matrícula segue opcional no cadastro e ausente da exportação genérica. A migration `TeacherRegistrationNumber` precisa ser aplicada no ambiente autorizado.

## Planejamento — formulário e modais (2026-12-02)

- **Confirmada pelo responsável:** Criar planejamento abre Escolher a UC e recolhe Meus planejamentos. Trocar UC e avançar/voltar continuam na página.
- Nova capacidade, filtros, detalhes, novo recurso e detalhes do recurso usam modais. Remover recurso usa lixeira sem confirmação e altera apenas o preenchimento atual.
- A descrição das capacidades cadastradas pode ser ajustada na proposta, preservando o vínculo e os requisitos da capacidade original. O catálogo da UC não é modificado. Inclusão no catálogo continua restrita às capacidades adicionais e depende da decisão do Admin.
- Aprovação, publicação, calendário, conflitos e permissões mantêm as validações existentes. Sem mudança no esquema do banco.

## Troca de sala — aceite de avisos técnicos (2026-12-06)

- **Confirmada pelo responsável:** a troca de sala, inclusive de dias consecutivos, segue o aceite de avisos técnicos das reservas e do planejamento. Compatibilidade orienta a escolha; limitações técnicas não impedem a transferência após aceite explícito dos avisos atuais, registrado no histórico.
- Sala inativa, conflitos, autorização e demais impedimentos existentes continuam bloqueantes. Nos dias consecutivos, a transferência permanece integral e transacional. Sem mudança no banco.
