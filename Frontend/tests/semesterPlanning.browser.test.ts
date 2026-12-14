import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("planejamento isola semestres, respostas atrasadas e operações em navegador", { skip: !chromePath, timeout: 60000 }, async (t) => {
  const browser = await openAdminFixture();
  const { evaluate, waitFor, command } = browser;
  const screenshotDir = await mkdtemp(join(tmpdir(), "salagest-planejamento-ui-"));
  const capture = async (name: string) => {
    const screenshot = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(screenshotDir, `${name}.png`), Buffer.from(screenshot.data, "base64"));
  };
  const select = async (id: number) => {
    await evaluate(`adminTest.select('Semestre', '${id}')`);
    await waitFor(`adminTest.pending.some(r => r.path === '/api/semester-plans?semesterId=${id}')`);
  };
  const reply = async (path: string, body: unknown, status = 200) => {
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)}, ${status})`);
  };
  const load = async (id: number, marker = `Proposta ${id}`, status = "Enviada") => {
    await reply(`/api/semester-plans?semesterId=${id}`, [{ id }]);
    await waitFor(`adminTest.pending.some(r => r.path === '/api/semester-plans/${id}')`);
    await reply(`/api/semester-plans/${id}`, { id, semesterId: id, published: false, revision: 1, proposals: [
      { id: id * 10, assignmentId: 30, teacherId: "t0", classGroupId: 20, curricularUnitId: 40,
        curricularCapabilityId: null, roomName: marker, status, startDate: "2027-01-01", endDate: "2027-01-02",
        roomId: 10, shiftId: 1, shiftName: "Manhã", rejectionReason: null,
        localCapabilityDescription: `Capacidade ${marker}`, workloadHours: 120 },
    ] });
    await waitFor(`adminTest.pending.some(r => r.path === '/api/semester-plans/${id}/history')`);
    await reply(`/api/semester-plans/${id}/history`, []);
    await waitFor(`document.body.innerText.includes(${JSON.stringify(marker)})`);
  };
  const reset = async () => {
    await evaluate("adminTest.reset()");
    await waitFor("document.querySelector('select')?.options.length === 3");
  };
  try {
    await waitFor("document.querySelector('select')?.options.length === 3");
    await t.test("A → B invalida A imediatamente e limpa filtros", async () => {
      await select(1); await load(1);
      assert.equal(await evaluate("document.querySelector('select[aria-label=\"Selecionar semestre do planejamento\"]').selectedOptions[0].textContent"), "Semestre A");
      assert.equal(await evaluate("[...document.querySelectorAll('.pill')].some(p => p.textContent.includes('Em revisão'))"), true);
      await capture("planejamento-desktop");
      await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true);
      await evaluate("window.scrollTo(0, document.body.scrollHeight / 2)");
      await capture("planejamento-mobile");
      await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await evaluate("window.scrollTo(0, 0)");
      await evaluate("adminTest.click('Filtros')");
      await waitFor("!!document.querySelector('[aria-label=\"Filtrar situação\"]')");
      await evaluate("document.querySelector('[aria-label=\"Filtrar situação\"]').value = 'Publicada'; document.querySelector('[aria-label=\"Filtrar situação\"]').dispatchEvent(new Event('change', {bubbles:true}))");
      await select(2);
      assert.equal(await evaluate("document.body.innerText.includes('Proposta 1')"), false);
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => b.textContent === 'Aprovar')"), false);
      await load(2);
      await evaluate("adminTest.click('Filtros')");
      await waitFor("!!document.querySelector('[aria-label=\"Filtrar situação\"]')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Filtrar situação\"]').value"), "");
    });
    await t.test("A → B → A ignora detalhe antigo de A e resposta antiga de B", async () => {
      await reset(); await select(1);
      await reply('/api/semester-plans?semesterId=1', [{ id: 101 }]);
      await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/101')");
      await select(2); await select(1); await load(1, "A atual");
      await reply('/api/semester-plans/101', { id: 101, semesterId: 1, proposals: [], revision: 1 });
      await reply('/api/semester-plans?semesterId=2', [{ id: 2 }]);
      await evaluate("new Promise(r => setTimeout(r, 50))");
      assert.equal(await evaluate("document.body.innerText.includes('A atual')"), true);
      assert.equal(await evaluate("adminTest.pending.some(r => r.path === '/api/semester-plans/101/history' || r.path === '/api/semester-plans/2')"), false);
    });
    await t.test("falha em B não reaproveita A nem oferece criação indevida", async () => {
      await reset(); await select(1); await load(1); await select(2);
      await reply('/api/semester-plans?semesterId=2', { error: "Falha sintética B" }, 500);
      await waitFor("document.body.innerText.includes('Falha sintética B')");
      assert.equal(await evaluate("document.body.innerText.includes('Proposta 1') || document.body.innerText.includes('Criar planejamento')"), false);
    });
    await t.test("troca durante aprovação não recarrega A nem contamina B", async () => {
      await reset(); await select(1); await load(1);
      await evaluate("adminTest.click('Ver detalhes')");
      await waitFor("!!document.querySelector('.planning-proposal-details')");
      await evaluate("adminTest.click('Aprovar')");
      await waitFor("adminTest.pending.some(r => r.path.includes('/decision?'))");
      await select(2); await load(2);
      const before = await evaluate<number>("adminTest.calls.filter(r => r.path === '/api/semester-plans?semesterId=1').length");
      await reply('/api/semester-plans/1/proposals/10/decision?decision=approve', {}, 200);
      await evaluate("new Promise(r => setTimeout(r, 50))");
      assert.equal(await evaluate("document.body.innerText.includes('Proposta 2')"), true);
      assert.equal(await evaluate("document.body.innerText.includes('Proposta aprovada.')"), false);
      assert.equal(await evaluate("adminTest.calls.filter(r => r.path === '/api/semester-plans?semesterId=1').length"), before);
    });
    await t.test("plano de outro semestre é rejeitado antes de exibir ações", async () => {
      await reset(); await select(2);
      await reply('/api/semester-plans?semesterId=2', [{ id: 1 }]);
      await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1')");
      await reply('/api/semester-plans/1', { id: 1, semesterId: 1, proposals: [] });
      await waitFor("document.body.innerText.includes('não corresponde')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => ['Aprovar', 'Criar planejamento', 'Conferir publicação'].includes(b.textContent.trim()))"), false);
    });
    await t.test("publicação identifica a capacidade aprovada e mantém o resumo legível nos dois temas", async () => {
      await reset(); await select(1); await load(1, 'Banco de Dados', 'Aprovada');
      await evaluate("adminTest.click('Conferir publicação')");
      await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/publish-preview')");
      await reply('/api/semester-plans/1/publish-preview', { allowed: true, revision: 1, proposalCount: 1,
        approved: 1, toCreate: 1, existing: 0, blocks: [], warnings: [], checks: [], signature: "assinatura-A" });
      await waitFor('!!document.querySelector("section[aria-label=\\"Capacidades que serão publicadas\\"]")');
      const text = await evaluate<string>('document.querySelector("section[aria-label=\\"Capacidades que serão publicadas\\"]").innerText');
      assert.match(text, /Capacidade Banco de Dados/);
      assert.match(text, /120 h/);
      const checkbox = ".planning-publication-preview input[type=checkbox]";
      await waitFor(`document.querySelector('${checkbox}')?.checked && !document.querySelector('${checkbox}').disabled`);
      for (const theme of ["light", "dark"]) for (const width of [375, 1366]) {
        await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
        await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
        await capture(`publicacao-${theme}-${width}`);
      }
      await evaluate(`document.querySelector('${checkbox}').click()`);
      await waitFor("document.body.innerText.includes('Selecione ao menos uma proposta.')");
      assert.equal(await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent === 'Confirmar publicação').disabled"), true);
      await evaluate(`document.querySelector('${checkbox}').click()`);
      await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/publish-preview' && r.method === 'POST')");
      assert.deepEqual(await evaluate("adminTest.pending.find(r => r.path === '/api/semester-plans/1/publish-preview').body"), { proposalIds: [10] });
      await reply('/api/semester-plans/1/publish-preview', { allowed: true, revision: 1, proposalCount: 1,
        approved: 1, toCreate: 1, existing: 0, blocks: [], warnings: [], checks: [], signature: "assinatura-A" });
      await waitFor(`!document.querySelector('${checkbox}').disabled`);
      await evaluate("adminTest.click('Cancelar')");
      await evaluate("adminTest.click('Devolver para correção')");
      await waitFor("!!document.querySelector('[role=dialog] textarea')");
      assert.equal(await evaluate("document.querySelector('[role=dialog] button[type=submit]').disabled"), true);
      await evaluate("document.querySelector('[role=dialog] form button[type=button]').click()");
    });
    await t.test("prévia de publicação antiga não habilita publicação no novo semestre", async () => {
      await reset(); await select(1); await load(1, 'Proposta 1', 'Aprovada');
      await evaluate("adminTest.click('Conferir publicação')");
      await waitFor("adminTest.pending.some(r => r.path === '/api/semester-plans/1/publish-preview')");
      await select(2); await load(2);
      await reply('/api/semester-plans/1/publish-preview', { allowed: true, revision: 1, proposalCount: 1,
        approved: 1, toCreate: 1, existing: 0, blocks: [], warnings: [], checks: [], signature: "assinatura-A" });
      await evaluate("new Promise(r => setTimeout(r, 50))");
      assert.equal(await evaluate("document.body.innerText.includes('Confirmar publicação')"), false);
      assert.equal(await evaluate("adminTest.calls.some(r => r.path.endsWith('/publish'))"), false);
    });
  } finally { console.log(`Capturas sintéticas do planejamento: ${screenshotDir}`); await browser.close(); }
});
