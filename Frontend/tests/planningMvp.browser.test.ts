import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("notificação abre a capacidade no semestre correspondente com foco em Adicionar à UC", { skip: !chromePath, timeout: 30000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  try {
    await evaluate("adminTest.reset('planning', 'Admin', {id: 101, semesterId: 2})");
    await reply("/api/semester-plans?semesterId=2", [{ id: 2 }]);
    await reply("/api/semester-plans/2", { id: 2, semesterId: 2, published: false, revision: 1, proposals: [{
      id: 101, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40, curricularCapabilityId: null,
      capabilityName: "Capacidade solicitada", localCapabilityDescription: "Capacidade solicitada", catalogRequestStatus: "Requested", catalogReviewOnly: true,
      workloadHours: 4, roomId: 10, roomName: "Laboratório", shiftId: 1, shiftName: "Manhã", startDate: "2027-07-05", endDate: "2027-07-05", status: "Rascunho",
      needsStudentComputers: false, softwareIds: [], minTier: "Basico", minRamGb: 0,
    }] });
    await reply("/api/semester-plans/2/history", []);
    await waitFor("document.activeElement?.textContent.trim() === 'Adicionar à UC'");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Selecionar semestre do planejamento\"]').value"), "2");
    assert.equal(await evaluate("document.querySelector('[role=dialog] h2').textContent"), "Capacidade solicitada");
    assert.equal(await evaluate("!![...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Enviar para revisão')"), false);
  } finally { await close(); }
});

test("MVP: capacidade, conferência e envio nos dois temas e em telas pequenas", { skip: !chromePath, timeout: 90000 }, async () => {
  const browser = await openAdminFixture();
  const { evaluate, waitFor, command } = browser;
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-planejamento-mvp-"));
  const reply = async (path: string, body: unknown, status = 200) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)}, ${status})`);
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: false, revision: 1, proposals: [] });
    await evaluate("adminTest.catalog['/api/resource-catalog'] = [{id:9,name:'Projetor cadastrado',active:true}]");
    await reply('/api/semester-plans/1/history', []);
    assert.equal(await evaluate("!!document.querySelector('.planning-composer-shell')"), false);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Criar planejamento'&&!b.disabled)");
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: "Turma sintética", unitName: "UC sintética", plannedHours: 8,
      weekday: null, isEad: false, capabilities: [{ id: 40, description: "Desenvolver a capacidade", requiredHours: 8, remainingHours: 4, resources: [{resourceCatalogItemId:9,quantity:2}] }] }]);
    await waitFor("!!document.querySelector('.planning-composer-shell') && !document.querySelector('.planning-list').open");
    await waitFor("!!document.querySelector('.planning-composer input[type=number]')");
    assert.equal(await evaluate("document.querySelector('.planning-flow-steps [aria-current=step]').textContent.includes('Escolher a UC')"), true);
    assert.equal(await evaluate("document.querySelector('.planning-capability input').getClientRects().length"), 0);
    await evaluate("adminTest.click('Continuar')");
    await waitFor("document.activeElement?.textContent === 'Organizar as aulas'");
    assert.equal(await evaluate("document.querySelector('.planning-composer select').getClientRects().length"), 0);
    await evaluate("adminTest.click('Voltar')");
    await waitFor("document.activeElement?.textContent === 'Escolher a UC'");
    assert.equal(await evaluate("document.querySelector('.planning-composer select').value"), '20');
    await evaluate("adminTest.click('Continuar')");
    assert.equal(await evaluate("document.querySelector('.planning-composer input[type=number]').value"), "8");
    assert.equal(await evaluate("(() => { const input = document.querySelector('.planning-composer input[type=number]'); input.stepUp(); return input.value; })()"), "8.01");
    assert.equal(await evaluate("(() => { const input = document.querySelector('.planning-composer input[type=number]'); input.stepDown(); return input.value; })()"), "8");
    assert.equal(await evaluate("document.querySelector('.planning-composer select').value"), "20");
    await evaluate("document.querySelector('.planning-adjustments > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-resource-details').textContent.includes('2')"), true);
    await evaluate("document.querySelector('.planning-resource-details').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] input').value"), "2");
    await evaluate("(() => {const field=document.querySelector('[role=dialog] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'3'); field.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await evaluate("adminTest.click('Salvar recurso')");
    await waitFor("!document.querySelector('[role=dialog]') && document.querySelector('.planning-resource-details').textContent.includes('3')");
    await evaluate("adminTest.click('Novo recurso')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Cancelar')");
    await evaluate("adminTest.click('Filtros')");
    await waitFor("!!document.querySelector('#planning-filters-panel')");
    await evaluate("adminTest.click('Concluir')");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("document.querySelector('.planning-list').open=false");
    for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate("new Promise(resolve => setTimeout(resolve, 200))");
      await evaluate("window.scrollTo(0,0)");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      assert.equal(await evaluate("document.querySelector('.planning-context').getBoundingClientRect().top < document.querySelector('.planning-composer').getBoundingClientRect().top"), true);
      const shot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(join(screenshots, `formulario-${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
    await evaluate("document.querySelector('.planning-resource .planning-icon-button').click(); [...document.querySelectorAll('.planning-weekday-choices label')].find(label => label.textContent.trim() === 'Qua').querySelector('input').click()");
    await evaluate("adminTest.click('Novo recurso')");
    await waitFor("document.querySelector('[role=dialog] select')?.value === ''");
    await evaluate("adminTest.click('Cancelar')");
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/prepare')");
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepare')).body.lines[0].hours"), 8);
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepare')).body.lines[0].weekdaysMask"), 10);
    assert.deepEqual(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepare')).body.lines[0].resources"), []);
    await reply('/api/semester-plans/1/prepare', { allowed: true, blocks: [], warnings: [], lines: [{ capabilityId: 40, capabilityName: "Desenvolver a capacidade", hours: 8,
      startDate: "2027-01-04", endDate: "2027-01-11", meetings: 2, isEad: false, flexibleEad: false,
      dates: [{ date: "2027-01-04", hours: 4 }, { date: "2027-01-11", hours: 4 }],
      rooms: [{ id: 10, name: "Sala livre", classification: "Incompatible", available: true, reasons: ["Lugares insuficientes"], technicalExceptionAvailable: true },
        { id: 11, name: "Sala ocupada", classification: "Compatible", available: false, reasons: ["Conflito de sala"] }] }] });
    await waitFor("document.querySelector('.planning-flow-steps [aria-current=step]').textContent.includes('Conferir e enviar')");
    await evaluate("adminTest.click('Escolher sala')");
    await waitFor("!!document.querySelector('[role=dialog] button[aria-pressed]')");
    assert.equal(await evaluate("document.querySelector('[role=dialog] button[aria-pressed=true]').innerText.includes('Sala livre')"), true);
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button[aria-pressed]')].find(b=>b.innerText.includes('Sala ocupada')).disabled"), true);
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      for (const [name, width, height] of [["desktop", 1440, 900], ["mobile", 375, 812], ["landscape", 812, 375]] as const) {
        await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 900 });
        await evaluate("new Promise(resolve => setTimeout(resolve, 200))");
        await evaluate("document.querySelector('.planning-composer').scrollIntoView()");
        assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true, `${theme}/${name}: sem rolagem horizontal da página`);
        const result = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        await writeFile(join(screenshots, `${theme}-${name}.png`), Buffer.from(result.data, "base64"));
      }
      const contrast = await evaluate<number>(`(() => {
        const style = getComputedStyle(document.querySelector('[role=dialog] button[aria-pressed=true]'));
        const luminance = color => { const rgb = color.match(/\\d+/g).slice(0,3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return rgb[0]*.2126 + rgb[1]*.7152 + rgb[2]*.0722; };
        const a = luminance(style.color), b = luminance(style.backgroundColor);
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      })()`);
      assert.ok(contrast >= 4.5, `${theme}: contraste do seletor ${contrast}`);
    }
    await evaluate("document.querySelector('[role=dialog] button[aria-label=Fechar]').click()");
    await evaluate("adminTest.click('Enviar para revisão')");
    await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/prepared')");
    assert.deepEqual(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepared')).body.lines[0]"),
      { capabilityId: 40, hours: 8, startDate: '2027-01-01', roomId: 10, needsStudentComputers: false, resources: [], weekdaysMask: 10, useResourceOverrides: true, dates: ['2027-01-04', '2027-01-11'] });
    assert.equal(await evaluate("adminTest.calls.find(r => r.path.endsWith('/prepared')).body.submit"), true);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
    const reasons = ["Capacidade — Sala livre: Lugares insuficientes"];
    await reply('/api/semester-plans/1/prepared', { technicalReasons: reasons }, 409);
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Lugares insuficientes')");
    for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"), true);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshots, `avisos-${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Cancelar').click()");
    await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.planning-composer fieldset').disabled");
    assert.equal(await evaluate("adminTest.calls.filter(r=>r.path.endsWith('/prepared')).length"), 1);
    await evaluate("adminTest.click('Enviar para revisão')");
    await reply('/api/semester-plans/1/prepared', { technicalReasons: reasons }, 409);
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Aceitar avisos e continuar')");
    await waitFor("adminTest.pending.some(r=>r.path.endsWith('/prepared'))");
    assert.deepEqual(await evaluate("adminTest.calls.filter(r=>r.path.endsWith('/prepared')).at(-1).body.acceptedTechnicalReasons"), reasons);
    await reply('/api/semester-plans/1/prepared', { ids: [101] });
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: false, revision: 2, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("document.body.innerText.includes('Enviado para revisão.')");
    console.log(`Capturas MVP: ${screenshots}`);
  } finally { await browser.close(); }
});

test("calendário seleciona datas avulsas e respeita CH, feriados e cancelamento", { skip: !chromePath, timeout: 90000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-dias-planejamento-"));
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: false, revision: 1, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Criar planejamento'&&!b.disabled)");
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: 'Turma', unitName: 'UC', plannedHours: 7,
      weekday: null, isEad: false, pedagogicalHours: 3, capabilities: [{ id: 40, description: 'Capacidade', requiredHours: 7 }] }]);
    await evaluate("adminTest.click('Continuar')");
    await waitFor("document.body.innerText.includes('3 encontros estimados')");
    const suggested = { allowed:true, blocks:[], warnings:[], lines:[{ capabilityId:40, capabilityName:'Capacidade', hours:7,
      startDate:'2027-01-04',endDate:'2027-01-18',meetings:3,isEad:false,flexibleEad:false,
      dates:['2027-01-04','2027-01-11','2027-01-18'].map(date=>({date,hours:3})),rooms:[] }] };
    await reply('/api/semester-plans/1/prepare?includeRooms=false', suggested);
    await waitFor("document.querySelector('.planning-selected-days').innerText.includes('18/01/2027')");
    assert.equal(await evaluate("document.querySelector('.planning-selected-days').innerText.includes('3 encontros')"), true);
    await evaluate("document.querySelector('.planning-adjustments > summary').click(); document.querySelector('.planning-all-dates > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-all-dates').innerText.includes('11/01/2027')"), true);
    await evaluate("document.querySelector('.planning-adjustments > summary').click()");
    assert.equal(await evaluate("document.querySelector('.planning-weekday-settings').tagName==='DIV' && document.querySelector('.planning-weekday-choices').getClientRects().length>0"), true);
    assert.equal(await evaluate("document.querySelector('.grade-filters input[type=date]')===null && !!document.querySelector('.planning-capability input[type=date]')"), true);
    const path = '/api/academic-calendar/preview?semesterId=1&from=2027-01-01&to=2027-06-30&weekdaysMask=62&classGroupId=20&assignmentId=30';
    const calendar = { dates: [
      { date:'2027-01-01', kind:'Holiday', countsAsPresential:false, reason:'Feriado' },
      { date:'2027-01-05', kind:'Presential', countsAsPresential:true, reason:'Dia letivo', unavailable:true, availabilityReason:'O instrutor já possui uma aula ou reserva nesse horário' },
      ...['2027-01-04','2027-01-06','2027-01-11','2027-01-18'].map(date => ({date,kind:'Presential',countsAsPresential:true,reason:'Dia letivo',
        unavailable:date==='2027-01-11',availabilityReason:date==='2027-01-11'?'O instrutor já possui uma aula ou reserva nesse horário':null})),
    ] };
    await evaluate(`adminTest.catalog[${JSON.stringify(path)}]=${JSON.stringify(calendar)}`);
    await evaluate("adminTest.click('Escolher dias')");
    await waitFor("!!document.querySelector('[data-date=\"2027-01-04\"]')");
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-01\"]').disabled"), true);
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-05\"]').disabled"), true);
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-05\"]').getAttribute('aria-label').includes('instrutor')"), true);
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-05\"]').classList.contains('line-through')"), true);
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-04\"]').getAttribute('aria-pressed')"), 'true');
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-11\"]').getAttribute('aria-pressed')"), 'false');
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-11\"]').disabled"), true);
    await evaluate("document.querySelector('[data-date=\"2027-01-11\"]').click()");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Aplicar dias').disabled"), true);
    await evaluate("document.querySelector('[data-date=\"2027-01-06\"]').click()");
    assert.equal(await evaluate("document.querySelector('[data-date=\"2027-01-11\"]').disabled"), true);
    for (const theme of ['light','dark']) for (const [width,height] of [[375,812],[1440,900],[812,375]]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<900});
      await evaluate("new Promise(resolve => setTimeout(resolve, 200))");
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth<=document.querySelector('[role=dialog]').clientWidth+1"), true);
      const shot = await command('Page.captureScreenshot', {format:'png'});
      await writeFile(join(screenshots, `${theme}-${width}.png`), Buffer.from(shot.data,'base64'));
    }
    await evaluate("adminTest.click('Aplicar dias')");
    await waitFor("!document.querySelector('[role=dialog]') && document.body.innerText.includes('3 de 3 encontros')");
    await reply('/api/semester-plans/1/prepare?includeRooms=false', { ...suggested, lines:[{...suggested.lines[0],dates:['2027-01-04','2027-01-06','2027-01-18'].map(date=>({date,hours:3}))}] });
    await waitFor("!document.body.innerText.includes('Calculando datas')");
    await evaluate("adminTest.click('Escolher dias')");
    await waitFor("!!document.querySelector('[data-date]')");
    await evaluate("adminTest.click('Limpar seleção'); [...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Cancelar').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await waitFor("adminTest.pending.some(r=>r.path.endsWith('/prepare'))");
    const sent = await evaluate<{dates:string[];weekdaysMask:number}>("adminTest.calls.find(r=>r.path.endsWith('/prepare')).body.lines[0]");
    assert.deepEqual(sent.dates, ['2027-01-04','2027-01-06','2027-01-18']);
    assert.equal(sent.weekdaysMask, 10);
    console.log(`Capturas do calendário: ${screenshots}`);
  } finally { await close(); }
});

test("cada capacidade mantém seu início e atualiza as datas sugeridas", { skip: !chromePath, timeout: 90000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const screenshots = await mkdtemp(join(tmpdir(), 'salagest-inicio-capacidades-'));
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const suggestions = (secondDate: string) => ({ allowed:true,blocks:[],warnings:[],lines:[40,41].map((capabilityId,index)=>({
    capabilityId,capabilityName:index?'Segunda':'Primeira',hours:4,startDate:index?secondDate:'2027-01-04',endDate:index?secondDate:'2027-01-04',
    meetings:1,isEad:false,flexibleEad:false,dates:[{date:index?secondDate:'2027-01-04',hours:4}],rooms:[] })) });
  try {
    await reply('/api/semester-plans?semesterId=1', [{id:1}]);
    await reply('/api/semester-plans/1', {id:1,semesterId:1,published:false,revision:1,proposals:[]});
    await reply('/api/semester-plans/1/history', []);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Criar planejamento'&&!b.disabled)");
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{id:30,classGroupId:20,className:'Turma',unitName:'UC',plannedHours:8,weekday:null,isEad:false,
      capabilities:[{id:40,description:'Primeira',requiredHours:4},{id:41,description:'Segunda',requiredHours:4}]}]);
    await evaluate("adminTest.click('Continuar'); document.querySelectorAll('.planning-capability').forEach(item => item.open = true)");
    await reply('/api/semester-plans/1/prepare?includeRooms=false', suggestions('2027-01-11'));
    await waitFor("document.querySelectorAll('.planning-capability input[type=date]').length===2");
    await evaluate("(() => {const input=document.querySelectorAll('.planning-capability input[type=date]')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2027-01-22');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await reply('/api/semester-plans/1/prepare?includeRooms=false', suggestions('2027-01-25'));
    await waitFor("document.querySelectorAll('.planning-capability')[1].innerText.includes('25/01/2027')");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.planning-capability input[type=date]')].map(input=>input.value)"), ['2027-01-01','2027-01-22']);
    assert.equal(await evaluate("document.querySelectorAll('.planning-capability')[0].innerText.includes('04/01/2027')"), true);
    assert.equal(await evaluate("adminTest.calls.filter(r=>r.path.endsWith('includeRooms=false')).at(-1).body.lines[1].startDate"), '2027-01-22');
    for (const theme of ['light','dark']) for (const width of [375,1440]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', {width,height:1000,deviceScaleFactor:1,mobile:width===375});
      await evaluate("new Promise(resolve=>setTimeout(resolve,200))");
      assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"), true);
      const shot=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      await writeFile(join(screenshots,`${theme}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
    console.log(`Capturas por capacidade: ${screenshots}`);
  } finally { await close(); }
});

test("MVP: capacidade local em UC vazia, solicitação e decisão do catálogo", { skip: !chromePath, timeout: 90000 }, async () => {
  const { evaluate, waitFor, command, close } = await openAdminFixture();
  const screenshots = await mkdtemp(join(tmpdir(), "salagest-capacidade-local-"));
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const proposal = { id: 101, assignmentId: 30, curricularCapabilityId: null, curricularUnitId: 40,
    classGroupId: 20, teacherId: "teacher", localCapabilityDescription: "Capacidade adicional", capabilityName: "Capacidade adicional",
    workloadHours: 4, roomId: null, roomName: "Sem sala (EAD)", shiftId: 1, shiftName: "Manhã", weekdaysMask: 2,
    startDate: "2027-01-04", endDate: "2027-01-04", status: "Enviada", catalogRequestStatus: "None", useResourceOverrides: true, resources: [] };
  const load = async (proposals: unknown[]) => {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: false, revision: 2, proposals });
    await reply('/api/semester-plans/1/history', []);
    if (proposals.length) {
      await waitFor("!!document.querySelector('.planning-proposal-actions button')");
      await evaluate("document.querySelector('.planning-proposal-actions button').click()");
      await waitFor("!!document.querySelector('.planning-proposal-details')");
    }
  };
  const capture = async (name: string, selector: string) => {
    for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width === 375 });
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView()`);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshots, `${name}-${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
  };
  try {
    await evaluate("adminTest.reset('planning', 'Professor')");
    await load([]);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Criar planejamento'&&!b.disabled)");
    await evaluate("adminTest.click('Criar planejamento')");
    await reply('/api/semester-plans/options?semesterId=1', [{ id: 30, classGroupId: 20, className: "Turma sintética", unitName: "UC sem capacidades", plannedHours: 4, weekday: null, isEad: true, capabilities: [] }]);
    await evaluate("adminTest.click('Continuar')");
    await waitFor("document.body.innerText.includes('Esta UC ainda não tem capacidades')");
    await evaluate("adminTest.click('Nova capacidade')");
    await waitFor("document.activeElement?.matches('[role=dialog] input')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Conferir aulas e salas').disabled"), true);
    await evaluate("(() => {const field=document.querySelector('[role=dialog] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'Capacidade adicional'); field.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await evaluate("adminTest.click('Adicionar capacidade')");
    await waitFor("!document.querySelector('[role=dialog]') && document.querySelectorAll('.planning-capability').length === 1");
    await evaluate("adminTest.click('Nova capacidade')");
    await waitFor("!!document.querySelector('[role=dialog] input')");
    await evaluate("(() => {const field=document.querySelector('[role=dialog] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'Outra capacidade'); field.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await evaluate("adminTest.click('Adicionar capacidade')");
    await waitFor("document.querySelectorAll('.planning-capability').length === 2");
    await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("document.querySelectorAll('.planning-capability-remove')[1].focus()");
    await waitFor("document.activeElement === document.querySelectorAll('.planning-capability-remove')[1]");
    await command('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r'});
    await command('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    await waitFor("document.querySelectorAll('.planning-capability').length === 1");
    assert.equal(await evaluate("document.querySelector('.planning-capability input[type=text]').value"), 'Capacidade adicional');
    assert.equal(await evaluate("document.activeElement?.textContent"), 'Nova capacidade');
    assert.equal(await evaluate("document.body.innerText.includes('Remover capacidade adicional')"), false);
    await capture('formulario', '.planning-composer');
    assert.equal(await evaluate("(() => {const button=document.querySelector('.planning-capability-remove').getBoundingClientRect(); return button.width>=44 && button.height>=44;})()"), true);
    await evaluate("adminTest.click('Conferir aulas e salas')");
    await waitFor("adminTest.pending.some(r=>r.path.endsWith('/prepare'))");
    assert.equal(await evaluate("adminTest.calls.find(r=>r.path.endsWith('/prepare')).body.lines[0].localCapabilityDescription"), 'Capacidade adicional');
    assert.equal(await evaluate("adminTest.calls.find(r=>r.path.endsWith('/prepare')).body.lines[0].capabilityId"), -1);
    await reply('/api/semester-plans/1/prepare', { allowed: true, blocks: [], warnings: [], lines: [{ capabilityId: -1, capabilityName: 'Capacidade adicional', hours: 4, startDate: '2027-01-04', endDate: '2027-01-04', meetings: 1, isEad: true, flexibleEad: false, dates: [], rooms: [] }] });
    await waitFor("document.querySelector('.planning-flow-steps [aria-current=step]').textContent.includes('Conferir e enviar')");
    await evaluate("adminTest.click('Enviar para revisão')");
    await reply('/api/semester-plans/1/prepared', { ids: [101] });
    await load([proposal]);
    await waitFor("document.body.innerText.includes('Solicitar cadastro na UC')");
    assert.equal(await evaluate("document.body.innerText.includes('Adicionar à UC')"), false);
    await evaluate("adminTest.click('Solicitar cadastro na UC')");
    await waitFor("!!document.querySelector('[role=dialog]')");
    await evaluate("adminTest.click('Solicitar cadastro')");
    await reply('/api/semester-plans/1/proposals/101/catalog-request', {});
    await load([{ ...proposal, catalogRequestStatus: 'Requested' }]);
    await waitFor("document.body.innerText.includes('Aguardando o Admin')");
    await evaluate("adminTest.reset('planning', 'Admin')");
    await load([{ ...proposal, catalogRequestStatus: 'Requested' }]);
    await waitFor("document.body.innerText.includes('Adicionar à UC')");
    await capture('revisao', '.planning-catalog-request');
    await evaluate("adminTest.click('Adicionar à UC')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText.includes('4 h')"), true);
    await evaluate("[...[...document.querySelectorAll('[role=dialog]')].at(-1).querySelectorAll('button')].find(button => button.textContent.trim() === 'Adicionar à UC').click()");
    await reply('/api/semester-plans/1/proposals/101/catalog-decision?decision=approve', { registeredCapabilityId: 90 });
    await load([{ ...proposal, catalogRequestStatus: 'Approved', registeredCapabilityId: 90 }]);
    await waitFor("document.body.innerText.includes('Capacidade cadastrada na UC')");
    assert.equal(await evaluate("adminTest.calls.some(r=>r.path.endsWith('/publish'))"), false);
    console.log(`Capturas capacidade local: ${screenshots}`);
  } finally { await close(); }
});

test("MVP: publicação com avisos exige aceite e cancelar preserva a prévia", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r=>r.path===${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)},${JSON.stringify(body)})`);
  };
  try {
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: false, revision: 1, proposals: [
      { id: 1, teacherId: 't0', classGroupId: 20, assignmentId: 30, status: 'Aprovada', roomName: 'Sala', shiftName: 'Manhã', startDate: '2027-01-04', endDate: '2027-01-04' }
    ] });
    await reply('/api/semester-plans/1/history', []);
    await evaluate("adminTest.click('Conferir publicação')");
    const reasons = ['Proposta 1 — Sala: tipo de ambiente diferente do exigido'];
    await reply('/api/semester-plans/1/publish-preview', { allowed: true, revision: 1, proposalCount: 1, approved: 1,
      toCreate: 1, existing: 0, blocks: [], warnings: [], checks: [], signature: 'atual', technicalReasons: reasons });
    await waitFor("document.body.innerText.includes('Confirmar publicação')");
    await evaluate("adminTest.click('Confirmar publicação')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    assert.equal(await evaluate("adminTest.calls.some(r=>r.path.endsWith('/publish'))"), false);
    await evaluate("[...[...document.querySelectorAll('[role=dialog]')].at(-1).querySelectorAll('button')].find(b=>b.textContent==='Cancelar').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 1");
    assert.equal(await evaluate("adminTest.calls.some(r=>r.path.endsWith('/publish'))"), false);
    assert.equal(await evaluate("document.body.innerText.includes('Planejamento publicado. O cronograma')"), false);
    await evaluate("adminTest.click('Confirmar publicação')");
    await waitFor("document.querySelectorAll('[role=dialog]').length === 2");
    await evaluate("adminTest.click('Aceitar avisos e publicar')");
    await waitFor("adminTest.pending.some(r=>r.path.endsWith('/publish'))");
    assert.deepEqual(await evaluate("adminTest.calls.find(r=>r.path.endsWith('/publish')).body.acceptedTechnicalReasons"), reasons);
    await reply('/api/semester-plans/1/publish', { published: true });
    await reply('/api/semester-plans?semesterId=1', [{ id: 1 }]);
    await reply('/api/semester-plans/1', { id: 1, semesterId: 1, published: true, revision: 2, proposals: [] });
    await reply('/api/semester-plans/1/history', []);
    await waitFor("document.body.innerText.includes('Planejamento publicado. O cronograma')");
  } finally { await close(); }
});

test("MVP: geração avançada mostra simulação e não oferece publicação paralela", { skip: !chromePath, timeout: 60000 }, async () => {
  const browser = await openAdminFixture("adminIntegrations");
  const { evaluate, waitFor } = browser;
  try {
    await evaluate("adminTest.reset('schedules', 'Admin')");
    await waitFor("document.body.innerText.includes('Geração avançada')");
    await evaluate(`adminTest.catalog['/api/schedules'] = [{ id: 5, semesterId: 1, status: 'Rascunho', unallocatedMeetings: 0, allocatedMeetings: 1 }];
      adminTest.catalog['/api/schedules/5'] = { id: 5, semesterId: 1, status: 'Rascunho', unallocatedMeetings: 0, lessons: [], unitPlans: [{ id: 12, classGroupId: 7, className: 'Turma sintética', curricularUnitId: 4, unitName: 'UC EAD', teacherId: 't0', plannedHours: 8, allocatedHours: 8, unallocatedHours: 0, pendingReason: null, deliveryMode: 'Ead', eadScheduleMode: 'SemHorarioFixo', meetings: [{ id: 2, date: null, shiftId: null, roomId: null, plannedHours: 8 }] }] };
      adminTest.click('Atualizar dados')`);
    await waitFor("document.body.innerText.includes('Grade #5')");
    await evaluate("adminTest.select('Semestre', '1'); [...document.querySelectorAll('button')].find(b => b.textContent.includes('Grade #5')).click()");
    await waitFor("document.body.innerText.includes('UC EAD')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => b.textContent.includes('Publicar grade'))"), false);
    assert.equal(await evaluate("document.body.innerText.includes('Abrir Planejamento Semestral')"), true);
    assert.equal(await evaluate("document.body.innerText.includes('Esta simulação não ocupa ambientes')"), true);
    assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
  } finally { await browser.close(); }
});

test("MVP: Admin e Instrutor consultam EAD com horário e sem sala na agenda central", { skip: !chromePath, timeout: 60000 }, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const { evaluate, waitFor } = browser;
  try {
    for (const role of ["Admin", "Professor"]) {
      await evaluate(`adminTest.reset('instructor', '${role}', {
        '/api/semester-plans/online?semesterId=1': [
          { key: 'p1', date: '2027-03-01', hours: 4, teacherId: 't0', classId: 20, className: 'Turma EAD', unit: 'UC on-line', start: '08:00:00', end: '12:00:00' },
          { key: 'p2', date: null, hours: 8, teacherId: 't0', classId: 20, className: 'Turma EAD', unit: 'UC flexível', start: null, end: null }
        ]
      })`);
      await waitFor("!!document.querySelector('[aria-label=\"Encontros EAD publicados\"]')");
      await evaluate("adminTest.click('Semestre')");
      await waitFor("document.querySelector('[aria-label=\"Encontros EAD publicados\"]').innerText.includes('UC on-line')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Encontros EAD publicados\"]').innerText.includes('UC flexível')"), true);
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Encontros EAD publicados\"]').innerText.includes('Sem horário fixo')"), true);
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Encontros EAD publicados\"]').innerText.includes('Sem sala')"), true);
      for (const theme of ["light", "dark"]) for (const width of [375, 1440]) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await browser.command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      }
      assert.equal(await evaluate("adminTest.calls.some(r => /rooms\\/block|\\/publish$/.test(r.path))"), false);
    }
  } finally { await browser.close(); }
});
