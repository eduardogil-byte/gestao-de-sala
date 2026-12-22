import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("escolha de sala do planejamento: avisos, filtros, teclado e temas", {skip:!chromePath}, async () => {
  const {evaluate,waitFor,command,close} = await openAdminFixture("planningRoomPicker");
  const cards = "[...document.querySelectorAll('[role=dialog] button[aria-pressed]')]";
  try {
    await waitFor(`${cards}.length===3`);
    assert.deepEqual(await evaluate(`${cards}.map(b=>b.querySelector('span').textContent)`),
      ['LAB-01 · Sala livre','LAB-02 · Sala com aviso','Sala ocupada']);
    assert.equal(await evaluate(`${cards}[2].disabled`),true);
    await evaluate(`${cards}[2].click()`);
    assert.equal(await evaluate("document.querySelector('[role=status]').textContent"),'Nenhuma sala escolhida');
    assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Filtros de salas\"]')"),false);
    assert.equal(await evaluate(`${cards}[1].textContent.includes('Usar esta sala')`),true);
    assert.equal(await evaluate(`${cards}[1].textContent.includes('Faltam 5 computadores')`),true);
    await evaluate("[...document.querySelectorAll('[role=dialog] summary')].find(s=>s.textContent==='Ver detalhes').click()");
    assert.equal(await evaluate("document.querySelector('[role=dialog] details[open]').textContent.includes('Projetor não informado')"),true);

    for (const theme of ['light','dark']) for (const [width,height] of [[375,812],[1366,900],[812,375]]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});
      await evaluate("new Promise(resolve=>setTimeout(resolve,200))");
      assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1 && [...document.querySelectorAll('[role=dialog]')].every(d=>d.scrollWidth<=d.clientWidth+1)"),true);
      const contrast = await evaluate<number>(`(() => {
        const card=document.querySelector('[role=dialog] button[aria-pressed]');
        const luminance=color=>{const rgb=color.match(/\\d+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
        const a=luminance(getComputedStyle(card.querySelector('span')).color),b=luminance(getComputedStyle(card.parentElement).backgroundColor);
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      })()`);
      assert.ok(contrast>=4.5,`${theme}/${width}: contraste ${contrast}`);
      const folder=process.env.SALAGEST_ROOM_PICKER_CAPTURES;
      if (folder) {
        await mkdir(folder,{recursive:true});
        const shot=await command('Page.captureScreenshot',{format:'png'});
        await writeFile(`${folder}/planning-${theme}-${width}.png`,Buffer.from(shot.data,'base64'));
      }
    }

    await evaluate("document.querySelector('[role=dialog] button[aria-expanded=false]').click()");
    await waitFor("!!document.querySelector('[aria-label=\"Filtros de salas\"]')");
    await evaluate("document.querySelector('[aria-label=\"Filtros de salas\"] input[type=checkbox]').click()");
    await waitFor(`${cards}.length===2`);
    await evaluate("document.querySelectorAll('[aria-label=\"Filtros de salas\"] input[type=checkbox]')[1].click()");
    await waitFor(`${cards}.length===1 && ${cards}[0].textContent.includes('Sala livre')`);
    await evaluate("document.querySelectorAll('[aria-label=\"Filtros de salas\"] input[type=checkbox]')[1].click()");
    await waitFor(`${cards}.length===2`);
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor("!document.querySelector('[aria-label=\"Filtros de salas\"]')");
    assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"),true);
    await evaluate(`(() => {const input=document.querySelector('[role=dialog] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'inexistente');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await waitFor(`${cards}.length===0`);
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Limpar filtros').click()");
    await waitFor(`${cards}.length===3`);
    await evaluate(`${cards}[1].focus()`);
    await command('Page.bringToFront');
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('[role=status]').textContent"),'Sala 2 escolhida');
    await evaluate("document.querySelector('button').click()");
    await waitFor("document.querySelector('button[aria-pressed=true]')?.textContent.includes('Selecionada')");
  } finally {await close();}
});
