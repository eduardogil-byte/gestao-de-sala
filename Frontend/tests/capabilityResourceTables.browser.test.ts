import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("tabelas mantêm quantidades e fecham o modal após salvar", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const path = '/api/courses/1/modules/2/curricular-units/3/capabilities/4/environment-requirements';
  const input = (selector: string, value: string) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  try {
    await evaluate("adminTest.reset('requirements-dialog')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Adicionar recurso')");
    assert.equal(await evaluate("document.body.innerText.includes('Requisitos ainda não cadastrados')"), false);
    await evaluate("document.querySelector('[aria-label=\"Sobre os requisitos da capacidade\"]').click()");
    await waitFor("document.querySelector('[role=tooltip]')?.innerText.includes('Compatibilidade não garante disponibilidade')");
    await evaluate("adminTest.click('Adicionar recurso')");
    await waitFor("document.querySelector('[role=option]')?.textContent.includes('Bancada')");
    await evaluate("document.querySelector('[role=option]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("adminTest.click('Adicionar software')");
    await waitFor("document.querySelector('[role=option]')?.textContent === 'CAD'");
    await evaluate("document.querySelector('[role=option]').click()");
    await waitFor("document.querySelectorAll('table').length === 2");
    await input('table[aria-label="Recursos exigidos"] input[type=number]', '0');
    await evaluate("adminTest.click('Salvar requisitos técnicos')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false);
    await input('table[aria-label="Recursos exigidos"] input[type=number]', '3');
    await input('table[aria-label="Softwares exigidos"] input[type=number]', '5');
    await evaluate("adminTest.click('Salvar requisitos técnicos')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false, 'software mantém exigência de computadores');
    await evaluate("adminTest.input('Alunos por computador', '2')");
    for (const theme of ['light', 'dark']) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, `${theme}/${width}`);
      assert.equal(await evaluate("!document.querySelector('[role=dialog] input[type=checkbox]') && !document.querySelector('[role=dialog]').innerText.includes('Crítico')"), true);
    }
    await evaluate("adminTest.click('Salvar requisitos técnicos')");
    await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
    const body = await evaluate<any>(`adminTest.pending.find(r => r.path === '${path}').body`);
    assert.equal(body.studentsPerComputer, 2);
    assert.equal(body.resources[0].quantity, 3);
    assert.equal(body.resources[0].critical, false);
    assert.equal(body.software[0].requiredLicenses, 5);
    assert.equal(body.software[0].critical, true);
    await evaluate(`adminTest.catalog['${path}'] = { ...${JSON.stringify(body)}, registered: true }; adminTest.reply('${path}', {}, 200)`);
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Requisitos da capacidade')");
    await waitFor("document.querySelectorAll('table').length === 2");
    await evaluate("document.querySelector('[aria-label=\"Remover requisito de recurso 1\"]').click()");
    await evaluate("document.querySelector('[aria-label=\"Remover requisito de software CAD\"]').click()");
    await evaluate("adminTest.click('Salvar requisitos técnicos')");
    await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
    assert.deepEqual(await evaluate(`adminTest.pending.find(r => r.path === '${path}').body.resources`), []);
    assert.deepEqual(await evaluate(`adminTest.pending.find(r => r.path === '${path}').body.software`), []);
  } finally { await close(); }
});

test("instrutor vê mensagem quando a UC ainda não tem recursos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate("adminTest.reset('catalog', 'Professor')");
    for (const [button, next] of [['Ver módulos', 'Ver UCs'], ['Ver UCs', 'Ver capacidades'], ['Ver capacidades', 'Recursos da UC']]) {
      await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === '${button}')`);
      await evaluate(`adminTest.click('${button}')`);
      await waitFor(`document.body.innerText.includes('${next}')`);
    }
    await evaluate("adminTest.click('Recursos da UC')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Esta UC ainda não tem recursos cadastrados')");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog] input, [role=dialog] select').length"), 0);
    assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false);
  } finally { await close(); }
});
