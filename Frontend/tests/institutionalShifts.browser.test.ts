import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("admin altera horários dos turnos; professor não acessa a configuração", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate("adminTest.reset('academic')");
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Turnos institucionais'&&!b.disabled)");
    await evaluate("adminTest.click('Turnos institucionais')");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog] input')"), false);
    await evaluate("document.querySelector('button[aria-label=\"Alterar horário do turno\"]').click()");
    await waitFor("!!document.querySelector('[role=dialog] input[type=time]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input[type=time]').value"),'08:00');
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth<=document.querySelector('[role=dialog]').clientWidth+1"),true);
    }
    await evaluate("adminTest.input('Término do turno','07:00'); adminTest.click('Salvar horário')");
    await waitFor("document.body.textContent.includes('O término deve ser depois do início')");
    assert.equal(await evaluate("adminTest.pending.length"),0);
    await evaluate("adminTest.input('Término do turno','12:30'); adminTest.click('Salvar horário')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/shifts/1')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/shifts/1').body"),{name:'Manhã',startsAt:'08:00:00',endsAt:'12:30:00'});
    await evaluate("adminTest.reply('/api/shifts/1',{error:'Não altere turnos utilizados por uma grade publicada'},409)");
    await waitFor("document.body.textContent.includes('Não altere turnos utilizados')");
    await evaluate("adminTest.click('Salvar horário')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/shifts/1')");
    await evaluate("adminTest.catalog['/api/shifts'][0].endsAt='12:30:00'; adminTest.reply('/api/shifts/1',null,204)");
    await waitFor("document.body.textContent.includes('Horário do turno atualizado')");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog] input[type=number]')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('4 h')"), true);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('padrão do planejamento')"), false);
    await evaluate("document.querySelector('button[aria-label=\"Alterar horas pedagógicas\"]').click()");
    await waitFor("!!document.querySelector('[role=dialog] input[type=number]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input[type=number]').value"), "4");
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth<=document.querySelector('[role=dialog]').clientWidth+1"),true);
    }
    await evaluate("adminTest.input('Horas pedagógicas','0'); adminTest.click('Salvar horas')");
    await waitFor("document.body.textContent.includes('Informe um valor entre')");
    assert.equal(await evaluate("adminTest.pending.length"), 0);
    await evaluate("adminTest.input('Horas pedagógicas','3.5'); adminTest.click('Salvar horas')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/shifts/1/pedagogical-hours')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/shifts/1/pedagogical-hours').body"), { hours: 3.5 });
    await evaluate("adminTest.reply('/api/shifts/1/pedagogical-hours',{error:'Turno utilizado por uma grade publicada'},409)");
    await waitFor("document.body.textContent.includes('Turno utilizado por uma grade publicada')");
    await evaluate("adminTest.click('Salvar horas')");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/shifts/1/pedagogical-hours')");
    await evaluate("adminTest.catalog['/api/shifts'][0].pedagogicalHours=3.5; adminTest.reply('/api/shifts/1/pedagogical-hours',null,204)");
    await waitFor("document.body.textContent.includes('Horas pedagógicas atualizadas') && !document.querySelector('[role=dialog] input[type=number]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('3,5 h')"), true);
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.reset('academic','Professor')");
    await waitFor("document.body.textContent.includes('Minhas turmas')");
    assert.equal(await evaluate("document.body.textContent.includes('Turnos institucionais')"),false);
  } finally { await close(); }
});
