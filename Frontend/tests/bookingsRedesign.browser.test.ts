import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

function setup(role = "Admin", overrides: Record<string, unknown> = {}) {
  const booking = { id:7,reason:"Aula",status:"Pendente",teacherId:"t0",classGroupId:20,curricularUnitId:40,
    curricularUnitName:"Desenvolvimento de aplicações web",curricularCapabilityId:null,startsAt:"2027-03-01T08:00:00",
    endsAt:"2027-03-01T12:00:00",students:30,recurrence:"Semanal",weekdaysMask:10,repeatUntil:"2027-03-31",version:"v1",
    needsProjector:true,needsTeacherComputer:true,needsStudentComputers:false,minTier:"Basico",minRamGb:0,
    needsDedicatedGpu:false,softwareIds:[],studentsPerComputer:1,
    resources:[{resourceCatalogItemId:9,name:"Máquina reta",category:"Costura",quantity:2}] };
  const options = [{classGroupId:20,className:"Desenvolvimento de Sistemas",students:30,curricularUnitId:40,
    unitName:"Desenvolvimento de aplicações web",weekday:null,preferredShiftId:1,qualificationWarning:false,capabilities:[]}];
  return `adminTest.reset('bookings',${JSON.stringify(role)},${JSON.stringify({
    "/api/classes":[{id:20,name:"Desenvolvimento de Sistemas",code:"DS-2027",students:30,semesterId:1,shiftId:1}],
    "/api/resource-catalog":[{id:9,name:"Máquina reta",category:"Costura",active:true}],
    "/api/bookings":[booking,{...booking,id:8,teacherId:role === "Admin" ? "t1" : "t0",reason:role === "Admin" ? "Aula" : "Prática"}, {...booking,id:9,status:"Aprovada",approvedRoomId:10}, {...booking,id:11,status:"Rejeitada"}],
    ...Object.fromEntries([7,9,11].map(id => [`/api/audit/Booking/${id}`, [{id,action:"Criada",actorName:"Docente 0",
      createdAtUtc:"2027-02-01T12:00:00Z",beforeJson:null,afterJson:JSON.stringify({ClassGroupId:20,Status:"Pendente"}),reason:null}]])),
    "/api/bookings/pedagogical-options":options,"/api/bookings/pedagogical-options?teacherId=t0":options,
    "/api/rooms":[{id:11,name:"Lab 01",active:true}],
    "/api/bookings/7/suggestions":[{id:10,name:"Laboratório de Informática",location:"Bloco A",seats:35,computers:30,compatible:true,
      technicalFindings:[{requirement:"resource:Costura:Máquina reta",status:"Warning",detail:"Máquina reta: quantidade operacional não informada; necessárias 2"}],
      available:false,availableOccurrences:1,roomFreeOccurrences:3,totalOccurrences:3,computerGroups:[],conflicts:[{roomId:11,classGroupId:20}]}],
    "/api/bookings/7/availability?roomId=10":{roomId:10,total:3,available:1,unavailable:2,days:[
      {start:"2027-03-01T08:00:00",end:"2027-03-01T12:00:00",available:true,conflicts:[]},
      {start:"2027-03-03T08:00:00",end:"2027-03-03T12:00:00",available:false,canReplace:true,conflicts:[{id:100,roomId:11,teacherId:"t0",classGroupId:20,startsAt:"2027-03-03T08:00:00"}]},
      {start:"2027-03-04T08:00:00",end:"2027-03-04T12:00:00",available:false,canReplace:false,conflicts:[{id:101,roomId:11,teacherId:"t1",classGroupId:20,startsAt:"2027-03-04T08:00:00"}]}]},
    ...overrides,
  })})`;
}

const row = "document.getElementById('booking-7').closest('.card')";
const options = { skip: !chromePath, timeout: 60000 };

test("reservas mostram salas atuais por data e detalhes de transferências novas e antigas", options, async () => {
  const {evaluate,waitFor,command,close} = await openAdminFixture('adminIntegrations');
  try {
    for (const role of ['Admin','Professor']) {
      await evaluate(setup(role, {
        '/api/rooms': [{id:10,name:'Sala original',active:true},{id:11,name:'Sala transferida',active:true},{id:12,name:'Sala liberada',active:true}],
        '/api/bookings': [{id:9,reason:'Aula',status:'Aprovada',teacherId:'t0',classGroupId:20,startsAt:'2027-03-01T08:00:00',endsAt:'2027-03-01T12:00:00',students:30,recurrence:'Semanal',weekdaysMask:2,repeatUntil:'2027-03-15',version:'v1',approvedRoomId:10,softwareIds:[],occurrences:[
          {id:91,roomId:11,roomName:'Sala transferida',startsAt:'2027-03-01T08:00:00',endsAt:'2027-03-01T12:00:00',dayStatus:'Letivo',cancelledAtUtc:null},
          {id:92,roomId:10,roomName:'Sala original',startsAt:'2027-03-08T08:00:00',endsAt:'2027-03-08T12:00:00',dayStatus:'Letivo',cancelledAtUtc:null},
          {id:93,roomId:12,roomName:'Sala liberada',startsAt:'2027-03-15T08:00:00',endsAt:'2027-03-15T12:00:00',dayStatus:'Letivo',cancelledAtUtc:'2027-02-20T10:00:00Z'}]}],
        '/api/audit/Booking/9': [
          {id:1,entityType:'Booking',action:'Confirmada',actorName:'Docente 0',createdAtUtc:'2027-02-01T12:00:00Z',beforeJson:null,afterJson:JSON.stringify({RoomId:10}),reason:null},
          {id:1,entityType:'Occupation',action:'Transferida',actorName:'Docente 0',createdAtUtc:'2027-02-02T12:00:00Z',beforeJson:JSON.stringify({RoomId:10,StartsAt:'2027-03-01T08:00:00',EndsAt:'2027-03-01T12:00:00'}),afterJson:JSON.stringify({RoomId:11,StartsAt:'2027-03-01T08:00:00',EndsAt:'2027-03-01T12:00:00'}),reason:null,details:'Sala 10 -> sala 11; Avisos aceitos: Capacidade de alunos insuficiente'},
          {id:2,entityType:'Occupation',action:'Transferida',actorName:'Admin',createdAtUtc:'2027-02-03T12:00:00Z',beforeJson:null,afterJson:null,reason:null,details:'Sala 10 -> sala 11; Registro antigo preservado'}]
      }));
      await waitFor("!!document.getElementById('booking-9')");
      assert.equal(await evaluate("document.getElementById('booking-9').closest('.card').innerText.includes('Sala transferida')"),true);
      assert.equal(await evaluate("document.getElementById('booking-9').closest('.card').innerText.includes('Sala liberada')"),false);
      await evaluate("document.getElementById('booking-9').closest('article').click()");
      await waitFor("!!document.querySelector('[aria-label=\"Salas por data\"] table')");
      assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Salas por data\"] tbody tr').length"),3);
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Salas por data\"] tbody tr:last-child td span').textContent"),'Cancelada');
      assert.equal(await evaluate("document.querySelector('[role=dialog] .pill').textContent"),'Confirmada');
      await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').open = true");
      await waitFor("document.querySelector('[aria-label=\"Histórico da reserva\"]').innerText.includes('Registro antigo preservado')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').innerText.includes('Sala original → Sala transferida; Avisos aceitos: Capacidade de alunos insuficiente')"),true);
      assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Histórico da reserva\"] ol > li').length"),3);
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').innerText.includes('01/03/2027')"),true);
      for (const theme of ['light','dark']) for (const width of [375,1366]) {
        await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width===375});
        await evaluate(`document.documentElement.dataset.theme='${theme}'`);
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth + 1"),true);
      }
    }
  } finally {await close();}
});

test("calendário bloqueia dias ocupados e explica o motivo sem abrir modal", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const { evaluate, waitFor, command, close } = browser;
  const occupied = "document.querySelector('button[aria-label^=\"Seg, 01/03/2027\"]')";
  try {
    await evaluate(setup('Professor', {
      '/api/semesters/1/calendar': { events: [
        { kind: 'Holiday', description: 'Aniversário da cidade', startDate: '2027-03-03', endDate: '2027-03-04' },
        { kind: 'Recess', description: 'Recesso', startDate: '2027-03-09', endDate: '2027-03-09' },
      ] },
    }));
    await waitFor("!!document.getElementById('booking-7')");
    await evaluate(`(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        if (String(input).startsWith('/api/bookings/class-conflicts?')) {
          adminTest.calls.push({path:String(input), method:'GET', body:null});
          return new Response(JSON.stringify([{date:'2027-03-01', startsAt:'2027-03-01T08:00:00',
            endsAt:'2027-03-01T12:00:00', roomName:'Laboratório de Sistemas', teacherName:'Docente anterior', canReplace:false}]));
        }
        return original(input, init);
      };
    })()`);
    await evaluate("adminTest.click('Nova reserva')");
    await waitFor(`${occupied}?.getAttribute('aria-disabled') === 'true' && !${occupied}.disabled`);
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    assert.equal(await evaluate("document.querySelector('form button[type=submit]').disabled"), true);
    assert.equal(await evaluate(`${occupied}.textContent.includes('Ocupado')`), true);
    await evaluate(`${occupied}.click()`);
    assert.equal(await evaluate(`${occupied}.getAttribute('aria-pressed')`), 'false');
    await evaluate(`${occupied}.focus()`);
    await waitFor("document.querySelector('[role=tooltip]')?.textContent.includes('Docente anterior')");
    assert.equal(await evaluate("document.querySelector('[role=tooltip]').textContent.includes('Laboratório de Sistemas')"), true);
    const event = "document.querySelector('button[aria-label^=\"Qua, 03/03/2027\"]')";
    assert.equal(await evaluate(`${event}.getAttribute('aria-disabled')`), "true");
    await evaluate(`${event}.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    await waitFor("document.querySelector('[role=tooltip]')?.textContent.includes('Feriado · Aniversário da cidade')");
    await evaluate(`${event}.click()`);
    assert.equal(await evaluate(`${event}.getAttribute('aria-pressed')`), "false");
    await evaluate("document.querySelector('button[aria-label=\"Ter, 02/03/2027\"]').click()");
    await waitFor("!document.querySelector('form button[type=submit]').disabled");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    assert.equal(await evaluate("adminTest.calls.some(r=>r.method==='POST')"), false);
    await captureViews(browser, 'Professor-class-conflict');
    const box = await evaluate<{x:number;y:number}>(`(() => {
      const button = ${occupied}; button.scrollIntoView({block:'center'});
      const box = button.getBoundingClientRect(); return {x:box.x + box.width/2, y:box.y + box.height/2};
    })()`);
    await command('Input.dispatchMouseEvent', {type:'mouseMoved', ...box});
    await waitFor("document.querySelector('[role=tooltip]')?.textContent.includes('Aula da turma')");
    await evaluate("[...document.querySelectorAll('label')].find(label => label.textContent.includes('Repetir semanalmente')).querySelector('input').click()");
    await waitFor("document.body.innerText.includes('09/03/2027 — Recesso. Esta data ficará de fora da reserva.')");
    const summary = await evaluate<string>("document.querySelector('form [role=status]').innerText");
    assert.match(summary, /4 datas selecionadas · 1 evento/);
    assert.match(summary, /Primeira: 02\/03\/2027 · Última: 23\/03\/2027/);
  } finally { await close(); }
});

test("consulta de ocupações ignora resposta antiga, bloqueia durante falha e permite tentar novamente", options, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture('adminIntegrations');
  try {
    await evaluate(setup('Professor', { '/api/bookings/pedagogical-options': [40, 41].map(curricularUnitId => ({
      classGroupId: 20, className: 'Turma', students: 30, curricularUnitId, unitName: `UC ${curricularUnitId}`,
      weekday: null, preferredShiftId: 1, qualificationWarning: false, capabilities: [],
    })) }));
    await waitFor("!!document.getElementById('booking-7')");
    await evaluate(`(() => {
      const original = window.fetch;
      window.classChecks = [];
      window.fetch = (input, init) => String(input).startsWith('/api/bookings/class-conflicts?')
        ? new Promise(resolve => window.classChecks.push({path:String(input), resolve})) : original(input, init);
    })()`);
    await evaluate("adminTest.click('Nova reserva')");
    await waitFor("[...document.querySelectorAll('label')].some(l => l.querySelector('span')?.textContent === 'Unidade curricular')");
    await evaluate("adminTest.select('Unidade curricular','40')");
    await waitFor("window.classChecks.length===1");
    assert.equal(await evaluate("document.querySelector('form button[type=submit]').disabled"), true);
    assert.equal(await evaluate("document.querySelector('button[aria-label=\"Ter, 02/03/2027\"]').disabled"), true);
    await evaluate("adminTest.select('Unidade curricular','41')");
    await waitFor("window.classChecks.length===2");
    await evaluate("window.classChecks[1].resolve(new Response('[]'))");
    await waitFor("!document.querySelector('form button[type=submit]').disabled");
    await evaluate(`window.classChecks[0].resolve(new Response(JSON.stringify([{date:'2027-03-01',startsAt:'2027-03-01T08:00:00',endsAt:'2027-03-01T12:00:00',teacherName:'Resposta antiga',roomName:'Sala antiga',canReplace:false}])))`);
    await evaluate("new Promise(r=>setTimeout(r,100))");
    assert.equal(await evaluate("document.querySelector('button[aria-label^=\"Seg, 01/03/2027\"]').getAttribute('aria-disabled')"), null);
    await evaluate("adminTest.select('Unidade curricular','40')");
    await waitFor("window.classChecks.length===3");
    await evaluate("window.classChecks[2].resolve(new Response(JSON.stringify({error:'Falha de consulta'}),{status:500}))");
    await waitFor("document.body.innerText.includes('Não foi possível verificar as aulas da turma')");
    assert.equal(await evaluate("document.querySelector('form button[type=submit]').disabled"), true);
    await evaluate("adminTest.click('Verificar novamente')");
    await waitFor("window.classChecks.length===4");
    await evaluate(`window.classChecks[3].resolve(new Response(JSON.stringify([{date:'2027-03-02',startsAt:'2027-03-02T08:00:00',endsAt:'2027-03-02T12:00:00',teacherName:'Docente 0',roomName:'Sala própria',canReplace:true}])))`);
    await waitFor("!document.querySelector('form button[type=submit]').disabled");
    const ownLesson = "document.querySelector('button[aria-label^=\"Ter, 02/03/2027\"]')";
    assert.equal(await evaluate(ownLesson + ".getAttribute('aria-disabled')"), null);
    assert.match(await evaluate<string>(ownLesson + ".textContent"), /Sua aula/);
    await evaluate(ownLesson + ".dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))");
    await waitFor("document.querySelector('[role=tooltip]')?.textContent.includes('Sala própria')");
    await evaluate(ownLesson + ".click()");
    await waitFor(ownLesson + ".getAttribute('aria-pressed')==='true'");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
  } finally { await close(); }
});

test("Nova reserva filtra as turmas pelo semestre selecionado e ajusta o calendário", options, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture('adminIntegrations');
  try {
    const today = await evaluate<string>("new Date().toLocaleDateString('sv-SE')");
    const year = Number(today.slice(0, 4));
    const links = [20, 21, 22].map(classGroupId => ({ classGroupId, className: `Turma ${classGroupId}`, students: 30,
      curricularUnitId: 40, unitName: 'UC', weekday: null, preferredShiftId: 1, qualificationWarning: false,
      capabilities: [{ id: 50, description: 'Prática', requirements: { studentsPerComputer: 2, requiredComputers: null, resources: [], software: [] } }] }));
    await evaluate(setup('Professor', {
      '/api/semesters': [
        { id: 1, name: 'Atual', startDate: `${year}-01-01`, endDate: `${year}-12-31` },
        { id: 2, name: 'Futuro', startDate: `${year + 2}-07-01`, endDate: `${year + 2}-12-31` },
        { id: 3, name: 'Anterior', startDate: `${year - 2}-03-01`, endDate: `${year - 2}-06-30` },
      ],
      '/api/classes': [20, 21, 22].map((id, index) => ({ id, name: `Turma ${id}`, students: 30, semesterId: index + 1, shiftId: 1 })),
      '/api/bookings/pedagogical-options': links,
    }));
    await waitFor("document.body.innerText.includes('Atual:')");
    const turma = "[...document.querySelectorAll('[role=dialog] label')].find(l => l.querySelector('span')?.textContent === 'Turma')?.querySelector('select')";
    const openSemester = async (semester: number, group: number) => {
      if (semester !== 1) {
        await evaluate("document.querySelector('button[aria-label=Fechar]').click()");
        await waitFor("!document.querySelector('[role=dialog]')");
        await evaluate(`adminTest.select('Semestre','${semester}')`);
      }
      await evaluate("adminTest.click('Nova reserva')");
      await waitFor(`(${turma})?.value === '${group}'`);
      assert.deepEqual(await evaluate(`[...(${turma}).options].map(option => option.value)`), ["", String(group)]);
    };
    await openSemester(1, 20);
    await waitFor("document.querySelector('[aria-label=\"Calendário semanal\"] [aria-pressed=true]')?.textContent.includes('Hoje')");
    await openSemester(2, 21);
    await waitFor(`document.querySelector('[aria-label="Calendário semanal"] h3')?.textContent.includes('${year + 2}')`);
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"), 1);
    await openSemester(3, 22);
    await waitFor(`document.querySelector('[aria-label="Calendário semanal"] h3')?.textContent.includes('${year - 2}')`);
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Calendário semanal\"] [aria-pressed=true]').length"), 0);
    await evaluate("adminTest.select('Capacidade (opcional)','50')");
    await waitFor("document.querySelector('form input[max=\"20\"]')?.value === '2'");
    await evaluate("adminTest.input('Alunos por computador (1, dupla ou grupo)', '3')");
    assert.equal(await evaluate("document.querySelector('form input[max=\"20\"]').value"), "3");
  } finally { await close(); }
});

async function captureViews(browser: Awaited<ReturnType<typeof openAdminFixture>>, name: string, target?: string) {
  for (const theme of ['light','dark']) for (const width of [375,1366]) {
    await browser.evaluate(`document.documentElement.dataset.theme='${theme}'`);
    await browser.command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
    await browser.evaluate("new Promise(r=>setTimeout(r,250));");
    assert.equal(await browser.evaluate("[...document.querySelectorAll('[role=dialog]')].every(d=>d.scrollWidth<=d.clientWidth+1)"),true);
    const folder=process.env.SALAGEST_BOOKINGS_CAPTURES;
    if(folder) {
      await mkdir(folder,{recursive:true});
      await browser.evaluate("document.querySelectorAll('.modal-scroll').forEach(e=>e.scrollTop=0)");
      if (target) await browser.evaluate(`document.querySelector(${JSON.stringify(target)})?.scrollIntoView({block:'center'})`);
      const shot=await browser.command('Page.captureScreenshot',{format:'png'}) as {data:string};
      await writeFile(`${folder}/${name}-${theme}-${width}.png`,Buffer.from(shot.data,'base64'));
    }
  }
}

test("reservas: busca, situação e filtros administrativos preservam a distinção dos perfis", options, async () => {
  const {evaluate,waitFor,command,close} = await openAdminFixture('adminIntegrations');
  try {
    for (const role of ['Admin','Professor']) {
      await evaluate(setup(role));
      await waitFor("!!document.getElementById('booking-7')");
      assert.equal(await evaluate("document.body.innerText.includes('#null')"), false);
      assert.equal(await evaluate("document.querySelector('h1').textContent"), role === 'Admin' ? 'Reservas de salas' : 'Minhas reservas');
      await evaluate("document.querySelector('summary').click()");
      assert.equal(await evaluate("[...document.querySelectorAll('label')].some(l=>l.querySelector('span')?.textContent==='Instrutor')"), role === 'Admin');
      if(role === 'Admin') {
        await evaluate("adminTest.select('Instrutor','t1')");
        await waitFor("!document.getElementById('booking-7') && !!document.getElementById('booking-8')");
        await evaluate("adminTest.click('Limpar filtros')");
      }
      await evaluate("adminTest.input('Período a partir de','2027-04-01')");
      await waitFor("document.body.innerText.includes('Nenhuma reserva encontrada')");
      await evaluate("adminTest.input('Período a partir de','2027-03-15')");
      await waitFor("!!document.getElementById('booking-7')");
      await evaluate("adminTest.input('Período a partir de','')");
      await evaluate("adminTest.input('Buscar reserva','nao existe')");
      await waitFor("document.body.innerText.includes('Nenhuma reserva encontrada')");
      await evaluate("adminTest.input('Buscar reserva','aplicacoes')");
      await waitFor("!!document.getElementById('booking-7')");
      await evaluate("adminTest.input('Buscar reserva','')");
      await evaluate("[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.startsWith('Confirmadas')).click()");
      await waitFor("!!document.getElementById('booking-9') && !document.getElementById('booking-7')");
      await evaluate("[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.startsWith('Todas')).click();document.querySelector('details').open=false");
      for(const theme of ['light','dark']) for(const [width,height] of [[375,812],[812,375],[1366,900]]) {
        await evaluate(`document.documentElement.dataset.theme='${theme}'`);
        await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});
        assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"), true);
        const folder=process.env.SALAGEST_BOOKINGS_CAPTURES;
        if(folder) {
          await mkdir(folder,{recursive:true});
          await evaluate("new Promise(r=>setTimeout(r,250))");
          const shot=await command('Page.captureScreenshot',{format:'png'}) as {data:string};
          await writeFile(`${folder}/${role}-list-${theme}-${width}.png`,Buffer.from(shot.data,'base64'));
        }
      }
    }
  } finally {await close();}
});

test("cartão abre detalhes e histórico por clique e teclado, com ações apenas para pendentes", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const {evaluate,waitFor,command,close} = browser;
  const key = async (value:string,code:number) => {
    const name=value===' ' ? 'Space' : value;
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:value,code:name,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,
      ...(value==='Enter' ? {text:'\r',unmodifiedText:'\r'} : value===' ' ? {text:' ',unmodifiedText:' '} : {})});
    await command('Input.dispatchKeyEvent',{type:'keyUp',key:value,code:name,windowsVirtualKeyCode:code});
  };
  try {
    for(const role of ['Admin','Professor']) {
      await evaluate(setup(role));
      await waitFor(`document.querySelector('h1')?.textContent==='${role === 'Admin' ? 'Reservas de salas' : 'Minhas reservas'}' && !!document.getElementById('booking-11')`);
      assert.equal(await evaluate("[...document.querySelectorAll('article button')].filter(b=>b.textContent==='Escolher sala').length"),2);
      assert.equal(await evaluate(`${row}.querySelector('summary')===null`),true);
      await evaluate(`${row}.closest('article').click()`);
      await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #7'");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').open"),false);
      await captureViews(browser,`${role}-details-history-collapsed`);
      await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"] summary').focus()");
      await key('Enter',13);
      await waitFor("document.querySelector('[aria-label=\"Histórico da reserva\"]').innerText.includes('Criada')");
      assert.equal(await evaluate("adminTest.calls.some(r=>r.path==='/api/bookings/7/suggestions')"),false);
      assert.equal(await evaluate("getComputedStyle(document.querySelector('[aria-label=\"Histórico da reserva\"] ol')).overflowY"),'visible');
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent==='Editar')"),true);
      await captureViews(browser,`${role}-details-pending`);
      await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"] summary').focus()");
      await key(' ',32);
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').open"),false);
      await evaluate("document.querySelector('button[aria-label=Fechar]').click()");
      await waitFor("!document.querySelector('[role=dialog]')");
      await evaluate(`${row}.querySelector('button[aria-haspopup=dialog]').focus()`);
      await key('Enter',13);
      await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #7'");
      await key('Escape',27); await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"),'Abrir detalhes da reserva #7: Turma: Desenvolvimento de Sistemas');
      await key(' ',32); await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #7'");
      await key('Escape',27); await waitFor("!document.querySelector('[role=dialog]')");
      for(const id of [9,11]) {
        await evaluate(`document.getElementById('booking-${id}').closest('article').querySelector('dd').click()`);
        await waitFor(`document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #${id}'`);
        assert.equal(await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"]').open"),false);
        await evaluate("document.querySelector('[aria-label=\"Histórico da reserva\"] summary').click()");
        await waitFor("document.querySelector('[aria-label=\"Histórico da reserva\"]').innerText.includes('Criada')");
        assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].some(b=>['Escolher sala','Editar','Descartar'].includes(b.textContent.trim()))"),false);
        await captureViews(browser,`${role}-details-${id}`);
        await key('Escape',27); await waitFor("!document.querySelector('[role=dialog]')");
      }
      const auditCalls=await evaluate<number>("adminTest.calls.filter(r=>r.path.startsWith('/api/audit/')).length");
      await evaluate(`[...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala').click()`);
      await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Escolher sala'");
      assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"),1);
      assert.equal(await evaluate("adminTest.calls.filter(r=>r.path.startsWith('/api/audit/')).length"),auditCalls);
      await key('Escape',27); await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(await evaluate("adminTest.calls.some(r=>r.method!=='GET')"),false);
    }
  } finally {await close();}
});

test("criação e edição protegem rascunho ao fechar e durante envio", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const {evaluate,waitFor,close} = browser;
  const lastButton=(text:string)=>evaluate(`(()=>{const d=[...document.querySelectorAll('[role=dialog]')].at(-1);[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click();})()`);
  try {
    await evaluate(setup()); await waitFor("!!document.getElementById('booking-7')");
    await evaluate("adminTest.click('Nova reserva')"); await waitFor("!!document.querySelector('form')");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Turma').querySelector('select').disabled"), true);
    await evaluate("document.querySelector('form [role=combobox]').click()");
    await waitFor("document.querySelectorAll('form [role=option]').length===14");
    await captureViews(browser,'Admin-instructors');
    await evaluate("adminTest.input('Buscar instrutor responsável','inexistente')");
    await waitFor("document.querySelector('form').innerText.includes('Nenhum instrutor encontrado')");
    await evaluate("adminTest.input('Buscar instrutor responsável','Docente 0')");
    await waitFor("document.querySelectorAll('form [role=option]').length===1");
    await evaluate("document.querySelector('form [role=option]').click()");
    await waitFor("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Unidade curricular').querySelector('select').value==='40'");
    await captureViews(browser,'Admin-form');
    await evaluate("document.querySelector('form input[type=checkbox]').click();document.querySelector('form button[aria-haspopup=dialog]').click()");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await captureViews(browser,'Admin-repeat-until');
    await lastButton('Cancelar'); await waitFor("document.querySelectorAll('[role=dialog]').length===1");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await lastButton('Cancelar');
    await waitFor("document.querySelectorAll('[role=dialog]').length===1");
    assert.equal(await evaluate("document.querySelector('form [role=combobox]').value"), 'Docente 0');
    await evaluate("document.querySelector('form').requestSubmit()");
    await waitFor("adminTest.pending.some(r=>r.path==='/api/bookings')");
    await evaluate("document.querySelector('button[aria-label=Fechar]').click()");
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"),1);
    assert.equal(await evaluate("adminTest.calls.filter(r=>r.method==='POST').length"),1);
    await evaluate("adminTest.reply('/api/bookings',{error:'Falha ao salvar'},500)");
    await waitFor("document.querySelector('form').innerText.includes('Falha ao salvar')");
    await lastButton('Cancelar'); await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await lastButton('Descartar alterações'); await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate(`${row}.querySelector('button[aria-haspopup=dialog]').click()`);
    await waitFor("!!document.querySelector('[role=dialog] h2')");
    await evaluate("adminTest.click('Editar')");
    await waitFor("!!document.querySelector('form')");
    assert.equal(await evaluate("document.querySelector('form').innerText.includes('Esta aula não precisa')"),false);
    await evaluate("adminTest.click('Adicionar recurso')");
    await waitFor("document.querySelector('button[aria-controls=\"booking-resources\"]').getAttribute('aria-expanded')==='true'");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Quantidade de Máquina reta')).querySelector('input').value"),"2");
    await evaluate("document.querySelector('button[aria-label=\"Remover Máquina reta\"]').click()");
    await evaluate("document.querySelector('#booking-resources [role=combobox]').click()");
    await waitFor("document.querySelectorAll('#booking-resources [role=option]').length===1");
    await captureViews(browser,'Admin-resource-search', '#booking-resources [role=combobox]');
    await evaluate("adminTest.input('Buscar equipamento ou recurso','inexistente')");
    await waitFor("document.querySelector('#booking-resources').textContent.includes('Nenhum equipamento ou recurso encontrado.')");
    await evaluate("adminTest.input('Buscar equipamento ou recurso','maquina')");
    await waitFor("document.querySelectorAll('#booking-resources [role=option]').length===1");
    await evaluate("document.querySelector('#booking-resources [role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));document.querySelector('#booking-resources [role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await waitFor("!!document.querySelector('button[aria-label=\"Remover Máquina reta\"]')");
    assert.equal(await evaluate("document.querySelector('table caption')?.textContent"), 'Recursos da reserva');
    await captureViews(browser,'Admin-resource-table', 'form table');
    await evaluate("adminTest.input('Quantidade de Máquina reta','3')");
    await evaluate("[...document.querySelectorAll('[role=dialog]')].at(-1).parentElement.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");
    await waitFor("document.querySelectorAll('[role=dialog]').length===3");
    await lastButton('Cancelar');
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Quantidade de Máquina reta')).querySelector('input').value"),'3');
    assert.equal(await evaluate("adminTest.calls.some(r=>r.method==='PUT')"),false);
    await captureViews(browser,'Admin-edit');
    await evaluate(setup('Professor')); await waitFor("!document.querySelector('[role=dialog]') && !!document.getElementById('booking-7')");
    await evaluate("adminTest.click('Nova reserva')"); await waitFor("!!document.querySelector('form')");
    await waitFor("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Unidade curricular').querySelector('select').value==='40'");
    assert.equal(await evaluate("[...document.querySelectorAll('label')].some(l=>l.querySelector('span')?.textContent==='Instrutor responsável')"),false);
    await evaluate("adminTest.click('Adicionar recurso')");
    await captureViews(browser,'Professor-form-resources');
  } finally {await close();}
});

test("escolha de sala preserva erros, confirma datas e não reutiliza sugestões antigas", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const {evaluate,waitFor,command,close} = browser;
  const lastButton=(text:string)=>evaluate(`(()=>{const d=[...document.querySelectorAll('[role=dialog]')].at(-1);[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click();})()`);
  try {
    await evaluate(setup()); await waitFor("!!document.getElementById('booking-7')");
    await evaluate(`([...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala')).click()`);
    await waitFor("!!document.querySelector('[aria-label=\"Ambientes sugeridos para a reserva\"] button:not([disabled])')");
    await evaluate("document.querySelector('[aria-label=\"Ambientes sugeridos para a reserva\"] button').click()");
    await waitFor("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]').innerText.includes('3 datas solicitadas')");
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]').innerText.includes('Você pode confirmar a reserva com estes avisos.')"),true);
    await captureViews(browser,'Admin-room');
    const details = await evaluate<string>("document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]').innerText");
    assert.match(details, /03\/03\/2027 • 08:00 — Docente 0 reservou Lab 01 para a turma Desenvolvimento de Sistemas/);
    await lastButton('Reservar 1 data');
    await waitFor("document.querySelectorAll('[role=dialog]').length===3");
    assert.match(await evaluate<string>("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText"), /03\/03\/2027, 04\/03\/2027/);
    await lastButton('Cancelar');
    await waitFor("document.querySelectorAll('[role=dialog]').length===2");
    await lastButton('Reservar e trocar de sala'); await waitFor("document.querySelectorAll('[role=dialog]').length===3");
    const review=await evaluate<string>("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText");
    assert.match(review,/Avisos de recursos/);
    assert.match(review,/Máquina reta/);
    assert.match(review,/03\/03\/2027 • 08:00 — Lab 01 → Laboratório de Informática/);
    assert.match(review,/04\/03\/2027/); assert.match(review,/01\/03\/2027/);
    await captureViews(browser,'Admin-partial-confirm');
    assert.equal(await evaluate("adminTest.pending.length"),0);
    await lastButton('Confirmar troca');
    await waitFor("adminTest.pending.some(r=>r.path==='/api/bookings/7/confirm')");
    assert.deepEqual(await evaluate("adminTest.pending.find(r=>r.path==='/api/bookings/7/confirm').body"),{roomId:10,confirmPartial:true,replaceOwnClassBooking:true,expectedReplacements:[{occupationId:100,roomId:11}],expectedAvailableDates:['2027-03-01','2027-03-03']});
    await evaluate("adminTest.reply('/api/bookings/7/confirm',{error:'A disponibilidade mudou. Consulte novamente.'},409)");
    await waitFor("!!document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Reservar e trocar'))?.disabled===false");
    assert.equal(await evaluate("document.querySelector('[role=alert]').textContent.includes('A disponibilidade mudou')"),true);
    for(const theme of ['light','dark']) for(const width of [375,1366]) {
      await evaluate(`document.documentElement.dataset.theme='${theme}'`);
      await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===375});
      assert.equal(await evaluate("document.querySelector('[role=dialog]').scrollWidth<=document.querySelector('[role=dialog]').clientWidth+1"),true);
    }
    await lastButton('Tentar novamente'); await waitFor("!document.querySelector('[role=alert]')");
    await evaluate("document.querySelector('button[aria-label=Fechar]').click()"); await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate(`adminTest.deferred.push('/api/bookings/7/suggestions');([...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala')).click()`);
    await waitFor("adminTest.pending.some(r=>r.path==='/api/bookings/7/suggestions')");
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Ambientes sugeridos para a reserva\"] button').length"),0);
    await evaluate("adminTest.reply('/api/bookings/7/suggestions',{error:'Falha ao carregar salas'},500)");
    await waitFor("document.body.innerText.includes('Falha ao carregar salas')");
    assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Ambientes sugeridos para a reserva\"] button').length"),0);
    await lastButton('Tentar novamente'); await waitFor("adminTest.pending.some(r=>r.path==='/api/bookings/7/suggestions')");
    await evaluate("document.querySelector('button[aria-label=Fechar]').click()"); await waitFor("!document.querySelector('[role=dialog]')");
    await evaluate("[...document.getElementById('booking-8').closest('.card').querySelectorAll('button')].find(b=>b.textContent==='Escolher sala').click()");
    await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Nenhuma sala cadastrada')");
    await evaluate("adminTest.reply('/api/bookings/7/suggestions',[{id:999,name:'Sala da consulta anterior'}])");
    await evaluate("new Promise(r=>setTimeout(r,100))");
    assert.equal(await evaluate("document.querySelector('[role=dialog]').innerText.includes('Sala da consulta anterior')"),false);
  } finally {await close();}
});

test("instrutor pode trocar sua sala, mas não a de outro instrutor nem para uma sala ocupada", options, async () => {
  const {evaluate, waitFor, close} = await openAdminFixture('adminIntegrations');
  const rooms = "document.querySelector('[aria-label=\"Ambientes sugeridos para a reserva\"]')";
  const details = "document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')";
  const start = "2027-03-01T08:00:00", end = "2027-03-01T12:00:00";
  try {
    for (const [teacherId, roomId] of [["t0", 11], ["t1", 11], ["t0", 10]] as const) {
      const canReplace = teacherId === "t0" && roomId === 11;
      const conflicts = [{id: 91, teacherId, roomId, classGroupId: 20, startsAt: start, endsAt: end}];
      await evaluate(setup('Professor', {
        '/api/bookings/7/suggestions': [{id:10, name:'Lab 02', seats:30, compatible:true, available:false,
          availableOccurrences:0, roomFreeOccurrences:roomId === 10 ? 0 : 1, totalOccurrences:1, conflicts, computerGroups:[]}],
        '/api/bookings/7/availability?roomId=10': {roomId:10, total:1, available:0, unavailable:1,
          days:[{start, end, available:false, canReplace, conflicts}]},
      }));
      await waitFor("!!document.getElementById('booking-7') && !document.querySelector('[role=dialog]')");
      await evaluate(`([...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala')).click()`);
      await waitFor(`!!${rooms}?.querySelector('button:not([disabled])')`);
      assert.match(await evaluate<string>(`${rooms}.innerText`), roomId === 10 ? /Sala ocupada/ : /Sala livre. Sua turma já tem aula/);
      await evaluate(`${rooms}.querySelector('button').click()`);
      await waitFor(`${details}?.innerText.includes('1 data solicitada')`);
      const text = await evaluate<string>(`${details}.innerText`);
      assert.equal(text.includes('Trocar de sala'), canReplace);
      if (canReplace) {
        assert.match(text, /01\/03\/2027 • 08:00 — Você já reservou Lab 01 para a turma Desenvolvimento de Sistemas/);
        await evaluate("adminTest.click('Trocar de sala')");
        await waitFor("document.querySelectorAll('[role=dialog]').length===3");
        assert.match(await evaluate<string>("[...document.querySelectorAll('[role=dialog]')].at(-1).innerText"), /Lab 01 → Lab 02/);
        await evaluate("adminTest.click('Cancelar')");
        await waitFor("document.querySelectorAll('[role=dialog]').length===2");
      }
      assert.equal(await evaluate("adminTest.calls.some(r=>r.method==='POST')"),false);
    }
  } finally {await close();}
});

test("escolha de sala ordena opções, recolhe filtros e permite recuperar busca vazia", options, async () => {
  const {evaluate,waitFor,close} = await openAdminFixture('adminIntegrations');
  const rooms = "document.querySelector('[aria-label=\"Ambientes sugeridos para a reserva\"]')";
    const base = {location:'Bloco A',seats:35,computerGroups:[{quantity:30,operationalQuantity:24,ramGb:8,software:[]}],conflicts:[],totalOccurrences:3};
  try {
    await evaluate(setup('Professor', {'/api/bookings/7/suggestions':[
      {...base,id:13,name:'Sala ocupada',compatible:true,available:false,availableOccurrences:0},
      {...base,id:12,name:'Sala parcial',compatible:true,available:false,availableOccurrences:2},
      {...base,id:10,name:'Sala livre',compatible:true,available:true,availableOccurrences:3,
        computerGroups:[{...base.computerGroups[0],software:[{name:'AutoCAD',installedQuantity:24}]}]},
      {...base,id:11,name:'Sala com aviso',compatible:false,available:true,availableOccurrences:3,
        technicalFindings:[{requirement:'computers',status:'Partial',detail:'Faltam 5 computadores'}]},
    ]}));
    await waitFor("!!document.getElementById('booking-7')");
    await evaluate(`([...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala')).click()`);
    await waitFor(`${rooms}?.querySelectorAll('button').length===4`);
    assert.deepEqual(await evaluate(`[...${rooms}.querySelectorAll('button')].map(b=>b.querySelector('p').textContent)`),
      ['Sala livre','Sala com aviso','Sala parcial','Sala ocupada']);
    assert.equal(await evaluate(`${rooms}.textContent.includes('Faltam 5 computadores')`),true);
    assert.equal(await evaluate(`${rooms}.textContent.includes('24 PCs operacionais')`),true);
    assert.equal(await evaluate(`${rooms}.textContent.includes('35 lugares')`),true);
    assert.equal(await evaluate(`${rooms}.textContent.includes('Livre em 2 de 3 datas')`),true);
    assert.equal(await evaluate(`${rooms}.querySelector('button').textContent.includes('Recomendada')`),true);
    assert.equal(await evaluate("document.querySelector('[role=dialog] button[aria-expanded=false]').textContent"),'Filtros');
    await evaluate("document.querySelector('[role=dialog] button[aria-expanded=false]').click()");
    await waitFor("!!document.querySelector('[aria-label=\"Filtros de salas\"]')");
    await evaluate("document.querySelector('[aria-label=\"Filtros de salas\"] input[type=checkbox]').click()");
    await waitFor(`${rooms}.querySelectorAll('button').length===3`);
    assert.equal(await evaluate("document.querySelector('[role=dialog] button[aria-expanded=true]').textContent"),'Filtros(1)');
    await evaluate("[...document.querySelectorAll('[aria-label=\"Filtros de salas\"] button')].find(b=>b.textContent==='Concluir').click()");
    await evaluate("adminTest.input('Buscar sala','inexistente')");
    await waitFor(`${rooms}.querySelectorAll('button').length===0`);
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Limpar filtros').click()");
    await waitFor(`${rooms}.querySelectorAll('button').length===4`);
    await evaluate("adminTest.input('Buscar sala','autocad')");
    await waitFor(`${rooms}.querySelectorAll('button').length===1 && ${rooms}.textContent.includes('24 instalações')`);
    await evaluate("adminTest.input('Buscar sala',''); document.querySelector('[role=dialog] button[aria-expanded=false]').click()");
    await waitFor("!!document.querySelector('[aria-label=\"Filtros de salas\"]')");
    await evaluate("[...document.querySelectorAll('[aria-label=\"Filtros de salas\"] input[type=checkbox]')][1].click()");
    await waitFor(`${rooms}.querySelectorAll('button').length===3 && !${rooms}.textContent.includes('Sala com aviso')`);
    assert.equal(await evaluate("adminTest.calls.some(r=>r.method==='POST')"),false);
  } finally {await close();}
});

test("sala abre detalhes sem rodapé, preserva filtros e ignora disponibilidade após voltar", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const {evaluate,waitFor,command,close} = browser;
  const rooms = "document.querySelector('[aria-label=\"Ambientes sugeridos para a reserva\"]')";
  const details = "document.querySelector('[aria-label=\"Detalhes da sala selecionada\"]')";
  const path = '/api/bookings/7/availability?roomId=10';
  try {
    await evaluate(setup('Admin', { '/api/rooms': [{ id: 10, name: 'Laboratório de Informática', code: 'LAB-10' }] }));
    await waitFor("!!document.getElementById('booking-7')");
    await evaluate(`([...${row}.querySelectorAll('button')].find(b=>b.textContent==='Escolher sala')).click()`);
    await waitFor(`!!${rooms}?.querySelector('button:not([disabled])')`);
    await evaluate("adminTest.input('Buscar sala','Informática')");
    await captureViews(browser,'Admin-room-list');
    await evaluate(`adminTest.deferred.push(${JSON.stringify(path)}); ${rooms}.querySelector('button').focus()`);
    await waitFor(`document.activeElement === ${rooms}.querySelector('button')`);
    await command('Page.bringToFront');
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await waitFor(`${details}?.textContent.includes('Verificando as datas')`);
    assert.equal(await evaluate(`${details}.closest('[role=dialog]').querySelector('h2').textContent`), 'LAB-10 - Laboratório de Informática');
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"),2);
    assert.equal(await evaluate("document.activeElement === [...document.querySelectorAll('[role=dialog]')].at(-1)"),true);
    assert.equal(await evaluate(`${details}.closest('[role=dialog]').querySelector('.modal-scroll').scrollTop`),0);
    assert.equal(await evaluate(`${details}.querySelector('.btn-primary').disabled`),true);
    assert.equal(await evaluate(`${details}.querySelector('[class*=sticky]') !== null`),false);
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor(`!${details}`);
    assert.equal(await evaluate("document.querySelectorAll('[role=dialog]').length"),1);
    await waitFor(`document.activeElement === ${rooms}.querySelector('button')`);
    assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Buscar sala').querySelector('input').value"),'Informática');
    await evaluate(`adminTest.reply(${JSON.stringify(path)},{total:99,available:99,days:[]})`);
    await evaluate("new Promise(r=>setTimeout(r,100))");
    assert.equal(await evaluate(`!!${details}`),false);
    await evaluate(`adminTest.deferred.splice(adminTest.deferred.indexOf(${JSON.stringify(path)}),1); ${rooms}.querySelector('button').click()`);
    await waitFor(`${details}?.textContent.includes('3 datas solicitadas')`);
    await captureViews(browser,'Admin-room-details-top');
    await captureViews(browser,'Admin-room-details-actions','[aria-label="Detalhes da sala selecionada"] .btn-primary');
    await evaluate(`${details}.querySelector('details.group').open=true`);
    await captureViews(browser,'Admin-room-resources','[aria-label="Detalhes da sala selecionada"] details.group');
    await evaluate(`[...${details}.querySelectorAll('button')].find(b=>b.textContent==='Escolher outra sala').click()`);
    await waitFor(`!${details}`);
    assert.equal(await evaluate("adminTest.calls.some(r=>r.method==='POST')"),false);
  } finally {await close();}
});

test("Minhas reservas seleciona o semestre atual entre as turmas do instrutor", options, async () => {
  const {evaluate, waitFor, close} = await openAdminFixture("adminIntegrations");
  const year = await evaluate<number>("new Date().getFullYear()");
  const semesters = [-1, 0, 1, 2].map((offset, index) => ({
    id: index + 1, name: String(year + offset), startDate: `${year + offset}-01-01`, endDate: `${year + offset}-12-31`,
  }));
  const classes = semesters.map(item => ({ id: item.id + 10, semesterId: item.id, name: item.name }));
  const assignments = [
    { classGroupId: 11, teacherId: "t0", endedAtUtc: "2025-01-01" },
    { classGroupId: 12, teacherId: "t0", endedAtUtc: null },
    { classGroupId: 14, teacherId: "t1", endedAtUtc: null },
  ];
  const select = "[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Semestre')?.querySelector('select')";
  const reset = (links: unknown[]) => evaluate(setup("Professor", {
    "/api/semesters": semesters, "/api/classes": classes, "/api/assignments": links,
    "/api/bookings/pedagogical-options": [{ classGroupId: 13 }], "/api/bookings": [],
  }));
  try {
    await reset(assignments);
    await waitFor(`(${select})?.options.length === 2 && (${select}).options[1].value === '3'`);
    assert.deepEqual(await evaluate(`[...(${select}).options].map(o=>o.value)`), ["2", "3"]);
    assert.equal(await evaluate(`(${select}).value`), "2");
    await evaluate("adminTest.select('Semestre','3')");
    assert.equal(await evaluate(`(${select}).value`), "3");
    await reset([]);
    await waitFor(`(${select})?.options.length === 1 && (${select}).value === '3'`);
    assert.equal(await evaluate(`(${select}).value`), "3");
  } finally { await close(); }
});

test("reservas: lista somente o semestre selecionado pela data da reserva", options, async () => {
  const {evaluate,waitFor,close} = await openAdminFixture('adminIntegrations');
  const ids = "[...document.querySelectorAll('article span[id^=booking-]')].map(e=>e.id).sort().join()";
  const select = "[...document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent==='Semestre').querySelector('select')";
  const base = {reason:"Aula",status:"Pendente",teacherId:"t0",classGroupId:null,students:10,recurrence:"Nenhuma",softwareIds:[]};
  const on = (id:number, day:string) => ({...base,id,startsAt:`${day}T08:00:00`,endsAt:`${day}T12:00:00`});
  const reset = (bookings:unknown[]) => evaluate(`adminTest.reset('bookings','Admin',${JSON.stringify({
    "/api/semesters":[{id:2,name:"Semestre B",startDate:"2099-07-01",endDate:"2099-12-31"},
      {id:1,name:"Semestre A",startDate:"2099-01-01",endDate:"2099-06-30"}],
    "/api/bookings":bookings})})`);
  try {
    await reset([on(1,'2099-03-01'),on(2,'2099-08-01')]);
    await waitFor("!!document.getElementById('booking-1')");
    assert.equal(await evaluate(`${select}.value`),'1');
    assert.equal(await evaluate(ids),'booking-1');
    assert.equal(await evaluate(`[...${select}.options].some(o=>o.value==='outside')`),false);
    await evaluate("adminTest.select('Semestre','2')");
    await waitFor("!!document.getElementById('booking-2')");
    assert.equal(await evaluate(ids),'booking-2');
    await reset([on(2,'2099-08-01'),on(3,'2098-05-01')]);
    await waitFor("document.body.innerText.includes('Não há reservas neste semestre') || !!document.getElementById('booking-2')");
    await evaluate("adminTest.select('Semestre','outside')");
    await waitFor("!!document.getElementById('booking-3')");
    assert.equal(await evaluate(ids),'booking-3');
  } finally {await close();}
});

test("reservas: cada cartão abre sua reserva e separa as datas substituídas e liberadas", options, async () => {
  const browser = await openAdminFixture('adminIntegrations');
  const {evaluate, waitFor, close} = browser;
  const base = {reason:"Aula", status:"Aprovada", teacherId:"t0", classGroupId:20, curricularUnitId:40,
    curricularUnitName:"Instalações Elétricas", students:30, recurrence:"Nenhuma", softwareIds:[], approvedRoomId:10,
    startsAt:"2027-02-04T08:00:00", endsAt:"2027-02-04T12:00:00"};
  const day = (id:number, date:string, cancellationAction:string | null) => ({
    id, roomId:10, roomName:"Laboratório B", startsAt:date+"T08:00:00", endsAt:date+"T12:00:00",
    dayStatus:"Letivo", cancelledAtUtc:cancellationAction ? "2027-02-01T10:00:00Z" : null, cancellationAction,
  });
  const filter = (label:string) => evaluate(`[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.startsWith('${label}')).click()`);
  try {
    for (const role of ["Admin", "Professor"]) {
      await evaluate(setup(role, {
        "/api/semesters":[{id:1, name:"2027/01", startDate:"2027-02-01", endDate:"2027-06-30"}],
        "/api/bookings":[
          {...base, id:2, weekdaysMask:0, occurrences:[day(6,"2027-02-04",null)]},
          {...base, id:1, weekdaysMask:48, repeatUntil:"2027-02-05", occurrences:[
            day(4,"2027-02-04","Substituida"), day(5,"2027-02-05","Liberada")]},
        ],
        "/api/audit/Booking/1":[], "/api/audit/Booking/2":[],
      }));
      await waitFor("!!document.getElementById('booking-1') && !!document.getElementById('booking-2')");
      assert.equal(await evaluate("document.querySelectorAll('article').length"),2);
      await filter("Confirmadas");
      await waitFor("!document.getElementById('booking-1')");
      assert.match(await evaluate<string>("document.querySelector('article').innerText"), /Confirmada[\s\S]*04\/02\/2027[\s\S]*Laboratório B/);
      await evaluate("document.querySelector('article').click()");
      await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #2'");
      await evaluate("document.querySelector('button[aria-label=Fechar]').click()");
      await filter("Canceladas");
      await waitFor("!!document.getElementById('booking-1') && !document.getElementById('booking-2')");
      assert.match(await evaluate<string>("document.querySelector('article').innerText"), /Cancelada[\s\S]*04\/02\/2027 a 05\/02\/2027/);
      await evaluate("document.querySelector('article').click()");
      await waitFor("document.querySelector('[role=dialog] h2')?.textContent==='Detalhes da reserva #1'");
      assert.deepEqual(await evaluate("[...document.querySelectorAll('[aria-label=\"Salas por data\"] tbody td span')].map(e=>e.textContent)"),
        ["Substituída", "Liberada"]);
      await evaluate("document.querySelector('button[aria-label=Fechar]').click()");
    }
  } finally {await close();}
});
