import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCcw, SlidersHorizontal } from "lucide-react";
import { api } from "../lib/api";
import { useData } from "../lib/data";
import { agendaErrorMessage, loadInstructorPeriodAgenda, loadSemesterAgenda, teacherActivities } from "../lib/instructorAgenda";
import { movePeriod, period, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, formatMonthWeek, localDate, nextDate, statusText } from "../lib/utils";
import { Busy, Card, Field, FilterBar, Modal, Notice, Title } from "../components/UI";
import { InfoTooltip } from "../components/InfoTooltip";
import { InstructorSearch } from "../components/InstructorSearch";
import { InstructorActivityLabel, InstructorSchedule } from "../components/InstructorSchedule";
import { SemesterMonths } from "../components/SemesterMonths";
import { TimelinePeriodPicker } from "../components/TimelinePeriodPicker";
import type { AgendaOccupation, User } from "../types";
import { OnlineLessons } from "../components/OnlineLessons";
import { OccupationManager } from "../components/OccupationManager";
import { AdminAllocationManager } from "../components/AdminAllocationManager";
import { calendarLabels, dayLabels, OccupationCardStatuses } from "../components/OccupationCardStatuses";
import { loansEnabled } from "../lib/navigation";

const viewNames: Record<TimelineView, string> = { week: "Semana", month: "Mês", semester: "Semestre" };
const conflictNames: Record<string, string> = {
  Room: "Ambiente", Teacher: "Instrutor", ClassGroup: "Turma", Loan: "Empréstimo",
  BookingStatus: "Estado da reserva",
};
const sourceNames: Record<string, string> = {
  Booking: "Reserva", Schedule: "Grade publicada", Planning: "Planejamento publicado", Manual: "Registro manual", Block: "Bloqueio",
};
const occupationStatusNames: Record<string, string> = { Confirmed: "Confirmada", Blocked: "Bloqueada" };
function monthTitle(date: string) {
  return new Date(date.slice(0, 7) + "-15T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}
function special(item: AgendaOccupation) {
  const marks = [item.calendarKind && item.calendarKind !== "Presential" ? calendarLabels[item.calendarKind] ?? "Dia especial" : null,
    item.dayStatus && item.dayStatus !== "Letivo" ? calendarLabels[item.dayStatus] ?? "Dia especial" : null];
  return [...new Set(marks.filter((value): value is string => Boolean(value)))].join(" · ");
}

function OccupationDetails({ item }: { item: AgendaOccupation }) {
  const time = `${item.startsAt.slice(11, 16)}–${item.endsAt.slice(11, 16)}`;
  const summary = [
    ["Turma", item.actualClassGroupName ?? "Não informada"],
    ["Instrutor efetivo", item.actualTeacherName ?? "Não informado"],
    ["Ambiente", item.roomName || "Não informado"],
    ["Data", dateBR(item.date)],
    ["Turno", item.shiftName ?? "Não identificado"],
    ["Horário", time],
  ];
  const details = [
    ["Curso", item.courseName],
    ["UC", item.curricularUnitName],
    ["Capacidade", item.curricularCapabilityDescription],
    ["Situação", occupationStatusNames[item.status] ?? statusText(item.status)],
    ["Reserva", item.bookingStatus ? statusText(item.bookingStatus) : null],
    ["Origem", sourceNames[item.source]],
    ["Dia letivo", item.dayStatus ? dayLabels[item.dayStatus] ?? statusText(item.dayStatus) : null],
    ["Calendário", item.calendarKind ? calendarLabels[item.calendarKind] ?? "Dia especial" : null],
    ["Motivo do calendário", item.calendarReason],
    ["Empréstimo", item.isBorrowed ? "Empréstimo efetivado" : null],
  ].filter(([, value]) => value?.trim());

  return <>
    <dl className="grid gap-3 rounded-lg border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
      {summary.map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="text-muted-ink">{label}</dt>
        <dd className="font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
      </div>)}
    </dl>
    {item.conflicts.length > 0 && <p className="mt-3 text-sm font-semibold text-ink" role="status">
      Conflitos: {item.conflicts.map(reason => conflictNames[reason] ?? "Inconsistência sinalizada").join(", ")}
    </p>}
    {details.length > 0 && <details className="mt-4">
      <summary className="cursor-pointer py-3 font-semibold text-ink">Dados pedagógicos e situação</summary>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {details.map(([label, value]) => <div key={label} className="min-w-0">
          <dt className="font-semibold text-muted-ink">{label}</dt>
          <dd className="text-ink [overflow-wrap:anywhere]">{value}</dd>
        </div>)}
      </dl>
    </details>}
  </>;
}

function Activity({ item, onSelect, continuous = false, compact = false }: { item: AgendaOccupation; onSelect: (item: AgendaOccupation) => void; continuous?: boolean; compact?: boolean }) {
  const { data } = useData();
  const classGroup = data.classes.find((entry) => entry.id === item.actualClassGroupId);
  const room = data.rooms.find((entry) => entry.id === item.roomId);
  const status = item.conflicts.length ? "Conflito" : item.bookingStatus && item.bookingStatus !== "Aprovada" ? statusText(item.bookingStatus) : item.isBorrowed ? "Empréstimo" : occupationStatusNames[item.status] ?? statusText(item.status);
  const confirmed = status === "Confirmada";
  if (continuous) return <button type="button" onClick={() => onSelect(item)}
    aria-label={`Detalhes: ${item.actualClassGroupName}, ${item.roomName}, ${dateBR(item.date)}`}
    className="h-full min-h-11 w-full rounded-control hover:bg-skybrand-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500"><span className="sr-only">Ver detalhes</span></button>;
  return <button type="button" onClick={() => onSelect(item)}
    aria-label={`Detalhes: ${confirmed ? "Ocupação confirmada" : status}, ${classGroup?.code ? `${classGroup.code} | ` : ""}${item.actualClassGroupName ?? "Turma não informada"}, ${item.roomName}${room?.location ? `, ${room.location}` : ""}, ${dateBR(item.date)}`}
    title={[item.actualClassGroupName ?? classGroup?.name, item.roomName].filter(Boolean).join(" – ")}
    className={`instructor-activity instructor-activity-container block min-h-11 w-full rounded-control border border-l-2 border-line bg-canvas p-2.5 text-left text-sm leading-5 text-ink [overflow-wrap:anywhere] transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${item.conflicts.length ? "border-l-rose-500" : special(item) ? "border-l-amber-500" : "border-l-skybrand-500"}`}>
    <InstructorActivityLabel item={item} classLabel={item.actualClassGroupName || classGroup?.name || classGroup?.code} />
    {compact ? <OccupationCardStatuses item={item} /> : <>
      <span className="block text-xs text-muted-ink">{item.shiftName || "Turno não identificado"} · {item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</span>
      {!confirmed && <span className="mt-1 inline-block rounded border border-line bg-surface px-1.5 text-xs font-medium">{status}</span>}
      {item.isBorrowed && status !== "Empréstimo" && <span className="block text-xs font-medium">Empréstimo</span>}
      {special(item) && <span className="block font-medium">{special(item)}</span>}
    </>}
  </button>;
}

export function InstructorAgenda({ user, onOpenRelated, onChanged }: { user: User; onOpenRelated?: (type: "Booking" | "Loan", id: number) => void; onChanged?: () => Promise<void> }) {
  const { data, loading: catalogLoading, error: catalogError } = useData();
  const admin = user.roles.includes("Admin");
  const [semesterId, setSemesterId] = useState<string | null>(null);
  const [teacherId, setTeacherId] = useState(admin ? "" : user.id);
  const [view, setView] = useState<TimelineView>("week");
  const adminWeek = admin && view === "week";
  const adminMonth = admin && view === "month";
  const adminGrid = adminWeek || adminMonth;
  const adminSemester = admin && view === "semester";
  const [shiftId, setShiftId] = useState("");
  const [anchor, setAnchor] = useState(localDate(new Date()));
  const [items, setItems] = useState<AgendaOccupation[] | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<AgendaOccupation | null>(null);
  const [managing, setManaging] = useState(false);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveSuccess, setMoveSuccess] = useState("");
  const managementRef = useRef<HTMLDivElement>(null);
  const manageButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (managing && !admin) managementRef.current?.querySelector("select")?.focus();
    if (!managing) manageButtonRef.current?.focus();
  }, [admin, managing]);

  const semester = data.semesters.find((s) => String(s.id) === semesterId);
  const today = localDate(new Date());
  const currentSemester = data.semesters.find(entry => entry.startDate <= today && today <= entry.endDate);
  const unfilteredPeriod = adminGrid && semesterId === "" ? period(view, anchor) : null;
  const rangeStart = unfilteredPeriod?.from;
  const rangeEnd = unfilteredPeriod?.to;
  const queryKey = `${semesterId ?? ""}|${rangeStart ?? ""}|${rangeEnd ?? ""}|${revision}`;

  useEffect(() => {
    if (semesterId !== null || catalogLoading || catalogError) return;
    const initial = currentSemester ?? (admin ? undefined : data.semesters[0]);
    setSemesterId(initial ? String(initial.id) : "");
    if (initial && !currentSemester) setAnchor(initial.startDate);
  }, [admin, catalogError, catalogLoading, currentSemester, data.semesters, semesterId]);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setItems(null);
    setLoadedKey("");
    setError("");
    setSelected(null);

    const read = (path: string, signal?: AbortSignal) => api<unknown>(path, { signal });
    const range = rangeStart && rangeEnd ? { from: rangeStart, to: rangeEnd } : null;
    const request = catalogError ? null : semester
      ? loadSemesterAgenda(semester, admin ? null : user.id, controller.signal, read)
      : range && loadInstructorPeriodAgenda(range, controller.signal, read);
    if (!request) {
      setLoading(false);
      return () => { current = false; controller.abort(); };
    }
    setLoading(true);
    request
      .then((rows) => { if (current) { setItems(rows); setLoadedKey(queryKey); } })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(agendaErrorMessage(reason));
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [semester, rangeStart, rangeEnd, queryKey, admin, user.id, catalogError]);

  const ready = !catalogError && !loading && !error && items !== null && loadedKey === queryKey;
  const teachers = useMemo(() => {
    const available = admin ? data.teachers.map(teacher => ({ id: teacher.id, displayName: teacher.displayName })) : [{ id: user.id, displayName: user.displayName }];
    if (admin) for (const item of items ?? []) {
      if (item.actualTeacherId && !available.some(teacher => teacher.id === item.actualTeacherId))
        available.push({ id: item.actualTeacherId, displayName: item.actualTeacherName || "Instrutor não informado" });
    }
    return available.filter(teacher => !teacherId || teacher.id === teacherId);
  }, [admin, data.teachers, items, teacherId, user.id, user.displayName]);
  const week = weekStart(anchor);
  const monthStart = anchor.slice(0, 7) + "-01";
  const monthEnd = movePeriod("month", monthStart, 1).slice(0, 7) + "-01";
  const onlineSemester = semester ?? (unfilteredPeriod ? data.semesters.find(item => item.startDate <= anchor && anchor <= item.endDate) : undefined);
  const periodLabel = view === "week" ? dateBR(week) + " a " + dateBR(nextDate(week, 6)) :
    view === "month" ? monthTitle(anchor) : semester?.name ?? "Selecione um semestre";

  function selectSemester(id: string) {
    setSemesterId(id);
    const selectedSemester = data.semesters.find((item) => String(item.id) === id);
    if (selectedSemester) setAnchor(selectedSemester.startDate);
  }
  function adjacentSemester(direction: number) {
    const index = data.semesters.findIndex(item => item.id === semester?.id);
    return data.semesters[index + (adminSemester ? -direction : direction)];
  }
  function navigate(direction: number) {
    if (view === "semester" && semester) {
      const next = adjacentSemester(direction);
      if (next) selectSemester(String(next.id));
    } else if (view !== "semester" && canNavigate(direction)) selectDate(movePeriod(view, anchor, direction));
  }
  function selectDate(date: string) {
    if (semester) setAnchor(date < semester.startDate ? semester.startDate : date > semester.endDate ? semester.endDate : date);
    else if (adminGrid) setAnchor(date);
  }
  function goToday() {
    if (!currentSemester && !admin) return;
    setSemesterId(currentSemester ? String(currentSemester.id) : "");
    setAnchor(today);
  }
  function canNavigate(direction: number) {
    if (!semester) return adminGrid;
    if (view === "semester") return Boolean(adjacentSemester(direction));
    return Boolean(period(view, movePeriod(view, anchor, direction), semester));
  }
  function changeView(next: TimelineView) {
    if (next === view) return;
    if (admin && next !== "semester") goToday();
    if (next === "semester" && !semester) {
      const initial = data.semesters.find(item => item.startDate <= anchor && anchor <= item.endDate) ?? data.semesters[0];
      if (initial) selectSemester(String(initial.id));
    }
    setView(next);
  }
  const todayButton = <button type="button" className="btn-secondary" disabled={!currentSemester} title={!currentSemester ? "A data de hoje não pertence a um semestre cadastrado" : "Ir para a data de hoje"} onClick={goToday}>Hoje</button>;
  const relatedActions = selected && <>
    {selected.bookingRequestId && (admin || selected.originalTeacherId === user.id) && <button type="button" className="btn-secondary" disabled={moveBusy} onClick={() => onOpenRelated?.("Booking", selected.bookingRequestId!)}>Abrir reserva</button>}
    {loansEnabled && selected.loanId && <button type="button" className="btn-secondary" disabled={moveBusy} onClick={() => onOpenRelated?.("Loan", selected.loanId!)}>Abrir empréstimo</button>}
  </>;
  const activityActions = selected && <>
    {relatedActions}
    {(admin || selected.originalTeacherId === user.id) && <button ref={managing ? undefined : manageButtonRef} type="button" className={admin ? "btn-primary" : "btn-secondary"} onClick={() => {
      setMoveSuccess("");
      setManaging(value => !value);
    }}>{managing ? "Voltar aos detalhes" : "Gerenciar alocação"}</button>}
  </>;
  async function allocationSaved(message?: string) {
    setSelected(null);
    setManaging(false);
    if (message) setMoveSuccess(message);
    setRevision(value => value + 1);
    await onChanged?.();
  }
  const semesterFilter = <Field label="Semestre"><select className="field" value={semesterId ?? ""} onChange={(event) => selectSemester(event.target.value)}>
          <option value="">{adminGrid ? "Todos" : "Selecione"}</option>{data.semesters.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></Field>;
  const shiftFilter = <Field label="Turno"><select className="field" value={shiftId} onChange={event => setShiftId(event.target.value)}>
          <option value="">Todos</option>{data.shifts.map(shift => <option key={shift.id} value={shift.id}>{shift.name} · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}</option>)}
        </select></Field>;
  const instructorFilter = admin && <InstructorSearch teachers={data.teachers} value={teacherId} onChange={setTeacherId}
    label="Instrutor" showAllOnFocus />;
  const visibleActivities = (items ?? []).filter(item => !shiftId || String(item.shiftId) === shiftId);
  function openMonth(date: string) {
    selectDate(date);
    setView("month");
  }
  return <>
    <Title title={admin ? "Agenda dos Instrutores" : "Minha Agenda"}
      action={<button type="button" className="btn-secondary min-h-11 min-w-11 !px-2" aria-label="Atualizar agenda" title="Atualizar agenda" aria-busy={loading} disabled={loading || catalogLoading} onClick={() => setRevision((value) => value + 1)}><RefreshCcw size={18} aria-hidden="true" className={loading ? "animate-spin" : ""} /></button>} />
    {moveSuccess && <div className="mb-4"><Notice type="success" message={moveSuccess} onClose={() => setMoveSuccess("")} /></div>}
    <Card className="relative p-3 sm:p-4 mb-4 space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Visualização da agenda">{(["week", "month", "semester"] as TimelineView[]).map((choice) => <button key={choice} type="button"
          aria-pressed={view === choice} onClick={() => changeView(choice)} className={view === choice ? "btn-primary" : "btn-secondary"}>{viewNames[choice]}</button>)}
          {!admin && todayButton}
        </div>
        <div className="min-w-0 space-y-2">
          {view === "week" && !adminWeek && <p className="text-sm font-semibold text-ink text-center" aria-live="polite">{formatMonthWeek(anchor)}</p>}
          <div className={`flex min-w-0 items-center gap-1 md:min-w-[20rem] ${adminSemester ? "" : "rounded-control border border-line bg-surface p-1"}`} aria-label="Navegação entre períodos">
          <button type="button" className="btn-quiet min-h-11 min-w-11 shrink-0" disabled={!canNavigate(-1)} onClick={() => navigate(-1)} aria-label="Período anterior">‹</button>
          {adminSemester ? <select className="field min-w-0 flex-1" aria-label="Selecionar semestre" value={semesterId ?? ""} onChange={event => selectSemester(event.target.value)}>
            <option value="" disabled>Selecione um semestre</option>
            {data.semesters.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select> : <TimelinePeriodPicker view={view} anchor={anchor} semesterId={semesterId ?? ""} semesters={data.semesters} label={periodLabel}
            onDate={selectDate} onSemester={selectSemester} minDate={semester?.startDate} maxDate={semester?.endDate} />}
          <button type="button" className="btn-quiet min-h-11 min-w-11 shrink-0" disabled={!canNavigate(1)} onClick={() => navigate(1)} aria-label="Próximo período">›</button>
          </div>
        </div>
      </div>
      {adminGrid ? <div role="group" aria-label="Filtros" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="col-span-2 min-w-0 sm:col-span-1">{instructorFilter}</div>
        {shiftFilter}
        <details className="group pt-[1.625rem]" onToggle={event => {
          if (event.currentTarget.open) event.currentTarget.querySelector("select")?.focus();
        }} onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
          <summary className="btn-secondary w-full cursor-pointer list-none sm:w-auto [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal size={17} aria-hidden="true" />Mais filtros
            <ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
          </summary>
          <div className="absolute right-3 z-20 mt-2 w-[calc(100%-1.5rem)] rounded-panel border border-line bg-surface p-3 shadow-soft sm:w-72">
            {semesterFilter}
          </div>
        </details>
      </div> : adminSemester ? <div role="group" aria-label="Filtros" className="grid items-start gap-3 sm:grid-cols-2">
        {instructorFilter}
        {shiftFilter}
      </div> : <FilterBar embedded>
        {view !== "semester" && semesterFilter}
        {shiftFilter}
      </FilterBar>}
    </Card>
    {catalogError && <Notice message={"Não foi possível carregar os cadastros: " + catalogError} />}
    {!catalogLoading && !catalogError && !semester && !adminGrid && <Notice message="Selecione um semestre cadastrado para consultar a agenda." />}
    {error && <Notice message={error} />}
    {(catalogLoading || loading) && <Busy />}
    {ready && (semester || adminGrid) && (adminSemester && semester
      ? <SemesterMonths semester={semester} items={teachers.flatMap(teacher => teacherActivities(visibleActivities, teacher.id))}
          unit="aula" onMonth={openMonth} />
      : <>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-ink" aria-label="Legenda da agenda">
        <span className={adminGrid ? "border-l-4 border-sky-300 pl-2" : "border-l-2 border-skybrand-500 pl-2"}>{adminGrid ? "Ocupado" : "Aula"}</span>
        <span className={adminGrid ? "border-l-4 border-rose-300 pl-2" : "border-l-2 border-rose-500 pl-2"}>Conflito</span>
        <span className={adminGrid ? "border-l-4 border-amber-300 pl-2" : "border-l-2 border-amber-500 pl-2"}>Dia especial</span>
        {adminGrid ? <span className="inline-flex items-center gap-1">
          — Sem registro
          <InfoTooltip label="O que significa sem registro?">A falta de registro não confirma a disponibilidade do instrutor.</InfoTooltip>
        </span> : <span>— Sem aula registrada; disponibilidade não confirmada.</span>}
      </div>
      <InstructorSchedule key={adminMonth ? "admin-month" : "agenda"} personal={!admin} onDate={selectDate} teachers={teachers} occupations={visibleActivities} shifts={data.shifts.filter(shift => !shiftId || String(shift.id) === shiftId)} semester={semester} anchor={anchor} view={view}
        renderActivity={(item, continuous, inGrid) => <Activity item={item} continuous={continuous} compact={adminGrid && inGrid} onSelect={item => { setManaging(false); setSelected(item); }} />} onMonth={openMonth} />
    </>)}
    {onlineSemester && shiftId && <p className="mb-3 text-sm text-muted-ink">O filtro de turno se aplica à grade presencial; as aulas EAD são exibidas separadamente.</p>}
    {onlineSemester && <OnlineLessons semester={onlineSemester} teacherId={teacherId} from={view === "week" ? week : view === "month" ? monthStart : undefined} to={view === "week" ? nextDate(week, 6) : view === "month" ? nextDate(monthEnd, -1) : undefined} refreshKey={revision} />}
    {selected && <Modal title={managing ? "Gerenciar alocação" : "Detalhes da ocupação"} onClose={() => {
      if (!moveBusy) { setSelected(null); setManaging(false); }
    }}>
      {!managing ? <>
        <OccupationDetails item={selected} />
        <div className="mt-5 flex flex-wrap gap-2">{activityActions}</div>
      </> : admin ? <AdminAllocationManager key={selected.id} item={selected} busy={moveBusy} onBusyChange={setMoveBusy}
        actions={relatedActions} onBack={() => setManaging(false)} onSaved={allocationSaved} />
      : selected.originalTeacherId === user.id && <>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {[["Turma", selected.actualClassGroupName], ["Ambiente", selected.roomName], ["Data", dateBR(selected.date)],
            ["Turno", selected.shiftName ? `${selected.shiftName} · ${selected.startsAt.slice(11, 16)}–${selected.endsAt.slice(11, 16)}` : "Não identificado"],
          ].filter(([, value]) => value).map(([label, value]) => <div key={label}>
            <dt className="font-semibold text-ink">{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>
        <div ref={managementRef} className="mt-5 border-t border-line pt-5">
          <OccupationManager key={selected.id} occ={selected} actions={activityActions} onSaved={allocationSaved} />
        </div>
      </>}
    </Modal>}
  </>;
}
