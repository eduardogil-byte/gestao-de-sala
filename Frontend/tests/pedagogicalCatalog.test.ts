import assert from "node:assert/strict";
import test from "node:test";
import {
  nextCatalogCode, canEditCatalog, catalogErrorMessage, catalogPath, parseHours, parseOrder,
  shiftHours, workloadText,
  readCatalogLocation, catalogLocationUrl,
} from "../src/lib/pedagogicalCatalog.ts";

test("links do catálogo preservam hierarquia, parâmetros externos e rejeitam IDs inválidos", () => {
  const expected = { courseId: 2, moduleId: 5, unitId: 8 };
  const url = catalogLocationUrl(expected, "https://example.test/app?outro=valor#main-content");
  assert.deepEqual(readCatalogLocation(url.search), expected);
  assert.equal(url.searchParams.get("outro"), "valor");
  assert.equal(url.hash, "#main-content");
  assert.deepEqual(readCatalogLocation("?catalog=2/5"), { courseId: 2, moduleId: 5, unitId: null });
  for (const value of ["0", "-1", "1//2", "1/2/3/4", "1e3", "9007199254740992"]) {
    assert.deepEqual(readCatalogLocation(`?catalog=${value}`), { courseId: null, moduleId: null, unitId: null });
  }
});

test("caminhos mantêm curso, módulo e UC no contexto selecionado", () => {
  assert.equal(catalogPath(), "/courses");
  assert.equal(catalogPath(2), "/courses/2/modules");
  assert.equal(catalogPath(2, 5), "/courses/2/modules/5/curricular-units");
  assert.equal(catalogPath(2, 5, 8), "/courses/2/modules/5/curricular-units/8");
});

test("formulários preservam horas fracionárias e CH indefinida", () => {
  assert.equal(parseHours("12,50"), 12.5);
  assert.equal(parseHours(" 1.25 "), 1.25);
  assert.equal(parseHours("", true), null);
  assert.throws(() => parseHours(""));
  assert.throws(() => parseHours("0", true));
  assert.throws(() => parseHours("1,234"));
  assert.throws(() => parseHours("24.01", false, 24));
  assert.equal(parseOrder(" 3 "), 3);
  assert.throws(() => parseOrder("0"));
  assert.throws(() => parseOrder("1.5"));
});

test("duração do turno cadastrado não é arredondada", () => {
  const shift = { id: 1, name: "Manhã", startsAt: "08:00:00", endsAt: "12:00:00" };
  assert.equal(shiftHours(shift), "4");
  assert.equal(shiftHours({ ...shift, endsAt: "09:15:00" }), "1.25");
  assert.equal(shiftHours({ ...shift, endsAt: "09:01:00" }), null);
});

test("resumo traduz os estados recebidos da API sem recalcular o estado", () => {
  const base = {
    curricularUnitId: 8, plannedHours: 4, capabilityHours: 2, hoursPerShift: 4,
    missingHours: 2, excessHours: 0, requiredMeetings: 1,
  };
  assert.equal(workloadText({ ...base, status: "Undefined" }), "CH não definida");
  assert.equal(workloadText({ ...base, status: "Balanced" }), "Carga horária completa");
  assert.equal(workloadText({ ...base, status: "MissingHours" }), "Faltam 2 horas");
  assert.equal(workloadText({ ...base, status: "ExcessHours", excessHours: 1.25 }), "Excedem 1,25 horas");
});

test("escrita é mostrada só ao administrador e erros comuns têm mensagem clara", () => {
  assert.equal(canEditCatalog(["Professor"]), false);
  assert.equal(canEditCatalog(["Professor", "Admin"]), true);
  assert.match(catalogErrorMessage({ status: 403 }), /permissão/);
  assert.match(catalogErrorMessage({ status: 404 }), /não encontrado/);
  assert.equal(catalogErrorMessage(Object.assign(new Error("Código repetido"), { status: 409 })),
    "Código repetido");
  assert.equal(catalogErrorMessage(Object.assign(new Error("Campo inválido"), { status: 400 })),
    "Campo inválido");
});

test("novos códigos começam em 1 e avançam após o maior sufixo numérico", () => {
  assert.equal(nextCatalogCode("C", []), "C1");
  assert.equal(nextCatalogCode("UC", []), "UC1");
  assert.equal(nextCatalogCode("C", ["C1", "C9", "C3"]), "C10");
  assert.equal(nextCatalogCode("UC", ["UC1", "UC12", "UC3"]), "UC13");
  assert.equal(nextCatalogCode("C", [" c02 ", "AUT", "C-7", "C1.5", "UC99", "C"]), "C3");
  assert.equal(nextCatalogCode("UC", ["uc009", "UC+20", "UC1e3", "UC١٠"]), "UC10");
  assert.equal(nextCatalogCode("C", ["C9007199254740993"]), "C9007199254740994");
});

test("código da turma usa dois dígitos sem truncar a sequência após 99", () => {
  assert.equal(nextCatalogCode("T-", [], 2), "T-01");
  assert.equal(nextCatalogCode("T-", ["T-01", " t-09 ", "T-03", "LEGADO", "T-X"], 2), "T-10");
  assert.equal(nextCatalogCode("T-", ["T-99"], 2), "T-100");
});
