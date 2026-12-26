import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("módulo abre em modal, valida campos e preserva erros e salvamento no curso", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-module-modal-"));
  const path = "/api/courses/1/modules";
  try {
    await evaluate("adminTest.reset('catalog')");
    await waitFor("document.body.innerText.includes('Ver módulos')");
    await evaluate("adminTest.click('Ver módulos')");
    await waitFor("document.body.innerText.includes('Módulo sintético')");
    await evaluate("adminTest.click('Novo módulo')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('[role=dialog] input')"), true);
    assert.equal(await evaluate("document.body.innerText.includes('Os dados permanecem vinculados')"), false);
    await evaluate("adminTest.click('Salvar módulo')");
    assert.equal(await evaluate("adminTest.calls.some(c => c.method === 'POST')"), false);
    for (const width of [375, 1440]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      for (const theme of ['light', 'dark']) {
        await evaluate(`document.documentElement.dataset.theme='${theme}'`);
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
        const screenshot = await command("Page.captureScreenshot", { format: 'png' }) as { data: string };
        await writeFile(join(screenshots, `${width}-${theme}.png`), Buffer.from(screenshot.data, 'base64'));
      }
    }
    await evaluate("adminTest.input('Nome','Módulo novo'); adminTest.click('Salvar módulo')");
    await waitFor(`adminTest.pending.some(p => p.path === '${path}' && p.method === 'POST')`);
    assert.deepEqual(await evaluate(`adminTest.pending.find(p => p.path === '${path}').body`), { name: 'Módulo novo' });
    await evaluate(`adminTest.reply('${path}', {title:'Ordem já cadastrada'}, 400)`);
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Ordem já cadastrada')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input').value"), 'Módulo novo');
    await evaluate("adminTest.click('Salvar módulo')");
    await waitFor(`adminTest.pending.some(p => p.path === '${path}')`);
    await evaluate(`adminTest.catalog['${path}'].push({id:3,courseId:1,name:'Módulo novo',order:3}); adminTest.reply('${path}', {}, 201)`);
    await waitFor("!document.querySelector('[role=dialog]') && document.body.innerText.includes('Cadastro realizado.')");
    await waitFor("document.body.innerText.includes('Módulo novo') && [...document.querySelectorAll('button:not([disabled])')].some(b => b.textContent.trim() === 'Novo módulo')");
    await evaluate("adminTest.click('Novo módulo')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await command('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.activeElement.textContent.includes('Novo módulo')"), true);
    await evaluate("adminTest.reset('catalog', 'Professor')");
    await waitFor("document.body.innerText.includes('Ver módulos')");
    await evaluate("adminTest.click('Ver módulos')");
    await waitFor("document.body.innerText.includes('Módulo sintético')");
    assert.equal(await evaluate("document.body.innerText.includes('Novo módulo')"), false);
    console.log(`Capturas do modal de módulo: ${screenshots}`);
  } finally { await close(); }
});
