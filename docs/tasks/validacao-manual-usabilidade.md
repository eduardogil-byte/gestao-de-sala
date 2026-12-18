# SalaGest — Validação manual de usabilidade

Use este roteiro para reproduzir os seis achados do Playwright, registrar o que aconteceu na sua instalação e retestar depois das correções. A rodada anterior usou dados fictícios e respostas simuladas. As etapas de gravação deste roteiro usam o banco isolado de homologação.

## Preparação

1. Abra o SalaGest de **homologação** com uma conta Admin e uma conta de instrutor. Use dados fictícios. Para preparar o ambiente, consulte o [roteiro de homologação](../deployment/etapa13.md).
2. Anote a versão ou commit do sistema, navegador, dispositivo e tema. Use a versão que já importa docentes por matrícula.
3. Prepare os dados de exemplo abaixo. Use nomes equivalentes se eles já existirem no seu ambiente.
4. Execute primeiro **IMP-01** e **PLAN-01**. Repita as verificações visuais em desktop e celular, nos temas claro e escuro. Para teclado, use **Tab**, **Shift + Tab**, **Enter**, **Espaço** e **Esc** quando o passo indicar.

| Dado | Exemplo |
| --- | --- |
| Docente cadastrado | Maria Teste, matrícula `00042` |
| Matrícula sem conta cadastrada | `99999` |
| Semestres | `2027.1 QA` e `2027.2 QA` |
| Ambiente | `LAB-QA`, com turno oferecido e alguma ocupação registrada no primeiro semestre |
| Proposta | Uma proposta fictícia **Em revisão**, com turma, instrutor, ambiente e datas |
| Agenda do instrutor | Uma semana com aulas e dias vazios. Se houver duas aulas da mesma turma e sala no mesmo dia, use horários ou atividades diferentes para conferir os nomes dos cartões |

Salve o conteúdo abaixo em **docentes-qa.csv**, em UTF-8. Ajuste a matrícula e os nomes se usou outra conta fictícia. Se montar a planilha no Excel, use o formato **Texto** na coluna de matrícula para manter os zeros à esquerda.

```csv
Matricula,Nome
00042,Maria Teste Revisada
99999,Docente sem cadastro
```

Se uma etapa depender de dados ou acesso que ainda não estão disponíveis, marque **Bloqueado** e anote o motivo. Use [Passou/Falhou/Bloqueado](#registro-do-teste) para registrar o resultado de cada execução.

Para repetir um caso que gravou dados, volte o nome fictício para **Maria Teste** em **Usuários** ou use outra conta de teste equivalente. Para repetir a aprovação, use outra proposta em revisão.

## IMP-01 — Filtro Só com problemas

**Objetivo** — Encontrar a linha inválida e conseguir ler o filtro quando ele está selecionado.

1. Em **Importar Dados**, escolha **Docentes**. Envie `docentes-qa.csv` e clique em **Analisar arquivo**.
2. Confira se a prévia mostra duas linhas, com uma atualização e uma linha inválida.
3. Ative **Só com problemas**. Leia o texto do botão e confira a contagem **Exibindo 1 de 2 linhas**. Desative o filtro e confira se as duas voltam.
4. Repita no tema escuro. No desktop, chegue ao filtro com **Tab** e alterne o estado com **Espaço**.

**O que foi observado** — No tema claro e em 390 px, o texto do filtro ativo ficou escuro sobre fundo escuro. O contraste medido foi **1,19:1**.

Para medir, inspecione o botão com o filtro ativo e consulte o contraste no seletor de cor das ferramentas do navegador. Se o navegador só permitir conferência visual, registre esse limite na coluna de observação.

**Aceite da correção**

- [ ] O texto do filtro ativo alcança contraste de **4,5:1** nos dois temas, inclusive ao passar o mouse.
- [ ] Um ícone indica que o filtro está ativo. O foco de teclado continua visível.
- [ ] A contagem e a lista mudam juntas. No celular, o filtro e a mensagem de erro cabem na largura da tela.

## IMP-02 — Conferência do docente antes de confirmar

**Objetivo** — Identificar a conta e entender a alteração antes de gravar.

1. Com **Só com problemas** desligado, veja a linha da matrícula `00042`.
2. Confira se a tela permite identificar a docente e responder qual nome será substituído por qual. Em seguida, veja se a linha da matrícula sem cadastro indica o motivo e o que conferir.
3. Troque para o tamanho de celular. Confira se os nomes e a mensagem de erro podem ser lidos por inteiro.
4. Na homologação, verifique se **Confirmar importação** está desabilitado enquanto a linha inválida não foi autorizada a ser ignorada.
5. Marque a opção de ignorar a linha com problema. Clique em **Analisar arquivo** de novo e confira se o aceite volta a ficar desmarcado.
6. Para testar a gravação, marque o aceite novamente e confirme. Em **Usuários**, procure a matrícula `00042` e confira o nome **Maria Teste Revisada**. Atualize a página e confira de novo. Procure a matrícula `99999` para confirmar que ela continua sem cadastro.

**O que foi observado** — A linha válida mostrava a matrícula e o campo **Nome**. O valor atual e o valor proposto ficavam fora da prévia.

**Aceite da correção**

- [ ] A linha válida mostra o nome atual junto da matrícula.
- [ ] Quando há mudança de nome, a linha mostra **Antes: Maria Teste** e **Depois: Maria Teste Revisada**. Se o nome estiver igual, a comparação fica oculta.
- [ ] A linha inválida continua identificada pelo número da linha e pela mensagem de erro.
- [ ] A matrícula permanece igual após a atualização, e a linha inválida é ignorada só com aceite na prévia vigente.

## PLAN-01 — Próximo passo após aprovar

**Objetivo** — Aprovar a proposta e chegar à conferência da publicação sem procurar a próxima ação.

1. Como Admin, abra **Planejamento Semestral → Para revisar** e selecione o semestre da proposta fictícia.
2. Abra **Ver detalhes**. Confira a turma, as datas e o estado **Em revisão**. Pressione **Esc** e confira se o foco volta ao botão **Ver detalhes**.
3. Abra os detalhes novamente e clique em **Aprovar**. Aguarde a resposta da aplicação.
4. Observe onde aparece a confirmação e tente seguir para **Conferir publicação** usando só o teclado. Repita no celular com outra proposta fictícia.
5. Abra a conferência e verifique se a proposta aprovada aparece. Saia da conferência antes da confirmação final. Compare o cronograma com o que aparecia antes da aprovação para verificar se a aprovação não criou uma ocupação.

**O que foi observado** — Após o sucesso, o modal de detalhes continuou aberto e a ação **Conferir publicação** ficou atrás dele.

**Aceite da correção**

- [ ] Após aprovar com sucesso, os detalhes fecham e o foco chega ao botão **Conferir publicação**.
- [ ] A confirmação aparece junto desse botão e deixa claro que a proposta aguarda publicação.
- [ ] A conferência mantém o semestre em uso e inclui a proposta aprovada. A publicação continua com confirmação própria.
- [ ] Se a aprovação falhar durante o teste, os detalhes permanecem abertos e o motivo aparece perto da ação **Aprovar**.

## EXP-01 — Levar filtros da análise para o Excel

**Objetivo** — Entender o efeito do botão, conferir o recorte e baixar o arquivo certo.

1. Como Admin, abra **Exportar Dados**. Em **Análise de ocupação**, selecione `2027.1 QA` e `LAB-QA`. Aguarde a análise.
2. Clique em **Exportar esta análise**. Registre se esperava iniciar o download ou preencher o formulário e o que aconteceu de fato.
3. Confira no topo se o formulário recebeu **Indicadores de ocupação**, o semestre e o ambiente. Clique em **Exportar Excel** e abra o arquivo. Veja se os dados correspondem ao semestre e ao ambiente escolhidos.
4. Repita com **Comparar com** preenchido com `2027.2 QA`. Confira se o formulário muda para **Comparação entre semestres**, com os dois semestres e o ambiente corretos.
5. Em desktop e celular, confira se o foco chega ao formulário e se os campos preenchidos ficam fáceis de localizar.

**O que foi observado** — O botão **Exportar esta análise** preencheu o formulário e moveu o foco para ele. O download começou apenas no botão **Exportar Excel**.

**Aceite da correção**

- [ ] A ação na análise tem o rótulo **Usar filtros na exportação**.
- [ ] O clique preenche os campos corretos e leva o usuário ao formulário, tanto na análise simples quanto na comparação.
- [ ] **Exportar Excel** continua sendo o botão de download. O arquivo corresponde aos filtros exibidos no formulário.

## EXP-02 — Explicar o semestre em Ambientes e inventário

**Objetivo** — Entender por que o download está indisponível e o que fazer para liberar o botão.

1. Como Admin, abra **Exportar Dados** e escolha **Ambientes e inventário** em **Relatório**.
2. Deixe **Semestre** em **Selecione**. Observe se há uma instrução visível junto do campo ou do botão **Exportar Excel**.
3. Escolha `2027.1 QA`. Confira se o botão fica disponível. Baixe o Excel e verifique na aba **Ambientes** se a capacidade em horas corresponde ao semestre escolhido.
4. Volte o semestre para **Selecione** e confira novamente a explicação. Repita no celular e percorra o campo com **Tab**.

**O que foi observado** — **Exportar Excel** ficava desabilitado com o semestre vazio. O formulário dizia que o arquivo traz capacidade em horas, mas não explicava a condição para liberar o download.

**Aceite da correção**

- [ ] O campo indica que o semestre é obrigatório.
- [ ] A orientação fica visível junto do campo, inclusive quando o botão está desabilitado. Texto sugerido **Selecione um semestre para incluir a capacidade em horas e baixar o Excel.**
- [ ] Um leitor de tela anuncia a orientação ao chegar ao seletor.
- [ ] Ao escolher o semestre, o botão fica disponível e o Excel corresponde ao recorte escolhido.

## AGEN-01 — Distinguir aulas em Minha Agenda

**Objetivo** — Identificar cada aula pelo horário e pela atividade ao usar teclado ou leitor de tela.

1. Entre como instrutor e abra **Minha Agenda → Semana**. No celular, escolha **Lista por dia**.
2. Vá com **Tab** até um cartão de aula. Com um leitor de tela, ou pelo nome acessível no painel de acessibilidade do navegador, verifique o que o cartão anuncia.
3. Abra o cartão com **Enter**. Compare o horário e a atividade dos detalhes com o que foi anunciado. Feche com **Esc** e verifique se o foco volta ao cartão.
4. Se houver duas aulas da mesma turma e sala no mesmo dia, compare os anúncios. Tente escolher a aula correta pelo horário ou pela atividade. Se esse cenário não existir no ambiente de teste, registre o teste de um cartão e marque a comparação entre dois como **Bloqueado**.
5. Ative **Ocultar outros dias sem registros** ou **Mostrar apenas dias com registros**, conforme a semana exibida. Confira se as aulas continuam disponíveis pelo teclado e se os nomes anunciados permanecem claros.

**O que foi observado** — No cenário fictício, três cartões visíveis do mesmo dia tinham o mesmo nome acessível. O rótulo informava situação, turma, ambiente e data, mas deixava de fora o horário e a atividade que ajudariam a identificar cada aula.

**Aceite da correção**

- [ ] O cartão anuncia o horário e a UC ou atividade disponível, além da turma e do ambiente.
- [ ] Aulas com horários ou atividades diferentes podem ser distinguidas antes de abrir os detalhes.
- [ ] Se a atividade não tiver sido registrada, o rótulo usa as informações disponíveis.
- [ ] Abrir e fechar os detalhes pelo teclado preserva a navegação entre os cartões.

## Comportamentos que funcionaram na rodada

Use estes pontos como controle após as correções.

- Na agenda semanal do instrutor, o filtro ocultou os dias vazios e manteve os dias com aulas no cenário testado.
- Em **Criar reserva**, selecionar **Repetir semanalmente** exibiu a quantidade de datas e a primeira e a última antes de **Escolher sala**. Confirme que esse resumo continua legível quando ajustar o período.
- Na prévia de importação em 390 px, **Só com problemas** exibiu uma entre duas linhas e a página coube na largura da tela. O problema estava no contraste do estado ativo.
- Após aprovar a proposta fictícia, a tela avisou que ela ainda aguardava publicação. O problema estava no acesso à próxima ação.

## Registro do teste

Use uma linha por combinação de caso, dispositivo e tema. Marque **Passou** quando o resultado corresponder ao aceite, **Falhou** quando houver diferença e **Bloqueado** quando o cenário não puder ser executado.

| Caso | Versão, navegador e tamanho | Tema | Resultado | Observação ou captura |
| --- | --- | --- | --- | --- |
| IMP-01 | | | | |
| IMP-02 | | | | |
| PLAN-01 | | | | |
| EXP-01 | | | | |
| EXP-02 | | | | |
| AGEN-01 | | | | |

Para pedir a correção depois, copie o trecho preenchido.

```text
Corrija os casos
Versão testada
Navegador, tamanho e tema
Passos que segui
O que aconteceu
O que esperava
Evidência, se houver
```

## Plano de correção

| Ordem | Caso | Mudança proposta | Reteste |
| --- | --- | --- | --- |
| 1 | IMP-01 | Em [InstitutionalImport.tsx](../../Frontend/src/pages/InstitutionalImport.tsx), manter o botão com as cores de fundo e texto do tema. Usar borda de destaque e ícone de seleção, preservar `aria-pressed` e evitar que o botão mude de tamanho ao alternar. | Medir contraste ativo e com o mouse sobre o botão. Verificar foco, contagem e lista nos dois temas. |
| 2 | PLAN-01 | Em [SemesterPlanning.tsx](../../Frontend/src/pages/SemesterPlanning.tsx), tratar o sucesso da aprovação no fluxo de detalhes. Após atualizar a lista e fechar o modal, focar **Conferir publicação** e mostrar a confirmação nessa área. Em caso de erro, manter os detalhes e mostrar a mensagem junto da ação. | Simular sucesso e falha, conferir ordem de foco e validar a transição com uma proposta fictícia em homologação. |
| 3 | EXP-01 | Em [ExportData.tsx](../../Frontend/src/pages/ExportData.tsx), trocar o rótulo e reaproveitar a ação que já preenche os filtros e move o foco. A geração do Excel permanece vinculada a **Exportar Excel**. | Conferir análise simples e comparação. Conferir o conteúdo de pelo menos um arquivo baixado. |
| 4 | EXP-02 | Na mesma tela de exportação, sinalizar o semestre obrigatório para **Ambientes e inventário**. Vincular a orientação visível ao seletor com `aria-describedby` e manter a regra atual que exige semestre para esse relatório. | Verificar o formulário com e sem semestre, inclusive com teclado e leitor de tela. Abrir um Excel e conferir a capacidade em horas. |
| 5 | AGEN-01 | Em [InstructorAgenda.tsx](../../Frontend/src/pages/InstructorAgenda.tsx), incluir o horário e a UC ou atividade nos nomes acessíveis dos cartões. Reaproveitar os valores usados nos detalhes da aula e manter o retorno do foco ao cartão. | Ouvir os anúncios de duas aulas distintas na lista e na grade. Abrir os detalhes com teclado e conferir o retorno de foco. |
| 6 | IMP-02 | Em [InstitutionalImportService.cs](../../Backend/Services/InstitutionalImportService.cs) e no [contrato da prévia](../../Backend/Contracts/InstitutionalImport.cs), acrescentar os dados de nome necessários à revisão de docentes. Na tela, mostrar nome e matrícula e destacar o antes e depois quando aplicável. Manter o detalhe na prévia administrativa. | Testar nome alterado e nome igual, matrícula inexistente, autorização para ignorar linhas inválidas e conferência após a gravação. |

A prévia de nomes precisa de um ajuste no backend para entregar os valores que o usuário vai conferir. As demais mudanças ficam na interface. Após as correções, repita os casos que falharam e verifique a importação, a aprovação, a agenda e o download em homologação.
