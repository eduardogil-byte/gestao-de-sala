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
    await evaluate("adminTest.reset('instructor')");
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
    assert.equal(await evaluate("document.querySelector('.instructor-activity-subject').textContent.includes('Turma sintética · UC sintética')"), true);
    await evaluate("document.querySelector('.instructor-activity').click()");
    await waitFor("document.querySelector('[role=dialog]')?.textContent.includes('Detalhes da atividade')");
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    await evaluate("adminTest.click('Mês')");
    await waitFor("!!document.querySelector('[aria-label=\"Grade mensal de Docente 0\"]')");
    assert.equal(await evaluate("document.querySelectorAll('.instructor-schedule-group').length"), 1);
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
