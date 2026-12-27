import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("publicação agrupa datas por par de propostas e preserva a seleção ao consultar uma capacidade", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const first = { id: 10, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40,
    capabilityName: "Interpretar circuitos", roomId: 10, roomName: "Laboratório B", shiftId: 1, shiftName: "Manhã",
    startDate: "2027-02-01", endDate: "2027-02-08", status: "Aprovada" };
  const second = { ...first, id: 11, teacherId: "t1", capabilityName: "Executar instalações", roomId: 12, roomName: "Laboratório A" };
  const path = "/api/semester-plans/1/publish-preview";
  const section = "document.querySelector('[aria-label=\"Bloqueios\"]')";
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, published: false, proposals: [first, second] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent === 'Conferir publicação' && !b.disabled)");
    await evaluate("adminTest.click('Conferir publicação')");
    const preview = { allowed: false, revision: 1, proposalCount: 2, approved: 2, toCreate: 7, existing: 0,
      blocks: ["Conflito entre propostas do planejamento"], warnings: [], checks: [], signature: "atual" };
    await reply(path, { ...preview, blockDetails: ["01", "02", "03"].map(day =>
      ({ proposalId: 11, otherProposalId: 10, kind: "class", date: `2027-02-${day}` })) });
    await waitFor(`!!${section}?.querySelector('article')`);
    assert.equal(await evaluate(`${section}.querySelectorAll('article').length`), 1);
    const content = await evaluate<string>(`${section}.innerText`);
    assert.match(content, /A turma Turma sintética tem duas aulas no mesmo horário/);
    assert.match(content, /01, 02 e 03\/02\/2027 · 08h00–12h00/);
    assert.match(content, /Interpretar circuitos/);
    assert.match(content, /Executar instalações/);
    for (const width of [375, 1280]) for (const theme of ["light", "dark"]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate(`${section}.scrollWidth <= ${section}.clientWidth + 1`), true);
    }
    await evaluate(`${section}.querySelector('button').click()`);
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('h2').textContent"), first.capabilityName);
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button[aria-label=Fechar]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    assert.equal(await evaluate("document.querySelectorAll('.planning-publication-preview input:checked').length"), 2);
    await evaluate("document.querySelector('.planning-publication-preview input').click()");
    await reply(path, { ...preview, approved: 1, blocks: [], allowed: true, blockDetails: [] });
    await waitFor(`!${section}`);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});

test("planejamento reúne revisão e publicação sem agenda duplicada", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const captures = await mkdtemp(join(tmpdir(), "salagest-planning-simple-"));
  const proposal = { id: 10, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40,
    capabilityName: "Capacidade sintética", roomId: 10, roomName: "Sala sintética", shiftName: "Manhã",
    startDate: "2027-01-04", endDate: "2027-01-04", status: "Enviada" };
  const reply = async (path: string, body: unknown, status = 200) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)}, ${status})`);
  };
  const load = async (proposals: unknown[]) => {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, published: false, proposals });
    await reply('/api/semester-plans/1/history', []);
  };
  const preview = { allowed: false, revision: 1, proposalCount: 2, approved: 1, toCreate: 1, existing: 0,
    blocks: ["Conflito de ambiente impede a publicação"], warnings: [], checks: [], signature: "atual" };
  try {
    await load([proposal]);
    assert.equal(await evaluate("!!document.querySelector('[role=tab], #planning-checks, #planning-calendar, #planning-shifts')"), false);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path === '/api/classes/20/units' || r.path.endsWith('/calendar'))"), false);
    assert.equal(await evaluate("!!document.querySelector('#planning-tab-grade, #planning-grade, .grade-steps')"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Conferir publicação').disabled"), true);
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('.planning-proposal-details')");
    await evaluate("adminTest.click('Sala sintética')");
    await reply('/api/semester-plans/1/proposals/10/room-details', {
      room: {id: 10, name: 'Sala sintética', code: 'S-01', classification: 'Compatible', available: true, reasons: []},
      dates: ['2027-01-04'], inventory: {kind: 'Comum', active: true, resources: [], computerGroups: []},
    });
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]').innerText.includes('1 data solicitada')"), true);
    await evaluate("adminTest.click('Fechar')");
    await waitFor("!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    assert.equal(await evaluate("!!document.querySelector('.planning-proposal-details')"), true);
    assert.equal(await evaluate("document.querySelector('.planning-rejection summary').textContent"), "Devolver para correção");
    await evaluate("adminTest.click('Aprovar')");
    await reply('/api/semester-plans/1/proposals/10/decision?decision=approve', {});
    await load([{ ...proposal, status: "Aprovada" }, { ...proposal, id: 11, status: "Rascunho" }]);
    await waitFor("document.body.innerText.includes('Aprovada · aguardando publicação')");
    await waitFor("!document.querySelector('[role=dialog]')");
    await waitFor("document.activeElement.textContent === 'Conferir publicação'");
    assert.equal(await evaluate("document.querySelector('.planning-publication-actions').textContent.includes('1 proposta continua pendente')"), true);
    await evaluate("adminTest.click('Conferir publicação')");
    await reply('/api/semester-plans/1/publish-preview', preview);
    await waitFor("!!document.querySelector('.planning-publication-preview')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Confirmar publicação').disabled"), true);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Conflito de ambiente')"), true);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
      const image = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(captures, `${theme}-${width}.png`), Buffer.from(image.data, 'base64'));
    }
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.activeElement.textContent"), "Conferir publicação");
    await evaluate("adminTest.click('Conferir publicação')");
    await reply('/api/semester-plans/1/publish-preview', { ...preview, allowed: true, blocks: [] });
    await waitFor("!!document.querySelector('.planning-publication-preview')");
    await evaluate("adminTest.click('Confirmar publicação')");
    await reply('/api/semester-plans/1/publish', { error: "Conflito detectado. Confira novamente as datas." }, 409);
    await waitFor("document.querySelector('.planning-publication-preview [role=alert]')?.textContent.includes('Conflito detectado')");
    await evaluate("adminTest.reset('planning', 'Professor')");
    await load([{ ...proposal, teacherId: "teacher", status: "Aprovada" }]);
    assert.equal(await evaluate("!!document.querySelector('[role=tab], .planning-publication-actions, .planning-publication-preview')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('Aprovada · aguardando publicação')"), true);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => /Ver minha agenda|Conferir publicação|Aprovar/.test(b.textContent))"), false);
    console.log(`Capturas do fluxo simplificado: ${captures}`);
  } finally { await close(); }
});
