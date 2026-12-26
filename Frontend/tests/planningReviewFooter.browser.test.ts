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
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', students: 20, unitName: 'UC',
      plannedHours: 4, weekday: null, isEad: false, capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 4 }] }]);
    await waitFor("document.querySelector('.planning-class-unit-fields input')?.value === '20'");
    await evaluate("adminTest.input('Aluno', '15'); adminTest.click('Continuar')");
    await check();
    assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(warning)})`), false);
    await evaluate("document.querySelector('button[aria-label^=\"Avisos do planejamento\"]').click()");
    await waitFor("document.body.innerText.includes('Confira os recursos da sala.')");
    assert.equal(await evaluate("document.body.innerText.includes('Confira os recursos da sala.')"), true);
    await evaluate("document.querySelector('button[aria-label^=\"Avisos do planejamento\"]').click()");
    for (const theme of ['light', 'dark']) for (const [width, height] of [[375, 812], [1280, 900], [812, 375]]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      const layout = await evaluate<any>(`(() => {
        const card = document.querySelector('.planning-composer').getBoundingClientRect();
        const footer = document.querySelector('.planning-review-footer').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.planning-secondary-actions button')].map(b => b.getBoundingClientRect());
        const conference = document.querySelector('.planning-conference').getBoundingClientRect();
        return { card: card.toJSON(), footer: footer.toJSON(), conference: conference.toJSON(), buttons: buttons.map(b => b.toJSON()), width: innerWidth, scrollWidth: document.documentElement.scrollWidth, valid: footer.top >= conference.bottom && card.bottom - footer.bottom <= 24
          && Math.abs(buttons[0].top - buttons[1].top) < 1 && buttons[1].left - buttons[0].right >= 8
          && document.documentElement.scrollWidth <= innerWidth + 1 };
      })()`);
      assert.equal(layout.valid, true, `${theme}/${width}: ações agrupadas no rodapé sem transbordar ${JSON.stringify(layout)}`);
    }
    await evaluate("adminTest.click('Voltar')");
    await waitFor("!document.querySelector('.planning-review-footer')");
    assert.equal(await evaluate("document.querySelector('.planning-capability-edit').textContent.includes('4 h')"), true);
    await check();
    await evaluate("adminTest.click('Salvar rascunho')");
    await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/drafts')");
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/drafts')).body.form.lines[0].roomId"), 10);
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/drafts')).body.form.students"), 15);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared'))"), false);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});

test("rascunho pessoal pode ser salvo antes da escolha da sala e retomado", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const option = [{ id: 30, classGroupId: 20, className: "Turma", unitName: "UC", plannedHours: 4,
    weekday: null, isEad: false, capabilities: [{ id: 40, description: "Capacidade", requiredHours: 4 }] }];
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [], drafts: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', option);
    await evaluate("adminTest.click('Continuar')");
    await evaluate("adminTest.click('Criar planejamento')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Salvar rascunho?')");
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Salvar rascunho').click()");
    await waitFor("adminTest.pending.some(r => r.path.endsWith('/drafts'))");
    const form = await evaluate<any>("adminTest.pending.find(r => r.path.endsWith('/drafts')).body.form");
    assert.equal(form.lines[0].roomId, null);
    await reply('/api/semester-plans/1/drafts', { id: 55, version: 1 });
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [], drafts: [{ id: 55, version: 1,
      assignmentId: 30, classGroupId: 20, className: 'Turma', unitName: 'UC', updatedAtUtc: '2027-01-01T00:00:00Z', form }] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("document.body.innerText.includes('Continuar rascunho')");
    await evaluate("adminTest.click('Continuar rascunho')");
    await reply('/api/semester-plans/options?semesterId=1', option);
    await waitFor("document.querySelector('.planning-capability-edit')?.textContent.includes('4 h')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared'))"), false);
  } finally { await close(); }
});
