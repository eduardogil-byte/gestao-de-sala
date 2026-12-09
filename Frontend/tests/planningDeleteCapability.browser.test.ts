import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("editor exclui capacidade somente do planejamento e oculta exclusão na inclusão", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC', plannedHours: 8,
      weekday: null, isEad: false, capabilities: [{ id: 40, description: 'Capacidade existente', requiredHours: 4 }] }]);
    await waitFor("!!document.querySelector('.planning-class-unit-fields select')");
    await evaluate("adminTest.click('Continuar')");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-delete-capability')");
    for (const theme of ['light', 'dark']) {
      for (const width of [375, 1280]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate(`(() => {
          const button = document.querySelector('.planning-delete-capability');
          const dialog = document.querySelector('[role=dialog]');
          button.scrollIntoView({ block: 'center' });
          return button.getBoundingClientRect().height >= 44 && dialog.scrollWidth <= dialog.clientWidth;
        })()`), true);
      }
    }
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit').length"), 1);
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await evaluate("adminTest.click('Excluir capacidade')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit').length"), 0);
    assert.equal(await evaluate("document.activeElement.textContent"), 'Nova capacidade');
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared') || r.body?.method === 'DELETE')"), false);
    await evaluate("adminTest.click('Nova capacidade')");
    assert.equal(await evaluate("!!document.querySelector('.planning-delete-capability')"), false);
  } finally { await close(); }
});
