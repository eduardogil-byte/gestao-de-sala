import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("histórico separa versões substituídas, retiradas e propostas atuais", { skip: !chromePath, timeout: 60000 }, async () => {
  const browser = await openAdminFixture();
  const { evaluate, waitFor, command } = browser;
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  try {
    await waitFor("document.querySelector('select')?.options.length === 3");
    await evaluate("adminTest.select('Semestre', '1')");
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    const proposal = { assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40,
      roomId: 10, roomName: "Laboratório", shiftId: 1, shiftName: "Manhã", startDate: "2027-03-15", endDate: "2027-04-09", workloadHours: 80 };
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [
      { ...proposal, id: 1, status: "Retirada", capabilityName: "Versão antiga" },
      { ...proposal, id: 2, status: "Enviada", capabilityName: "Versão atual" },
      { ...proposal, id: 3, status: "Retirada", capabilityName: "Retirada manual" },
    ] });
    await reply('/api/semester-plans/1/history', [{ id: 1, entityType: "PlanProposal", entityId: "1",
      action: "Substituída", actorName: "Docente", createdAtUtc: "2027-01-01T12:00:00Z" }]);
    await waitFor("document.body.innerText.includes('Versão atual')");
    assert.equal(await evaluate("document.body.innerText.includes('Versão antiga') || document.body.innerText.includes('Retirada manual')"), false);
    assert.equal(await evaluate("document.body.innerText.includes('80 h planejadas')"), true);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => b.textContent === 'Ver histórico')"), false);
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('.planning-proposal-details')");
    for (const theme of ["light", "dark"]) {
      for (const width of [390, 1440]) {
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'; [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ver histórico').focus(); adminTest.click('Ver histórico')`);
        await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('Versão substituída') && [...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('Proposta retirada')"), true);
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('Retirada da publicação')"), false);
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).contains(document.activeElement)"), true);
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.modal-scroll')].at(-1).scrollWidth <= [...document.querySelectorAll('.modal-scroll')].at(-1).clientWidth + 1"), true);
        await mkdir('../.tmp/planning-history', { recursive: true });
        const screenshot = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        await writeFile(`../.tmp/planning-history/${theme}-${width}.png`, Buffer.from(screenshot.data, 'base64'));
        await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
        assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Ver histórico");
      }
    }
    await evaluate("adminTest.reset()");
    await waitFor("document.querySelector('select')?.options.length === 3");
    await evaluate("adminTest.select('Semestre', '1')");
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [{ ...proposal, id: 2, status: 'Enviada', capabilityName: 'Versão atual' }] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent === 'Ver detalhes')");
    await evaluate("adminTest.click('Ver detalhes')");
    await waitFor("!!document.querySelector('.planning-proposal-details')");
    await evaluate("adminTest.click('Ver histórico')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('Nenhuma versão anterior neste semestre.') && [...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('Sem eventos registrados.')"), true);
  } finally { await browser.close(); }
});
