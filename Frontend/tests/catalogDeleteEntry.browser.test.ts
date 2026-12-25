import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

for (const [label, steps, path, listPath] of [
  ["curso", [], "/api/courses/1", "/api/courses"],
  ["módulo", ["Ver módulos"], "/api/courses/1/modules/2", "/api/courses/1/modules"],
  ["UC", ["Ver módulos", "Ver UCs"], "/api/courses/1/modules/2/curricular-units/3", "/api/courses/1/modules/2/curricular-units"],
] as const) {
  test(`arquivar ${label} no editor preserva confirmação e trata falhas`, { skip: !chromePath, timeout: 60000 }, async () => {
    const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
    const click = (text: string) => evaluate(`adminTest.click(${JSON.stringify(text)})`);
    const confirm = () => evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('.btn-danger').click()");
    try {
      await evaluate("adminTest.reset('catalog')");
      for (const step of steps) {
        await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(step)})`);
        await click(step);
      }
      await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Editar')");
      await click("Editar");
      await waitFor("!!document.querySelector('[role=dialog]')");
      for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
      }
      await click(`Arquivar ${label}`);
      await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).textContent.includes('serão preservados')"), true);
      await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('.btn-secondary').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
      assert.equal(await evaluate("adminTest.calls.some(r => r.method === 'DELETE')"), false);
      await click(`Arquivar ${label}`); await confirm();
      await waitFor(`adminTest.pending.some(r => r.path === '${path}' && r.method === 'DELETE')`);
      await evaluate(`adminTest.reply('${path}', { error: 'Falha ao arquivar.' }, 409)`);
      await waitFor("document.querySelector('[role=dialog]').textContent.includes('Falha ao arquivar.')");
      await click(`Arquivar ${label}`); await confirm();
      await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
      await evaluate(`adminTest.catalog['${listPath}'] = []; adminTest.reply('${path}', null, 204)`);
      await waitFor("!document.querySelector('[role=dialog]')");
      await waitFor("document.body.innerText.includes('arquivado.') || document.body.innerText.includes('arquivada.')");
    } finally { await close(); }
  });
}
