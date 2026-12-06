import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("agenda sugere instrutores ao digitar e apresenta turma e UC nos dois temas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const captures = await mkdtemp(join(tmpdir(), "salagest-instructor-ui-"));
  try {
    await evaluate("adminTest.reset('instructor', 'Admin', {'/api/shifts': [{id:1,name:'Manhã',startsAt:'08:00:00',endsAt:'12:00:00'},{id:2,name:'Tarde',startsAt:'13:00:00',endsAt:'17:00:00'}]})");
    await waitFor("!!document.querySelector('[role=combobox]')");
    await waitFor("document.querySelectorAll('.instructor-schedule-group').length === 14");
    assert.equal(await evaluate("/Carga horária|Carga semanal|Carga semestral/.test(document.body.innerText)"), false);
    assert.equal(await evaluate("document.querySelector('.instructor-schedule-group').textContent.includes('Turma sintética') && document.querySelector('.instructor-schedule-group').textContent.includes('Laboratório sintético')"), true);
    assert.equal(await evaluate("document.body.innerText.includes('Consulte semana, mês ou semestre mantendo')"), false);
    assert.equal(await evaluate("!!document.querySelector('[role=listbox]')"), false);
    await evaluate("adminTest.input('Buscar instrutor', 'inexistente')");
    await waitFor("document.body.innerText.includes('Nenhum instrutor encontrado')");
    await evaluate("adminTest.input('Buscar instrutor', 'docente 0'); document.querySelector('[role=combobox]').focus()");
    await waitFor("document.querySelectorAll('[role=option]').length === 1");
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor("!!document.querySelector('.instructor-activity')");
    assert.equal(await evaluate("document.querySelector('[role=combobox]').value"), "Docente 0");
    assert.equal(await evaluate("!!document.querySelector('[role=listbox]')"), false);
    assert.equal(await evaluate("document.querySelector('.instructor-activity-subject').textContent.includes('Turma sintética')"), true);
    assert.equal(await evaluate("document.querySelector('.instructor-schedule table .instructor-activity-label').textContent.includes('UC sintética')"), false);
    assert.equal(await evaluate("document.querySelector('.instructor-schedule th[scope=row]').textContent.includes('Manhã') && document.querySelector('.instructor-schedule th[scope=row]').textContent.includes('08:00–12:00')"), true);
    await evaluate("adminTest.select('Turno', '1')");
    await waitFor("document.querySelector('.instructor-schedule-group').textContent.includes('1 aula')");
    await evaluate("adminTest.select('Turno', '2')");
    await waitFor("!document.querySelector('.instructor-activity')");
    assert.equal(await evaluate("document.querySelector('.instructor-schedule-group').textContent.includes('0 aulas')"), true);
    await evaluate("adminTest.select('Turno', '')");
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Detalhes da atividade')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('UC sintética')"), true);
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Calendário mensal de Docente 0\"]')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule-group').length"), 1);
    await evaluate("document.querySelector('[aria-label=\"Calendário mensal de Docente 0\"] button:not(:disabled)').click()");
    await waitFor("document.querySelector('[id^=instructor-day-]')?.textContent.includes('Aulas do dia')");
    await evaluate("adminTest.click('Semestre')");
    await waitFor("document.querySelector('.instructor-schedule').textContent.includes('Distribuição no semestre')");
    assert.equal(await evaluate("/Carga horária|Carga semanal|Carga semestral/.test(document.body.innerText)"), false);
    await evaluate("adminTest.click('Semana')");
    await evaluate("document.querySelector('[aria-label^=\"Selecionar período:\"]').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Selecionar semana')");
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await evaluate("adminTest.input('Buscar instrutor', 'Docente')");
      await waitFor("document.querySelectorAll('[role=option]').length === 14");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      const screenshot = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(captures, `${theme}-${width}.png`), Buffer.from(screenshot.data, 'base64'));
      await evaluate("document.querySelector('[role=combobox]').dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}))");
    }
    await evaluate("document.querySelector('[aria-label=\"Limpar instrutor\"]').click()");
    await waitFor("document.querySelectorAll('.instructor-schedule-group').length === 14");
    assert.equal(await evaluate("document.querySelector('[role=combobox]').value"), "");
    assert.equal(await evaluate("document.body.innerText.includes('Carga horária por instrutor')"), false);
    await evaluate("adminTest.reset('instructor', 'Professor')");
    await waitFor("!!document.querySelector('.instructor-activity')");
    assert.equal(await evaluate("!!document.querySelector('[role=combobox]')"), false);
    assert.equal(await evaluate("adminTest.calls.filter(r => r.path.startsWith('/api/agenda?')).every(r => r.path.includes('teacherId=t0'))"), true);
    console.log(`Capturas da agenda: ${captures}`);
  } finally { await close(); }
});

test("faixa contínua mantém detalhes de cada dia e separa mudanças de ambiente", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate(`adminTest.reset('instructor', 'Admin', {'/api/agenda': ['01','02','03'].map((day,i) => ({...adminTest.occupation,
      id:i+1, actualClassGroupId:1, curricularUnitId:3, roomId:i===2?11:10,
      roomName:i===2?'Sala alternativa':adminTest.occupation.roomName,
      date:'2027-03-'+day, startsAt:'2027-03-'+day+'T08:00:00', endsAt:'2027-03-'+day+'T12:00:00'}))})`);
    await waitFor("!!document.querySelector('.instructor-schedule td[colspan=\"2\"]')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule td[colspan=\"2\"] button').length"), 2);
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Calendário mensal de Docente 0\"]')");
    await evaluate("document.querySelector('[aria-label=\"Calendário mensal de Docente 0\"] button:not(:disabled)').click()");
    await waitFor("!!document.querySelector('[id^=instructor-day-] .instructor-activity-label')");
    assert.equal(await evaluate("document.querySelector('[id^=instructor-day-] .instructor-activity-label').textContent.includes('UC sintética')"), false);
    await evaluate("adminTest.click('Semana')");
    await waitFor("!!document.querySelector('.instructor-schedule td[colspan=\"2\"]')");
    await evaluate("document.querySelectorAll('.instructor-schedule td[colspan=\"2\"] button')[1].click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('02/03/2027')");
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.instructor-schedule td[colspan=\"2\"]')).color === getComputedStyle(document.querySelector('.instructor-schedule')).color"), true);
    }
  } finally { await close(); }
});

test("minha agenda simplifica os três modos e limita datas ao semestre", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const captures = await mkdtemp(join(tmpdir(), "salagest-personal-agenda-"));
  try {
    await evaluate(`adminTest.reset('instructor', 'Professor', {
      '/api/semesters': [{id:1,name:'Semestre parcial',startDate:'2027-03-15',endDate:'2027-05-12'}],
      '/api/agenda': [{...adminTest.occupation,date:'2027-03-15',startsAt:'2027-03-15T08:00:00',endsAt:'2027-03-15T12:00:00'}]
    })`);
    await waitFor("!!document.querySelector('.instructor-activity')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule summary').length"), 0);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Hoje').disabled"), true);
    assert.equal(await evaluate("document.querySelector('.instructor-activity').textContent.includes('08:00–12:00')"), true);
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Período anterior\"]').disabled"), true);
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label^=\"Calendário mensal\"]')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Próximo período\"]').disabled"), false);
    assert.equal(await evaluate("document.querySelector('[aria-label^=\"01/03/2027:\"]').disabled"), true);
    await evaluate("document.querySelector('[aria-label^=\"16/03/2027:\"]').click()");
    await waitFor("document.querySelector('[id^=instructor-day-]').textContent.includes('Sem aulas registradas neste dia')");
    await evaluate("document.querySelector('[aria-label^=\"15/03/2027:\"]').click()");
    await waitFor("!!document.querySelector('[id^=instructor-day-] .instructor-activity')");
    await evaluate("document.querySelector('[aria-label^=\"Selecionar período:\"]').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='janeiro').disabled"), true);
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='maio').click()");
    await waitFor("document.querySelector('[aria-label=\"Próximo período\"]').disabled");
    await evaluate("adminTest.click('Semestre')");
    await waitFor("document.querySelector('.instructor-schedule').textContent.includes('Ver aulas')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].some(l=>l.querySelector('span')?.textContent==='Semestre')"), false);
    await evaluate("document.querySelector('.instructor-schedule-group button').click()");
    await waitFor("document.querySelector('[aria-label^=\"Selecionar período:\"]').textContent.includes('março')");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) for (const view of ["Semana", "Mês", "Semestre"]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme='${theme}'; adminTest.click('${view}')`);
      if (width === 375 && view !== "Semestre") {
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.instructor-schedule-group section')).display !== 'none'"), true);
        if (view === "Mês") await evaluate("adminTest.click('Calendário')");
      }
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      if (view === "Mês") assert.equal(await evaluate("getComputedStyle(document.querySelector('[aria-label^=\"Calendário mensal\"] > div:last-child')).gridTemplateColumns.split(' ').length"), 7);
      await evaluate("Promise.all(document.getAnimations().map(animation => animation.finished.catch(()=>{})))");
      const screenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(join(captures, `${theme}-${width}-${view}.png`), Buffer.from(screenshot.data, 'base64'));
      if (width === 375 && view === "Mês") await evaluate("adminTest.click('Lista por dia')");
    }
    // Hoje troca para o semestre atual sem deixar a data em um período antigo.
    await evaluate(`(() => { const today=new Date(); const y=today.getFullYear();
      adminTest.reset('instructor','Professor',{'/api/semesters':[
        {id:1,name:'Anterior',startDate:(y-1)+'-01-01',endDate:(y-1)+'-12-31'},
        {id:2,name:'Atual',startDate:y+'-01-01',endDate:y+'-12-31'}]}); })()`);
    await waitFor("!!document.querySelector('.instructor-schedule')");
    await evaluate("adminTest.select('Semestre', '1')");
    await waitFor("!!document.querySelector('.instructor-schedule')");
    await evaluate("adminTest.click('Hoje')");
    await waitFor("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Semestre')?.querySelector('select').value==='2'");
    await waitFor("!!document.querySelector('.instructor-schedule [aria-current=date]')");
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label^=\"Calendário mensal\"]')");
    await evaluate("document.querySelector('[aria-label^=\"Calendário mensal\"] button:not(:disabled):not([aria-current=date])').click(); adminTest.click('Hoje')");
    await waitFor("document.querySelector('.instructor-schedule [aria-current=date]')?.getAttribute('aria-pressed')==='true'");
    console.log(`Capturas da minha agenda: ${captures}`);
  } finally { await close(); }
});
