import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("sino abre notificações sem navegar e preserva ações, teclado e temas", { skip: !chromePath, timeout: 90000 }, async () => {
  const browser = await openAdminFixture("appShell");
  const { evaluate, waitFor, command } = browser;
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-notification-popover-"));
  try {
    await evaluate(`(() => {
      const original = window.fetch;
      window.notificationTest = { rows: [], calls: [], fail: false };
      window.fetch = async (input, init) => {
        const path = String(input), data = window.notificationTest;
        if (path.startsWith('/api/notifications')) {
          data.calls.push(path);
          if (path.endsWith('/unread-count')) return new Response(JSON.stringify({count: data.rows.filter(row => !row.readAtUtc).length}));
          if (path === '/api/notifications') return data.fail ? new Response(JSON.stringify({error:'Falha sintética'}), {status:500}) : new Response(JSON.stringify(data.rows));
          if (path.endsWith('/read-all')) data.rows.forEach(row => row.readAtUtc = '2027-03-15T13:00:00Z');
          else { const row = data.rows.find(row => row.id === Number(path.split('/')[3])); if (row) row.readAtUtc = '2027-03-15T13:00:00Z'; }
          return new Response('{}');
        }
        if (path === '/api/audit/Booking/7') return new Response(JSON.stringify([{id:1,action:'Consulta sintética',actorName:'Coordenação',createdAtUtc:'2027-03-15T12:00:00Z',beforeJson:null,afterJson:null,reason:null}]));
        return original(input, init);
      };
    })()`);
    const open = async () => {
      await evaluate("document.querySelector('button[title=\"Notificações\"]').click()");
      await waitFor("!!document.querySelector('[role=dialog][aria-labelledby]')");
    };
    for (const role of ["Admin", "Professor"]) {
      await evaluate(`shellTest.reset('${role}'); notificationTest.rows = [
        {id:1,subject:'Reserva alterada',message:'A sala foi atualizada.',actorName:'Coordenação',createdAtUtc:'2027-03-15T12:00:00Z',readAtUtc:null,relatedType:'Booking',relatedId:7},
        {id:2,subject:'Segundo aviso',message:'Confira o planejamento.',actorName:'Coordenação',createdAtUtc:'2027-03-15T12:00:00Z',readAtUtc:null,relatedType:null,relatedId:null}
      ]; notificationTest.fail = false;`);
      await waitFor("!!document.querySelector('button[title=\"Notificações\"]')");
      await evaluate("window.dispatchEvent(new Event('salagest:notifications-changed'))");
      await waitFor("document.querySelector('button[title=\"Notificações\"]').getAttribute('aria-label').includes('2 não lidas')");
      assert.equal(await evaluate("[...document.querySelectorAll('aside button')].some(button => button.innerText.trim() === 'Notificações')"), false);
      const main = await evaluate("document.querySelector('main').innerText");
      await open();
      await waitFor("document.querySelector('[role=dialog]').innerText.includes('Reserva alterada')");
      assert.equal(await evaluate("document.querySelector('main').innerText"), main);
      assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), "Fechar notificações");
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Ver histórico').click()");
      await waitFor("document.querySelector('[role=dialog]').innerText.includes('Consulta sintética')");
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].some(button => button.textContent === 'Abrir reserva')"), true);
      for (const theme of ["light", "dark"]) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        for (const [name, width, height] of [["desktop", 1440, 900], ["mobile", 375, 812]] as const) {
          await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
          assert.equal(await evaluate("(() => { const rect = document.querySelector('[role=dialog]').getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight; })()"), true);
          assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
          const capture = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
          await writeFile(join(screenshots, `${role}-${theme}-${name}.png`), Buffer.from(capture.data, "base64"));
        }
        const contrast = await evaluate<number>(`(() => {
          const style = getComputedStyle(document.querySelector('[role=dialog]'));
          const light = color => { const rgb = color.match(/\\d+/g).slice(0,3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4; }); return rgb[0]*.2126 + rgb[1]*.7152 + rgb[2]*.0722; };
          const a = light(style.color), b = light(style.backgroundColor); return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        })()`);
        assert.ok(contrast >= 4.5, `${role}/${theme}: contraste ${contrast}`);
      }
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Lida').click()");
      await waitFor("document.querySelector('button[title=\"Notificações\"]').getAttribute('aria-label').includes('1 não lidas')");
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent.includes('Marcar todas')).click()");
      await waitFor("!document.querySelector('button[title=\"Notificações\"] span')");
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Não lida')"), false);
      await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(await evaluate("document.activeElement.title"), "Notificações");
      await open();
      await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}))");
      await waitFor("!document.querySelector('[role=dialog]')");
      await evaluate("notificationTest.fail = true");
      await open();
      await waitFor("document.querySelector('[role=dialog]').innerText.includes('Tentar novamente')");
      await evaluate("notificationTest.fail = false; notificationTest.rows = []; [...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Tentar novamente').click()");
      await waitFor("document.querySelector('[role=dialog]').innerText.includes('Sem notificações')");
      await evaluate("document.querySelector('button[aria-label=\"Fechar notificações\"]').click()");
      await evaluate("notificationTest.rows = [{id:3,subject:'Abrir registro',message:'Reserva relacionada',actorName:'Coordenação',createdAtUtc:'2027-03-15T12:00:00Z',readAtUtc:null,relatedType:'Booking',relatedId:7}]");
      await open();
      await waitFor("document.querySelector('[role=dialog]').innerText.includes('Abrir reserva')");
      const previousPage = await evaluate("document.querySelector('main').innerText");
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Abrir reserva').click()");
      await waitFor("!document.querySelector('[role=dialog]')");
      assert.notEqual(await evaluate("document.querySelector('main').innerText"), previousPage);
    }
    console.log(`Capturas das notificações: ${screenshots}`);
  } finally { await browser.close(); }
});
