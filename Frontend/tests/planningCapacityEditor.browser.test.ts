import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("capacidade no modal salva, valida duplicidade e descarta alterações", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const description = (text: string) => evaluate(`(() => {
    const input = document.querySelector('.planning-capability-modal input[type=text]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC', plannedHours: 8,
      weekday: null, isEad: false, capabilities: [{ id: 40, description: 'Capacidade existente', requiredHours: 4 }] }]);
    await waitFor("!!document.querySelector('.planning-class-unit-fields select')");
    for (const theme of ['light', 'dark']) {
      for (const width of [375, 1280]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
        assert.equal(await evaluate(`(() => {
          const card = document.querySelector('.planning-composer').getBoundingClientRect();
          const fields = document.querySelector('.planning-class-unit-fields').getBoundingClientRect();
          const selects = [...document.querySelectorAll('.planning-class-unit-fields select')].map(e => e.getBoundingClientRect());
          const area = document.querySelector('.planning-unit-step').getBoundingClientRect();
          const footer = document.querySelector('.planning-composer-footer').getBoundingClientRect();
          return selects[1].top >= selects[0].bottom && Math.abs(selects[0].left - selects[1].left) < 1
            && fields.left - card.left >= 12 && fields.left - card.left < 50
            && Math.abs((fields.top + fields.bottom - area.top - area.bottom) / 2) < 2
            && footer.top >= fields.bottom && card.bottom - footer.bottom <= 24;
        })()`), true, `Turma/UC e rodapé em ${theme}, ${width}px`);
      }
    }
    await evaluate("adminTest.click('Continuar')");
    assert.equal(await evaluate(`(() => {
      const add = document.querySelector('.planning-add-capability button').getBoundingClientRect();
      const back = document.querySelector('.planning-composer-footer .sgp-actions button').getBoundingClientRect();
      return Math.abs(add.left - back.left) < 1 && back.top >= add.bottom && back.top - add.bottom < 28;
    })()`), true);
    await evaluate("adminTest.click('Nova capacidade')");
    assert.equal(await evaluate(`(() => {
      const input = document.querySelector('.planning-capability-modal input[type=number]');
      input.stepUp();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return input.value;
    })()`), '8');
    assert.equal(await evaluate("document.querySelector('.planning-capability-resources').open"), false);
    await evaluate("document.querySelector('.planning-capability-resources > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-capability-resources').open"), true);
    await description('Capacidade existente');
    await evaluate("adminTest.click('Salvar capacidade')");
    await waitFor("document.querySelector('.planning-capability-modal [role=alert]')?.textContent.includes('já está')");
    await description('Capacidade adicional');
    await evaluate("adminTest.click('Salvar capacidade')");
    await waitFor("document.querySelectorAll('.planning-capability-edit').length === 2");
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit')[1].textContent.includes('Editar')"), false);
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit')[1].textContent.includes('Seg')"), true);
    await evaluate("document.querySelectorAll('.planning-capability-edit')[1].click()");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input') === null"), true);
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Horas planejadas')"), true);
    await evaluate("adminTest.click('Editar')");
    await description('Alteração descartada');
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit')[1].textContent.includes('Capacidade adicional')"), true);
    for (const theme of ['light', 'dark']) {
      for (const width of [375, 1280]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await evaluate("document.querySelector('.planning-capability-edit').click()");
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
        assert.equal(await evaluate("document.querySelector('.planning-capability-context').textContent.includes('Turma') && document.querySelector('.planning-capability-context').textContent.includes('UC')"), true);
        assert.equal(await evaluate("document.querySelector('.planning-capability-facts').textContent.includes('Encontros previstos')"), true);
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].some(button => button.textContent === 'Editar')"), true);
        await evaluate("adminTest.click('Fechar')");
      }
    }
    for (let index = 0; index < 8; index++) {
      await evaluate("adminTest.click('Nova capacidade')");
      await description(`Capacidade extra ${index}`);
      await evaluate("adminTest.click('Salvar capacidade')");
      await waitFor("!document.querySelector('[role=dialog]')");
    }
    assert.equal(await evaluate(`(() => {
      const list = document.querySelector('.planning-capability-list');
      list.scrollTop = list.scrollHeight;
      return list.scrollHeight > list.clientHeight && list.scrollTop > 0;
    })()`), true);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared'))"), false);
  } finally { await close(); }
});
