import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("capacidade no modal salva, valida duplicidade e descarta alterações", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const checkComposerHeight = async () => {
    assert.equal(await evaluate(`(() => {
      const card = document.querySelector('.planning-composer');
      const height = card.getBoundingClientRect().height;
      return (innerWidth < 640 || innerHeight <= 700 ? height >= 320 : Math.abs(height - Math.max(320, innerHeight - 410)) < 2)
        && card.scrollWidth <= card.clientWidth + 1;
    })()`), true, 'As etapas se adaptam à tela sem transbordamento horizontal');
  };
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
    await evaluate(`adminTest.reset(); adminTest.catalog['/api/rooms'] = [{id: 2, name: 'Sala B', kind: 'Laboratorio', location: 'Bloco B', seats: 25,
      resources: [{name: 'Projetor', quantity: 1, operationalQuantity: 1}],
      computerGroups: [{quantity: 20, operationalQuantity: 18, ramGb: 16, software: [{name: 'CAD', installedQuantity: 18}]}]}]`);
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
        await checkComposerHeight();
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
    assert.equal(await evaluate("document.querySelector('.planning-capability-resources').open"), true);
    await evaluate("document.querySelector('.planning-capability-resources > summary').click()");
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
    assert.equal(await evaluate("document.querySelector('.planning-capability-modal input[type=text]').value"), 'Capacidade adicional');
    assert.equal(await evaluate("document.querySelector('[role=dialog]').textContent.includes('Editar capacidade')"), true);
    await description('Alteração descartada');
    await evaluate("adminTest.click('Cancelar')");
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability-edit')[1].textContent.includes('Capacidade adicional')"), true);
    for (const theme of ['light', 'dark']) {
      for (const width of [375, 1280]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await evaluate("document.querySelector('.planning-capability-edit').click()");
        await checkComposerHeight();
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
        assert.equal(await evaluate("document.querySelector('.planning-capability-modal input[type=text]').value"), 'Capacidade existente');
        assert.equal(await evaluate("document.activeElement === document.querySelector('.planning-capability-modal input[type=text]')"), true);
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].some(button => button.textContent === 'Salvar capacidade')"), true);
        await evaluate("adminTest.click('Cancelar')");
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
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await checkComposerHeight();
    await reply('/api/semester-plans/1/prepare', { allowed: true,
      warnings: ['Distribuição da UC: 24 de 40 h; confira a diferença antes de publicar.', 'Confira os recursos necessários.'], blocks: [],
      lines: [{ capabilityId: 40, capabilityName: 'Capacidade existente', hours: 8, meetings: 2, isEad: false, flexibleEad: false,
        startDate: '2027-01-04', endDate: '2027-01-11', dates: [{ date: '2027-01-04', hours: 4 }, { date: '2027-01-11', hours: 4 }],
        rooms: [{ id: 1, name: 'Sala A', available: true, classification: 'Compatible', reasons: [] },
          { id: 3, name: 'Sala C', available: false, classification: 'Compatible', reasons: ['04/01: Sala ocupada'] },
          { id: 2, name: 'Sala B', available: true, classification: 'Compatible', reasons: [],
            technicalFindings: [{requirement: 'resource:Projetor', status: 'Met', detail: 'Projetor disponível'}] }] }] });
    await waitFor("!!document.querySelector('.planning-step-title-row button')");
    assert.equal(await evaluate("document.querySelector('.planning-conference').textContent.includes('Distribuição da UC')"), false);
    assert.equal(await evaluate("document.querySelector('.planning-step-context').textContent.includes('Turma') && document.querySelector('.planning-step-context').textContent.includes('UC')"), true);
    await waitFor("document.activeElement === document.querySelector('.planning-step-title')");
    await evaluate("document.querySelector('.planning-step-title-row button').click()");
    await waitFor("!!document.querySelector('[role=tooltip]')");
    assert.equal(await evaluate("document.querySelector('[role=tooltip]').textContent.includes('24 de 40 h') && document.querySelector('[role=tooltip]').textContent.includes('Confira os recursos')"), true);
    for (const theme of ['light', 'dark']) {
      for (const width of [375, 1280]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        assert.equal(await evaluate("document.querySelector('.planning-review-capability').textContent.includes('2 encontros · Seg')"), true);
        assert.equal(await evaluate("document.querySelector('.planning-review-capability-dates').textContent.trim()"), '04/01/2027 a 11/01/2027');
        assert.equal(await evaluate(`(() => {
          const card = document.querySelector('.planning-review-capability');
          const meta = card.querySelector('.planning-review-capability-meta').getBoundingClientRect();
          const dates = card.querySelector('.planning-review-capability-dates').getBoundingClientRect();
          return dates.top >= meta.bottom && card.scrollWidth <= card.clientWidth;
        })()`), true, `Datas abaixo dos encontros e sem transbordamento em ${theme}/${width}`);
        assert.equal(await evaluate("document.querySelector('.planning-review-capability').querySelector('details') === null"), true);
        await checkComposerHeight();
        await evaluate("document.querySelector('.planning-review-capability-summary').click()");
        assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth"), true);
        await evaluate("document.querySelector('.planning-capability-dates summary').click()");
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.planning-capability-dates li')].map(day => day.textContent)"),
          ['04/01/2027 · 4 h', '11/01/2027 · 4 h']);
        await evaluate("adminTest.click('Fechar')");
      }
    }
    await evaluate("document.querySelector('.planning-review-capability > .course-secondary').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent.includes('Sala B')).click()");
    await waitFor("!!document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')");
    assert.equal(await evaluate("document.querySelector('.planning-review-capability').textContent.includes('Sala B')"), false);
    const details = "document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')";
    assert.match(await evaluate<string>(details + ".innerText"), /Livre em todas as datas/);
    assert.match(await evaluate<string>(details + ".innerText"), /Projetor disponível/);
    await evaluate(details + ".querySelector('details.group summary').click()");
    assert.match(await evaluate<string>(details + ".innerText"), /CAD \(18\)/);
    assert.match(await evaluate<string>(details + ".innerText"), /18 operacionais/);
    for (const theme of ["light", "dark"]) for (const width of [375, 1280]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      assert.equal(await evaluate(`(() => {
        const modal = ${details}.closest('[role=dialog]');
        return modal.scrollWidth <= modal.clientWidth + 1 && modal.querySelector('details.group').open;
      })()`), true, `Detalhes em ${theme}/${width}`);
    }
    await evaluate("adminTest.click('Escolher outra sala')");
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent.includes('Sala C')).click()");
    await waitFor(details + "?.innerText.includes('04/01 · Sala ocupada')");
    assert.equal(await evaluate(details + ".querySelector('.btn-primary').disabled"), true);
    await evaluate("adminTest.click('Escolher outra sala')");
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent.includes('Sala B')).click()");
    await waitFor("!!" + details);
    await evaluate("adminTest.click('Usar esta sala')");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('.planning-review-capability').textContent.includes('Sala B')"), true);
    await evaluate("document.querySelector('.planning-review-capability-summary').click()");
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Escolher sala').click()");
    await waitFor("document.querySelector('[role=dialog] input[type=search]') !== null");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/prepared'))"), false);
  } finally { await close(); }
});
