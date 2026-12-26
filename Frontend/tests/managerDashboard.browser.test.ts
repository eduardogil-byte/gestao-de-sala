import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("dashboard por semestre preserva gráficos, filtros, temas, comparação e acesso exclusivo do Admin", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("managerDashboard");
  try {
    await waitFor("document.body.textContent.includes('Ocupação do semestre · 2027/1')");
    assert.equal(await evaluate("document.querySelector('h1')?.textContent"), "Visão Geral");
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Resumo do semestre\"] .card').length"), 3);
    assert.equal(await evaluate("[...document.querySelectorAll('details')].every(element => !element.open)"), true);
    for (const width of [1366, 768, 360]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
      for (const theme of ["light", "dark"]) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
        const segments = await evaluate<number[]>("[...document.querySelector('[role=group][aria-label^=\"Laboratório\"]').children].map(element => parseFloat(element.style.width))");
        assert.deepEqual(segments, [30, 30, 30, 10]);
      }
    }
    const beforeRefresh = await evaluate<number>("adminTest.calls.filter(path => path.includes('/occupancy-indicators/semesters/')).length");
    await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent === 'Atualizar dados').click()");
    await waitFor(`adminTest.calls.filter(path => path.includes('/occupancy-indicators/semesters/')).length > ${beforeRefresh}`);
    await waitFor("!document.body.textContent.includes('Carregando dados')");
    const select = async (label: string, value: string) => {
      const field = `[...document.querySelectorAll('label')].find(label => label.querySelector('span')?.textContent === ${JSON.stringify(label)})?.querySelector('select')`;
      await waitFor(`!!(${field})?.querySelector('option[value="${value}"]')`);
      await evaluate(`(() => { const select = ${field}; select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', {bubbles:true})); })()`);
    };
    await select("Semestre", "2");
    await waitFor("document.body.textContent.includes('Ocupação do semestre · 2027/2')");
    assert.equal(await evaluate("!!document.querySelector('[role=group][aria-label^=\"Laboratório\"]')"), false);
    assert.equal(await evaluate("document.body.textContent.includes('Faltam dados para calcular')"), true);
    await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent === 'Comparar semestres').click()");
    await select("Comparar com", "1");
    await waitFor("document.body.textContent.includes('Comparação entre semestres')");
    await evaluate("document.querySelector('[role=dialog] [aria-label=Fechar]').click()");
    await select("Semestre", "1");
    await waitFor("document.body.textContent.includes('Ocupação do semestre · 2027/1')");
    await select("Ambiente", "1");
    await waitFor("adminTest.calls.some(path => path.endsWith('/semesters/1?roomId=1'))");
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.querySelector('h1')?.textContent === 'Ambientes'");
    await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent === 'Turnos oferecidos').click()");
    await select("Semestre", "1");
    await select("Ambiente a configurar", "1");
    await waitFor("document.body.textContent.includes('Salvar turnos oferecidos')");
    await evaluate("adminTest.reset('dashboard', 'Professor')");
    await waitFor("document.body.textContent.includes('Próximas aulas')");
    assert.equal(await evaluate("document.body.textContent.includes('Dashboard gerencial de ocupação')"), false);
    assert.equal(await evaluate("adminTest.calls.some(path => path.includes('occupancy-indicators'))"), false);
  } finally { await close(); }
});
