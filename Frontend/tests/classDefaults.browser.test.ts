import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("nova turma sugere código e alunos e mostra a oferta atual no resumo da UC", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-class-defaults-"));
  const inputValue = (label: string) => evaluate(`(() => {
    const field = [...document.querySelectorAll('label')].find(item => item.querySelector('span')?.textContent === ${JSON.stringify(label)});
    return field.querySelector('input').value;
  })()`);
  try {
    await evaluate(`adminTest.reset('academic', 'Admin', { '/api/classes': [
      { id: 1, semesterId: 1, code: 'T-09', name: 'Turma existente', students: 20, shiftId: 1 }
    ] })`);
    await waitFor("document.body.innerText.includes('Turma existente')");
    await evaluate("adminTest.click('Nova turma')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await inputValue("Código da turma"), "T-10");
    assert.equal(await inputValue("Alunos"), "30");
    await evaluate("adminTest.select('Semestre', '1'); adminTest.select('Curso do Plano de Curso', '1')");
    await waitFor("[...document.querySelectorAll('option')].some(item => item.textContent === 'Módulo sintético')");
    await evaluate("adminTest.select('Módulo do curso', '2')");
    await waitFor("!!document.querySelector('[aria-label=\"UCs do módulo\"] summary')");
    assert.match(await evaluate<string>("document.querySelector('[aria-label=\"UCs do módulo\"] summary').innerText"), /UC sintética\s+Presencial/);
    await evaluate("document.querySelector('[aria-label=\"UCs do módulo\"] details').open = true");
    await evaluate("adminTest.select('Modalidade de UC sintética', 'Ead')");
    await waitFor("document.querySelector('[aria-label=\"UCs do módulo\"] summary').innerText.includes('EAD')");
    await evaluate("document.querySelector('[aria-label=\"UCs do módulo\"] details').open = false");
    for (const width of [375, 1440]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      for (const theme of ["light", "dark"]) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await evaluate("new Promise(resolve => setTimeout(resolve, 350))");
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
        const screenshot = await command("Page.captureScreenshot", { format: "png" }) as { data: string };
        await writeFile(join(screenshots, `${width}-${theme}.png`), Buffer.from(screenshot.data, "base64"));
      }
    }
    await evaluate("adminTest.input('Turma', 'Nova turma sintética'); adminTest.select('Turno da turma', '1'); adminTest.input('Alunos', '0')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] form').checkValidity()"), false);
    await evaluate("adminTest.input('Alunos', '30'); adminTest.click('Adicionar turma')");
    await waitFor("adminTest.pending.some(item => item.path === '/api/classes' && item.method === 'POST')");
    const payload = await evaluate<any>("adminTest.pending.find(item => item.path === '/api/classes').body");
    assert.equal(payload.code, "T-10");
    assert.equal(payload.students, 30);
    assert.equal(payload.unitOfferings[0].deliveryMode, "Ead");
    console.log(`Capturas de nova turma: ${screenshots}`);
  } finally { await close(); }
});
