import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("ambientes ocultam colunas de turnos e editam a seleção do semestre com padrão de três turnos", { skip: !chromePath, timeout: 90000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const captures = await mkdtemp(join(tmpdir(), "salagest-room-shifts-"));
  try {
    await evaluate(`adminTest.reset('rooms');
      adminTest.catalog['/api/shifts'] = [
        {id:1,name:'Manhã',startsAt:'08:00:00',endsAt:'12:00:00'},
        {id:2,name:'Tarde',startsAt:'13:00:00',endsAt:'17:00:00'},
        {id:3,name:'Noite',startsAt:'18:00:00',endsAt:'22:00:00'}];
      adminTest.catalog['/api/semesters/1/rooms/10/operating-shifts'] = [
        {shiftId:1,weekdaysMask:6},{shiftId:3,weekdaysMask:127}];`);
    await waitFor("document.querySelectorAll('table tbody tr').length === 2");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Lista de ambientes cadastrados\"]').innerText.includes('Turnos configurados')"), false);
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Lista de ambientes cadastrados\"]').innerText.includes('Turnos com ocupação')"), false);
    assert.equal(await evaluate("document.querySelectorAll('table th').length"), 5);
    await evaluate("[...document.querySelectorAll('table tbody tr button')].find(button=>button.textContent.trim()==='Editar').click()");
    await waitFor("adminTest.pending.some(row=>row.path==='/api/rooms/10/inventory')");
    await evaluate("adminTest.reply('/api/rooms/10/inventory',{computerGroups:[],resources:[]})");
    const selection = "[...document.querySelectorAll('[aria-label=\"Turnos de funcionamento\"] input[type=checkbox]')].map(input=>input.checked)";
    await waitFor("document.querySelectorAll('[aria-label=\"Turnos de funcionamento\"] input[type=checkbox]:checked').length === 3");
    assert.deepEqual(await evaluate(selection), [true, true, true]);
    await evaluate("document.querySelectorAll('[aria-label=\"Turnos de funcionamento\"] input[type=checkbox]').forEach(input=>input.click())");
    await waitFor("document.querySelector('[role=dialog] [role=alert]')?.textContent.includes('Selecione pelo menos um turno')");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button=>button.textContent.trim()==='Salvar alterações').disabled"), true);
    await evaluate("adminTest.select('Semestre dos turnos do ambiente','1')");
    await waitFor("document.querySelectorAll('[aria-label=\"Turnos de funcionamento\"] input[type=checkbox]:checked').length === 2");
    assert.deepEqual(await evaluate(selection), [true, false, true]);
    await evaluate("document.querySelectorAll('[aria-label=\"Turnos de funcionamento\"] input[type=checkbox]')[1].click()");
    for (const width of [375, 1440]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      for (const theme of ["light", "dark"]) {
        await evaluate(`document.documentElement.dataset.theme='${theme}'; document.querySelector('[aria-label="Turnos de funcionamento"]').scrollIntoView({block:'center'}); new Promise(resolve=>setTimeout(resolve,350))`);
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"), true);
        const shot = await command("Page.captureScreenshot", { format: "png" }) as { data: string };
        await writeFile(join(captures, `${width}-${theme}.png`), Buffer.from(shot.data, "base64"));
      }
    }
    await evaluate("adminTest.click('Salvar alterações')");
    await waitFor("adminTest.pending.some(row=>row.path==='/api/rooms/10')");
    const payload = await evaluate<any>("adminTest.pending.find(row=>row.path==='/api/rooms/10').body");
    assert.deepEqual(payload.operatingShifts, { semesterId: 1, shifts: [
      { shiftId: 1, weekdaysMask: 6 }, { shiftId: 2, weekdaysMask: 62 }, { shiftId: 3, weekdaysMask: 127 },
    ] });
    await evaluate("adminTest.reply('/api/rooms/10',null,204)");
    await waitFor("!document.querySelector('[role=dialog]')");
    console.log(`Capturas dos turnos: ${captures}`);
  } finally { await close(); }
});
