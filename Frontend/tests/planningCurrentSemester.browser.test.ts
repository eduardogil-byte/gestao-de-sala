import assert from "node:assert/strict";
import test from "node:test";
import { chromePath, openAdminFixture } from "./helpers/browser.ts";

test("planejamento abre no semestre de hoje e preserva a troca manual", { skip: !chromePath, timeout: 60000 }, async () => {
  const { evaluate, waitFor, close } = await openAdminFixture();
  try {
    const today = await evaluate<string>("new Date().toLocaleDateString('sv-SE')");
    const year = Number(today.slice(0, 4));
    const future = { id: 1, name: "Próximo", startDate: `${year + 1}-01-01`, endDate: `${year + 1}-06-30` };
    const past = { id: 2, name: "Anterior", startDate: `${year - 1}-07-01`, endDate: `${year - 1}-12-31` };
    const current = { id: 3, name: "Vigente", startDate: today, endDate: today };
    const selector = "document.querySelector('select[aria-label=\"Selecionar semestre do planejamento\"]')";
    for (const role of ["Admin", "Professor"]) {
      for (const scenario of [
        { semesters: [future, past, current], expected: "3" },
        { semesters: [past, future], expected: "1" },
        { semesters: [{ ...past, id: 4, startDate: `${year - 2}-01-01`, endDate: `${year - 2}-06-30` }, past], expected: "2" },
        { semesters: [], expected: "" },
      ]) {
        const assignments = scenario.semesters.map(item => ({ semesterId: item.id, curricularUnitId: 40, endedAtUtc: null,
          teacherId: role === "Professor" && scenario.expected === "3" && item.id === 1 ? "other" : "teacher" }));
        await evaluate(`adminTest.reset('planning', '${role}'); adminTest.catalog['/api/semesters'] = ${JSON.stringify(scenario.semesters)};
          adminTest.catalog['/api/assignments'] = ${JSON.stringify(assignments)}`);
        await waitFor(`${selector}?.value === '${scenario.expected}'`);
        if (scenario.expected) {
          await waitFor(`adminTest.calls.some(r => r.path === '/api/semester-plans?semesterId=${scenario.expected}')`);
          assert.equal(await evaluate("adminTest.calls.filter(r => r.path.startsWith('/api/semester-plans?')).length"), 1);
        }
        if (scenario.expected === "3") {
          assert.deepEqual(await evaluate(`[...${selector}.options].map(o => o.value).filter(Boolean)`),
            role === "Admin" ? ["3", "1", "2"] : ["3", "2"]);
          const target = role === "Admin" ? "1" : "2";
          await evaluate(`adminTest.select('Semestre', '${target}')`);
          await waitFor(`${selector}.value === '${target}'`);
          await waitFor(`adminTest.calls.some(r => r.path === '/api/semester-plans?semesterId=${target}')`);
        }
      }
    }
  } finally { await close(); }
});
