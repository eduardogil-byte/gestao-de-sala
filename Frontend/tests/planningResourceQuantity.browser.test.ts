import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("recursos da capacidade permitem editar quantidade sem sair da tabela", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const quantity = (value: string) => evaluate(`(() => {
    const input = document.querySelector('.planning-capability-modal table input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await evaluate("adminTest.catalog['/api/resource-catalog'] = [{ id: 1, name: 'Projetor', active: true }]");
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC',
      plannedHours: 8, weekday: null, isEad: false, capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 4,
        inheritedNeeds: { roomKind: "Laboratorio", requiresProjector: true, requiredComputers: 20, minRamGb: 16,
          resources: [], software: [{ softwareId: 99, requiredLicenses: 5 }] },
        resources: [{ resourceCatalogItemId: 1, quantity: 2 }] }] }]);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Continuar' && !b.disabled)");
    await evaluate("adminTest.click('Continuar')");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-capability-resources > summary')");
    await evaluate("document.querySelector('.planning-capability-resources > summary').click()");
    await waitFor("!!document.querySelector('.planning-capability-modal table input')");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.planning-capability-resources input[type=checkbox]')].map(input => input.closest('label').textContent.trim())"), ["Computador para alunos"]);
    await evaluate("document.querySelector('[aria-label=\"Remover requisito de Projetor\"]').click()");
    const computers = "document.querySelector('.planning-capability-modal input[max=\\\"100000\\\"]:not(table input)')";
    assert.equal(await evaluate(computers + ".value"), "20");
    await evaluate(`(() => {
      const count = ${computers};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(count, '10');
      count.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[aria-label="Remover Software #99"]').click();
    })()`);
    for (const theme of ['light', 'dark']) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate(`(() => {
        const modal = document.querySelector('[role=dialog]');
        const box = modal.getBoundingClientRect();
        const table = modal.querySelector('table').getBoundingClientRect();
        return table.left - box.left >= 16 && box.right - table.right >= 16
          && box.width - table.width <= 52 && modal.scrollWidth <= modal.clientWidth;
      })()`), true, `${theme}/${width}: tabela com margens e sem transbordamento`);
    }
    for (const invalid of ['0', '1.5', '100001']) {
      await quantity(invalid);
      await evaluate("adminTest.click('Salvar capacidade')");
      await waitFor("document.querySelector('.planning-capability-modal [role=alert]')?.textContent.includes('quantidade inteira')");
    }
    await quantity('5');
    await evaluate("adminTest.click('Salvar capacidade')");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-capability-resources > summary')");
    await evaluate("document.querySelector('.planning-capability-resources > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-capability-modal table input').value"), '5');
    assert.equal(await evaluate(computers + ".value"), "10");
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Remover Software #99\"]')"), false);
    await quantity('9');
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-capability-resources > summary')");
    await evaluate("document.querySelector('.planning-capability-resources > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-capability-modal table input').value"), '5');
  } finally { await close(); }
});
