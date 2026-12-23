import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  BookOpen,
  Presentation,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ClipboardList,
  DoorOpen,
  Download,
  GraduationCap,
  Handshake,
  Import,
  LayoutDashboard,
  Link2,
  LockKeyhole,
  Layers3,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCcw,
  SearchCheck,
  Sun,
  Table2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Access, RequiredPasswordChange } from "./pages/Access";
import { Dashboard } from "./pages/Dashboard";
import { RoomOpportunities } from "./pages/RoomOpportunities";
import { InstitutionalImport } from "./pages/InstitutionalImport";
import { ExportData } from "./pages/ExportData";
import { Agenda } from "./pages/Agenda";
import { RoomTimeline, type TimelineContext } from "./pages/RoomTimeline";
import { InstructorAgenda } from "./pages/InstructorAgenda";
import { Rooms } from "./pages/Rooms";
import { Academic } from "./pages/Academic";
import { PedagogicalCatalog } from "./pages/PedagogicalCatalog";
import { Teachers } from "./pages/Teachers";
import { Schedules } from "./pages/Schedules";
import { SemesterPlanning } from "./pages/SemesterPlanning";
import { Bookings } from "./pages/Bookings";
import { Loans } from "./pages/Loans";
import { Notifications } from "./pages/Notifications";
import { NotificationPopover } from "./components/NotificationPopover";
import { DataProvider, useData } from "./lib/data";
import { post, read, tokenStore } from "./lib/api";
import { localDate, nextDate, resultMessage } from "./lib/utils";
import { getNavigationSections, getPageItem, loansEnabled, opportunitiesEnabled, type NavigationItem, type Page } from "./lib/navigation";
import { Busy, Field, Modal, Notice } from "./components/UI";
import { weekStart } from "./components/BookingCalendars";
import type { User, AgendaOccupation } from "./types";

const navIcons = {
  dashboard: LayoutDashboard,
  calendar: CalendarDays,
  timeline: CalendarRange,
  instructor: UserRound,
  planning: Layers3,
  schedule: Table2,
  door: DoorOpen,
  opportunity: SearchCheck,
  spreadsheet: Table2,
  import: Import,
  export: Download,
  catalog: BookOpen,
  people: Presentation,
  booking: ClipboardList,
  loan: Handshake,
  bell: Bell,
  course: CalendarDays,
} satisfies Record<NavigationItem["icon"], typeof LayoutDashboard>;

function Workspace({ user, onLogout, onPasswordChanged, onOwnPasswordReset, institutionalNotice = "", institutionalError = "" }: { user: User; onLogout: () => void; onPasswordChanged: () => void; onOwnPasswordReset: (password: string) => void; institutionalNotice?: string; institutionalError?: string }) {
  const { data, loading, error, refresh, refreshRevision } = useData();
  const [page, setPage] = useState<Page>(() => new URLSearchParams(window.location.search).has("catalog") ? "pedagogical-catalog" : "dashboard");
  const planningCloseGuard = useRef<(() => Promise<boolean>) | null>(null);
  useEffect(() => {
    const restore = async () => {
      if (new URLSearchParams(window.location.search).has("catalog")) {
        if (planningCloseGuard.current && !await planningCloseGuard.current()) {
          const url = new URL(window.location.href);
          url.searchParams.delete("catalog");
          window.history.pushState({ catalogReturnPage: "semester-planning" }, "", url);
          return;
        }
        setPage("pedagogical-catalog");
      }
      else setPage((current) => current === "pedagogical-catalog" ? (window.history.state?.catalogReturnPage ?? "dashboard") : current);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const [related, setRelated] = useState<{ page: Page; id: number; semesterId?: number | null } | null>(null);
  const [reviewFocus, setReviewFocus] = useState<{ semesterId: number; teacherId: string } | null>(null);
  const [instructorAgendaTeacher, setInstructorAgendaTeacher] = useState<string | null>(null);
  const [bookingLaunch, setBookingLaunch] = useState<{ create: true } | { bookingId: number } | null>(null);
  useEffect(() => {
    if (page === "bookings" && bookingLaunch && !loading) setBookingLaunch(null);
  }, [page, bookingLaunch, loading]);
  const [agendaFocus, setAgendaFocus] = useState<{ date: string; roomId: number; occupationId: number } | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<{ semesterId: number; roomId?: number; classGroupId?: number; anchor: string; shiftId?: number } | null>(null);
  const timelineContext = useRef<TimelineContext | null>(null);
  const [opportunityFilter, setOpportunityFilter] = useState<{ semesterId: number; roomId: number } | null>(null);
  const [exportFilter, setExportFilter] = useState<{ semesterId: number; secondSemesterId: number | null; roomId: number | null } | null>(null);
  const [importKind, setImportKind] = useState<"Ambientes" | "Recursos" | "Docentes">("Ambientes");
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [accountOpen, setAccountOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("salagest-theme") !== "light");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const accountHeaderRef = useRef<HTMLButtonElement>(null);
  const menuReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLElement>(null);
  const accountAreaRef = useRef<HTMLDivElement>(null);
  const firstAccountActionRef = useRef<HTMLButtonElement>(null);
  const [occupations, setOccupations] = useState<AgendaOccupation[]>([]);
  const [agendaLoading, setAgendaLoading] = useState(true);
  const [agendaError, setAgendaError] = useState("");
  const agendaRequest = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const [unread, setUnread] = useState<number | null>(null);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkPassword, setLinkPassword] = useState("");
  const [linkError, setLinkError] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("salagest-theme", darkMode ? "dark" : "light");
  }, [darkMode]);
  async function changePassword(event: React.FormEvent) {
    event.preventDefault(); setPasswordError(""); setPasswordBusy(true);
    try {
      await post("/auth/change-password", { currentPassword, newPassword });
      setCurrentPassword(""); setNewPassword(""); onPasswordChanged();
    } catch (reason) { setPasswordError(resultMessage(reason)); }
    finally { setPasswordBusy(false); }
  }
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await read<{ count: number }>(
          "/notifications/unread-count",
        );
        if (active) setUnread(result.count);
      } catch {
        if (active) setUnread(null);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    window.addEventListener("salagest:notifications-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("salagest:notifications-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refreshRevision]);
  useEffect(() => {
    let active = true;
    void read<{ enabled: boolean }>("/auth/institutional/config")
      .then((config) => { if (active) setSsoEnabled(config.enabled === true); })
      .catch(() => { if (active) setSsoEnabled(false); });
    return () => { active = false; };
  }, []);
  async function beginInstitutionalLink() {
    if (linkBusy || !linkPassword) return;
    setLinkBusy(true); setLinkError("");
    try {
      const { ticket } = await post<{ ticket: string }>("/auth/institutional/link/start", { password: linkPassword });
      setLinkPassword("");
      const form = document.createElement("form");
      form.method = "post";
      form.action = "/api/auth/institutional/link";
      const input = document.createElement("input");
      input.type = "hidden"; input.name = "ticket"; input.value = ticket;
      form.append(input); document.body.append(form); form.submit();
    } catch (reason) {
      setLinkError(resultMessage(reason));
      setLinkPassword("");
      setLinkBusy(false);
    }
  }
  const admin = user.roles.includes("Admin");
  useEffect(() => {
    if (!admin) return;
    const group = getNavigationSections(true).find((section) => section.icon && section.items.some((item) => item.page === page));
    if (group) setExpandedGroups((previous) => ({ ...previous, [group.title]: true }));
  }, [admin, page]);
  useEffect(() => {
    if (!menu) return;
    const menuElement = menuRef.current;
    const focusable = () => Array.from(menuElement?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    menuElement?.querySelector<HTMLElement>("[aria-current='page']")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const returnFocus = menuReturnFocusRef.current ?? menuButtonRef.current;
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [menu]);
  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!accountAreaRef.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        window.requestAnimationFrame(() => accountHeaderRef.current?.focus());
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen]);
  const reloadAgenda = useCallback(async () => {
    const request = ++agendaRequest.current;
    setAgendaLoading(true);
    try {
      const from = localDate(new Date());
      const rows = await read<AgendaOccupation[]>(
        `/agenda?from=${weekStart(from)}T00:00:00&to=${nextDate(from, 30)}T00:00:00`,
      );
      if (request === agendaRequest.current) {
        setOccupations(rows);
        setAgendaError("");
      }
    } catch (e) {
      if (request === agendaRequest.current) setAgendaError(resultMessage(e));
    } finally {
      if (request === agendaRequest.current) setAgendaLoading(false);
    }
  }, []);
  useEffect(() => {
    void reloadAgenda();
  }, [reloadAgenda]);
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const open = async (p: string) => {
    if (p === "opportunities" && !opportunitiesEnabled) return false;
    if (p === "notifications") {
      setNotificationsOpen(true); setAccountOpen(false); setMenu(false);
      return true;
    }
    if (page === "semester-planning" && planningCloseGuard.current && !await planningCloseGuard.current()) return false;
    setNotificationsOpen(false);
    if (p === "pedagogical-catalog" && page !== p) {
      window.history.replaceState({ ...window.history.state, catalogReturnPage: page }, "");
      const url = new URL(window.location.href);
      url.searchParams.set("catalog", "");
      window.history.pushState(null, "", url);
    } else if (page === "pedagogical-catalog" && p !== page) {
      const url = new URL(window.location.href);
      url.searchParams.delete("catalog");
      window.history.pushState({ catalogReturnPage: p }, "", url);
    }
    if (page === "room-timeline" && timelineContext.current) timelineContext.current.scrollY = window.scrollY;
    if (p === "room-timeline" && page !== p && timelineContext.current && timelineContext.current.view !== "semester") {
      const today = localDate(new Date());
      const saved = timelineContext.current;
      const semester = data.semesters.find(item => String(item.id) === saved.semesterId);
      timelineContext.current = {
        ...saved, anchor: today, selectedDay: today, scrollY: 0,
        semesterId: semester && semester.startDate <= today && today <= semester.endDate ? saved.semesterId : "",
      };
    }
    setAccountOpen(false);
    setRelated(null);
    setReviewFocus(null);
    setInstructorAgendaTeacher(null);
    setBookingLaunch(null);
    setAgendaFocus(null);
    setTimelineFilter(null);
    setOpportunityFilter(null);
    setExportFilter(null);
    if (p === "imports") setImportKind("Ambientes");
    setPage(p as Page);
    setMenu(false);
    if (p !== "room-timeline" || !timelineContext.current?.scrollY) scrollToTop();
    return true;
  };
  const openTimeline = (semesterId: number, roomId: number, anchor?: string, shiftId?: number) => {
    timelineContext.current = null;
    const semester = data.semesters.find((item) => item.id === semesterId);
    setTimelineFilter({ semesterId, roomId, anchor: anchor ?? semester?.startDate ?? localDate(new Date()), shiftId });
    setPage("room-timeline");
    scrollToTop();
  };
  const openOpportunity = (semesterId: number, roomId: number) => {
    if (!opportunitiesEnabled) return;
    setOpportunityFilter({ semesterId, roomId });
    setPage("opportunities");
    scrollToTop();
  };
  const openDashboardExport = (semesterId: number, secondSemesterId: number | null, roomId: number | null) => {
    setExportFilter({ semesterId, secondSemesterId, roomId });
    setPage("exports");
    scrollToTop();
  };
  async function openNotification(type: string, id: number, semesterId?: number | null, teacherId?: string) {
    const target = ({ Occupation: "room-timeline", Booking: "bookings", Loan: "loans",
      SemesterPlan: "semester-planning", PlanProposal: "semester-planning", PlanReview: "semester-planning",
      Assignment: "instructor-agenda", Room: "rooms" } as Record<string, Page>)[type];
    if (!target) return;
    if (!await open(target)) return;
    if (type === "PlanReview" && semesterId != null && teacherId) { setReviewFocus({ semesterId, teacherId }); return; }
    setRelated({ page: target, id, semesterId: type === "PlanProposal" ? semesterId : undefined });
  }
  async function openClassAgenda(classId: number, semesterId: number) {
    if (!await open("room-timeline")) return;
    timelineContext.current = null;
    setTimelineFilter({ classGroupId: classId, semesterId, anchor: data.semesters.find(item => item.id === semesterId)?.startDate ?? localDate(new Date()) });
  }
  async function openInstructorAgenda(teacherId: string) {
    if (await open("instructor-agenda")) setInstructorAgendaTeacher(teacherId);
  }
  const navigation = getNavigationSections(admin);
  const current = navigation.flatMap((section) => section.items).find((item) => item.page === page)
    ?? (admin ? getPageItem(page) : undefined);
  const openAccount = () => {
    setNotificationsOpen(false);
    const next = !accountOpen;
    setAccountOpen(next);
    if (next) window.requestAnimationFrame(() => firstAccountActionRef.current?.focus());
  };
  return (
    <div className="app-workspace min-h-screen bg-canvas flex">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-skybrand-600 focus:px-4 focus:py-2 focus:text-white">Ir para o conteúdo</a>
      {menu && (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-slate-900/60 z-30 lg:hidden"
          onClick={() => { setAccountOpen(false); setMenu(false); }}
        />
      )}
      <aside
        id="primary-navigation"
        ref={menuRef}
        aria-label="Menu principal"
        className={`salagest-sidebar fixed top-0 bottom-0 left-0 z-40 w-[256px] ${collapsed ? "lg:w-[76px]" : "lg:w-[256px]"} bg-[#0e172a] text-white flex flex-col border-r border-[#2b3b57] transition-[width,transform] lg:translate-x-0 ${menu ? "visible translate-x-0" : "invisible -translate-x-full lg:visible"}`}
      >
        <div className={`h-[90px] shrink-0 flex items-center justify-between ${collapsed ? "px-4 lg:px-3 lg:justify-center" : "pl-6 pr-2"}`}>
          <div className={collapsed ? "lg:hidden" : ""}>
            <span className="block text-[35px] leading-none font-black italic tracking-[-.075em] text-white">SalaGest</span>
            <span className="sr-only">Gestão de ambientes</span>
          </div>
          <button
            type="button"
            aria-label="Fechar menu"
            className="lg:hidden min-w-11 min-h-11 flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-300"
            onClick={() => { setAccountOpen(false); setMenu(false); }}
          >
            <X size={20} />
          </button>
          <button type="button" aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            aria-expanded={!collapsed} aria-controls="primary-navigation"
            className="hidden lg:flex min-w-10 min-h-10 items-center justify-center rounded-lg border border-[#32435f] bg-[#111d32] text-slate-200 hover:bg-white/10 hover:text-white"
            onClick={() => { setAccountOpen(false); setCollapsed(!collapsed); }}>
            {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
          </button>
        </div>
        <div className={`salagest-sidebar-scroll ${collapsed ? "lg:px-2" : ""} min-h-0 px-3 pt-2 pb-4 flex-1 overflow-y-auto overflow-x-hidden`}>
          <nav aria-label="Navegação principal" className={admin ? "space-y-1" : "space-y-4"}>
            {navigation.map((section) => {
              const GroupIcon = section.icon ? navIcons[section.icon] : null;
              const expanded = !!expandedGroups[section.title];
              const groupId = `nav-group-${section.items[0].page}`;
              const groupActive = section.items.some((item) => item.page === page);
              return (
              <section key={section.title} aria-label={section.title}>
                {admin && GroupIcon ? <button type="button" aria-expanded={expanded} aria-controls={groupId}
                  aria-label={section.title} title={collapsed ? section.title : undefined}
                  onClick={() => {
                    const expandSidebar = collapsed && window.matchMedia("(min-width: 1024px)").matches;
                    setCollapsed(false);
                    setExpandedGroups((previous) => ({ ...previous, [section.title]: expandSidebar || !expanded }));
                  }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-[9px] px-4 py-2 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-300 ${collapsed ? "lg:justify-center lg:px-2" : ""} ${groupActive ? "text-white bg-white/[.07]" : "text-[#d4e0f2] hover:bg-white/[.07] hover:text-white"}`}>
                  <GroupIcon aria-hidden="true" size={19} strokeWidth={1.8} className="shrink-0" />
                  <span className={collapsed ? "lg:sr-only" : ""}>{section.title}</span>
                  <ChevronDown aria-hidden="true" size={16} className={`ml-auto shrink-0 transition-transform ${expanded ? "" : "-rotate-90"} ${collapsed ? "lg:hidden" : ""}`} />
                </button> : !admin && section.items.length > 1 && <p className={`mb-1.5 px-4 text-xs font-semibold uppercase tracking-[.08em] text-[#94a8c8] ${collapsed ? "lg:sr-only" : ""}`}>
                  {section.title}
                </p>}
                <div id={groupId} hidden={!!GroupIcon && !expanded} className={`${admin ? "space-y-0.5" : "space-y-1.5"} ${GroupIcon ? `ml-4 border-l border-[#32435f] pl-1 ${collapsed ? "lg:hidden" : ""}` : ""}`}>
                  {section.items.map((item) => {
                    const Icon = navIcons[item.icon];
                    const active = page === item.page;
                    return (
                      <button
                        type="button"
                        key={item.page}
                        aria-label={item.teacherLabel && !admin ? item.teacherLabel : item.label}
                        title={collapsed ? (item.teacherLabel && !admin ? item.teacherLabel : item.label) : undefined}
                        aria-current={active ? "page" : undefined}
                        onClick={() => open(item.page)}
                        className={`w-full ${admin ? "min-h-11 gap-3 py-2" : "min-h-[50px] gap-4 py-2.5"} flex items-center rounded-[9px] px-4 text-[14px] leading-5 text-left font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-300 ${collapsed ? "lg:justify-center lg:px-2" : ""} ${active ? "bg-[#12377e] text-white font-semibold" : "text-[#d4e0f2] hover:bg-white/[.07] hover:text-white"}`}
                      >
                        <Icon aria-hidden="true" size={19} strokeWidth={1.8} className="shrink-0" />
                        <span className={collapsed ? "lg:sr-only" : ""}>{item.teacherLabel && !admin ? item.teacherLabel : item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
              );
            })}
          </nav>
        </div>
      </aside>
      <div className={`flex-1 min-w-0 ${collapsed ? "lg:pl-[76px]" : "lg:pl-[256px]"}`}>
        <header className="h-[76px] bg-[#0e172a] border-b border-[#2b3b57] px-3 sm:px-5 md:px-8 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              ref={menuButtonRef}
              className="lg:hidden min-w-11 min-h-11 flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10"
              aria-label="Abrir menu"
              aria-expanded={menu}
              aria-controls="primary-navigation"
              onClick={() => { menuReturnFocusRef.current = menuButtonRef.current; setMenu(true); }}
            >
              <Menu size={23} />
            </button>
            <div>
              <p className="text-[10px] uppercase font-bold tracking-[.12em] text-slate-400">
                SalaGest · Plataforma institucional
              </p>
              <p className="text-sm font-semibold text-white mt-1 truncate max-w-[28vw] sm:max-w-none">
                {(current?.teacherLabel && !admin ? current.teacherLabel : current?.label) || "Painel"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              aria-label="Atualizar dados"
              title="Atualizar"
              disabled={refreshing}
              aria-busy={refreshing}
              className="hidden sm:flex rounded-xl min-w-11 min-h-11 items-center justify-center text-slate-200 hover:bg-white/10 disabled:opacity-60"
              onClick={async () => {
                setRefreshing(true);
                try { await Promise.all([refresh(), reloadAgenda()]); }
                finally { setRefreshing(false); }
              }}
            >
              <RefreshCcw size={18} />
            </button>
            <NotificationPopover open={notificationsOpen} unread={unread}
              onOpenChange={value => { setNotificationsOpen(value); if (value) setAccountOpen(false); }}
              openRelated={openNotification} />
            <div className="hidden sm:block h-9 w-px bg-[#32435f]" />
            <div ref={accountAreaRef} className="relative">
              <button ref={accountHeaderRef} type="button" onClick={openAccount} aria-label="Opções da conta" aria-expanded={accountOpen} aria-controls="account-actions" className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-[#17243a] text-sm font-bold text-white hover:bg-[#243754] focus-visible:outline-2 focus-visible:outline-sky-300">
                {user.displayName.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("")}
              </button>
              {accountOpen && <div id="account-actions" role="group" aria-label="Ações da conta" className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(260px,calc(100vw-24px))] max-h-[min(70dvh,440px)] overflow-y-auto rounded-xl border border-[#32435f] bg-[#111d32] p-2 text-white shadow-2xl shadow-black/40">
                <div className="px-2 py-2.5">
                  <p className="truncate text-sm font-bold" title={user.displayName}>{user.displayName}</p>
                  <p className="text-xs text-[#93a6c6]">{admin ? "Administrador" : "Instrutor"}</p>
                </div>
                <div className="my-1 border-t border-[#32435f]" />
                {!admin && <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/[.08]"
                  onClick={() => { setAccountOpen(false); open("teachers"); }}>Meu perfil</button>}
                <button ref={firstAccountActionRef} type="button" aria-pressed={darkMode} className="flex w-full min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/[.08] focus-visible:outline-2 focus-visible:outline-sky-300" onClick={() => setDarkMode(!darkMode)}>
                  {darkMode ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}Modo escuro<span className="ml-auto text-xs text-[#93a6c6]">{darkMode ? "Ativado" : "Desativado"}</span>
                </button>
                <button type="button" className="flex w-full min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/[.08] focus-visible:outline-2 focus-visible:outline-sky-300" onClick={() => { setChangingPassword(!changingPassword); setPasswordError(""); }}>
                  <LockKeyhole size={18} aria-hidden="true" />Alterar senha
                </button>
                {changingPassword && <form className="space-y-2 border-b border-white/10 px-2 pb-3" onSubmit={(event) => void changePassword(event)}>
                  <label className="block text-xs text-slate-300">Senha atual
                    <input className="field mt-1" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
                  <label className="block text-xs text-slate-300">Nova senha
                    <input className="field mt-1" type="password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
                  <button type="submit" className="min-h-10 text-xs font-semibold text-white underline" disabled={passwordBusy}>Salvar senha</button>
                  {passwordError && <p role="alert" className="text-xs text-rose-200">{passwordError}</p>}
                </form>}
                {ssoEnabled && !linking && <button type="button" className="flex w-full min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/[.08]" onClick={() => { setLinkError(""); setLinking(true); }}>
                  <Link2 size={18} aria-hidden="true" />Vincular conta institucional
                </button>}
                {ssoEnabled && linking && <div className="space-y-2 px-2 pb-3">
                  <label className="block text-xs text-slate-300" htmlFor="institutional-link-password">Confirme sua senha local</label>
                  <input id="institutional-link-password" type="password" autoComplete="current-password" className="field" value={linkPassword} onChange={(event) => setLinkPassword(event.target.value)} disabled={linkBusy} />
                  <div className="flex gap-2">
                    <button type="button" className="min-h-10 text-xs underline text-slate-300" disabled={linkBusy} onClick={() => { setLinking(false); setLinkPassword(""); setLinkError(""); }}>Cancelar</button>
                    <button type="button" className="min-h-10 text-xs font-semibold text-white underline disabled:opacity-60" disabled={linkBusy || !linkPassword} onClick={() => void beginInstitutionalLink()}>{linkBusy ? "Abrindo provedor..." : "Continuar"}</button>
                  </div>
                </div>}
                {linkError && <p role="alert" className="px-2 text-xs text-rose-200">{linkError}</p>}
                <button type="button" className="flex w-full min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/[.08] focus-visible:outline-2 focus-visible:outline-sky-300" onClick={async () => { if (!planningCloseGuard.current || await planningCloseGuard.current()) onLogout(); }}>
                  <LogOut size={18} aria-hidden="true" />Sair
                </button>
              </div>}
            </div>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="max-w-[1540px] mx-auto p-4 sm:p-6 lg:p-8 xl:p-10">
          {institutionalNotice && <div className="mb-5"><Notice type="success" message={institutionalNotice} /></div>}
          {institutionalError && <div className="mb-5"><Notice type="error" message={institutionalError} /></div>}
          {error && (
            <div className="mb-5">
              <Notice type="error" message={error} />
            </div>
          )}
          {agendaError && (
            <div className="mb-5">
              <Notice type="error" message={agendaError} />
            </div>
          )}
          {loading ? (
            <Busy />
          ) : page === "dashboard" ? (
            <Dashboard user={user} navigate={open} occupations={occupations} openTimeline={openTimeline} openOpportunity={openOpportunity} onExport={openDashboardExport} unread={unread}
              onCreateBooking={async () => { if (await open("bookings")) setBookingLaunch({ create: true }); }}
              onChooseBooking={async (bookingId) => { if (await open("bookings")) setBookingLaunch({ bookingId }); }}
              agendaLoading={agendaLoading} agendaError={agendaError}
              onOpenOccupation={(item) => { setAgendaFocus({ date: item.date, roomId: item.roomId, occupationId: item.id }); setPage("agenda"); }} />
          ) : page === "agenda" ? (
            <Agenda
              user={user}
              occupations={occupations}
              reloadAgenda={reloadAgenda}
              focus={agendaFocus}
            />
          ) : page === "room-timeline" ? (
            <RoomTimeline key={timelineFilter?.classGroupId ?? "rooms"} user={user} initialFilter={timelineFilter} contextRef={timelineContext} />
          ) : page === "opportunities" && admin && opportunitiesEnabled ? (
            <RoomOpportunities initial={opportunityFilter} onTimeline={openTimeline} />
          ) : page === "imports" && admin ? (
            <InstitutionalImport key={importKind} initialKind={importKind} />
          ) : page === "exports" && admin ? (
            <ExportData initial={exportFilter} onInstructorAgenda={() => open("instructor-agenda")} />
          ) : page === "instructor-agenda" ? (
            <InstructorAgenda key={instructorAgendaTeacher ?? "instructors"} user={user} initialTeacherId={instructorAgendaTeacher} onOpenRelated={(type, id) => { const target = type === "Booking" ? "bookings" : "loans"; setRelated({ page: target, id }); setPage(target); }} onChanged={reloadAgenda} />
          ) : page === "rooms" ? (
            <Rooms user={user} onImport={admin ? (kind) => { setImportKind(kind); setPage("imports"); scrollToTop(); } : undefined} />
          ) : page === "academic" ? (
            <Academic user={user} onPlanning={() => void open("semester-planning")} onAgenda={openClassAgenda} />
          ) : page === "pedagogical-catalog" ? (
            <PedagogicalCatalog user={user} />
          ) : page === "teachers" ? (
            <Teachers user={user} onOwnPasswordReset={onOwnPasswordReset} onAgenda={openInstructorAgenda} onImport={admin ? () => { setImportKind("Docentes"); setPage("imports"); scrollToTop(); } : undefined} />
          ) : page === "schedules" && admin ? (
            <Schedules user={user} reloadAgenda={reloadAgenda} onOpenPlanning={() => open("semester-planning")} />
          ) : page === "semester-planning" ? (
            <SemesterPlanning user={user} reloadAgenda={reloadAgenda} closeGuard={planningCloseGuard} focusReview={reviewFocus ?? undefined} onReviewHandled={() => setReviewFocus(null)}
              focusProposal={related?.page === "semester-planning" && related.semesterId != null ? related : undefined}
              onFocusHandled={() => setRelated(current => current === related ? null : current)} onOpen={async (target, bookingId) => {
              if (await open(target) && target === "bookings" && bookingId != null) setRelated({ page: "bookings", id: bookingId });
            }} />
          ) : page === "bookings" ? (
            <Bookings user={user} reloadAgenda={reloadAgenda}
              initialCreate={bookingLaunch !== null && "create" in bookingLaunch}
              initialBookingId={bookingLaunch && "bookingId" in bookingLaunch ? bookingLaunch.bookingId : null}
              focusId={related?.page === "bookings" ? related.id : null} />
          ) : page === "loans" ? (
            loansEnabled ? <Loans user={user} reloadAgenda={reloadAgenda}
              focusId={related?.page === "loans" ? related.id : null} /> : <Notice type="info" message="Empréstimos estão temporariamente desativados." />
          ) : page === "notifications" ? (
            <Notifications openRelated={openNotification} />
          ) : null}
        </main>
      </div>
    </div>
  );
}
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [starting, setStarting] = useState(true);
  const [authMessage, setAuthMessage] = useState("");
  const [ownTemporaryPassword, setOwnTemporaryPassword] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [institutionalNotice, setInstitutionalNotice] = useState("");
  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);
  const acceptLogin = useCallback((profile: User) => {
    setOwnTemporaryPassword("");
    setAuthMessage("");
    setUser(profile);
  }, []);
  useEffect(() => {
    let active = true;
    const onInvalid = () => {
      logout();
      setAuthMessage("Sua sessão expirou. Entre novamente para continuar. Alterações não salvas podem ser perdidas.");
    };
    window.addEventListener("salagest:unauthorized", onInvalid);
    const params = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = fragment.get("ssoCode") ?? params.get("ssoCode");
    const ssoError = params.get("ssoError");
    const linked = params.get("ssoLinked") === "1";
    if (code || ssoError || linked) {
      params.delete("ssoCode"); params.delete("ssoError"); params.delete("ssoLinked");
      fragment.delete("ssoCode");
      const query = params.toString();
      window.history.replaceState({}, document.title,
        `${window.location.pathname}${query ? `?${query}` : ""}${fragment.size ? `#${fragment}` : ""}`);
    }
    if (ssoError) {
      setAuthMessage(({ provider: "O provedor institucional não concluiu a autenticação.",
        identity: "O provedor não retornou uma identidade válida.",
        unlinked: "A identidade foi autenticada, mas não está vinculada a uma conta autorizada do SalaGest. Procure a administração.",
        link: "Não foi possível vincular a identidade. Ela pode já estar associada a outra conta; procure a administração." } as Record<string, string>)[ssoError] ?? "Não foi possível concluir a autenticação institucional.");
    }
    if (linked) setInstitutionalNotice("Conta institucional vinculada a este usuário do SalaGest.");
    const establishUser = async () => {
      try {
        if (code) {
          const result = await post<{ accessToken: string }>("/auth/institutional/exchange", { code });
          if (!result?.accessToken) throw new Error("O SalaGest não retornou uma sessão válida.");
          tokenStore.set(result.accessToken);
        }
        const current = tokenStore.get();
        if (current) {
          const profile = await read<User>("/me");
          if (active) acceptLogin(profile);
        }
      } catch (reason) {
        tokenStore.clear();
        if (active && code) setAuthMessage(resultMessage(reason));
        else if (active) logout();
      } finally { if (active) setStarting(false); }
    };
    if (code || tokenStore.get()) void establishUser();
    else setStarting(false);
    return () => { active = false; window.removeEventListener("salagest:unauthorized", onInvalid); };
  }, [acceptLogin, logout]);
  if (starting)
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Busy />
      </div>
    );
  if (user?.requiresPasswordChange) return <RequiredPasswordChange onLogout={logout} onChanged={() => {
    logout(); setAuthMessage("Senha alterada. Entre novamente para continuar.");
  }} />;
  return user ? (
    <DataProvider>
      <Workspace user={user} onLogout={logout} onOwnPasswordReset={password => { setOwnTemporaryPassword(password); setCopyMessage(""); logout(); setAuthMessage("Senha redefinida. Entre novamente para continuar."); }} onPasswordChanged={() => {
        logout(); setAuthMessage("Senha alterada. Entre novamente para continuar.");
      }} institutionalNotice={institutionalNotice} institutionalError={authMessage} />
    </DataProvider>
  ) : (
    <><Access onLogin={acceptLogin} initialMessage={authMessage} />
      {ownTemporaryPassword && <Modal title="Senha redefinida" width="max-w-md" onClose={() => setOwnTemporaryPassword("")}>
        <div className="space-y-4">
          <p className="text-sm text-muted-ink">Copie a senha temporária antes de entrar novamente.</p>
          <Field label="Senha temporária"><input className="field font-mono" readOnly value={ownTemporaryPassword} /></Field>
          {copyMessage && <p role="status" className="text-sm text-muted-ink">{copyMessage}</p>}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(ownTemporaryPassword); setCopyMessage("Senha copiada."); } catch { setCopyMessage("Selecione a senha e copie manualmente."); }
          }}>Copiar senha</button><button type="button" className="btn-primary" onClick={() => setOwnTemporaryPassword("")}>Concluir</button></div>
        </div>
      </Modal>}
    </>
  );
}
