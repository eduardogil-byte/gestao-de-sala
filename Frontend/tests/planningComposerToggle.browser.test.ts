import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("Criar planejamento abre, fecha e reabre o formulário sem gravar propostas", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  const reply = async (path: string, body: unknown) => {
    await waitFor(`adminTest.pending.some(r => r.path === ${JSON.stringify(path)})`);
    await evaluate(`adminTest.reply(${JSON.stringify(path)}, ${JSON.stringify(body)})`);
  };
  const button = "document.querySelector('button[aria-controls=\"planning-composer\"]')";
  try {
    await reply("/api/semester-plans?semesterId=1", [{ id: 1 }]);
    await reply("/api/semester-plans/1", { id: 1, semesterId: 1, revision: 1, proposals: [] });
    await reply("/api/semester-plans/1/history", []);
    assert.equal(await evaluate(`${button}.getAttribute('aria-expanded')`), "false");
    for (let index = 0; index < 2; index++) {
      await evaluate("adminTest.click('Criar planejamento')");
      await reply("/api/semester-plans/options?semesterId=1", []);
      await waitFor("!!document.querySelector('#planning-composer .planning-composer')");
      assert.equal(await evaluate(`${button}.getAttribute('aria-expanded')`), "true");
      await evaluate("adminTest.click('Criar planejamento')");
      await waitFor("!document.querySelector('#planning-composer')");
      assert.equal(await evaluate(`${button}.getAttribute('aria-expanded')`), "false");
    }
    assert.equal(await evaluate("adminTest.calls.some(r => r.method === 'POST')"), false);
  } finally { await close(); }
});
