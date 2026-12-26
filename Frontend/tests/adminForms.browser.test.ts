import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("linha e cartão abrem informações, com teclado e edição independente", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Novo ambiente')");
    for (const theme of ['light', 'dark']) for (const width of [1366, 360]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
      await evaluate(width === 1366 ? "document.querySelector('table tbody tr td:nth-child(2)').click()" : "document.querySelector('article h3').click()");
      await waitFor("adminTest.pending.some(item => item.path === '/api/rooms/10/inventory')");
      await evaluate("adminTest.reply('/api/rooms/10/inventory', { computerGroups: [{id: 1, description: 'Grupo 1', quantity: 20, operationalQuantity: 18, ramGb: 8, dedicatedGpu: false, software: [{softwareId: 1, name: 'CAD', installedQuantity: 20, licenseQuantity: null}]}, {id: 2, description: 'Grupo 2', quantity: 5, operationalQuantity: null, software: []}], resources: [{id: 1, name: 'Projetor', type: 'Audiovisual', quantity: 2, operationalQuantity: 0, description: 'Projeção de aulas'}, {id: 2, name: 'Impressora', type: 'Equipamento', quantity: 1, operationalQuantity: null}] })");
      await waitFor("!!document.querySelector('[role=dialog]')");
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Carteiras')"), false);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('18 de 20 computadores funcionando')"), true);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Quantidade funcionando não informada')"), true);
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] details')].every(item => !item.open)"), true);
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] table tbody tr')].some(row => row.innerText.includes('Projetor') && row.innerText.includes('0 funcionando'))"), true);
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] table tbody tr')].some(row => row.innerText.includes('Impressora') && row.innerText.includes('Funcionamento não informado'))"), true);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.split('selecione um semestre').length - 1"), 1);
      await evaluate("[...document.querySelectorAll('[role=dialog] details')].find(item => item.querySelector('summary').textContent === 'Ver detalhes técnicos').open = true");
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Licenças: Não informadas')"), true);
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] dt')].some(item => item.textContent === 'GPU dedicada' && item.nextElementSibling.textContent === 'Não')"), true);
      assert.equal(await evaluate("(() => { const dialog = document.querySelector('[role=dialog]'); return document.documentElement.scrollWidth <= innerWidth + 1 && [...dialog.querySelectorAll('button')].filter(button => ['Fechar', 'Editar ambiente'].includes(button.textContent)).every(button => { const rect = button.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth; }); })()"), true);
      await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
      await waitFor("!document.querySelector('[role=dialog]')");
    }
    await evaluate("(async () => { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); [...document.querySelectorAll('button[aria-label^=\"Abrir informações\"]')].find(item => item.getClientRects().length).focus(); })()");
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor("adminTest.pending.some(item => item.path === '/api/rooms/10/inventory')");
    await evaluate("adminTest.reply('/api/rooms/10/inventory', { computerGroups: [], resources: [] })");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Editar ambiente')");
    await waitFor("adminTest.pending.some(item => item.path === '/api/rooms/10/inventory')");
    await evaluate("adminTest.reply('/api/rooms/10/inventory', { computerGroups: [], resources: [] })");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Editar ambiente')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(item => item.textContent.trim() === 'Informações')"), false);
  } finally { await close(); }
});

test("detalhes do ambiente para instrutor não oferecem edição nem turnos restritos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms', 'Professor')");
    await waitFor("document.body.innerText.includes('Laboratório sintético')");
    await evaluate("document.querySelector('button[aria-label=\"Abrir informações de Laboratório sintético\"]').click()");
    await waitFor("adminTest.pending.some(item => item.path === '/api/rooms/10/inventory')");
    await evaluate("adminTest.reply('/api/rooms/10/inventory', { computerGroups: [], resources: [] })");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Editar ambiente')"), false);
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Turnos do ambiente\"]')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Nenhum equipamento informado.')"), true);
    await evaluate("adminTest.click('Fechar')");
    await waitFor("!document.querySelector('[role=dialog]')");
  } finally { await close(); }
});

test("dropdown dos ambientes preserva filtros e cabe nos dois temas e tamanhos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Novo ambiente')");
    await evaluate("adminTest.click('Filtros')");
    await waitFor("!!document.querySelector('#room-filters-panel')");
    await evaluate("adminTest.select('Tipo de ambiente', 'Comum')");
    await waitFor("!document.querySelector('main')?.innerText.includes('Laboratório sintético') && document.body.innerText.includes('Sala inativa')");
    await evaluate("adminTest.select('Situação', 'active')");
    await waitFor("document.body.innerText.includes('Nenhum ambiente encontrado')");
    for (const theme of ['light', 'dark']) for (const width of [360, 1366]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
      assert.equal(await evaluate("(() => { const rect = document.querySelector('#room-filters-panel').getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1; })()"), true);
    }
    await evaluate("adminTest.click('Limpar filtros')");
    await waitFor("document.body.innerText.includes('Laboratório sintético') && document.body.innerText.includes('Sala inativa')");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))");
    await waitFor("!document.querySelector('#room-filters-panel')");
    assert.equal(await evaluate("document.activeElement.getAttribute('aria-controls')"), 'room-filters-panel');
  } finally { await close(); }
});

test("grupos usam opções rápidas sem confirmar disponibilidade ou licenças automaticamente", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Novo ambiente')");
    await evaluate("adminTest.click('Novo ambiente')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("[...document.querySelectorAll('[role=dialog] details')].find(item => item.querySelector('summary')?.textContent === 'Computadores e softwares').open = true; adminTest.click('Adicionar grupo')");
    await waitFor("!![...document.querySelectorAll('label span')].find(item => item.textContent === 'Nome do grupo')");
    const value = (label: string) => evaluate<string>(`[...document.querySelectorAll('label')].find(item => item.querySelector('span')?.textContent === ${JSON.stringify(label)}).querySelector('input,select').value`);
    assert.equal(await value('Nome do grupo'), 'Grupo 1');
    assert.equal(await value('Computadores operacionais'), 'all');
    assert.equal(await value('Sistema operacional'), 'Windows 11');
    assert.equal(await value('RAM'), '8');
    assert.equal(await value('Armazenamento'), '256 GB');
    assert.equal(await value('Placa de vídeo'), 'integrated');
    await evaluate("adminTest.input('Computadores cadastrados', '20'); adminTest.select('Computadores operacionais', 'all')");
    assert.equal(await value('Computadores operacionais'), 'all');
    await evaluate("adminTest.select('RAM', '16'); adminTest.select('Armazenamento', '1 TB')");
    assert.equal(await value('RAM'), '16');
    assert.equal(await value('Armazenamento'), '1 TB');
    await evaluate("adminTest.select('Adicionar software instalado', '1')");
    await waitFor("!!document.querySelector('select[aria-label=\"Instalação de CAD\"]')");
    await evaluate("document.querySelector('button[aria-label=\"Licença de CAD\"]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await value('Licenças (opcional)'), '');
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("adminTest.click('Adicionar grupo')");
    await waitFor("[...document.querySelectorAll('input')].some(item => item.value === 'Grupo 2')");
    const modes = await evaluate<string[]>("[...document.querySelectorAll('label')].filter(item => item.querySelector('span')?.textContent === 'Computadores operacionais').map(item => item.querySelector('select').value)");
    assert.deepEqual(modes, ['all', 'all']);
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Instalação de CAD\"]').length"), 1);
    assert.equal(await evaluate("[...document.querySelectorAll('details')].some(item => item.querySelector('summary')?.textContent === 'Detalhes técnicos')"), false);
  } finally { await close(); }
});

test("modal adiciona recurso compartilhado e mantém detalhes técnicos recolhidos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  try {
    await evaluate("adminTest.reset('rooms')");
    await waitFor("document.body.innerText.includes('Novo ambiente')");
    await evaluate("adminTest.click('Novo ambiente')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] label')].some(item => item.textContent.includes('Carteiras'))"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] details')].find(item => item.querySelector('summary').textContent.includes('Computadores e softwares')).open"), false);
    await evaluate("adminTest.click('Novo recurso')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("document.activeElement.closest('label')?.querySelector('span')?.textContent"), 'Nome do recurso');
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("adminTest.click('Novo recurso')");
    await evaluate("adminTest.click('Salvar e adicionar ao ambiente')");
    await waitFor("document.querySelectorAll('[role=dialog]')[1]?.innerText.includes('Informe o nome do recurso.')");
    assert.equal(await evaluate("adminTest.pending.some(item => item.path === '/api/resource-catalog')"), false);
    await evaluate("adminTest.input('Nome do recurso', 'Projetor'); adminTest.input('Categoria do recurso (opcional)', 'Audiovisual')");
    await evaluate("adminTest.click('Salvar e adicionar ao ambiente')");
    await waitFor("adminTest.pending.some(item => item.path === '/api/resource-catalog')");
    await evaluate("adminTest.reply('/api/resource-catalog', {id: 99, name: 'Projetor', category: 'Audiovisual', description: null, active: true}, 201)");
    await waitFor("[...document.querySelectorAll('[role=dialog] table tbody tr')].some(item => item.textContent.includes('Projetor'))");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    await evaluate("adminTest.click('Novo recurso')");
    await evaluate("adminTest.input('Nome do recurso', 'projetor'); adminTest.input('Categoria do recurso (opcional)', 'Audiovisual'); adminTest.click('Salvar e adicionar ao ambiente')");
    await waitFor("document.body.innerText.includes('Este recurso já existe')");
    for (const theme of ["light", "dark"]) for (const width of [360, 1366]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width === 360 });
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("(() => { const rect = document.querySelectorAll('[role=dialog]')[1].getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight; })()"), true);
    }
    await evaluate("adminTest.click('Cancelar')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    await evaluate("document.querySelector('button[aria-label=\"Remover recurso Projetor\"]').click()");
    await waitFor("![...document.querySelectorAll('[role=dialog] table tbody tr')].some(item => item.textContent.includes('Projetor'))");
  } finally { await close(); }
});
