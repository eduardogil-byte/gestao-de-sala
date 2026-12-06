import assert from "node:assert/strict";
import test from "node:test";
import { getNavigationSections, getPageItem } from "../src/lib/navigation.ts";

const itemsFor = (isAdmin: boolean): string[] => getNavigationSections(isAdmin)
  .flatMap((section) => section.items.map((item) => item.page));

test("admin encontra as áreas de gestão", () => {
  const items = itemsFor(true);
  const sections = getNavigationSections(true);
  assert.deepEqual(sections.map(section => section.title), ['Visão geral', 'Planejamento', 'Reservas', 'Agenda', 'Cadastros', 'Importar e exportar']);
  assert.deepEqual(sections[1].items.map(item => item.page), ['semester-planning']);
  assert.deepEqual(sections[2].items.map(item => item.page), ['bookings']);
  assert.deepEqual(sections[3].items.map(item => item.page), ['room-timeline', 'instructor-agenda']);
  assert.equal(sections[3].items[0].label, 'Agenda dos ambientes');
  assert.ok(!items.includes("agenda"));
  assert.equal(items.filter((page) => page === "instructor-agenda").length, 1);
  assert.ok(items.indexOf("room-timeline") < items.indexOf("instructor-agenda"));
  for (const page of ["imports", "exports", "academic"]) {
    assert.ok(items.includes(page), `menu administrativo deve incluir ${page}`);
  }
});

test("geração avançada e oportunidades ficam fora do menu sem perder o título", () => {
  for (const isAdmin of [true, false]) {
    assert.ok(!itemsFor(isAdmin).includes("schedules"));
    assert.ok(!itemsFor(isAdmin).includes("opportunities"));
  }
  assert.equal(getPageItem("schedules")?.label, "Geração avançada");
  assert.equal(getPageItem("opportunities")?.label, "Oportunidades de Ambientes");
});

test("menu de professor mantém tarefas cotidianas e oculta áreas administrativas", () => {
  const items = itemsFor(false);
  for (const page of ["bookings", "room-timeline", "instructor-agenda", "academic"]) {
    assert.ok(items.includes(page), `menu de professor deve incluir ${page}`);
  }
  assert.ok(!items.includes("agenda"));
  assert.equal(items.filter((page) => page === "instructor-agenda").length, 1);
  assert.ok(items.indexOf("instructor-agenda") < items.indexOf("room-timeline"));
  const work = getNavigationSections(false).find(section => section.title === "Meu trabalho")!;
  assert.deepEqual(work.items.map(item => item.page), ["instructor-agenda", "academic", "semester-planning", "bookings"]);
  assert.equal(work.items.find(item => item.page === "semester-planning")?.teacherLabel, "Meu planejamento");
  const consultations = getNavigationSections(false).find(section => section.title === "Consultas")!;
  assert.deepEqual(consultations.items.map(item => item.page), ["room-timeline", "rooms", "pedagogical-catalog"]);
  assert.equal(consultations.items[0].teacherLabel, "Agenda dos ambientes");
  for (const page of ["schedules", "opportunities", "imports", "exports", "loans", "teachers"]) {
    assert.ok(!items.includes(page), `menu de professor não deve incluir ${page}`);
  }
});

test("empréstimos ficam fora dos dois menus e Instrutores permanece para Admin", () => {
  assert.ok(!itemsFor(true).includes("loans"));
  assert.ok(!itemsFor(false).includes("loans"));
  assert.ok(itemsFor(true).includes("teachers"));
  assert.ok(!getNavigationSections(false).some(section => section.title === "Colaboração"));
});

test("rótulo da agenda docente depende do perfil", () => {
  const admin = getNavigationSections(true).flatMap((section) => section.items).find((item) => item.page === "instructor-agenda");
  assert.equal(admin?.label, "Agenda dos Instrutores");
  assert.equal(admin?.teacherLabel, "Minha Agenda");
});

test("notificações ficam fora do menu lateral dos dois perfis", () => {
  assert.ok(!itemsFor(true).includes("notifications"));
  assert.ok(!itemsFor(false).includes("notifications"));
});
