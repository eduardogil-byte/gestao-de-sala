import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";
import { semesterReport } from "./helpers/occupancyReport.ts";

test("barra por turno fica visível e os dados do ambiente permanecem nos detalhes", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    const room = { ...semesterReport.rooms[0], roomId: 10, capacityHours: 600, physicalOccupiedHours: 552,
      occupiedWithinCapacityHours: 552, availableHours: 48, occupancyPercent: 92, daysWithOccupations: 50,
      eligibleDays: 50, unoccupiedDays: 0, occupiedEligibleDays: 50, unoccupiedSlots: 12,
      shifts: semesterReport.rooms[0].shifts.map(shift => ({ ...shift, capacityHours: 200, occupiedHours: 184, availableHours: 16, occupancyPercent: 92 })) };
    const report = { ...semesterReport, rooms: [room] };
    await evaluate(`adminTest.reset("dashboard-full", "Admin", ${JSON.stringify({ "/api/occupancy-indicators/semesters/1": report })})`);
    await waitFor('!!document.querySelector("article [role=group]")');
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      for (const width of [375, 1366]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        assert.equal(await evaluate('document.querySelector("article [role=group]").closest("details") === null'), true);
        assert.equal(await evaluate('document.querySelectorAll("article [role=group]").length'), 1);
        assert.equal(await evaluate('document.querySelectorAll("article [role=group] > *").length'), 4);
        assert.match(await evaluate<string>('document.querySelector("article").innerText'), /Manhã:.*184 h/);
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
      }
    }
    await command("Emulation.setFocusEmulationEnabled", { enabled: true });
    await evaluate('document.querySelector("article [role=group] button").focus()');
    await waitFor('!!document.querySelector("[role=tooltip]")');
    const gap = 'document.querySelector("article [role=group]").getBoundingClientRect().top - document.querySelector("[role=tooltip]").getBoundingClientRect().bottom';
    assert.equal(await evaluate(gap), 12);
    await evaluate('document.querySelector("article ul button").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))');
    assert.equal(await evaluate(gap), 12);
    assert.match(await evaluate<string>('document.querySelector("[role=tooltip]").innerText'), /Manhã · Ocupação: 92%/);
    assert.match(await evaluate<string>('document.querySelector("[role=tooltip]").innerText'), /184 h ocupadas · 16 h disponíveis/);
    await evaluate('document.querySelector("article [role=group] button").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
    await waitFor('!document.querySelector("[role=tooltip]")');
    await evaluate('document.querySelector("article summary").click()');
    const text = await evaluate<string>('document.querySelector("article details").innerText');
    assert.doesNotMatch(text, /Taxa individual|184 h ocupadas/);
    for (const expected of ["Horas ocupadas na capacidade: 552 h / 600 h", "Registros físicos: 552 h", "Disponíveis: 48 h", "Dias com ocupações: 50", "Dias possíveis: 50", "Dias livres: 0", "Dias ocupados elegíveis: 50", "Turnos livres: 12"]) assert.ok(text.includes(expected), expected);
  } finally { await close(); }
});

test("painel simples mantém filtros, detalhes e comparação nos dois temas e tamanhos", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate('adminTest.reset("dashboard-full")');
    await waitFor('!!document.querySelector("[aria-label=\\"Resumo do semestre\\"]")');
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      for (const width of [375, 1366]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, `${theme}/${width}`);
        assert.equal(await evaluate('document.querySelectorAll("main section[aria-label=\\"Resumo do semestre\\"] .card").length'), 3);
        assert.equal(await evaluate('document.querySelectorAll("details[open]").length'), 0);
        assert.equal(await evaluate('document.body.innerText.includes("Dias-ambiente")'), false);
        assert.equal(await evaluate('document.body.innerText.includes("Analisar oportunidades")'), false);
      }
    }
    await evaluate(`(() => {
      const field = [...document.querySelectorAll('select')].find(el => [...el.options].some(option => option.text === 'Todos'));
      field.value = '10'; field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor('adminTest.calls.some(call => call.path === "/api/occupancy-indicators/semesters/1?roomId=10")');
    await waitFor('!!document.querySelector("[aria-label=\\"Resumo do semestre\\"]")');
    await evaluate("adminTest.click('Comparar semestres')");
    await waitFor('!!document.querySelector("[role=dialog]")');
    await evaluate("adminTest.select('Comparar com', '2')");
    await waitFor('document.querySelector("[role=dialog]").innerText.includes("Comparação entre semestres")');
    assert.equal(await evaluate('document.querySelector("[role=dialog] select").value'), "2");
  } finally { await close(); }
});
