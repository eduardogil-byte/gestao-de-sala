import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

const first = { id: 10, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40,
  capabilityName: "Preparar o ambiente", roomId: 10, roomName: "Laboratório", shiftName: "Manhã", workloadHours: 8,
  startDate: "2027-01-04", endDate: "2027-01-11", selectedDates: ["2027-01-04", "2027-01-11"],
  resources: [{ resourceCatalogItemId: 9, name: "Projetor", quantity: 1 }], status: "Enviada" };
const second = { ...first, id: 11, roomId: 12, roomName: "Laboratório B", capabilityName: "Executar a atividade", workloadHours: 4 };

async function openReviewFixture() {
  const browser = await openAdminFixture();
  const { evaluate, waitFor } = browser;
  const reply = async (path: string, body: unknown, status = 200) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)}, ${status})`);
  };
  const load = async (proposals: unknown[], semesterId = 1) => {
    await reply(`/api/semester-plans?semesterId=${semesterId}`, [{ id: semesterId }]);
    await reply(`/api/semester-plans/${semesterId}`, { id: semesterId, semesterId, revision: 1, published: false, proposals });
    await reply(`/api/semester-plans/${semesterId}/history`, []);
  };
  const select = (name: string) => evaluate(`[...document.querySelectorAll('.planning-proposal-select')].find(e => e.textContent.includes(${JSON.stringify(name)})).click()`);
  return { ...browser, reply, load, select };
}

test("revisão seleciona por grupo, resume detalhes e aprova somente as capacidades escolhidas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, reply, load, select, close } = await openReviewFixture();
  const captures = await mkdtemp(join(tmpdir(), "salagest-bulk-review-"));
  const third = { ...first, id: 12, teacherId: "t1", capabilityName: "Outra turma ou instrutor" };
  const published = { ...first, id: 13, status: "Publicada" };
  try {
    await load([first, second, third, published]);
    assert.equal(await evaluate("document.querySelectorAll('.planning-proposal-select input').length"), 3);
    assert.equal(await evaluate("!!document.querySelector('.planning-review-selected')"), false);
    await select(first.capabilityName);
    assert.equal(await evaluate("document.querySelector('.planning-review-selected').textContent"), "Revisar (1)");
    await select(first.capabilityName);
    assert.equal(await evaluate("!!document.querySelector('.planning-review-selected')"), false);
    await evaluate("document.querySelector('.planning-proposal-select input').focus()");
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    assert.equal(await evaluate("document.querySelector('.planning-proposal-select input').checked"), true);
    await select(second.capabilityName); await select(third.capabilityName);
    await evaluate("adminTest.click('Revisar (2)')");
    await waitFor("!!document.querySelector('.planning-bulk-review')");
    assert.equal(await evaluate("document.querySelectorAll('.planning-review-item').length"), 2);
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review').textContent.includes('8 h') && document.querySelector('.planning-bulk-review').textContent.includes('1 × Projetor')"), true);
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review').textContent.includes('Outra turma ou instrutor')"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('.planning-review-deselect')].every(button => !button.textContent.trim() && button.querySelector('svg') && button.getAttribute('aria-label').startsWith('Deselecionar capacidade:'))"), true);
    await evaluate("document.querySelector('.planning-review-item details').open = true");
    assert.equal(await evaluate("document.querySelector('.planning-review-item details[open]').textContent.includes('11/01/2027')"), true);
    await evaluate("adminTest.click('Laboratório B')");
    await reply('/api/semester-plans/1/proposals/11/room-details', {
      room: {id: 12, name: 'Laboratório B', classification: 'Partial', available: true, reasons: ['Projetor indisponível']},
      dates: second.selectedDates, inventory: {kind: 'Laboratorio', active: true, computerGroups: [], resources: []},
    });
    const details = "document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')";
    await waitFor(`!!${details}`);
    assert.match(await evaluate<string>(`${details}.innerText`), /Projetor indisponível/);
    assert.deepEqual(await evaluate(`[...${details}.querySelectorAll('button')].map(b=>b.textContent)`), ["Fechar"]);
    await evaluate("adminTest.click('Fechar')");
    await waitFor(`!${details}`);
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review-actions .course-primary').textContent"), "Aprovar todos (2)");
    await evaluate("document.querySelectorAll('.planning-review-deselect')[1].click()");
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review-actions .course-primary').textContent"), "Aprovar todos (1)");
    await evaluate("document.querySelector('.planning-review-deselect').click()");
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review-actions .course-primary').disabled"), true);
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review').textContent.includes('Nenhuma capacidade selecionada')"), true);
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.includes('/decision?'))"), false);
    await select(first.capabilityName); await select(second.capabilityName);
    await evaluate("adminTest.click('Revisar (2)')");
    await waitFor("!!document.querySelector('.planning-bulk-review')");
    for (const theme of ["light", "dark"]) for (const [width, height] of [[375, 900], [1280, 900], [900, 375]]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
      assert.equal(await evaluate("[...document.querySelectorAll('.planning-bulk-review-actions button, .planning-review-item button')].every(e => e.getBoundingClientRect().height >= 44)"), true);
      const screenshot = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(captures, `${theme}-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    await evaluate("adminTest.click('Aprovar todos (2)')");
    await reply('/api/semester-plans/1/proposals/10/decision?decision=approve', {});
    await reply('/api/semester-plans/1/proposals/11/decision?decision=approve', {});
    await load([{ ...first, status: "Aprovada" }, { ...second, status: "Aprovada" }, third, published]);
    await waitFor("document.body.innerText.includes('2 capacidades aprovadas')");
    assert.equal(await evaluate("!!document.querySelector('.planning-bulk-review')"), false);
    assert.equal(await evaluate("document.querySelector('.planning-proposal-select input').checked"), true);
    assert.deepEqual(await evaluate("adminTest.calls.filter(r => r.path.includes('/decision?')).map(r => r.path)"), [
      '/api/semester-plans/1/proposals/10/decision?decision=approve', '/api/semester-plans/1/proposals/11/decision?decision=approve'
    ]);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
    await waitFor("!!document.querySelector('button[aria-controls=planning-filters-panel]:not([disabled])')");
    await evaluate("adminTest.click('Filtros')");
    await waitFor("!!document.querySelector('[aria-label=\"Filtrar situação\"]')");
    await evaluate("adminTest.select('Situação', 'Publicada'); adminTest.click('Concluir')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("!!document.querySelector('.planning-review-selected')"), false);
    await evaluate("adminTest.reset('planning', 'Professor')");
    await load([{ ...first, teacherId: 'teacher' }]);
    assert.equal(await evaluate("!!document.querySelector('.planning-proposal-select, .planning-review-selected')"), false);
    console.log(`Capturas da revisão em grupo: ${captures}`);
  } finally { await close(); }
});

test("revisão em grupo informa falha parcial e repete somente a aprovação restante", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, reply, load, select, close } = await openReviewFixture();
  try {
    await load([first, second]);
    await select(first.capabilityName); await select(second.capabilityName);
    await evaluate("adminTest.click('Revisar (2)')");
    await waitFor("!!document.querySelector('.planning-bulk-review')");
    await evaluate("adminTest.click('Aprovar todos (2)'); document.querySelector('.planning-bulk-review-actions .course-primary').click()");
    await reply('/api/semester-plans/1/proposals/10/decision?decision=approve', {});
    await reply('/api/semester-plans/1/proposals/11/decision?decision=approve', { error: "Datas em conflito" }, 409);
    await load([{ ...first, status: "Aprovada" }, second]);
    await waitFor("document.querySelector('.planning-bulk-review [role=alert]')?.textContent.includes('Datas em conflito')");
    assert.equal(await evaluate("document.querySelector('.planning-bulk-review [role=alert]').textContent.includes('1 de 2 capacidades aprovadas')"), true);
    assert.equal(await evaluate("document.querySelectorAll('.planning-review-item').length"), 1);
    await evaluate("adminTest.click('Aprovar todos (1)')");
    await reply('/api/semester-plans/1/proposals/11/decision?decision=approve', {});
    await load([{ ...first, status: "Aprovada" }, { ...second, status: "Aprovada" }]);
    await waitFor("!document.querySelector('.planning-bulk-review')");
    assert.equal(await evaluate("adminTest.calls.filter(r => r.path.includes('/proposals/10/decision')).length"), 1);
    assert.equal(await evaluate("adminTest.calls.filter(r => r.path.includes('/proposals/11/decision')).length"), 2);
  } finally { await close(); }
});

test("trocar semestre durante revisão em grupo interrompe as próximas aprovações", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, reply, load, select, close } = await openReviewFixture();
  try {
    await load([first, second]);
    await select(first.capabilityName); await select(second.capabilityName);
    await evaluate("adminTest.click('Revisar (2)')");
    await waitFor("!!document.querySelector('.planning-bulk-review')");
    await evaluate("adminTest.click('Aprovar todos (2)')");
    await waitFor("adminTest.pending.some(r => r.path.includes('/proposals/10/decision'))");
    await evaluate("adminTest.select('Semestre', '2')");
    await load([], 2);
    await reply('/api/semester-plans/1/proposals/10/decision?decision=approve', {});
    await evaluate("new Promise(resolve => setTimeout(resolve, 50))");
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.includes('/proposals/11/decision'))"), false);
    assert.equal(await evaluate("!!document.querySelector('.planning-bulk-review')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('capacidade(s) aprovada(s)')"), false);
  } finally { await close(); }
});
