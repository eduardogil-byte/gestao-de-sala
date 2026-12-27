import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("dias consecutivos exigem sala livre em todas as datas e confirmação conjunta", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const captures = await mkdtemp(join(tmpdir(), "salagest-consecutive-transfer-"));
  try {
    await evaluate(`adminTest.reset('instructor','Professor',{
      '/api/agenda':[{...adminTest.occupation,originalTeacherId:'t0',date:'2027-03-03',startsAt:'2027-03-03T08:00:00',endsAt:'2027-03-03T12:00:00'}],
      '/api/occupations/5/consecutive':['03','04','05'].map((day,index)=>({id:5+index,startsAt:'2027-03-'+day+'T08:00:00',endsAt:'2027-03-'+day+'T12:00:00'})),
      '/api/occupations/5/room-options':[{id:11,name:'Sala parcial',seats:30,compatible:true,available:true}],
      '/api/occupations/5/consecutive-room-options':[
        {id:11,name:'Sala parcial',seats:30,compatible:true,available:false,unavailableDates:['2027-03-04']},
        {id:12,name:'Sala para todos os dias',seats:10,compatible:false,technicalExceptionAvailable:true,
          technicalFindings:[{requirement:'seats',status:'UnmetCritical',detail:'Lugares: 10; alunos: 20'}],technicalReasons:['Capacidade de alunos insuficiente'],incompatibility:'Capacidade de alunos insuficiente',available:true,unavailableDates:[]}]
    })`);
    await waitFor("!!document.querySelector('.instructor-activity')");
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Gerenciar alocação')");
    await waitFor("document.querySelector('[role=dialog]').textContent.includes('Transferir também os dias consecutivos')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Transferir também')).querySelector('input').checked"),false);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Escolher sala'&&!b.disabled)");
    await evaluate("adminTest.click('Escolher sala')");
    await waitFor("!!document.querySelector('button.room-choice')");
    await evaluate("document.querySelector('button.room-choice').click()");
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    await evaluate("adminTest.click('Usar esta sala')");
    await waitFor("!!document.querySelector('[aria-label=\"Transferência de sala\"]')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(label=>label.textContent.includes('Transferir também')).parentElement.previousElementSibling.textContent"), 'Trocar sala');
    await evaluate("[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Transferir também')).querySelector('input').click()");
    await waitFor("adminTest.calls.some(r=>r.path.endsWith('/consecutive-room-options')) && [...document.querySelectorAll('button')].some(b=>b.textContent==='Escolher sala'&&!b.disabled)");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Todas as datas serão transferidas juntas.')"), false);
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Transferência de sala\"]')"),false);
    await evaluate("adminTest.click('Escolher sala')");
    await waitFor("document.querySelectorAll('.room-choice').length===2");
    assert.equal(await evaluate("[...document.querySelectorAll('button.room-choice')].find(b=>b.textContent.includes('Sala parcial')).textContent.includes('04/03/2027')"),true);
    await evaluate("[...document.querySelectorAll('button.room-choice')].find(b=>b.textContent.includes('Sala parcial')).click()");
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"] .btn-primary').disabled"),true);
    await evaluate("adminTest.click('Escolher outra sala')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await evaluate("Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))");
      assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
      const screenshot=await command('Page.captureScreenshot',{format:'png'});
      await writeFile(join(captures,`${theme}-${width}.png`),Buffer.from(screenshot.data,'base64'));
    }
    await evaluate("[...document.querySelectorAll('button.room-choice')].find(b=>b.textContent.includes('Sala para todos')).click()");
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    await evaluate("adminTest.click('Usar esta sala')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===1");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('A sala tem avisos técnicos')"), true);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('A sala tem 10 lugares para 20 alunos.')"), true);
    await evaluate("adminTest.click('Confirmar transferência')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).textContent.includes('03/03/2027, 04/03/2027, 05/03/2027')"),true);
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).textContent.includes('Capacidade de alunos insuficiente')"),true);
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("adminTest.pending.some(r=>r.path==='/api/occupations/5/room')"),false);
    await evaluate("adminTest.click('Confirmar transferência')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await evaluate("adminTest.click('Aceitar avisos e transferir')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/occupations/5/room')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/occupations/5/room').body"),{roomId:12,consecutiveOccupationIds:[5,6,7],acceptedTechnicalReasons:['Capacidade de alunos insuficiente']});
    await evaluate("adminTest.reply('/api/occupations/5/room',{error:'A sala ficou ocupada em 05/03/2027. Nenhuma reserva foi alterada.'},409)");
    await waitFor("document.querySelector('[role=alert]')?.textContent.includes('Nenhuma reserva foi alterada')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Gerenciar alocação')"),true);
    console.log(`Capturas da transferência conjunta: ${captures}`);
  } finally { await close(); }
});

test("gerenciamento na minha agenda transfere sala e preserva data, filtros e permissões", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const captures = await mkdtemp(join(tmpdir(), "salagest-agenda-manager-"));
  try {
    await evaluate(`adminTest.reset('instructor', 'Professor', {
      '/api/agenda': [{...adminTest.occupation,originalTeacherId:'t0',bookingRequestId:20}],
      '/api/occupations/5/history': [{id:1,action:'Transferida',actorName:'Coordenação',changedAtUtc:'2027-03-01T10:00:00Z',details:'Sala alterada'}],
      '/api/occupations/5/room-options': [
        {id:11,name:'Sala alternativa',seats:30,computers:20,compatible:true,available:true},
        {id:12,name:'Sala ocupada',seats:30,computers:20,compatible:true,available:false},
        {id:13,name:'Sala inadequada',seats:5,computers:0,compatible:false,available:true}]
    })`);
    await waitFor("!!document.querySelector('.instructor-activity')");
    await evaluate("adminTest.click('Mês'); adminTest.select('Turno','1')");
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("[...document.querySelectorAll('[role=dialog] summary')].find(item => item.textContent === 'Histórico de alterações').click()");
    await waitFor("document.querySelector('[role=dialog]').innerText.includes('Sala alterada')");
    await evaluate("adminTest.click('Gerenciar alocação')");
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Escolher sala' && !b.disabled)");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    assert.equal(await evaluate("document.activeElement === document.querySelector('[role=dialog] select')"), true);
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride', {width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await evaluate("Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{})))");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"), true);
      assert.equal(await evaluate("(() => { const buttons=[...document.querySelectorAll('button')]; const open=buttons.find(b=>b.textContent==='Abrir reserva').getBoundingClientRect(); const release=buttons.find(b=>b.textContent.trim()==='Liberar esta data').getBoundingClientRect(); return Math.abs(open.top-release.top)<2 && release.left>open.left; })()"),true);
      const screenshot = await command('Page.captureScreenshot',{format:'png'});
      await writeFile(join(captures,`${theme}-${width}.png`),Buffer.from(screenshot.data,'base64'));
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala').focus(); adminTest.click('Escolher sala')");
      await waitFor("document.querySelectorAll('[role=dialog]').length===2");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Ambientes sugeridos para transferência\"]').scrollWidth <= document.querySelector('[aria-label=\"Ambientes sugeridos para transferência\"]').clientWidth + 1"),true);
      const pickerScreenshot = await command('Page.captureScreenshot',{format:'png'});
      await writeFile(join(captures,`${theme}-${width}-salas.png`),Buffer.from(pickerScreenshot.data,'base64'));
      await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await waitFor("document.querySelectorAll('[role=dialog]').length===1");
      assert.equal(await evaluate("document.activeElement.textContent==='Escolher sala'"),true);
    }
    await evaluate("adminTest.click('Escolher sala')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    for (const name of ['Sala ocupada','Sala inadequada']) {
      await evaluate(`[...document.querySelectorAll('button.room-choice')].find(b=>b.textContent.includes('${name}')).click()`);
      await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"] .btn-primary').disabled"),true);
      await evaluate("adminTest.click('Escolher outra sala')");
      await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    }
    await evaluate("adminTest.input('Buscar sala','inexistente')");
    await waitFor("document.body.textContent.includes('Nenhum ambiente corresponde aos filtros')");
    await evaluate("adminTest.click('Limpar filtros')");
    await waitFor("document.querySelectorAll('.room-choice').length===3");
    await evaluate("[...document.querySelectorAll('button.room-choice')].find(b=>b.textContent.includes('Sala alternativa')).click()");
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]').innerText.includes('Ver detalhes técnicos')"),true);
    await evaluate("adminTest.click('Usar esta sala')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===1");
    assert.equal(await evaluate("(() => { const summary=document.querySelector('[aria-label=\"Transferência de sala\"]'); return summary.textContent.includes('Laboratório sintético') && summary.textContent.includes('→') && summary.textContent.includes('Sala alternativa'); })()"),true);
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await evaluate("Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{})))");
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"),true);
      const screenshot = await command('Page.captureScreenshot',{format:'png'});
      await writeFile(join(captures,`${theme}-${width}-transferencia.png`),Buffer.from(screenshot.data,'base64'));
    }
    await evaluate("adminTest.click('Confirmar transferência')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("adminTest.pending.length"), 0);
    await evaluate("adminTest.click('Confirmar transferência')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await evaluate("adminTest.click('Transferir sala')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/occupations/5/room')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/occupations/5/room').body"),{roomId:11});
    await evaluate("adminTest.reply('/api/occupations/5/room',{error:'A sala foi ocupada por outra reserva.'},409)");
    await waitFor("document.querySelector('[role=alert]')?.textContent.includes('A sala foi ocupada')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Gerenciar alocação')"),true);
    await evaluate("adminTest.click('Confirmar transferência')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await evaluate("adminTest.click('Transferir sala')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/occupations/5/room')");
    await evaluate("adminTest.catalog['/api/agenda'][0].roomId=11; adminTest.catalog['/api/agenda'][0].roomName='Sala alternativa'; adminTest.reply('/api/occupations/5/room',null,204)");
    await waitFor("!document.querySelector('[role=dialog]') && document.querySelector('.instructor-schedule')?.textContent.includes('Sala alternativa')");
    assert.equal(await evaluate("document.body.innerText.includes('Minha Agenda') && document.body.innerText.includes('Agenda do mês')"),true);
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Turno').querySelector('select').value"),'1');
    assert.equal(await evaluate("document.querySelector('[aria-label^=\"Selecionar período:\"]').textContent.includes('março de 2027')"),true);
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Detalhes da ocupação')");
    await evaluate("adminTest.click('Gerenciar alocação')");
    await waitFor("!!document.querySelector('[role=dialog] select')");
    await evaluate("adminTest.select('Situação deste dia','Ead'); adminTest.click('Salvar situação')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/occupations/5/day-status')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/occupations/5/day-status').body"),{status:'Ead'});
    await evaluate("adminTest.reply('/api/occupations/5/day-status',null,204)");
    await waitFor("!document.querySelector('[role=dialog]') && !!document.querySelector('.instructor-activity')");
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Detalhes da ocupação')");
    await evaluate("adminTest.click('Gerenciar alocação')");
    await waitFor("!!document.querySelector('[role=dialog] select')");
    await evaluate("adminTest.click('Liberar esta data')");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await evaluate("adminTest.click('Liberar data')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/occupations/5/release')");
    await evaluate("adminTest.catalog['/api/agenda']=[]; adminTest.reply('/api/occupations/5/release',null,204)");
    await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.instructor-activity')");
    await evaluate("adminTest.reset('instructor','Professor',{'/api/agenda':[{...adminTest.occupation,originalTeacherId:'outro'}]})");
    await waitFor("!!document.querySelector('.instructor-activity')");
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Gerenciar alocação')"),false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Histórico de alterações')"),false);
    assert.equal(await evaluate("adminTest.calls.some(r=>r.path.endsWith('/history'))"),false);
    console.log(`Capturas do gerenciamento: ${captures}`);
  } finally { await close(); }
});

test("agenda sugere instrutores ao digitar e apresenta turma e UC nos dois temas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const captures = await mkdtemp(join(tmpdir(), "salagest-instructor-ui-"));
  try {
    await evaluate("adminTest.reset('instructor', 'Admin', {'/api/shifts': [{id:1,name:'Manhã',startsAt:'08:00:00',endsAt:'12:00:00'},{id:2,name:'Tarde',startsAt:'13:00:00',endsAt:'17:00:00'}]})");
    await waitFor("!!document.querySelector('[role=combobox]')");
    await waitFor("document.querySelectorAll('.instructor-schedule-group').length === 14");
    const filters = "document.querySelector('[aria-label=Filtros]')";
    assert.deepEqual(await evaluate(`[...${filters}.querySelectorAll('label > span:first-child')].map(label => label.textContent)`),
      ['Instrutor', 'Turno', 'Semestre']);
    assert.equal(await evaluate(`${filters}.querySelectorAll('details').length`), 0);
    assert.equal(await evaluate("/Carga horária|Carga semanal|Carga semestral/.test(document.body.innerText)"), false);
    assert.equal(await evaluate("document.querySelector('.instructor-schedule-group').textContent.includes('Turma sintética') && document.querySelector('.instructor-schedule-group').textContent.includes('Laboratório sintético')"), true);
    assert.equal(await evaluate("document.body.innerText.includes('Consulte semana, mês ou semestre mantendo')"), false);
    assert.equal(await evaluate("!!document.querySelector('[role=listbox]')"), false);
    await evaluate("adminTest.input('Instrutor', 'inexistente')");
    await waitFor("document.body.innerText.includes('Nenhum instrutor encontrado')");
    await evaluate("document.querySelector('[role=combobox]').focus(); adminTest.input('Instrutor', 'docente 0')");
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
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Detalhes da ocupação')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('UC sintética')"), true);
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Grade mensal de Docente 0\"]')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule-group').length"), 1);
    await evaluate("document.querySelector('[aria-label=\"Grade mensal de Docente 0\"] thead button:not(:disabled)').click()");
    await waitFor("document.querySelector('#instructor-day-details')?.textContent.includes('Aulas do dia')");
    await evaluate("adminTest.click('Semestre')");
    await waitFor("document.body.innerText.includes('Meses do semestre')");
    assert.equal(await evaluate("/Carga horária|Carga semanal|Carga semestral/.test(document.body.innerText)"), false);
    await evaluate("adminTest.click('Semana')");
    await evaluate("document.querySelector('[aria-label^=\"Selecionar período:\"]').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Selecionar semana')");
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await evaluate("adminTest.input('Instrutor', 'Docente')");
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
    await waitFor("!!document.querySelector('[aria-label=\"Grade mensal de Docente 0\"]')");
    await evaluate("document.querySelector('[aria-label=\"Grade mensal de Docente 0\"] thead button:not(:disabled)').click()");
    await waitFor("!!document.querySelector('#instructor-day-details .instructor-activity-label')");
    assert.equal(await evaluate("document.querySelector('#instructor-day-details .instructor-activity-label').textContent.includes('UC sintética')"), false);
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
    await waitFor("!![...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Semestre')?.querySelector('select option[value=\"1\"]')");
    await waitFor("!!document.querySelector('.instructor-schedule')");
    await evaluate("adminTest.select('Semestre', '1')");
    await waitFor("!!document.querySelector('.instructor-activity')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule summary').length"), 0);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Hoje')"), false);
    const cardText = "Turma sintética · Laboratório sintético";
    assert.equal(await evaluate("document.querySelector('.instructor-activity').textContent"), cardText);
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Período anterior\"]').disabled"), true);
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Grade mensal de Professor\"]')");
    assert.equal(await evaluate("document.querySelectorAll('[data-agenda-grid] thead button').length"), 31);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-agenda-grid] th[scope=row]')).position"), "sticky");
    await evaluate("document.querySelector('[data-agenda-grid] .instructor-activity').click()");
    await waitFor("document.querySelector('[role=dialog] h2')?.textContent === 'Detalhes da ocupação'");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('UC sintética')"), true);
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Próximo período\"]').disabled"), false);
    assert.equal(await evaluate("document.querySelector('[aria-label^=\"01/03/2027:\"]').disabled"), true);
    await evaluate("document.querySelector('[aria-label^=\"16/03/2027:\"]').click()");
    await waitFor("document.querySelector('#instructor-day-details').textContent.includes('Sem aulas registradas')");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"), false);
    await evaluate("document.querySelector('[aria-label^=\"15/03/2027:\"]').click()");
    await waitFor("!!document.querySelector('#instructor-day-details .instructor-activity')");
    assert.equal(await evaluate("document.querySelector('#instructor-day-details .instructor-activity').textContent"), cardText);
    await evaluate("document.querySelector('[aria-label^=\"Selecionar período:\"]').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='janeiro').disabled"), true);
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='maio').click()");
    await waitFor("document.querySelector('[aria-label=\"Próximo período\"]').disabled");
    await evaluate("adminTest.click('Semestre')");
    await waitFor("document.body.innerText.includes('Meses do semestre')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].some(l=>l.querySelector('span')?.textContent==='Semestre')"), false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('março de 2027')).click()");
    await waitFor("document.querySelector('[aria-label^=\"Selecionar período:\"]').textContent.includes('março')");
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) for (const view of ["Semana", "Mês", "Semestre"]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme='${theme}'; adminTest.click('${view}')`);
      await waitFor(view === "Semestre" ? "document.body.innerText.includes('Meses do semestre')" : `document.querySelector('.instructor-schedule')?.textContent.includes('${view === "Semana" ? "Agenda da semana" : "Agenda do mês"}')`);
      if (width === 375 && view !== "Semestre") {
        if (view === "Mês") {
          assert.equal(await evaluate("document.querySelector('[data-agenda-grid]').clientWidth > 0"), true);
          await evaluate("adminTest.click('Lista por dia')");
        } else {
          await evaluate("adminTest.select('Semestre', '1')");
        }
        const list = `document.querySelector('[aria-label="Lista ${view === "Mês" ? "mensal" : "semanal"} por dia"]')`;
        await waitFor(`${list}?.querySelector('.instructor-activity')?.getClientRects().length > 0`);
        assert.equal(await evaluate(`${list}.querySelector('.instructor-activity').textContent`), cardText);
        if (view === "Mês") await evaluate("adminTest.click('Grade')");
      }
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      if (view === "Mês") assert.equal(await evaluate("document.querySelector('[data-agenda-grid]').scrollWidth > document.querySelector('[data-agenda-grid]').clientWidth"), true);
      await evaluate("Promise.all(document.getAnimations().map(animation => animation.finished.catch(()=>{})))");
      const screenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(join(captures, `${theme}-${width}-${view}.png`), Buffer.from(screenshot.data, 'base64'));
      if (width === 375 && view === "Mês") await evaluate("adminTest.click('Lista por dia')");
    }
    // Ao alternar para a visão semanal, a agenda volta ao semestre e à data atuais.
    await evaluate(`(() => { const today=new Date(); const y=today.getFullYear();
      adminTest.reset('instructor','Professor',{'/api/semesters':[
        {id:1,name:'Anterior',startDate:(y-1)+'-01-01',endDate:(y-1)+'-12-31'},
        {id:2,name:'Atual',startDate:y+'-01-01',endDate:y+'-12-31'}]}); })()`);
    await waitFor("!!document.querySelector('.instructor-schedule')");
    await evaluate("adminTest.select('Semestre', '1')");
    await waitFor("!!document.querySelector('.instructor-schedule')");
    await evaluate("adminTest.click('Mês')");
    await waitFor("document.querySelector('.instructor-schedule')?.textContent.includes('Agenda do mês')");
    await evaluate("adminTest.click('Semana')");
    await waitFor("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Semestre')?.querySelector('select').value==='2'");
    await waitFor("!!document.querySelector('.instructor-schedule [aria-current=date]')");
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Grade mensal de Professor\"]')");
    await evaluate("document.querySelector('[data-agenda-grid] thead th:not([aria-current=date]) button:not(:disabled)').click(); adminTest.click('Semana')");
    await waitFor("!!document.querySelector('.instructor-schedule [aria-current=date]')");
    console.log(`Capturas da minha agenda: ${captures}`);
  } finally { await close(); }
});
