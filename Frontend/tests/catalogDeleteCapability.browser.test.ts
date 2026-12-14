import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("catálogo confirma exclusão da capacidade e mantém o editor em caso de vínculo", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture('adminIntegrations');
  const path = '/api/courses/1/modules/2/curricular-units/3/capabilities/4';
  const click = (label: string) => evaluate(`adminTest.click(${JSON.stringify(label)})`);
  const confirm = () => evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('.btn-danger').click()");
  try {
    await evaluate("adminTest.reset('catalog')");
    for (const label of ['Ver módulos', 'Ver UCs', 'Ver capacidades']) {
      await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(label)})`);
      await click(label);
    }
    await waitFor("document.body.innerText.includes('Capacidade sintética')");
    await click('Editar');
    await waitFor("!!document.querySelector('[role=dialog]')");
    for (const theme of ['light', 'dark']) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
    }
    await click('Excluir capacidade');
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('.btn-secondary').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    assert.equal(await evaluate("adminTest.calls.some(r => r.method === 'DELETE')"), false);
    await click('Excluir capacidade'); await confirm();
    await waitFor(`adminTest.pending.some(r => r.path === '${path}' && r.method === 'DELETE')`);
    await evaluate(`adminTest.reply('${path}', { error: 'Capacidade vinculada a planejamento.' }, 409)`);
    await waitFor("document.querySelector('[role=dialog]').textContent.includes('Capacidade vinculada a planejamento.')");
    await click('Excluir capacidade'); await confirm();
    await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
    await evaluate(`adminTest.catalog['${path.replace('/4', '')}'] = []; adminTest.reply('${path}', null, 204)`);
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.body.innerText.includes('Capacidade excluída.')"), true);
  } finally { await close(); }
});
