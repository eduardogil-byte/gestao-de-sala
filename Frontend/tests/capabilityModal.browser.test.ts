import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("catálogo separa turno da turma e cadastra capacidades em modal com conteúdos opcionais", {skip:!chromePath, timeout:60000}, async () => {
  const {evaluate, waitFor, command, close} = await openAdminFixture("adminIntegrations");
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-capability-modal-"));
  const path = "/api/courses/1/modules/2/curricular-units/3/capabilities";
  try {
    await evaluate("adminTest.reset('catalog')");
    await waitFor("document.body.innerText.includes('Ver módulos')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Editar curso')");
    await command('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await evaluate("adminTest.click('Ver módulos')");
    await waitFor("document.body.innerText.includes('Módulo sintético')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Editar módulo')");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Ordem')"), false);
    await command('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await evaluate("adminTest.click('Ver UCs')");
    await waitFor("document.body.innerText.includes('UC sintética')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Editar unidade curricular')");
    await command('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await evaluate("adminTest.click('Ver capacidades')");
    await waitFor("document.body.innerText.includes('Capacidade sintética') && document.querySelector('[aria-label=\"Resumo da carga horária\"]')?.textContent.includes('8 h')");
    assert.equal(await evaluate("adminTest.calls.some(c => c.path.endsWith('/workload-summary'))"), true);
    for (const text of ['Turno cadastrado','Horas por turno para estimar encontros','Encontros estimados'])
      assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`), false);
    await evaluate("adminTest.click('Nova capacidade')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Cadastrar capacidade')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('[role=dialog] input')"), true);
    assert.equal(await evaluate("document.querySelector('[role=dialog] textarea').required"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Ordem')"), false);
    assert.equal(await evaluate("document.querySelector('[role=dialog] input[inputmode=decimal]').placeholder"), 'Ex.: 12');
    for (const width of [375,1440]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      for (const theme of ['light','dark']) {
        await evaluate(`document.documentElement.dataset.theme='${theme}'`);
        await new Promise(resolve => setTimeout(resolve,300));
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
        const screenshot = await command('Page.captureScreenshot',{format:'png'}) as {data:string};
        await writeFile(join(screenshots,`${width}-${theme}.png`),Buffer.from(screenshot.data,'base64'));
      }
    }
    await evaluate("adminTest.input('Descrição','Nova capacidade'); adminTest.input('Carga horária necessária','0'); adminTest.click('Salvar capacidade')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('maiores que zero')");
    assert.equal(await evaluate("adminTest.calls.some(c => c.method === 'POST')"), false);
    await evaluate("adminTest.input('Carga horária necessária','4'); adminTest.click('Salvar capacidade')");
    await waitFor(`adminTest.pending.some(p => p.path === '${path}')`);
    assert.deepEqual(await evaluate(`adminTest.pending.find(p => p.path === '${path}').body`), {description:'Nova capacidade',contents:'',requiredHours:4});
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"), true);
    await evaluate(`adminTest.catalog['${path}'].push({id:5,curricularUnitId:3,description:'Nova capacidade',contents:'',requiredHours:4,order:2}); adminTest.reply('${path}',{id:5},201)`);
    await waitFor("!document.querySelector('[role=dialog]') && document.body.innerText.includes('Cadastro realizado.')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Editar capacidade')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input').value"),'Capacidade sintética');
    await evaluate("adminTest.input('Descrição','Capacidade revisada'); adminTest.click('Salvar capacidade')");
    await waitFor(`adminTest.pending.some(p => p.path === '${path}/4')`);
    const body = await evaluate<Record<string,unknown>>(`adminTest.pending.find(p => p.path === '${path}/4').body`);
    assert.equal(Object.hasOwn(body,'order'),false);
    await evaluate(`adminTest.reply('${path}/4',null,204)`);
    await waitFor("!document.querySelector('[role=dialog]')");
    console.log(`Capturas de capacidades: ${screenshots}`);
  } finally {await close();}
});
