import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("admin altera horários dos turnos; professor não acessa a configuração", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate("adminTest.reset('academic')");
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Horários dos turnos'&&!b.disabled)");
    await evaluate("adminTest.click('Horários dos turnos')");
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
    await evaluate("adminTest.click('Fechar')");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.reset('academic','Professor')");
    await waitFor("document.body.textContent.includes('Minhas turmas')");
    assert.equal(await evaluate("document.body.textContent.includes('Horários dos turnos')"),false);
  } finally { await close(); }
});
