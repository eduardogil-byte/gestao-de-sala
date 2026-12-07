// Suspensão temporária: mantém os registros e permite reativar a interface depois.
export const loansEnabled = false;
// Análise avançada adiada para depois do MVP; preserva o código para reativação.
export const opportunitiesEnabled = false;
// Ocultas apenas do menu lateral; remover daqui para voltar a exibir.
const hiddenFromSidebar: Page[] = ["schedules", "opportunities"];

export type Page =
  | "dashboard"
  | "agenda"
  | "room-timeline"
  | "opportunities"
  | "imports"
  | "exports"
  | "instructor-agenda"
  | "rooms"
  | "academic"
  | "pedagogical-catalog"
  | "teachers"
  | "schedules"
  | "semester-planning"
  | "bookings"
  | "loans"
  | "notifications";

export type NavigationItem = {
  page: Page;
  label: string;
  teacherLabel?: string;
  icon: "dashboard" | "calendar" | "timeline" | "instructor" | "planning" | "schedule" | "door" | "opportunity" | "spreadsheet" | "import" | "export" | "catalog" | "people" | "booking" | "loan" | "bell" | "course";
  adminOnly?: boolean;
};

export type NavigationSection = { title: string; items: NavigationItem[]; icon?: NavigationItem["icon"] };

const sections: NavigationSection[] = [
  {
    title: "Visão geral",
    items: [
      { page: "dashboard", label: "Visão geral", icon: "dashboard" },
    ],
  },
  {
    title: "Planejamento",
    items: [
      { page: "bookings", label: "Reservas", icon: "booking" },
      { page: "room-timeline", label: "Cronograma de Ambientes", icon: "timeline" },
      { page: "instructor-agenda", label: "Agenda dos Instrutores", teacherLabel: "Minha Agenda", icon: "instructor" },
      { page: "semester-planning", label: "Planejamento Semestral", icon: "planning" },
      { page: "schedules", label: "Geração avançada", icon: "schedule", adminOnly: true },
    ],
  },
  {
    title: "Pedagógico",
    items: [
      { page: "pedagogical-catalog", label: "Catálogo Pedagógico", icon: "catalog" },
      { page: "academic", label: "Turmas e semestres", teacherLabel: "Minhas turmas", icon: "course" },
      { page: "teachers", label: "Instrutores", icon: "people", adminOnly: true },
    ],
  },
  {
    title: "Ambientes",
    items: [
      { page: "rooms", label: "Ambientes", icon: "door" },
      { page: "opportunities", label: "Oportunidades de Ambientes", icon: "opportunity", adminOnly: true },
    ],
  },
  {
    title: "Gestão",
    items: [
      { page: "imports", label: "Importar Dados", icon: "import", adminOnly: true },
      { page: "exports", label: "Exportar Dados", icon: "export", adminOnly: true },
    ],
  },
  {
    title: "Colaboração",
    items: [{ page: "loans", label: "Empréstimos", icon: "loan" }],
  },
];

/** Dados de uma página, mesmo quando ela não aparece no menu lateral. */
export function getPageItem(page: Page): NavigationItem | undefined {
  return sections.flatMap((section) => section.items).find((item) => item.page === page);
}

export function getNavigationSections(isAdmin: boolean): NavigationSection[] {
  return buildSections(isAdmin)
    .map((section) => ({ ...section, items: section.items.filter((item) => !hiddenFromSidebar.includes(item.page)) }))
    .filter((section) => section.items.length > 0);
}

function buildSections(isAdmin: boolean): NavigationSection[] {
  const item = (page: Page, label?: string): NavigationItem => {
    const existing = sections.flatMap((section) => section.items).find((entry) => entry.page === page)!;
    return label ? { ...existing, label } : { ...existing };
  };
  if (isAdmin) {
    return [
      { title: "Visão geral", items: [item("dashboard")] },
      // Sem ícone de grupo: o Planejamento Semestral aparece como item direto "Planejamento".
      { title: "Planejamento", items: [item("semester-planning", "Planejamento"), item("schedules")] },
      { title: "Reservas", items: [item("bookings")] },
      { title: "Agenda", icon: "calendar", items: [item("room-timeline", "Agenda dos ambientes"), item("instructor-agenda"), ...(loansEnabled ? [item("loans")] : [])] },
      { title: "Cadastros", icon: "catalog", items: [item("pedagogical-catalog"), item("rooms"), item("teachers"), item("academic", "Turmas e semestres")] },
      { title: "Importar e exportar", icon: "import", items: [item("opportunities"), item("imports"), item("exports")] },
    ];
  }
  return [
    { title: "Visão geral", items: [item("dashboard")] },
    { title: "Meu trabalho", items: [{ ...item("semester-planning"), teacherLabel: "Meu planejamento" }, item("bookings"),
      item("instructor-agenda"), item("academic"),
      ...(loansEnabled ? [item("loans")] : [])] },
    { title: "Consultas", items: [{ ...item("room-timeline"), teacherLabel: "Agenda dos ambientes" },
      item("rooms"), item("pedagogical-catalog")] },
  ];
}
