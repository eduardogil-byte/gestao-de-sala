import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("datas específicas podem ser marcadas, desmarcadas e enviadas sem recorrência", { skip: !chromePath }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture("bookingUx");
  try {
    await waitFor("document.querySelector('select')?.options.length > 1");
    await evaluate("adminTest.select('Turma', '20')");
    const before = await evaluate("[...document.querySelectorAll('p[role=status]')].find(p=>p.textContent.startsWith('Datas selecionadas')).textContent");
    await evaluate("document.querySelector('button[aria-label=\"Próxima semana\"]').click()");
    await evaluate("document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("[...document.querySelectorAll('p[role=status]')].find(p=>p.textContent.startsWith('Datas selecionadas')).textContent"), before);
    await evaluate("document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("adminTest.click('Substituir datas')");
    const freeDay = "document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed=false]:not([disabled])')";
    await evaluate(`${freeDay}.click()`);
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Calendário semanal\"] [aria-pressed=true]').length"), 2);
    await evaluate("document.querySelectorAll('[aria-label=\"Calendário semanal\"] [aria-pressed=true]')[1].click()");
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Calendário semanal\"] [aria-pressed=true]').length"), 1);
    await evaluate(`${freeDay}.click()`);
    await evaluate("document.querySelector('form').requestSubmit()");
    await waitFor("adminTest.requests.length === 1");
    const payload = await evaluate<{ recurrence: string; repeatUntil: string; weekdaysMask: number; startsAt: string }>("adminTest.requests[0]");
    assert.equal(payload.recurrence, "Nenhuma");
    assert.equal(payload.weekdaysMask.toString(2).replaceAll("0", "").length, 2);
    assert.ok(payload.repeatUntil >= payload.startsAt.slice(0, 10));
    assert.deepEqual(await evaluate("({ turma: adminTest.requests[0].classGroupId, uc: adminTest.requests[0].curricularUnitId, capacidade: adminTest.requests[0].curricularCapabilityId })"),
      { turma: 20, uc: 40, capacidade: null });
  } finally { await close(); }
});

test("reserva: turno, calendários, recursos e modal móvel", { skip: !chromePath }, async () => {
  const browser = await openAdminFixture("bookingUx");
  const { evaluate, waitFor, command } = browser;
  try {
    await waitFor("document.querySelector('select')?.options.length > 1");
    await evaluate("adminTest.select('Turma', '20')");
    await waitFor("document.body.innerText.includes('Alterar turno')");
    await evaluate("adminTest.click('Alterar turno')");
    await waitFor("document.querySelector('label:has(select) span') && [...document.querySelectorAll('label')].find(x => x.querySelector('span')?.textContent === 'Turno completo')?.querySelector('select')?.value === '1'");
    await evaluate("adminTest.select('Turno completo', '2')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.match(await evaluate<string>("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText"), /está cadastrada no turno da manhã/);
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(x => x.querySelector('span')?.textContent === 'Turno completo')?.querySelector('select')?.value"), "1");
    await evaluate("adminTest.select('Turno completo', '2')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("adminTest.click('Confirmar alteração')");
    await waitFor("document.body.innerText.includes('13:00–17:00 · Exceção')");
    await evaluate("adminTest.click('Alterar turno')");
    await evaluate("adminTest.select('Turno completo', '1')");
    await waitFor("document.body.innerText.includes('08:00–12:00') && !document.body.innerText.includes('17:00 · Exceção')");
    assert.equal(await evaluate<number>("document.querySelectorAll('[aria-label^=\"Semana anterior\"]').length"), 1);
    const firstWeek = await evaluate<string>("document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed]')?.getAttribute('aria-label') ?? ''");
    await evaluate("document.querySelector('button[aria-label=\"Próxima semana\"]')?.click()");
    assert.notEqual(await evaluate<string>("document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed]')?.getAttribute('aria-label') ?? ''"), firstWeek);
    await evaluate("document.querySelector('[aria-label=\"Calendário semanal\"] button[aria-pressed]')?.click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("adminTest.click('Substituir datas')");
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Calendário semanal\"] button[aria-pressed=\"true\"]').length"), 1);
    await evaluate("[...document.querySelectorAll('label')].find(x => x.textContent?.includes('Repetir semanalmente'))?.querySelector('input')?.click()");
    const originalUntil = await evaluate<string>("document.querySelector('button[aria-haspopup=dialog]')?.textContent ?? ''");
    await evaluate("const trigger = document.querySelector('button[aria-haspopup=dialog]'); trigger?.focus(); trigger?.click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button[aria-label=\"Próximo mês\"]')?.click()");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button:not([disabled])[aria-pressed=\"false\"]')?.click()");
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate<string>("document.querySelector('button[aria-haspopup=dialog]')?.textContent ?? ''"), originalUntil);
    await waitFor("document.activeElement === document.querySelector('button[aria-haspopup=dialog]')");
    await evaluate("document.querySelector('button[aria-haspopup=dialog]')?.click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button:not([disabled])[aria-pressed=\"false\"]')?.click()");
    await evaluate("adminTest.click('Aplicar data')");
    assert.notEqual(await evaluate<string>("document.querySelector('button[aria-haspopup=dialog]')?.textContent ?? ''"), originalUntil);
    await evaluate("[...document.querySelectorAll('summary')].find(item => item.textContent === 'Editar recursos').parentElement.open = true");
    await evaluate("adminTest.click('Adicionar software')");
    await evaluate("adminTest.select('Software do catálogo', '1')");
    await waitFor("!!document.querySelector('button[aria-label=\"Remover CAD\"]')");
    await evaluate("document.querySelector('form')?.requestSubmit()");
    await waitFor("adminTest.requests.length === 1");
    assert.deepEqual(await evaluate("({ ids: adminTest.requests[0].softwareIds, ram: adminTest.requests[0].minRamGb })"), { ids: [1], ram: 0 });
    await evaluate("document.querySelector('button[aria-label=\"Remover CAD\"]')?.click()");
    await evaluate("document.querySelector('form')?.requestSubmit()");
    await waitFor("adminTest.requests.length === 2");
    assert.equal(await evaluate("adminTest.requests[1].minRamGb"), 0);
    await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 640, deviceScaleFactor: 1, mobile: true });
    const geometry = await evaluate<{ scroll: boolean; header: number; footer: number }>(`(() => {
      const dialog = document.querySelector('[role=dialog]'); const body = dialog.querySelector('.modal-scroll');
      body.scrollTop = body.scrollHeight;
      return { scroll: body.scrollHeight > body.clientHeight, header: dialog.querySelector('h2').getBoundingClientRect().top,
        footer: dialog.querySelector('button[type=submit]').getBoundingClientRect().bottom };
    })()`);
    assert.equal(geometry.scroll, true);
    assert.ok(geometry.header >= 0 && geometry.footer <= 640);
    const themeColors = await evaluate<{ light: string; dark: string; fits: boolean }>(`(() => {
      document.documentElement.dataset.theme = 'light';
      const light = getComputedStyle(document.querySelector('.app-workspace')).color;
      document.documentElement.dataset.theme = 'dark';
      const dark = getComputedStyle(document.querySelector('.app-workspace')).color;
      return { light, dark, fits: document.documentElement.scrollWidth <= innerWidth };
    })()`);
    assert.notEqual(themeColors.light, themeColors.dark);
    assert.equal(themeColors.fits, true);
    await evaluate("[...document.querySelectorAll('label')].find(x => x.textContent?.includes('Vincular ao planejamento pedagógico'))?.querySelector('input')?.click()");
    await waitFor("[...document.querySelectorAll('label')].some(x => x.querySelector('span')?.textContent === 'Turma')");
    await evaluate("adminTest.select('Turma', '20')");
    await evaluate("adminTest.select('Unidade curricular', '40')");
    await evaluate("adminTest.select('Capacidade (opcional)', '50')");
    await evaluate("adminTest.click('Alterar turno')");
    await waitFor("[...document.querySelectorAll('label')].find(x => x.querySelector('span')?.textContent === 'Turno completo')?.querySelector('select')?.value === '1'");
    await evaluate("adminTest.select('Turno completo', '2')");
    await waitFor("document.querySelector('[role=alert]')?.textContent.includes('Exceção de turno')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(x => x.querySelector('span')?.textContent === 'Turno completo')?.querySelector('select')?.value"), "1");
    assert.match(await evaluate<string>("document.querySelector('[role=alert]')?.textContent ?? ''"), /Exceção de turno/);
    await evaluate("document.querySelector('form')?.requestSubmit()");
    await waitFor("adminTest.requests.length === 3");
    assert.deepEqual(await evaluate("({ ram: adminTest.requests[2].minRamGb, capacity: adminTest.requests[2].curricularCapabilityId })"), { ram: 0, capacity: 50 });
  } finally { await browser.close(); }
});
