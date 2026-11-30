import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("ambientes mostram filtros e ficha persistida sem colunas de turnos na listagem", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Sala inativa')");
    assert.equal(await evaluate("document.querySelectorAll('table tbody tr').length"), 2);

    await evaluate("adminTest.click('Filtros')");
    await waitFor("!!document.querySelector('#room-filters-panel select')");
    await evaluate("adminTest.select('Situação', 'inactive')");
    await waitFor("document.querySelectorAll('table tbody tr').length === 1");
    assert.equal(await evaluate("document.querySelectorAll('table tbody tr').length"), 1);
    await evaluate("adminTest.select('Situação', ''); adminTest.click('Concluir')");
    await evaluate("adminTest.input('Buscar ambiente', 'LAB-10')");
    await waitFor("document.querySelectorAll('table tbody tr').length === 1");
    assert.equal(await evaluate("document.querySelector('table tbody')?.innerText.includes('Sala inativa')"), false);
    await evaluate("adminTest.input('Buscar ambiente', '')");

    assert.equal(await evaluate("document.querySelector('table thead').innerText.includes('Turnos')"), false);
    assert.equal(await evaluate("document.querySelectorAll('table th').length"), 5);

    await evaluate("document.querySelector('table tbody tr td:nth-child(2)').click()");
    await waitFor("adminTest.pending.some(r => r.path === '/api/rooms/10/inventory')");
    await evaluate(`adminTest.reply('/api/rooms/10/inventory', { computerGroups: [{ id: 7, description: 'Grupo técnico',
      quantity: 10, operationalQuantity: null, ramGb: 16, software: [{ softwareId: 1, name: 'CAD',
      installedQuantity: 10, licenseQuantity: null, licenseExpiresOn: null }] }], resources: [{ id: 4,
      name: 'Torno', type: 'Máquina', quantity: 2, operationalQuantity: 1, technicalDetails: '220 V' }] })`);
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Grupo técnico')");
    const detail = await evaluate<string>("document.querySelector('[role=dialog]')?.innerText ?? ''");
    assert.match(detail, /Operacionais não informados/);
    assert.match(detail, /Licenças: Não informadas/);
    assert.match(detail, /Validade: Não informado/);
    assert.match(detail, /Torno/);
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]')?.click()");
    await evaluate("document.querySelector('table tbody tr td:nth-child(2)').click()");
    await waitFor("adminTest.pending.some(r => r.path === '/api/rooms/10/inventory')");
    await evaluate(`adminTest.reply('/api/rooms/10/inventory', { computerGroups: [{ id: 7, description: 'Grupo completo',
      quantity: 10, operationalQuantity: 8, ramGb: 16, tier: 'Alto', dedicatedGpu: true,
      processor: 'CPU verificada', storage: 'SSD', graphicsCard: 'GPU verificada', operatingSystem: 'SO verificado',
      virtualization: true, dockerWsl: false, cadCompatible: true, simulatorCompatible: false,
      internetAvailable: true, networkDetails: 'Rede restrita', software: [{ softwareId: 1, name: 'CAD',
      installedQuantity: 8, version: '2027', licenseQuantity: 8, licenseExpiresOn: '2027-12-31' }] }],
      resources: [{ id: 4, name: 'Torno', type: 'Máquina', quantity: 2, operationalQuantity: 1,
        description: 'Recurso específico', technicalDetails: '220 V' }] })`);
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Grupo completo')");
    const complete = await evaluate<string>("document.querySelector('[role=dialog]')?.innerText ?? ''");
    for (const value of ["CPU verificada", "16 GB", "SSD", "GPU verificada", "SO verificado", "Virtualização", "Docker / WSL",
      "Suporte a CAD", "Suporte a simuladores", "Rede restrita", "2027", "8 instalações", "Licenças: 8", "Recurso específico"])
      assert.equal(complete.includes(value), true, value);
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]')?.click()");
    for (const width of [768, 390]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate("getComputedStyle(document.querySelector('table').parentElement).display === 'none'"), true);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    }
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate("getComputedStyle(document.querySelector('table').parentElement).display === 'block'"), true);
    await evaluate("adminTest.click('Importar ambientes')");
    await waitFor("document.body.innerText.includes('Prévia não altera') || document.body.innerText.includes('A prévia não altera')");
    assert.equal(await evaluate("adminTest.importedKind"), "Ambientes");
    assert.equal(await evaluate("document.querySelector('select')?.value"), "Ambientes");
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Importar recursos')");
    await evaluate("adminTest.click('Importar recursos')");
    assert.equal(await evaluate("adminTest.importedKind"), "Recursos");
    await waitFor("document.querySelector('select')?.value === 'Recursos'");
    await evaluate("adminTest.reset('rooms', 'Professor')");
    await waitFor("document.body.innerText.includes('Sala inativa')");
    assert.equal(await evaluate("document.body.innerText.includes('Consulta restrita ao Admin')"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => /^(Editar|Configurar turnos|Importar ambientes|Importar recursos)$/.test(b.textContent?.trim() || ''))"), false);
    assert.equal(await evaluate("adminTest.calls.some(c => c.path.includes('occupancy-indicators') || c.path.includes('operating-shifts'))"), false);
  } finally { await close(); }
});
