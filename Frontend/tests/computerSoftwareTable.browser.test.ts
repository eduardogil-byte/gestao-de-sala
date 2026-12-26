import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("softwares usam tabela, instalação automática e modal de licenças", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const select = (label: string, value: string) => evaluate(`(() => { const el = document.querySelector('select[aria-label=${JSON.stringify(label)}]'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Laboratório sintético')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("adminTest.pending.some(r => r.path === '/api/rooms/10/inventory')");
    await evaluate(`adminTest.reply('/api/rooms/10/inventory', { resources: [], computerGroups: [{ id: 7, description: 'Grupo teste', quantity: 10, operationalQuantity: 10, ramGb: 16, tier: 'Alto', dedicatedGpu: false, software: [] }] })`);
    await waitFor('!!document.querySelector("[role=dialog]")');
    await evaluate(`document.querySelectorAll('details').forEach(el => el.open = true)`);
    await evaluate(`(() => { const el = [...document.querySelectorAll('select')].find(el => el.closest('label')?.textContent.includes('Adicionar software instalado')); el.value = '1'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor('!!document.querySelector("select[aria-label=\\"Instalação de CAD\\"]")');
    assert.equal(await evaluate('document.querySelector("select[aria-label=\\"Instalação de CAD\\"]").value'), "all");
    assert.equal(await evaluate('!!document.querySelector("input[aria-label=\\"Quantidade de CAD\\"]")'), false);
    await evaluate(`adminTest.input('Computadores cadastrados', '12')`);
    await select("Instalação de CAD", "quantity");
    assert.equal(await evaluate('document.querySelector("input[aria-label=\\"Quantidade de CAD\\"]").value'), "12");
    await evaluate('document.querySelector("button[aria-label=\\"Licença de CAD\\"]").click()');
    await waitFor('document.querySelectorAll("[role=dialog]").length === 2 && !!document.querySelector("input[type=date]")');
    await evaluate("adminTest.input('Licenças (opcional)', '8'); adminTest.input('Validade da licença (opcional)', '2027-12-31'); adminTest.click('Salvar')");
    await waitFor('document.querySelectorAll("[role=dialog]").length === 1');
    assert.equal(await evaluate('document.querySelector(\'button[aria-label="Licença de CAD"]\').textContent.includes("8 licenças")'), true);
    assert.equal(await evaluate('document.querySelector(\'button[aria-label="Licença de CAD"]\').textContent.includes("31/12/2027")'), true);
    for (const theme of ["light", "dark"]) for (const width of [375, 1366]) {
      await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    }
    await evaluate("adminTest.click('Novo software')");
    await waitFor('document.querySelectorAll("[role=dialog]").length === 2');
    await evaluate("adminTest.click('Cancelar')");
    await waitFor('document.querySelectorAll("[role=dialog]").length === 1');
    await evaluate("adminTest.click('Adicionar grupo')");
    await waitFor("[...document.querySelectorAll('label')].filter(el => el.textContent.includes('Computadores cadastrados')).length === 2");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].filter(el => el.textContent.includes('Computadores cadastrados')).at(-1).querySelector('input').value"),
      await evaluate("[...document.querySelectorAll('label')].find(el => el.textContent.includes('Capacidade de alunos')).querySelector('input').value"));
  } finally { await close(); }
});
