import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("instrutores abrem perfil e cadastro em modais com permissões preservadas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture('adminIntegrations');
  const captures = await mkdtemp(join(tmpdir(), 'salagest-perfil-modais-'));
  const checkLayouts = async (area: string) => {
    for (const theme of ['light', 'dark']) for (const width of [360, 1366]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("(() => { const rect = [...document.querySelectorAll('[role=dialog]')].at(-1).getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight; })()"), true);
      const shot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(join(captures, `${area}-${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
  };
  try {
    await evaluate("adminTest.reset('teachers')");
    await waitFor("!!document.querySelector('button[aria-label=\"Abrir perfil de Docente 0\"]')");
    assert.equal(await evaluate("document.body.innerText.includes('Ver perfil') || !!document.querySelector('[role=dialog]')"), false);
    await evaluate("document.querySelector('button[aria-label=\"Informações sobre as contas\"]').click()");
    await waitFor("document.querySelector('[role=tooltip]')?.textContent.includes('Selecione um instrutor')");
    await evaluate("adminTest.input('Buscar usuário', 'Docente 0')");
    await waitFor("document.querySelector('table tbody').children.length === 1");
    await evaluate("document.querySelector('table tbody tr td:nth-child(2)').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Formação registrada')");
    assert.equal(await evaluate("document.querySelectorAll('textarea').length"), 0);
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Gerenciar habilitações\"]')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]')?.textContent.includes('Disponibilidade por turno')"), false);
    assert.equal(await evaluate("adminTest.calls.some(item => item.path.endsWith('/availability'))"), false);
    await evaluate("document.querySelector('details summary').click()");
    await waitFor("document.querySelector('details')?.open && document.body.innerText.includes('UC sintética')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("!!document.querySelector('[role=dialog] form[aria-label=\"Editar conta\"]')");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 2);
    assert.equal(await evaluate("[...document.querySelectorAll('input')].find(item => item.closest('label')?.textContent.includes('Matrícula')).required"), false);
    await evaluate("adminTest.input('Nome', 'Docente renomeado'); adminTest.input('E-mail', 'novo@example.test'); adminTest.input('Matrícula', '12345')");
    await checkLayouts('dados');
    await evaluate("adminTest.click('Salvar dados')");
    await waitFor("adminTest.pending.some(item => item.path === '/api/accounts/t0' && item.method === 'PUT')");
    assert.deepEqual(await evaluate("adminTest.pending.find(item => item.path === '/api/accounts/t0').body"),
      { name: 'Docente renomeado', email: 'novo@example.test', registrationNumber: '12345', role: 'Professor',
        workloadLimits: { weeklyHours: null, semesterHours: null } });
    await evaluate("adminTest.reply('/api/accounts/t0', { error: 'Já existe um docente com essa matrícula.' }, 409)");
    await waitFor("document.body.innerText.includes('Já existe um docente com essa matrícula.')");
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 3");
    await evaluate("adminTest.click('Descartar alterações')");
    await waitFor("!document.querySelector('form[aria-label=\"Editar conta\"]') && document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("adminTest.click('Editar informações')");
    await waitFor("document.querySelector('textarea') === document.activeElement");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 2);
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('h2').textContent"), 'Editar informações profissionais');
    await checkLayouts('editar');
    const editEducation = async (value: string) => evaluate(`(() => {
      const field = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await editEducation('Formação em edição');
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button[aria-label=Fechar]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 3");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button.btn-secondary').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("document.querySelector('textarea').value"), 'Formação em edição');
    await evaluate("adminTest.click('Salvar alterações')");
    const path = '/api/teachers/t0/pedagogical-profile';
    await waitFor(`adminTest.pending.some(item => item.path === '${path}')`);
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 2);
    await evaluate(`adminTest.reply('${path}', { error: 'Falha ao salvar perfil' }, 500)`);
    await waitFor("document.body.innerText.includes('Falha ao salvar perfil')");
    assert.equal(await evaluate("document.querySelector('textarea').value"), 'Formação em edição');
    await evaluate("adminTest.click('Salvar alterações')");
    await waitFor(`adminTest.pending.some(item => item.path === '${path}')`);
    await evaluate(`adminTest.reply('${path}', null, 204)`);
    await waitFor("!document.querySelector('textarea') && document.body.innerText.includes('Formação em edição')");
    await evaluate("adminTest.click('Editar informações')");
    await waitFor("!!document.querySelector('textarea')");
    await editEducation('Alteração a descartar');
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 3");
    await evaluate("adminTest.click('Descartar alterações')");
    await waitFor("!document.querySelector('textarea')");
    assert.equal(await evaluate("document.body.innerText.includes('Alteração a descartar')"), false);
    await evaluate("adminTest.click('Gerenciar habilitações')");
    await waitFor("!!document.querySelector('[aria-label=\"Gerenciar habilitações\"]')");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 2);
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('h2').textContent"), 'Gerenciar habilitações');
    await evaluate("adminTest.select('Curso para habilitação', '1')");
    await waitFor("[...document.querySelectorAll('option')].some(item => item.textContent.includes('Módulo sintético'))");
    await evaluate("adminTest.select('Módulo para habilitação', '2')");
    await waitFor("document.body.innerText.includes('UC · UC sintética')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(item => item.textContent.includes('Habilitado para o curso')).querySelector('input').disabled"), true);
    assert.equal(await evaluate("document.body.innerText.includes('desmarque primeiro as UCs')"), true);
    await evaluate("[...document.querySelectorAll('label')].find(item => item.textContent.includes('UC · UC sintética')).querySelector('input').click()");
    const unitPath = `${path}/courses/1/curricular-units/3`;
    await waitFor(`adminTest.pending.some(item => item.path === '${unitPath}' && item.method === 'DELETE')`);
    await evaluate(`adminTest.catalog['${path}'].curricularUnits = []; adminTest.reply('${unitPath}', null, 204)`);
    await waitFor("document.body.innerText.includes('Habilitações atualizadas')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(item => item.textContent.includes('UC · UC sintética')).querySelector('input').checked"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(item => item.textContent.includes('Habilitado para o curso')).querySelector('input').disabled"), false);
    await checkLayouts('habilitacoes');
    await evaluate("adminTest.click('Concluir')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.reset('teachers', 'Professor')");
    await waitFor("document.body.innerText.includes('Meu perfil') && document.body.innerText.includes('Habilitações')");
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Informações profissionais\"]') || document.body.innerText.includes('Formação registrada')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('Cadastrar usuário') || !!document.querySelector('input[type=search]')"), false);
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('textarea').length"), 0);
    assert.equal(await evaluate("document.body.innerText.includes('Editar informações') || document.body.innerText.includes('Gerenciar habilitações')"), false);
  } finally { console.log(`Capturas do perfil: ${captures}`); await close(); }
});

test("administrador consulta e reativa contas arquivadas fora da lista de usuários ativos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const profile = 'document.querySelector(\'button[aria-label="Abrir perfil de Docente 0"]\')';
  const path = "/api/accounts/t0/archive";
  try {
    await evaluate("adminTest.reset('teachers')");
    await waitFor("document.querySelector('h1')?.textContent==='Usuários' && document.querySelector('table tbody')?.children.length===15");
    await evaluate(`${profile}.click()`);
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Arquivar conta')");
    await evaluate("adminTest.click('Arquivar conta')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]')[1].innerText.includes('As aulas, reservas e o histórico serão mantidos')"), true);
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===1");
    assert.equal(await evaluate("adminTest.pending.length"), 0);
    for (const archived of [true, false]) {
      const action = archived ? "Arquivar conta" : "Reativar conta";
      if (archived) await evaluate(`adminTest.click('${action}')`);
      else await evaluate("document.querySelector('button[aria-label=\"Reativar Docente 0\"]').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length===2");
      await evaluate(`[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button.btn-${archived ? "danger" : "primary"}').click()`);
      await waitFor(`adminTest.pending.some(item => item.path === '${path}' && item.method === 'PUT')`);
      assert.deepEqual(await evaluate(`adminTest.pending.find(item => item.path === '${path}').body`), { isArchived: archived });
      await evaluate(`adminTest.catalog['/api/accounts'][0].isArchived = ${archived}; adminTest.reply('${path}', null, 204)`);
      await waitFor(`document.querySelector('table tbody')?.children.length === ${archived ? 14 : 15}`);
      assert.equal(await evaluate(`!!${profile}`), !archived);
      if (!archived) {
        await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Nenhum usuário arquivado')");
        continue;
      }
      await evaluate("adminTest.click('Ver arquivados')");
      await waitFor("!!document.querySelector('button[aria-label=\"Reativar Docente 0\"]')");
      await evaluate("adminTest.input('Buscar nos arquivados', 'MAT-1')");
      await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Nenhum resultado')");
      await evaluate("adminTest.input('Buscar nos arquivados', 'MAT-0')");
      await waitFor("!!document.querySelector('button[aria-label=\"Reativar Docente 0\"]')");
      await evaluate("document.querySelector('[role=dialog] li button').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length===2");
      const archivedProfile = "document.querySelectorAll('[role=dialog]')[1]";
      await waitFor(`!!${archivedProfile}.querySelector('[aria-label="Informações profissionais"]')`);
      assert.deepEqual(await evaluate(`[...${archivedProfile}.querySelectorAll('[aria-label="Informações profissionais"] dd')].map(el => el.textContent)`),
        ["Formação registrada", "Habilidade registrada", "Conhecimento registrado"]);
      assert.doesNotMatch(await evaluate<string>(`${archivedProfile}.innerText`), /Editar informações|Gerenciar habilitações|Redefinir senha/);
      await evaluate("document.querySelectorAll('[role=dialog]')[1].querySelector('button[aria-label=Fechar]').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length===1");
      for (const theme of ["light", "dark"]) for (const width of [360, 1366]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"), true);
      }
    }
  } finally { await close(); }
});

test("cadastro entrega senha temporária e a própria conta não pode ser redefinida", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate("adminTest.reset('teachers')");
    await waitFor("!!document.querySelector('button[aria-label=\"Abrir perfil de Administrador de teste\"]')");
    await evaluate("document.querySelector('button[aria-label=\"Abrir perfil de Administrador de teste\"]').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Redefinir senha')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Arquivar conta')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Fechar')"), false);
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
    await waitFor("!document.querySelector('[role=dialog]')");

    for (const [role, action, name, email, registrationNumber, password] of [
      ["Professor", "Criar instrutor", "Instrutor de teste", "instrutor@example.test", "MAT-99", "ExampleInstructor123!"],
      ["Admin", "Criar administrador", "Administrador novo", "gestor@example.test", "ADM-2", "ExampleAdmin456!"],
    ]) {
      await evaluate("adminTest.click('Cadastrar usuário')");
      await waitFor("!!document.querySelector('[role=dialog] select')");
      assert.equal(await evaluate("!!document.querySelector('[role=dialog] input[type=password]')"), false);
      await evaluate(`adminTest.select('Perfil de acesso', ${JSON.stringify(role)}); adminTest.input('Nome', ${JSON.stringify(name)});
        adminTest.input('E-mail', ${JSON.stringify(email)}); adminTest.input('Matrícula (opcional)', ${JSON.stringify(registrationNumber)})`);
      await evaluate(`adminTest.click(${JSON.stringify(action)})`);
      await waitFor("adminTest.pending.some(item => item.path === '/api/auth/register')");
      assert.deepEqual(await evaluate("adminTest.pending.find(item => item.path === '/api/auth/register').body"),
        { name, email, registrationNumber, role });
      await evaluate(`adminTest.reply('/api/auth/register', {temporaryPassword: ${JSON.stringify(password)}}, 201)`);
      await waitFor("document.querySelector('[role=dialog] input[readonly]')?.type === 'password'");
      const saved = "document.querySelector('[role=dialog] input[readonly]')";
      for (const width of [360, 1366]) for (const theme of ["light", "dark"]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width < 640 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"), true);
      }
      await evaluate("document.querySelector('[aria-label=\"Mostrar senha\"]').click()");
      await waitFor(`${saved}.type === 'text'`);
      assert.equal(await evaluate(`${saved}.value`), password);
      await evaluate("document.querySelector('[aria-label=\"Ocultar senha\"]').click()");
      await waitFor(`${saved}.type === 'password'`);
      await evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedPassword = value; } } }); adminTest.click('Copiar senha')");
      await waitFor("document.querySelector('[role=dialog]').textContent.includes('Senha copiada.')");
      assert.equal(await evaluate("window.copiedPassword"), password);
      await evaluate("adminTest.click('Concluir')");
      await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(await evaluate("!!document.querySelector('input[readonly]')"), false);
    }
  } finally { await close(); }
});
