import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("conferência mantém ações no rodapé e preserva voltar e salvar rascunho", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const warning = "A UC não consta nas habilitações do instrutor; confira com a coordenação.";
  const preview = { allowed: true, blocks: [], warnings: [warning, 'Confira os recursos da sala.'], lines: [{
    capabilityId: 40, capabilityName: 'Capacidade', hours: 4, meetings: 1, isEad: false, flexibleEad: false,
    startDate: '2027-01-04', endDate: '2027-01-04', dates: [{ date: '2027-01-04', hours: 4 }],
    rooms: [{ id: 10, name: 'Sala', available: true, classification: 'Compatible', reasons: [] }],
  }] };
  const check = async () => {
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await reply('/api/semester-plans/1/prepare', preview);
    await waitFor("!!document.querySelector('.planning-review-footer')");
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC',
      plannedHours: 4, weekday: null, isEad: false, capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 4 }] }]);
    await evaluate("adminTest.click('Continuar')");
    await check();
    assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(warning)})`), false);
    assert.equal(await evaluate("document.body.innerText.includes('Confira os recursos da sala.')"), true);
    for (const theme of ['light', 'dark']) for (const [width, height] of [[375, 812], [1280, 900], [812, 375]]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate(`(() => {
        const card = document.querySelector('.planning-composer').getBoundingClientRect();
        const footer = document.querySelector('.planning-review-footer').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.planning-secondary-actions button')].map(b => b.getBoundingClientRect());
        const article = document.querySelector('.planning-conference article').getBoundingClientRect();
        return footer.top >= article.bottom && card.bottom - footer.bottom <= 24
          && Math.abs(buttons[0].top - buttons[1].top) < 1 && buttons[1].left - buttons[0].right >= 8
          && document.documentElement.scrollWidth <= innerWidth + 1;
      })()`), true, `${theme}/${width}: ações agrupadas no rodapé sem transbordar`);
    }
    await evaluate("adminTest.click('Voltar')");
    await waitFor("!document.querySelector('.planning-review-footer')");
    assert.equal(await evaluate("document.querySelector('.planning-capability-edit').textContent.includes('4 h')"), true);
    await check();
    await evaluate("adminTest.click('Salvar rascunho')");
    await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/prepared')");
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepared')).body.submit"), false);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});
