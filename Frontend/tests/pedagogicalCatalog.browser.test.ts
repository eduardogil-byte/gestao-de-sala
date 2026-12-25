import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("cadastro de UC aceita carga opcional e rejeita horas inválidas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  try {
    await evaluate("adminTest.reset('catalog')");
    await waitFor("document.body.textContent.includes('Ver módulos')");
    await evaluate("adminTest.click('Ver módulos')");
    await waitFor("document.body.textContent.includes('Ver UCs')");
    await evaluate("adminTest.click('Ver UCs')");
    await waitFor("document.body.textContent.includes('Nova unidade curricular')");
    await evaluate("adminTest.click('Nova unidade curricular')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    const label = 'Carga horária prevista (h, opcional)';
    for (const theme of ['light','dark']) for (const width of [375,1280]) {
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] label')].find(l=>l.textContent.includes('Carga horária prevista')).querySelector('input').required"),false);
    }
    await evaluate("adminTest.input('Nome','UC sem carga'); adminTest.click('Salvar unidade curricular')");
    const path = '/api/courses/1/modules/2/curricular-units';
    await waitFor(`adminTest.pending.some(r=>r.path==='${path}')`);
    assert.equal(await evaluate(`adminTest.pending.find(r=>r.path==='${path}').body.plannedHours`),null);
    await evaluate(`adminTest.reply('${path}',{},201)`);
    await waitFor("!document.querySelector('[role=dialog]')");
    await waitFor("document.body.innerText.includes('Nova unidade curricular')");
    await evaluate("adminTest.click('Nova unidade curricular')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate(`adminTest.input('Nome','UC com carga'); adminTest.input('${label}','0'); adminTest.click('Salvar unidade curricular')`);
    await waitFor("!!document.querySelector('[aria-invalid=true]')");
    assert.equal(await evaluate("adminTest.pending.length"),0);
    await evaluate(`adminTest.input('${label}','80,5'); adminTest.click('Salvar unidade curricular')`);
    await waitFor(`adminTest.pending.some(r=>r.path==='${path}')`);
    assert.equal(await evaluate(`adminTest.pending.find(r=>r.path==='${path}').body.plannedHours`),80.5);
    await evaluate(`adminTest.reply('${path}',{},201)`);
    await waitFor("!document.querySelector('[role=dialog]')");
  } finally { await close(); }
});

test("catálogo preserva contexto, rascunhos, validações e permissões", { skip: !chromePath, timeout: 90000 }, async (t) => {
  const { evaluate, waitFor, command, close } = await openAdminFixture("adminIntegrations");
  const click = (text: string) => evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); button.focus(); button.click(); })()`);
  const reset = async (role = "Admin") => {
    await evaluate(`adminTest.reset('catalog', ${JSON.stringify(role)})`);
    await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Ver módulos')");
  };
  const capabilities = async () => {
    await click("Ver módulos");
    await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Ver UCs')");
    await click("Ver UCs");
    await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Ver capacidades')");
    await click("Ver capacidades");
    await waitFor("document.body.innerText.includes('Capacidade sintética')");
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  };
  const escape = async () => {
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  };
  try {
    await t.test("retorno restaura busca; histórico e link direto restauram os ancestrais", async () => {
      await reset();
      await evaluate("adminTest.input('Buscar curso', 'Curso')");
      await capabilities();
      assert.equal(await evaluate("new URLSearchParams(location.search).get('catalog')"), "1/2/3");
      await evaluate("history.back()");
      await waitFor("document.querySelector('h1')?.textContent === 'Unidades curriculares'");
      await click("Voltar aos módulos");
      await waitFor("document.querySelector('h1')?.textContent === 'Módulos'");
      await click("Voltar aos cursos");
      await waitFor("!!document.querySelector('input[type=search]')");
      assert.equal(await evaluate("document.querySelector('input[type=search]').value"), "Curso");
      await evaluate("history.pushState(null, '', '?catalog=1/2/3'); dispatchEvent(new PopStateEvent('popstate'))");
      await waitFor("document.body.innerText.includes('Capacidade sintética')");
      assert.equal(await evaluate("document.querySelector('nav[aria-label=\"Caminho no catálogo\"]').innerText.includes('Módulo sintético')"), true);
      await evaluate("dispatchEvent(new PopStateEvent('popstate'))");
      assert.equal(await evaluate("document.body.innerText.includes('Carregando dados...')"), false);
    });

    await t.test("voltar a uma lista longa restaura a posição de leitura", async () => {
      await command("Emulation.setDeviceMetricsOverride", { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
      await evaluate(`adminTest.reset('catalog', 'Admin', {'/api/courses': [...Array.from({length:30}, (_,i)=>({id:i+10,name:'Curso de demonstração '+i,code:'C'+i,active:true})),{id:1,name:'Curso sintético',code:'C',active:true}]})`);
      await waitFor("document.body.innerText.includes('Curso de demonstração 29')");
      await evaluate("window.scrollTo(0, document.body.scrollHeight)");
      const top = await evaluate<number>("window.scrollY");
      await click("Curso sintético");
      await waitFor("document.querySelector('h1')?.textContent === 'Módulos'");
      await click("Voltar aos cursos");
      await waitFor(`Math.abs(window.scrollY - ${top}) < 3`);
      assert.ok(top > 900);
      await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    });

    await t.test("CH inválida não grava; erro da API e cancelamento preservam o formulário", async () => {
      await reset(); await capabilities(); await click("Nova capacidade");
      await evaluate("adminTest.input('Descrição', 'Capacidade nova'); adminTest.input('Carga horária necessária', '0'); adminTest.click('Salvar capacidade')");
      await waitFor("!!document.querySelector('input[aria-invalid=true]')");
      assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false);
      assert.equal(await evaluate("document.activeElement.getAttribute('aria-invalid')"), "true");
      await evaluate("adminTest.input('Carga horária necessária', '2,5'); adminTest.click('Salvar capacidade')");
      const path = "/api/courses/1/modules/2/curricular-units/3/capabilities";
      await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
      assert.equal(await evaluate(`adminTest.pending.find(r => r.path === '${path}').body.requiredHours`), 2.5);
      await evaluate(`adminTest.reply('${path}', {error:'Descrição repetida'}, 409)`);
      await waitFor("document.body.innerText.includes('Descrição repetida')");
      await escape();
      await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
      await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button.btn-secondary').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
      assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Descrição').querySelector('input').value"), "Capacidade nova");
      await escape(); await click("Descartar alterações");
      await waitFor("!document.querySelector('[role=dialog]')");
      await waitFor("document.activeElement.textContent.trim() === 'Nova capacidade'");
      assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Nova capacidade");
    });

    await t.test("recursos não fecham durante gravação; salvar limpa a proteção de rascunho", async () => {
      await reset(); await capabilities(); await click("Recursos da UC");
      await waitFor("!!document.querySelector('select')");
      await evaluate("adminTest.select('Adicionar recurso do catálogo', '9')");
      await escape();
      await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
      await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).querySelector('button.btn-secondary').click()");
      await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
      await click("Salvar recursos da UC");
      const path = "/api/courses/1/modules/2/curricular-units/3/resources";
      await waitFor(`adminTest.pending.some(r => r.path === '${path}')`);
      await escape();
      assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
      assert.equal(await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click(); !!document.querySelector('[role=dialog]')"), true);
      await evaluate(`adminTest.reply('${path}', null, 204)`);
      await waitFor("document.body.innerText.includes('Recursos da UC salvos')");
      await escape(); await waitFor("!document.querySelector('[role=dialog]')");
    });

    await t.test("softwares exigem quantidade de computadores antes de enviar", async () => {
      await reset(); await capabilities(); await click("Requisitos da capacidade");
      await waitFor("document.body.innerText.includes('Adicionar software')");
      await evaluate("adminTest.click('Adicionar software')");
      await waitFor("document.querySelector('[role=option]')?.textContent === 'CAD'");
      await evaluate("document.querySelector('[role=option]').click()");
      await waitFor("!!document.querySelector('table[aria-label=\"Softwares exigidos\"]')");
      await evaluate("adminTest.click('Salvar requisitos técnicos')");
      assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false);
      assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Computadores necessários (opcional)').querySelector('input').validity.valueMissing"), true);
    });

    await t.test("Professor consulta resumo sem campos de edição nos dois temas e tamanhos", async () => {
      await reset("Professor");
      await evaluate(`adminTest.catalog['/api/courses/1/modules/2/curricular-units/3/capabilities/4/environment-requirements'] = {
        registered: true, roomKind:'Laboratorio', requiresProjector:true, requiredComputers:20, minRamGb:8, computersCritical:true,
        resources:[{name:'Bancada', type:'Equipamento',quantity:2,critical:true}], software:[{softwareId:1,requiredLicenses:20,critical:true}] }`);
      await capabilities(); await click("Requisitos da capacidade");
      await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('CAD · 20 licenças')");
      assert.equal(await evaluate("document.querySelectorAll('[role=dialog] input, [role=dialog] select').length"), 0);
      assert.equal(await evaluate("document.body.innerText.includes('Salvar requisitos técnicos')"), false);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Laboratório')"), false);
      assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Crítico')"), false);
      for (const theme of ["light", "dark"]) for (const width of [375, 1440]) {
        await evaluate(`document.documentElement.dataset.theme='${theme}'`);
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      }
      await escape(); await waitFor("!document.querySelector('[role=dialog]')");
      await command("Emulation.setDeviceMetricsOverride", { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
      assert.equal(await evaluate("[...document.querySelectorAll('p')].find(p=>p.textContent==='Capacidade sintética').getBoundingClientRect().width > innerWidth / 2"), true);
      assert.equal(await evaluate("adminTest.calls.some(r => r.method !== 'GET')"), false);
    });
  } finally { await close(); }
});
