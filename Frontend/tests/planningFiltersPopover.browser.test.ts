import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("filtros do planejamento usam popover com foco, aplicação e fechamento", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const button = "document.querySelector('.planning-filter-button')";
  try {
    await reply("/api/semester-plans?semesterId=1", [{ id: 1 }]);
    await reply("/api/semester-plans/1", { id: 1, semesterId: 1, revision: 1, proposals: [
      { id: 10, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40, status: "Enviada",
        roomName: "Sala", shiftName: "Manhã", startDate: "2027-01-04", endDate: "2027-01-04" },
    ] });
    await reply("/api/semester-plans/1/history", []);
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await evaluate(`${button}.scrollIntoView({ block: 'center' }); ${button}.click()`);
      await waitFor("!!document.querySelector('#planning-filters-panel')");
      assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 0);
      assert.equal(await evaluate("document.activeElement === document.querySelector('#planning-filters-panel select')"), true);
      assert.equal(await evaluate(`(() => {
        const panel = document.querySelector('#planning-filters-panel');
        const box = panel.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight
          && panel.scrollWidth <= panel.clientWidth;
      })()`), true, `${theme}/${width}`);
      await evaluate("adminTest.select('Situação', 'Rejeitada')");
      await waitFor("document.body.innerText.includes('Nenhum planejamento neste filtro.')");
      assert.equal(await evaluate(`${button}.textContent.includes('1')`), true);
      await evaluate("adminTest.click('Limpar filtros')");
      await waitFor("!document.body.innerText.includes('Nenhum planejamento neste filtro.')");
      await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await waitFor("!document.querySelector('#planning-filters-panel')");
      assert.equal(await evaluate(`document.activeElement === ${button}`), true);
    }
    await evaluate(`${button}.click()`);
    await evaluate("adminTest.click('Concluir')");
    await waitFor("!document.querySelector('#planning-filters-panel')");
    await evaluate(`${button}.click()`);
    await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
    await waitFor("!document.querySelector('#planning-filters-panel')");
    assert.equal(await evaluate("adminTest.calls.some(r => r.method === 'POST')"), false);
  } finally { await close(); }
});
