import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("dias da semana recalculam sugestões e substituem datas manuais anteriores", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const path = '/api/semester-plans/1/prepare?includeRooms=false';
  const reply = async (url: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(url)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(url)}, ${JSON.stringify(body)})`);
  };
  const suggest = (dates: string[]) => reply(path, {allowed: true, blocks: [], warnings: [], lines: [{
    capabilityId: 40, capabilityName: 'Capacidade', hours: 8, meetings: 2, isEad: false, flexibleEad: false,
    startDate: dates[0], endDate: dates.at(-1), dates: dates.map(date => ({date, hours: 4})), rooms: [],
  }]});
  const toggle = (day: string) => evaluate(`[...document.querySelectorAll('.planning-weekday-choices label')].find(l => l.textContent.trim() === '${day}').querySelector('input').click()`);
  try {
    await reply('/api/semester-plans?semesterId=1', [{id: 1}]);
    await reply('/api/semester-plans/1', {id: 1, semesterId: 1, revision: 1, proposals: [{
      id: 101, assignmentId: 30, teacherId: 't0', classGroupId: 20, curricularUnitId: 40, curricularCapabilityId: 40,
      capabilityName: 'Capacidade', workloadHours: 8, startDate: '2027-01-01', endDate: '2027-01-11',
      selectedDates: ['2027-01-04', '2027-01-11'], weekdaysMask: 2, status: 'Rascunho',
    }]});
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Editar')");
    await reply('/api/semester-plans/options?semesterId=1', [{id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC',
      plannedHours: 8, weekday: null, isEad: false, pedagogicalHours: 4,
      capabilities: [{id: 40, description: 'Capacidade', requiredHours: 8}]}]);
    await waitFor("!!document.querySelector('.planning-capability-edit')");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-weekday-choices input')");
    await suggest(['2027-01-04', '2027-01-11']);
    await toggle('Qua');
    await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
    assert.equal(await evaluate(`adminTest.calls.filter(r => r.path === '${path}').at(-1).body.lines[0].weekdaysMask`), 10);
    assert.equal(await evaluate(`adminTest.calls.filter(r => r.path === '${path}').at(-1).body.lines[0].dates === undefined`), true);
    await suggest(['2027-01-04', '2027-01-06']);
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('06/01/2027')");
    await toggle('Seg');
    await suggest(['2027-01-06', '2027-01-13']);
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('13/01/2027')");
    assert.equal(await evaluate("document.querySelector('.planning-selected-days').innerText.includes('04/01/2027')"), false);
    await toggle('Qua');
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('Selecione ao menos um dia')");
    await toggle('Ter');
    await suggest(['2027-01-05', '2027-01-12']);
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('12/01/2027')");
    assert.equal(await evaluate(`adminTest.calls.filter(r => r.path === '${path}').at(-1).body.lines[0].weekdaysMask`), 4);
    await evaluate(`adminTest.catalog['/api/academic-calendar/preview?semesterId=1&from=2027-01-01&to=2027-06-30&weekdaysMask=62&classGroupId=20&assignmentId=30'] = {
      dates: ['2027-01-05','2027-01-12'].map(date => ({date,kind:'Presential',countsAsPresential:true,reason:'Dia letivo'})) }; adminTest.click('Escolher dias')`);
    await waitFor("document.querySelector('[data-date=\"2027-01-12\"]')?.getAttribute('aria-pressed') === 'true'");
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-05\"]').getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared') || r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});

test("prévia de datas reinicia após recurso vazio e calendário abre mesmo se a sugestão falhar", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown, status = 200) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)}, ${status})`);
  };
  const path = '/api/semester-plans/1/prepare?includeRooms=false';
  const suggestion = (date: string) => ({ allowed: true, blocks: [], warnings: [], lines: [{ capabilityId: 40,
    capabilityName: 'Capacidade', hours: 4, startDate: date, endDate: date, meetings: 1, isEad: false, flexibleEad: false,
    dates: [{date, hours: 4}], rooms: [] }] });
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC',
      plannedHours: 4, weekday: null, isEad: false, pedagogicalHours: 4,
      capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 4 }] }]);
    await waitFor("!!document.querySelector('.planning-composer select')");
    await evaluate("adminTest.click('Continuar'); document.querySelector('.planning-capability-edit').click()");
    await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
    await waitFor("!!document.querySelector('.planning-weekday-choices input')");
    await evaluate("document.querySelectorAll('.planning-weekday-choices input')[1].click()");
    await waitFor(`adminTest.calls.filter(r => r.path === '${path}').length === 2`);
    await reply(path, suggestion('2027-01-04'));
    assert.equal(await evaluate("document.querySelector('.planning-selected-days').innerText.includes('04/01/2027')"), false);
    await reply(path, suggestion('2027-01-11'));
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('11/01/2027')");
    assert.equal(await evaluate("document.body.innerText.includes('Calculando datas')"), false);
    await evaluate("document.querySelectorAll('.planning-weekday-choices input')[2].click()");
    await evaluate("adminTest.click('Salvar capacidade')");
    await reply(path, { allowed: false, blocks: ["Capacidade: não há datas disponíveis para 1 encontro até 30/06. Antecipe o início ou escolha outros dias."], warnings: [], lines: [] });
    await waitFor("document.querySelector('.planning-capability-list [role=alert]')?.textContent.includes('Antecipe o início')");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate(`(() => {
        const alert = document.querySelector('.planning-capability-list [role=alert]');
        const text = getComputedStyle(alert.querySelector('p'));
        const box = getComputedStyle(alert);
        return !!alert.querySelector('svg') && parseFloat(text.fontSize) >= 14 && text.color === box.color &&
          box.backgroundColor !== 'rgba(0, 0, 0, 0)' && alert.scrollWidth <= alert.clientWidth;
      })()`), true, `${theme}/${width}: aviso legível e sem transbordamento`);
    }
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-weekday-choices input')");
    await evaluate("document.querySelectorAll('.planning-weekday-choices input')[3].click()");
    await reply(path, {error: 'Falha ao sugerir datas'}, 500);
    await waitFor("document.body.innerText.includes('Falha ao sugerir datas')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Escolher dias').disabled"), false);
    await evaluate(`adminTest.catalog['/api/academic-calendar/preview?semesterId=1&from=2027-01-01&to=2027-06-30&weekdaysMask=62&classGroupId=20&assignmentId=30'] = {
      dates: [{date:'2027-01-11',kind:'Presential',countsAsPresential:true,reason:'Dia letivo'}] }; adminTest.click('Escolher dias')`);
    await waitFor("!!document.querySelector('[data-date=\"2027-01-11\"]')");
    await evaluate("document.querySelector('[data-date=\"2027-01-11\"]').click()");
    await waitFor("![...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent === 'Aplicar dias').disabled");
    await evaluate("adminTest.click('Aplicar dias')");
    await waitFor("document.body.innerText.includes('1 de 1 encontros')");
    await evaluate("adminTest.click('Salvar capacidade')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared') || r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});

test("planejamento guiado preserva dados ao voltar e impede conferência incompleta", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const setHours = (value: string) => evaluate(`(() => {
    const input = document.querySelector('.planning-capability-hours input[type=number]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  const checkDisabled = () => evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Conferir aulas e salas').disabled");
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    const option = { classGroupId: 20, className: 'Turma', students: 32, plannedHours: 8, weekday: null, isEad: false,
      capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 8 }] };
    await reply('/api/semester-plans/options?semesterId=1', [
      { ...option, id: 30, unitName: 'UC A' }, { ...option, id: 31, unitName: 'UC B' },
    ]);
    await waitFor("!document.body.innerText.includes('Carregando UCs')");
    await waitFor("!!document.querySelector('.planning-composer select')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Continuar').disabled"), true);
    await evaluate("(() => {const select = document.querySelector('.planning-composer select'); select.value = '20'; select.dispatchEvent(new Event('change', {bubbles:true}));})()");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Continuar').disabled"), true);
    await evaluate("(() => {const select = document.querySelectorAll('.planning-composer select')[1]; select.value = '30'; select.dispatchEvent(new Event('change', {bubbles:true}));})()");
    const students = "document.querySelector('.planning-class-unit-fields input[type=number]')";
    assert.equal(await evaluate(`${students}.value`), "32");
    await evaluate("adminTest.input('Aluno', '')");
    assert.equal(await evaluate(`${students}.value`), "");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Continuar').disabled"), true);
    await evaluate("adminTest.input('Aluno', '24')");
    await evaluate("adminTest.click('Continuar')");
    await waitFor("document.activeElement?.textContent === 'Organizar as aulas'");
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    for (const invalid of ['-1', '10001']) {
      await setHours(invalid);
      await evaluate("adminTest.click('Salvar capacidade')");
      assert.equal(await evaluate("!!document.querySelector('.planning-capability-modal [role=alert]')"), true);
    }
    await setHours('0');
    await evaluate("adminTest.click('Salvar capacidade')");
    assert.equal(await checkDisabled(), true);
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await setHours('6');
    await evaluate("adminTest.click('Salvar capacidade')");
    await evaluate("adminTest.click('Voltar')");
    await waitFor("document.activeElement?.textContent === 'Escolher a UC'");
    assert.equal(await evaluate(`${students}.value`), "24");
    await evaluate("adminTest.click('Continuar')");
    assert.equal(await evaluate("document.querySelector('.planning-capability-edit span').textContent"), '6 h');
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-weekday-choices input:checked')");
    await evaluate("document.querySelector('.planning-weekday-choices input:checked').click()");
    await evaluate("adminTest.click('Salvar capacidade')");
    assert.equal(await checkDisabled(), true);
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-weekday-choices input')");
    await evaluate("document.querySelector('.planning-weekday-choices input').click()");
    await evaluate("adminTest.click('Salvar capacidade')");
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await waitFor("adminTest.pending.some(r => r.path.endsWith('/prepare'))");
    assert.equal(await evaluate("adminTest.pending.find(r => r.path.endsWith('/prepare')).body.students"), 24);
    await reply('/api/semester-plans/1/prepare', { allowed: false, blocks: ['Datas em conflito. Escolha outros dias.'], warnings: [], lines: [] });
    await waitFor("document.activeElement?.getAttribute('role') === 'alert'");
    assert.equal(await evaluate("document.querySelector('.planning-step-title').textContent"), 'Organizar as aulas');
    assert.equal(await evaluate("document.querySelector('.planning-conference') === null"), true);
    assert.equal(await evaluate("document.querySelector('.planning-capability-edit span').textContent"), '6 h');
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared') || r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});

test("revisão recolhe detalhes, exige motivo e mantém publicação separada", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const screenshots = await mkdtemp(join(tmpdir(), 'salagest-revisao-simples-'));
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [{
      id: 101, assignmentId: 30, teacherId: 't0', classGroupId: 20, curricularUnitId: 40,
      capabilityName: 'Capacidade', workloadHours: 8, roomName: 'Laboratório sintético', shiftName: 'Manhã',
      startDate: '2027-01-04', endDate: '2027-01-11', status: 'Enviada',
    }] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("!!document.querySelector('.planning-proposal-actions button')");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"), false);
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('.planning-proposal-details')");
    assert.equal(await evaluate("document.querySelector('.planning-rejection').open"), false);
    assert.equal(await evaluate("document.querySelector('.planning-rejection input').checkVisibility()"), false);
    await evaluate("document.querySelector('.planning-rejection > summary').click()");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Confirmar devolução').disabled"), true);
    await evaluate("(() => {const input = document.querySelector('.planning-rejection input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input, '   '); input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Confirmar devolução').disabled"), true);
    await evaluate("(() => {const input = document.querySelector('.planning-rejection input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input, 'Ajustar as datas'); input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', {width, height: 900, deviceScaleFactor: 1, mobile: width === 375});
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      const shot = await command('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true});
      await writeFile(join(screenshots, `${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
    await evaluate("adminTest.click('Confirmar devolução')");
    await waitFor("adminTest.pending.some(r => r.path.endsWith('/decision?decision=reject'))");
    assert.deepEqual(await evaluate("adminTest.calls.find(r => r.path.endsWith('/decision?decision=reject')).body"), { reason: 'Ajustar as datas' });
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
    console.log(`Capturas da revisão: ${screenshots}`);
  } finally { await close(); }
});

test("editar abre na organização das aulas e salvar mantém o rascunho", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const options = [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC', plannedHours: 8,
    weekday: null, isEad: false, pedagogicalHours: 4, capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 8 }] }];
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [{
      id: 101, assignmentId: 30, teacherId: 't0', classGroupId: 20, curricularUnitId: 40, curricularCapabilityId: 40,
      capabilityName: 'Capacidade', workloadHours: 6, roomId: 10, roomName: 'Sala', shiftName: 'Manhã',
      startDate: '2027-01-06', endDate: '2027-01-13', weekdaysMask: 8,
      selectedDates: ['2027-01-06', '2027-01-13'], status: 'Rascunho',
    }] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('.planning-proposal-details')");
    await evaluate("adminTest.click('Editar')");
    await reply('/api/semester-plans/options?semesterId=1', options);
    await waitFor("document.activeElement?.textContent === 'Organizar as aulas'");
    assert.equal(await evaluate("!!document.querySelector('.planning-composer-shell')"), true);
    assert.equal(await evaluate("document.querySelector('.planning-capability-edit span').textContent"), '6 h');
    await evaluate("document.querySelector('.planning-capability-edit').click()");
    await waitFor("!!document.querySelector('.planning-capability-modal input[type=date]')");
    assert.equal(await evaluate("document.querySelector('.planning-capability-modal input[type=date]').value"), '2027-01-06');
    await evaluate("adminTest.click('Cancelar')");
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await waitFor("adminTest.pending.some(r => r.path.endsWith('/prepare'))");
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepare')).body.replaceProposalId"), 101);
    await reply('/api/semester-plans/1/prepare', { allowed: true, blocks: [], warnings: [], lines: [{
      capabilityId: 40, capabilityName: 'Capacidade', hours: 6, startDate: '2027-01-06', endDate: '2027-01-13',
      meetings: 2, isEad: false, flexibleEad: false, dates: [{date: '2027-01-06', hours: 4}, {date: '2027-01-13', hours: 2}],
      rooms: [{ id: 10, name: 'Sala', classification: 'Compatible', available: true, reasons: [] }],
    }] });
    await evaluate("adminTest.click('Salvar rascunho')");
    await waitFor("adminTest.pending.some(r => r.path.endsWith('/drafts'))");
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/drafts')).body.form.replaceProposalId"), 101);
    await reply('/api/semester-plans/1/drafts', { id: 102, version: 1 });
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 2, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("document.body.innerText.includes('Rascunho salvo.')");
    assert.equal(await evaluate("!!document.querySelector('.planning-composer-shell')"), false);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
  } finally { await close(); }
});
