import { AdminAllocationManager } from "../components/AdminAllocationManager";
import { calendarLabels, dayLabels, OccupationCardStatuses } from "../components/OccupationCardStatuses";
import { SearchCombobox } from "../components/SearchCombobox";
import { WeeklyOccupations } from "../components/WeeklyOccupations";
import { TimelinePeriodPicker } from "../components/TimelinePeriodPicker";
import { TimelineOccupancySummary } from "../components/TimelineOccupancySummary";
import { SemesterMonths } from "../components/SemesterMonths";
import { Children, isValidElement, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { ApiError, post, read } from "../lib/api";
import { useData } from "../lib/data";
import { agendaPath, datesBetween, indexOccupations, isAgendaOccupation, movePeriod, period, summarize, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, localDate, nextDate, resultMessage } from "../lib/utils";
import { Busy, Card, Field, Modal, Notice, Title } from "../components/UI";
import { AuditHistory } from "../components/AuditHistory";
import { InfoTooltip } from "../components/InfoTooltip";
import { isSemesterIndicators, type SemesterIndicators } from "../lib/occupancyIndicators";
import type { AgendaOccupation, OccupationMovePreview, User } from "../types";

const conflictLabels: Record<string, string> = {
  Room: "Ambiente", Teacher: "Instrutor", ClassGroup: "Turma",
  Loan: "Empréstimo", BookingStatus: "Estado da reserva",
};
const sourceLabels: Record<string, string> = {
  Booking: "Reserva", Schedule: "Grade", Planning: "Planejamento publicado", Block: "Bloqueio", Manual: "Registro manual",
};
type ReversalPreview = OccupationMovePreview & { expectedLastChangeId: number; referenceChangeId: number };
export type TimelineContext = {
  view: TimelineView; anchor: string; semesterId: string; roomId: string; roomKind: string;
  teacherId: string; classGroupId: string; shiftId: string; kind: string; selectedDay: string; scrollY: number;
};

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function TimelineFilterField({ label, children }: { label: string; children: React.ReactElement<React.SelectHTMLAttributes<HTMLSelectElement>> }) {
  const selected = Children.toArray(children.props.children).find(child => isValidElement<{ value?: string | number }>(child) && String(child.props.value) === String(children.props.value));
  return <Field label={label}>{children}{children.props.value && isValidElement<{ children?: React.ReactNode }>(selected) && <span className="mt-1 block text-xs text-muted-ink [overflow-wrap:anywhere] sm:hidden">{selected.props.children}</span>}</Field>;
}

function occupationLabel(item: AgendaOccupation) {
  return item.kind === "Bloqueio" ? "Bloqueio" :
    [item.actualTeacherName, item.actualClassGroupName].filter(Boolean).join(" · ") || "Ocupação registrada";
}

function OccupationButton({ item, onSelect, classLabel, continuous = false }: {
  item: AgendaOccupation; onSelect: (item: AgendaOccupation) => void;
  classLabel?: string; continuous?: boolean;
}) {
  if (continuous) return <button type="button" className="h-full min-h-11 w-full rounded-control text-ink hover:bg-skybrand-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500" onClick={() => onSelect(item)} aria-label={`Detalhes: ${occupationLabel(item)}, ${item.roomName}, ${dateBR(item.date)}`}>
    <span className="sr-only">Ver detalhes</span>
  </button>;
  return <button type="button" onClick={() => onSelect(item)}
    aria-label={`Detalhes: ${occupationLabel(item)}, ${item.roomName}, ${dateBR(item.date)}`}
    className={`block w-full min-h-11 [overflow-wrap:anywhere] text-left rounded-control border border-l-2 border-line bg-canvas p-2.5 text-sm leading-5 text-ink transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${item.conflicts.length ? "border-l-rose-500" : item.kind === "Bloqueio" ? "border-l-amber-500" : "border-l-skybrand-500"}`}>
    <span className="block font-semibold">{item.kind === "Bloqueio" ? "Bloqueio" : [item.actualTeacherName ?? "Instrutor não informado", item.actualClassGroupName ?? classLabel ?? "Turma não informada"].join(" · ")}</span>
    <OccupationCardStatuses item={item} />
  </button>;
}

export function RoomTimeline({ user, initialFilter, contextRef }: { user: User; initialFilter?: { semesterId: number; roomId?: number; classGroupId?: number; anchor: string; shiftId?: number } | null; contextRef?: React.MutableRefObject<TimelineContext | null> }) {
  const { data, error: catalogError, refreshRevision } = useData();
  const admin = user.roles.includes("Admin");
  const [savedContext] = useState(() => contextRef?.current);
  const [view, setView] = useState<TimelineView>(savedContext?.view ?? (initialFilter?.shiftId ? "month" : initialFilter ? "semester" : "week"));
  const [anchor, setAnchor] = useState(savedContext?.anchor ?? initialFilter?.anchor ?? localDate(new Date()));
  const [semesterId, setSemesterId] = useState(savedContext?.semesterId ?? (initialFilter ? String(initialFilter.semesterId) : ""));
  const [roomId, setRoomId] = useState(savedContext?.roomId ?? (initialFilter?.roomId != null ? String(initialFilter.roomId) : ""));
  const [roomKind, setRoomKind] = useState(savedContext?.roomKind ?? "");
  const [teacherId, setTeacherId] = useState(savedContext?.teacherId ?? "");
  const [classGroupId, setClassGroupId] = useState(savedContext?.classGroupId ?? (initialFilter?.classGroupId != null ? String(initialFilter.classGroupId) : ""));
  const [shiftId, setShiftId] = useState(savedContext?.shiftId ?? (initialFilter?.shiftId ? String(initialFilter.shiftId) : ""));
  const [kind, setKind] = useState(savedContext?.kind ?? "");
  const [filterNotice, setFilterNotice] = useState("");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const filtersRef = useRef<HTMLDivElement>(null);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const activeFilterCount = [view === "semester" ? "" : semesterId, roomKind, admin ? teacherId : "", classGroupId, kind].filter(Boolean).length;
  useEffect(() => {
    if (!filtersExpanded) return;
    filtersRef.current?.querySelector("select")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!filtersRef.current?.contains(event.target as Node)) setFiltersExpanded(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setFiltersExpanded(false); filtersButtonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [filtersExpanded]);
  const [items, setItems] = useState<AgendaOccupation[] | null>(null);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AgendaOccupation | null>(null);
  const [managing, setManaging] = useState(false);
  const manageButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!managing) manageButtonRef.current?.focus();
  }, [managing]);
  const [selectedDay, setSelectedDay] = useState(savedContext?.selectedDay ?? "");
  const restoredScroll = useRef(false);
  useEffect(() => {
    if (contextRef) contextRef.current = { view, anchor, semesterId, roomId, roomKind, teacherId, classGroupId, shiftId, kind, selectedDay, scrollY: contextRef.current?.scrollY ?? 0 };
  }, [view, anchor, semesterId, roomId, roomKind, teacherId, classGroupId, shiftId, kind, selectedDay, contextRef]);
  const [revision, setRevision] = useState(0);
  const [indicatorState, setIndicatorState] = useState<{ key: string; report?: SemesterIndicators; error?: string; loading?: boolean }>({ key: "" });
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveSuccess, setMoveSuccess] = useState("");
  const [reversal, setReversal] = useState<{ item: AgendaOccupation; changeId: number; action: "undo" | "redo" } | null>(null);
  const [reversalPreview, setReversalPreview] = useState<ReversalPreview | null>(null);
  const [reversalBusy, setReversalBusy] = useState(false);
  const [reversalError, setReversalError] = useState("");
  const semester = data.semesters.find((s) => String(s.id) === semesterId);
  const range = period(view, anchor, semester);
  const rangeKey = range ? `${range.from}|${range.to}` : "";
  const classOptions = admin ? data.classes : data.classes.filter((c) => data.assignments.some((a) => a.classGroupId === c.id && a.teacherId === user.id));
  const query = range && (view !== "semester" || datesBetween(range.from, range.to).length <= 371)
    ? agendaPath(range, { semesterId, roomId, teacherId: admin ? teacherId : "", classGroupId, shiftId, kind }) : "";
  const queryKey = `${query}|${revision}|${refreshRevision}`;
  const indicatorCandidates = range ? data.semesters.filter(s => s.startDate <= range.from && s.endDate >= nextDate(range.to, -1)) : [];
  const indicatorSemester = semester ?? (indicatorCandidates.length === 1 ? indicatorCandidates[0] : undefined);
  const indicatorParams = new URLSearchParams(range ? { from: range.from, to: nextDate(range.to, -1) } : {});
  if (roomId) indicatorParams.set("roomId", roomId);
  if (shiftId) indicatorParams.set("shiftId", shiftId);
  const indicatorQuery = admin && range && indicatorSemester && query ? `/occupancy-indicators/semesters/${indicatorSemester.id}?${indicatorParams}` : "";
  const indicatorKey = `${indicatorQuery}|${revision}|${refreshRevision}`;
  useEffect(() => {
    if (!indicatorQuery) return;
    let current = true;
    setIndicatorState({ key: indicatorKey, loading: true });
    read<unknown>(indicatorQuery).then(report => {
      if (!isSemesterIndicators(report) || report.semesterId !== indicatorSemester?.id ||
          report.from !== range?.from || report.to !== nextDate(range!.to, -1))
        throw new Error("Não foi possível comprovar os indicadores para este período.");
      if (current) setIndicatorState({ key: indicatorKey, report });
    }).catch(reason => { if (current) setIndicatorState({ key: indicatorKey, error: resultMessage(reason) }); });
    return () => { current = false; };
  }, [indicatorKey]);

  useEffect(() => {
    let current = true;
    setItems(null);
    setLoadedQuery("");
    setError("");
    setSelected(null);
    if (!query) { setLoading(false); return () => { current = false; }; }
    setLoading(true);
    read<unknown>(query).then((rows) => {
      if (current) {
        if (!Array.isArray(rows) || !rows.every(isAgendaOccupation))
          throw new Error("A API retornou dados incompletos. A ocupação não pode ser apresentada com segurança.");
        setItems(rows);
        setLoadedQuery(queryKey);
      }
    }).catch((reason: unknown) => {
      if (!current) return;
      const message = reason instanceof ApiError && reason.status === 403
        ? "Você não tem permissão para consultar este filtro."
        : resultMessage(reason);
      setError(message);
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [queryKey]);

  useEffect(() => {
    if (!items || loading || restoredScroll.current) return;
    const frame = requestAnimationFrame(() => {
      if (savedContext?.scrollY) window.scrollTo({ top: savedContext.scrollY, behavior: "instant" });
      restoredScroll.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [items, loading, savedContext]);

  const roomKinds = useMemo(() => [...new Set(data.rooms.map((room) => room.kind).filter(Boolean))].sort(), [data.rooms]);
  const rooms = useMemo(() => data.rooms.filter((room) => (!roomId || String(room.id) === roomId) && (!roomKind || room.kind === roomKind)), [data.rooms, roomId, roomKind]);
  const visibleItems = useMemo(() => {
    if (!roomKind) return items ?? [];
    const roomIds = new Set(rooms.map((room) => room.id));
    return (items ?? []).filter((item) => roomIds.has(item.roomId));
  }, [items, roomKind, rooms]);
  const { slots: bySlot, days: byDay } = useMemo(() => indexOccupations(visibleItems), [visibleItems]);
  const summary = useMemo(() => summarize(visibleItems), [visibleItems]);
  const shifts = shiftId ? data.shifts.filter((s) => String(s.id) === shiftId) : data.shifts;
  const visibleDates = view === "week" ? datesBetween(weekStart(anchor), nextDate(weekStart(anchor), 7)) :
    view === "month" ? datesBetween(`${anchor.slice(0, 7)}-01`, nextDate(`${anchor.slice(0, 7)}-01`, 32).slice(0, 7) + "-01") : [];
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const rangeValid = Boolean(query);
  const periodName = view === "semester" ? semester?.name ?? "Selecione um semestre" :
    view === "week" ? `${dateBR(visibleDates[0])} a ${dateBR(visibleDates[6])}` :
      new Date(`${monthStart}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const detailDate = range && selectedDay >= range.from && selectedDay < range.to ? selectedDay :
    range && anchor >= range.from && anchor < range.to ? anchor : range?.from ?? "";
  const chronologicalSemesters = [...data.semesters].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id);
  const semesterIndex = chronologicalSemesters.findIndex(s => String(s.id) === semesterId);

  function selectSemester(value: string) {
    setFilterNotice("");
    setSemesterId(value);
    const next = data.semesters.find(s => String(s.id) === value);
    if (next && (anchor < next.startDate || anchor > next.endDate)) setAnchor(next.startDate);
    if (next && classGroupId && !classOptions.some(c => String(c.id) === classGroupId && c.semesterId === next.id)) {
      setClassGroupId("");
      setFilterNotice("O filtro de turma foi removido porque ela não pertence ao semestre selecionado.");
    }
  }

  function navigate(direction: number) {
    if (view === "semester") {
      const next = chronologicalSemesters[semesterIndex + direction];
      if (next) selectSemester(String(next.id));
    } else goToDate(movePeriod(view, anchor, direction));
  }
  function changeView(next: TimelineView) {
    if (next === view) return;
    if (next === "semester" && !semesterId) {
      const matching = data.semesters.find((s) => s.startDate <= anchor && s.endDate >= anchor);
      selectSemester(String((matching ?? data.semesters[0])?.id ?? ""));
    }
    if (next !== "semester") goToDate(localDate(new Date()));
    setView(next);
  }
  function clearFilters() {
    setFilterNotice("");
    if (view !== "semester") setSemesterId("");
    setRoomId(""); setRoomKind(""); setTeacherId(""); setClassGroupId(""); setShiftId(""); setKind("");
  }
  function goToDate(date: string) {
    if (!date) return;
    setAnchor(date);
    setSelectedDay(date);
    setFilterNotice("");
    if (semester && (date < semester.startDate || date > semester.endDate)) {
      setSemesterId("");
      if (view === "semester") setView("week");
      setFilterNotice("O filtro de semestre foi removido para mostrar a data escolhida. Os demais filtros foram mantidos.");
    }
  }
  const activeFilters = [
    { label: "Semestre", value: view === "semester" ? "" : semesterId, text: semester?.name, clear: () => setSemesterId("") },
    { label: "Tipo de ambiente", value: roomKind, text: roomKind, clear: () => setRoomKind("") },
    { label: "Ambiente", value: roomId, text: data.rooms.find(r => String(r.id) === roomId)?.name, clear: () => setRoomId("") },
    { label: "Instrutor", value: admin ? teacherId : "", text: data.teachers.find(t => t.id === teacherId)?.displayName, clear: () => setTeacherId("") },
    { label: "Turma", value: classGroupId, text: classOptions.find(c => String(c.id) === classGroupId)?.name, clear: () => setClassGroupId("") },
    { label: "Turno", value: shiftId, text: data.shifts.find(s => String(s.id) === shiftId)?.name, clear: () => setShiftId("") },
    { label: "Tipo de ocupação", value: kind, text: kind === "Avulsa" ? "Reserva avulsa" : kind, clear: () => setKind("") },
  ].filter(filter => filter.value && filter.label !== "Ambiente" && filter.label !== "Turno");
  function daySummary(date: string) {
    const rows = byDay.get(date) ?? [];
    const summary = summarize(rows);
    return { rows, conflicts: summary.conflicts, specials: summary.specialDays };
  }
  function dailyDetails(date: string) {
    const summary = daySummary(date);
    return <div className="space-y-3">
      <h2 className="font-semibold text-ink">{dateBR(date)} · {countLabel(summary.rows.length, "ocupação", "ocupações")}</h2>
      {summary.rows.length ? summary.rows.map((item) => <OccupationButton key={item.id} item={item} onSelect={setSelected} />) :
        <p className="text-sm text-slate-600">Sem ocupação registrada neste filtro. Disponibilidade não confirmada.</p>}
    </div>;
  }

  async function beginReversal(item: AgendaOccupation, changeId: number, action: "undo" | "redo") {
    if (!admin) return;
    setSelected(null);
    setReversal({ item, changeId, action });
    setReversalPreview(null);
    setReversalError("");
    setReversalBusy(true);
    try {
      const preview = await read<ReversalPreview>(`/occupations/${item.id}/moves/${changeId}/${action}/preview`);
      setReversalPreview(preview);
    } catch (reason) { setReversalError(resultMessage(reason)); }
    finally { setReversalBusy(false); }
  }
  async function confirmReversal() {
    if (!reversal || !reversalPreview?.allowed || reversalBusy) return;
    setReversalBusy(true);
    setReversalError("");
    try {
      await post(`/occupations/${reversal.item.id}/moves/${reversal.changeId}/${reversal.action}`, {
        confirm: true, expectedLastChangeId: reversalPreview.expectedLastChangeId,
        expectedRoomId: reversalPreview.origin.roomId,
        expectedStartsAt: reversalPreview.origin.startsAt,
        expectedEndsAt: reversalPreview.origin.endsAt,
        acceptedTechnicalReasons: reversalPreview.technicalReasons ?? [],
      });
      setMoveSuccess(reversal.action === "undo" ? "Movimentação desfeita." : "Movimentação refeita.");
      setReversal(null);
      setRevision((value) => value + 1);
    } catch (reason) {
      setReversalPreview(null);
      setReversalError(resultMessage(reason));
    }
    finally { setReversalBusy(false); }
  }
  const semesterFilter = (
    <TimelineFilterField label="Semestre"><select className="field" value={semesterId} onChange={e => selectSemester(e.target.value)}>
      <option value="">Todos</option>{data.semesters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></TimelineFilterField>
  );
  const instructorFilter = admin && (
    <SearchCombobox label="Instrutor" placeholder="Buscar instrutor" options={data.teachers}
      value={teacherId} onChange={setTeacherId} showAllOnFocus floatingResults clearOnEmpty={false}
      clearLabel="Limpar instrutor" resultsLabel="Instrutores encontrados" emptyMessage="Nenhum instrutor encontrado." />
  );

  const occupancyIndicators = admin && <TimelineOccupancySummary
      rooms={rooms.map(room => indicatorState.key === indicatorKey ? indicatorState.report?.rooms.find(item => item.roomId === room.id) : undefined)}
      loading={Boolean(indicatorQuery && (indicatorState.key !== indicatorKey || indicatorState.loading))}
      message={!indicatorQuery ? "Totais não definidos: selecione um semestre que inclua todo o período." : indicatorState.key === indicatorKey ? indicatorState.error : undefined}
    />;
  const retryIndicators = admin && indicatorState.key === indicatorKey && indicatorState.error && <button type="button" className="btn-quiet" onClick={() => setRevision(value => value + 1)}>Recalcular indicadores</button>;

  return <>
    <Title title="Agenda dos ambientes" />
    {moveSuccess && <div className="mb-4"><Notice type="success" message={moveSuccess} onClose={() => setMoveSuccess("")} /></div>}
    <Card className="relative p-3 sm:p-4 mb-4 space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Visualização do cronograma">{(["week", "month", "semester"] as TimelineView[]).map((choice) => <button key={choice} type="button"
          aria-pressed={view === choice} onClick={() => changeView(choice)}
          className={view === choice ? "btn-primary" : "btn-secondary"}>
          {{ week: "Semana", month: "Mês", semester: "Semestre" }[choice]}
        </button>)}</div>
        <div className={`flex min-w-0 items-center gap-1 md:min-w-[20rem] ${view === "semester" ? "" : "rounded-control border border-line bg-surface p-1"}`} aria-label="Navegação entre períodos">
          <button type="button" className="btn-quiet shrink-0" disabled={view === "semester" && !chronologicalSemesters[semesterIndex - 1]} onClick={() => navigate(-1)} aria-label="Período anterior">‹</button>
          {view === "semester" ? <select className="field min-w-0 flex-1" aria-label="Selecionar semestre" value={semesterId} onChange={event => selectSemester(event.target.value)}>
            <option value="" disabled>Selecione um semestre</option>{data.semesters.map(semester => <option key={semester.id} value={semester.id}>{semester.name}</option>)}
          </select> : <TimelinePeriodPicker view={view} anchor={anchor} semesterId={semesterId} semesters={data.semesters} label={periodName} onDate={goToDate} onSemester={selectSemester} />}
          <button type="button" className="btn-quiet shrink-0" disabled={view === "semester" && !chronologicalSemesters[semesterIndex + 1]} onClick={() => navigate(1)} aria-label="Próximo período">›</button>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [&>label]:min-w-0 [&>label:first-child]:col-span-2 sm:[&>label:first-child]:col-span-1">
        <TimelineFilterField label="Ambiente"><select className="field" value={roomId} onChange={e => setRoomId(e.target.value)}>
          <option value="">Todos</option>{data.rooms.filter(room => !roomKind || room.kind === roomKind).map(r => <option key={r.id} value={r.id}>{r.code ? `${r.code} · ` : ""}{r.name}</option>)}
        </select></TimelineFilterField>
        <TimelineFilterField label="Turno"><select className="field" value={shiftId} onChange={e => setShiftId(e.target.value)}>
          <option value="">Todos</option>{data.shifts.map(s => <option key={s.id} value={s.id}>{s.name} · {s.startsAt.slice(0, 5)}–{s.endsAt.slice(0, 5)}</option>)}
        </select></TimelineFilterField>
        <div ref={filtersRef} className="pt-[1.625rem] sm:shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFiltersExpanded(false); }}>
          <button ref={filtersButtonRef} type="button" className="btn-secondary w-full sm:w-auto" aria-expanded={filtersExpanded} aria-controls="timeline-filters" onClick={() => setFiltersExpanded((expanded) => !expanded)}>
            <SlidersHorizontal size={17} aria-hidden="true" />Mais filtros
            {activeFilterCount > 0 && <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-ink">{activeFilterCount}<span className="sr-only"> selecionados</span></span>}
            <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${filtersExpanded ? "rotate-180" : ""}`} />
          </button>
      <div id="timeline-filters" hidden={!filtersExpanded} role="region" aria-label="Opções de filtro" className="absolute right-3 z-20 mt-2 max-h-[70dvh] w-[calc(100%-1.5rem)] min-w-0 space-y-3 overflow-y-auto rounded-panel border border-line bg-surface p-3 shadow-soft sm:w-[30rem] sm:max-w-[calc(100%-1.5rem)]">
        <div className="grid gap-3 sm:grid-cols-2 [&>label]:min-w-0">
        {view === "month" && semesterFilter}
        <TimelineFilterField label="Tipo de ambiente"><select className="field" value={roomKind} onChange={e => {
          const value = e.target.value;
          setRoomKind(value);
          setFilterNotice("");
          if (value && roomId && !data.rooms.some(room => String(room.id) === roomId && room.kind === value)) {
            setRoomId("");
            setFilterNotice("O filtro de ambiente foi removido porque ele não pertence ao tipo selecionado.");
          }
        }}>
          <option value="">Todos</option>{roomKinds.map((value) => <option key={value} value={value}>{value}</option>)}
        </select></TimelineFilterField>
        {view !== "week" && instructorFilter}
        <SearchCombobox label="Turma" placeholder="Buscar turma" value={classGroupId} onChange={setClassGroupId}
          options={classOptions.filter(group => !semesterId || String(group.semesterId) === semesterId)
            .map(group => ({ id: String(group.id), displayName: group.name }))}
          showAllOnFocus floatingResults clearOnEmpty={false}
          clearLabel="Limpar turma" resultsLabel="Turmas encontradas" emptyMessage="Nenhuma turma encontrada." />
        {view === "week" && instructorFilter}
        <TimelineFilterField label="Tipo de ocupação"><select className="field" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Todos</option><option value="Aula">Aula</option><option value="Avulsa">Reserva avulsa</option><option value="Bloqueio">Bloqueio</option>
        </select></TimelineFilterField>
        {view === "week" && semesterFilter}
        </div>
        <button type="button" className="btn-quiet" onClick={clearFilters}>{view === "week" ? "Limpar todos os filtros" : "Limpar filtros"}</button>
      </div>
      </div>
      </div>
      {activeFilters.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Filtros selecionados">{activeFilters.map(filter => <div key={filter.label} className="flex min-h-[46px] min-w-0 max-w-full items-center gap-1 rounded-lg border border-line bg-canvas pl-3 text-sm text-ink">
        <span className="min-w-0 [overflow-wrap:anywhere]">{filter.label}: {filter.text || "Seleção indisponível"}</span>
        <button type="button" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" aria-label={`Remover filtro ${filter.label}`} onClick={filter.clear}><X size={16} aria-hidden="true" /></button>
      </div>)}</div>}
      {filterNotice && <p className="text-sm text-muted-ink" role="status">{filterNotice}</p>}
    </Card>
    {occupancyIndicators}
    <div className="mb-3 space-y-2 px-1">
      <p className="text-sm text-ink" role="status">{items && loadedQuery === queryKey ? `${countLabel(summary.count, "ocupação", "ocupações")} · ${countLabel(rooms.length, "ambiente", "ambientes")}${summary.conflicts ? ` · ${countLabel(summary.conflicts, "ocupação com conflito", "ocupações com conflito")}` : ""}` : loading ? "Consultando ocupações…" : "Ocupações não consultadas"}</p>
      {view !== "semester" && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-ink" aria-label="Legenda do cronograma"><span className="border-l-4 border-sky-300 pl-2">Ocupado</span><span className="border-l-4 border-rose-300 pl-2">Conflito</span><span className="border-l-4 border-amber-300 pl-2">Bloqueio / dia especial</span><span className="inline-flex items-center gap-1">
          — Sem registro
          <InfoTooltip label="O que significa sem registro?">Um horário sem registro ainda precisa ser verificado antes de reservar.</InfoTooltip>
        </span></div>}
      {retryIndicators}
    </div>
    {catalogError && <div className="mb-4"><Notice message={`Não foi possível carregar os cadastros: ${catalogError}. A grade não pode identificar períodos sem registro.`} /></div>}
    {!rangeValid && <Notice message={view === "semester" && semester && datesBetween(semester.startDate, nextDate(semester.endDate, 1)).length > 371
      ? "Este semestre excede 371 dias; consulte semanas ou meses. Nenhum resultado parcial é exibido."
      : view === "semester" ? "Selecione um semestre cadastrado." : "O período está fora do semestre selecionado."} />}
    {error && <div className="mb-4 space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" onClick={() => setRevision(current => current + 1)}>Tentar novamente</button></div>}
    {loading && <Busy />}
    {!loading && !error && items && loadedQuery === queryKey && !catalogError && <>
      {(view === "week" || view === "month") && <WeeklyOccupations key={view} monthly={view === "month"} openAtToday={anchor === localDate(new Date())} onSelectDate={setSelectedDay} selectedDate={detailDate} adaptive occupations={visibleItems} dates={visibleDates} rooms={rooms} shifts={shifts} range={range} onOpen={setSelected}
        renderActivity={(item, continuous) => <OccupationButton continuous={continuous} classLabel={data.classes.find(group => group.id === item.actualClassGroupId)?.code ?? undefined} item={item} onSelect={setSelected} />} />}
      {view === "week" && visibleItems.some((item) => !rooms.some((room) => room.id === item.roomId)) && <Card className="p-4 mb-5 space-y-2"><h2 className="font-semibold">Ocupações fora da grade visível</h2>
        {visibleItems.filter((item) => !rooms.some((room) => room.id === item.roomId)).map((item) => <div key={item.id}><span className="text-xs text-slate-500">{dateBR(item.date)} · {item.roomName || "Ambiente não identificado"} · {item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</span><OccupationButton item={item} onSelect={setSelected} /></div>)}
      </Card>}
      {view === "month" && detailDate && <Card className="p-4 mb-4"><section id="timeline-day-details" aria-label="Ocupações do dia" aria-live="polite">{dailyDetails(detailDate)}</section></Card>}
      {view === "semester" && semester && <SemesterMonths semester={semester} items={visibleItems} unit="ocupação"
        onMonth={date => { setAnchor(date); setSelectedDay(date); setView("month"); }} />}
    </>}
    {selected && <Modal title={managing ? "Gerenciar alocação" : "Detalhes da ocupação"} onClose={() => { if (!moveBusy) { setManaging(false); setSelected(null); } }}>
      {admin && managing ? <AdminAllocationManager key={selected.id} item={selected} busy={moveBusy} onBusyChange={setMoveBusy}
        onBack={() => setManaging(false)} onSaved={async message => {
          setManaging(false);
          setSelected(null);
          setMoveSuccess(message);
          setRevision(value => value + 1);
        }} /> : <>
      <dl className="grid gap-3 rounded-lg border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
        {([
          ["Ambiente", selected.roomName], ["Data", dateBR(selected.date)],
          ["Turno", selected.shiftName ?? `${selected.startsAt.slice(11, 16)}–${selected.endsAt.slice(11, 16)} (sem turno correspondente)`],
          ["Horário", `${selected.startsAt.slice(11, 16)}–${selected.endsAt.slice(11, 16)}`],
          ["Instrutor efetivo", selected.actualTeacherName ?? "Não informado ou não autorizado"], ["Turma", selected.actualClassGroupName ?? "Não informada ou não autorizada"],
        ] as [string, string][]).map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-ink">{label}</dt><dd className="font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd></div>)}
      </dl>
      {selected.conflicts.length > 0 && <p className="mt-3 text-sm font-semibold text-ink" role="status">Conflitos: {selected.conflicts.map(reason => conflictLabels[reason] ?? "Inconsistência sinalizada").join(", ")}</p>}
      <details className="mt-4"><summary className="cursor-pointer py-3 font-semibold text-ink">Dados pedagógicos e situação</summary><dl className="grid sm:grid-cols-2 gap-3 text-sm">
      {([[
        "Curso", selected.courseName ?? "Não vinculado ou não autorizado"], ["UC", selected.curricularUnitName ?? "Não vinculada ou não autorizada"],
        ["Capacidade", selected.curricularCapabilityDescription ?? "Não vinculada ou não autorizada"], ["Situação", selected.bookingStatus ?? ({ Confirmed: "Confirmada", Blocked: "Bloqueada" }[selected.status] ?? "Não informada")],
        ["Origem", sourceLabels[selected.source] ?? "Não informada"], ["Dia letivo", dayLabels[selected.dayStatus ?? ""] ?? "Não informado"],
        ["Calendário", selected.calendarKind ? calendarLabels[selected.calendarKind] ?? "Dia especial" : "Não informado"],
        ["Motivo do calendário", selected.calendarReason ?? "Não informado"],
        ["Conflitos", selected.conflicts.length ? selected.conflicts.map((reason) => conflictLabels[reason] ?? "Inconsistência sinalizada").join(", ") : "Nenhum sinalizado"]
      ] as [string, string][]).map(([label, value]) => <div key={label} className="min-w-0"><dt className="font-semibold text-muted-ink">{label}</dt><dd className="text-ink [overflow-wrap:anywhere]">{value}</dd></div>)}</dl></details>
      {(admin || selected.originalTeacherId === user.id) && <details className="mt-4 border-t border-line pt-2"><summary className="cursor-pointer py-3 font-semibold text-ink">Histórico de alterações</summary><AuditHistory type="Occupation" id={selected.id} onReverse={admin ? (changeId, action) => void beginReversal(selected, changeId, action) : undefined} /></details>}
      {admin && selected.kind !== "Bloqueio" && <div className="mt-5 flex flex-wrap gap-2">
        <button ref={manageButtonRef} type="button" className="btn-primary" onClick={() => { setMoveSuccess(""); setManaging(true); }}>Gerenciar alocação</button>
      </div>}
      </>}
    </Modal>}
    {reversal && <Modal title={reversal.action === "undo" ? "Desfazer movimentação" : "Refazer movimentação"} onClose={() => { if (!reversalBusy) setReversal(null); }}>
      <div className="space-y-3 text-sm">
        <p>Ocupação {reversal.item.id} · movimentação {reversal.changeId}</p>
        {reversalBusy && <p role="status">Processando...</p>}
        {reversalError && <Notice message={reversalError} />}
        {reversalPreview && <>
          <p>Atual: {reversalPreview.origin.roomName} · {dateBR(reversalPreview.origin.date)} · {reversalPreview.origin.shiftName}</p>
          <p>Destino: {reversalPreview.destination.roomName} · {dateBR(reversalPreview.destination.date)} · {reversalPreview.destination.shiftName}</p>
          <p>{reversalPreview.allowed ? "Movimentação permitida" : "Movimentação impedida"}</p>
          {reversalPreview.blocks.map((block) => <p key={block} className="text-rose-700">{block}</p>)}
          {reversalPreview.technicalReasons?.length ? <div className="rounded-panel border border-line bg-canvas p-3 text-ink">
            <strong>Avisos do ambiente de destino</strong>
            <ul className="list-disc pl-5">{reversalPreview.technicalReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
          </div> : null}
          {reversalPreview.warnings.map((warning) => <p key={warning} className="text-amber-800">{warning}</p>)}
        </>}
        <div className="flex gap-2 justify-end">
          <button type="button" className="btn-secondary" disabled={reversalBusy} onClick={() => setReversal(null)}>Cancelar</button>
          <button type="button" className="btn-primary" disabled={reversalBusy || !reversalPreview?.allowed} onClick={() => void confirmReversal()}>
            {reversalPreview?.technicalReasons?.length ? "Aceitar avisos e " : "Confirmar "}{reversal.action === "undo" ? "desfazer" : "refazer"}
          </button>
        </div>
      </div>
    </Modal>}

  </>;
}
