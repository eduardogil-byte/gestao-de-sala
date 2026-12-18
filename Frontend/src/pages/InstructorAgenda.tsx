import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCcw } from "lucide-react";
import { api } from "../lib/api";
import { useData } from "../lib/data";
import { agendaErrorMessage, loadSemesterAgenda } from "../lib/instructorAgenda";
import { movePeriod, period, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, formatMonthWeek, localDate, nextDate, statusText } from "../lib/utils";
import { Busy, Card, Field, FilterBar, Modal, Notice, Title } from "../components/UI";
import { InstructorSearch } from "../components/InstructorSearch";
import { InstructorActivityLabel, InstructorSchedule } from "../components/InstructorSchedule";
import { TimelinePeriodPicker } from "../components/TimelinePeriodPicker";
import type { AgendaOccupation, User } from "../types";
import { OnlineLessons } from "../components/OnlineLessons";
import { OccupationManager } from "../components/OccupationManager";
import { loansEnabled } from "../lib/navigation";

const viewNames: Record<TimelineView, string> = { week: "Semana", month: "Mês", semester: "Semestre" };
const calendarNames: Record<string, string> = {
  Presential: "Presencial", Ead: "EAD", Holiday: "Feriado", Recess: "Recesso",
  Planning: "Planejamento", NonTeaching: "Não letivo", NaoLetivo: "Não letivo",
};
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
  const marks = [item.calendarKind && item.calendarKind !== "Presential" ? calendarNames[item.calendarKind] ?? "Dia especial" : null,
    item.dayStatus && item.dayStatus !== "Letivo" ? calendarNames[item.dayStatus] ?? "Dia especial" : null];
  return [...new Set(marks.filter((value): value is string => Boolean(value)))].join(" · ");
}
function Activity({ item, onSelect, continuous = false }: { item: AgendaOccupation; onSelect: (item: AgendaOccupation) => void; continuous?: boolean }) {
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
    <InstructorActivityLabel item={item} classLabel={classGroup?.code || item.actualClassGroupName || classGroup?.name} />
    <span className="block text-xs text-muted-ink">{item.shiftName || "Turno não identificado"} · {item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</span>
    {!confirmed && <span className="mt-1 inline-block rounded border border-line bg-surface px-1.5 text-xs font-medium">{status}</span>}
    {item.isBorrowed && status !== "Empréstimo" && <span className="block text-xs font-medium">Empréstimo</span>}
    {special(item) && <span className="block font-medium">{special(item)}</span>}
  </button>;
}

export function InstructorAgenda({ user, onOpenRelated, onChanged }: { user: User; onOpenRelated?: (type: "Booking" | "Loan", id: number) => void; onChanged?: () => Promise<void> }) {
  const { data, loading: catalogLoading, error: catalogError } = useData();
  const admin = user.roles.includes("Admin");
  const [semesterId, setSemesterId] = useState("");
  const [teacherId, setTeacherId] = useState(admin ? "" : user.id);
  const [view, setView] = useState<TimelineView>("week");
  const [shiftId, setShiftId] = useState("");
  const [anchor, setAnchor] = useState(localDate(new Date()));
  const [items, setItems] = useState<AgendaOccupation[] | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<AgendaOccupation | null>(null);
  const [managing, setManaging] = useState(false);
  const managementRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (managing) managementRef.current?.querySelector("select")?.focus();
  }, [managing]);

  const semester = data.semesters.find((s) => String(s.id) === semesterId);
  const queryKey = semesterId + "|" + revision;

  useEffect(() => {
    if (semesterId || !data.semesters.length) return;
    const today = localDate(new Date());
    const initial = data.semesters.find((s) => s.startDate <= today && today <= s.endDate) ?? data.semesters[0];
    setSemesterId(String(initial.id));
    setAnchor(today >= initial.startDate && today <= initial.endDate ? today : initial.startDate);
  }, [data.semesters, semesterId]);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setItems(null);
    setLoadedKey("");
    setError("");
    setSelected(null);

    if (!semester || catalogError) { setLoading(false); return () => { current = false; controller.abort(); }; }
    setLoading(true);
    loadSemesterAgenda(semester, admin ? null : user.id, controller.signal,
      (path, signal) => api<unknown>(path, { signal }))
      .then((rows) => { if (current) { setItems(rows); setLoadedKey(queryKey); } })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(agendaErrorMessage(reason));
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [semester, queryKey, admin, user.id, catalogError]);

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
  const periodLabel = view === "week" ? dateBR(week) + " a " + dateBR(nextDate(week, 6)) :
    view === "month" ? monthTitle(anchor) : semester?.name ?? "Selecione um semestre";

  function selectSemester(id: string) {
    setSemesterId(id);
    const selectedSemester = data.semesters.find((item) => String(item.id) === id);
    if (selectedSemester) setAnchor(selectedSemester.startDate);
  }
  function navigate(direction: number) {
    if (!semester) return;

    if (view === "semester") {
      const index = data.semesters.findIndex((item) => item.id === semester.id);
      const next = data.semesters[index + direction];
      if (next) selectSemester(String(next.id));
    } else if (period(view, movePeriod(view, anchor, direction), semester)) selectDate(movePeriod(view, anchor, direction));
  }
  function selectDate(date: string) {
    if (semester) setAnchor(date < semester.startDate ? semester.startDate : date > semester.endDate ? semester.endDate : date);
  }
  const today = localDate(new Date());
  const currentSemester = data.semesters.find(entry => entry.startDate <= today && today <= entry.endDate);
  function goToday() {
    if (!currentSemester) return;
    setSemesterId(String(currentSemester.id));
    setAnchor(today);
  }
  function canNavigate(direction: number) {
    if (!semester) return false;
    if (view === "semester") return Boolean(data.semesters[data.semesters.findIndex(entry => entry.id === semester.id) + direction]);
    return Boolean(period(view, movePeriod(view, anchor, direction), semester));
  }
  function changeView(next: TimelineView) {
    setView(next);
  }
  const activityActions = selected && <>
    {selected.bookingRequestId && (admin || selected.originalTeacherId === user.id) && <button type="button" className="btn-secondary" onClick={() => onOpenRelated?.("Booking", selected.bookingRequestId!)}>Abrir reserva</button>}
    {loansEnabled && selected.loanId && <button type="button" className="btn-secondary" onClick={() => onOpenRelated?.("Loan", selected.loanId!)}>Abrir empréstimo</button>}
    {(admin || selected.originalTeacherId === user.id) && <button type="button" className="btn-secondary" onClick={() => setManaging(value => !value)}>{managing ? "Voltar aos detalhes" : "Gerenciar alocação"}</button>}
  </>;
  return <>
    <Title title={admin ? "Agenda dos Instrutores" : "Minha Agenda"}
      subtitle={admin ? "Acompanhe as aulas e reservas de cada instrutor." : "Confira suas aulas e reservas na agenda."}
      action={<button type="button" className="btn-secondary min-h-11 min-w-11 !px-2" aria-label="Atualizar agenda" title="Atualizar agenda" aria-busy={loading} disabled={loading || catalogLoading} onClick={() => setRevision((value) => value + 1)}><RefreshCcw size={18} aria-hidden="true" className={loading ? "animate-spin" : ""} /></button>} />
    <Card className="relative p-3 sm:p-4 mb-4 space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Visualização da agenda">{(["week", "month", "semester"] as TimelineView[]).map((choice) => <button key={choice} type="button"
          aria-pressed={view === choice} onClick={() => changeView(choice)} className={view === choice ? "btn-primary" : "btn-secondary"}>{viewNames[choice]}</button>)}
          <button type="button" className="btn-secondary" disabled={!currentSemester} title={!currentSemester ? "A data de hoje não pertence a um semestre cadastrado" : "Ir para a data de hoje"} onClick={goToday}>Hoje</button>
        </div>
        <div className="min-w-0 space-y-2">
          {view === "week" && <p className="text-sm font-semibold text-ink text-center" aria-live="polite">{formatMonthWeek(anchor)}</p>}
          <div className="flex min-w-0 items-center gap-1 rounded-control border border-line bg-surface p-1 md:min-w-[20rem]" aria-label="Navegação entre períodos">
          <button type="button" className="btn-quiet min-h-11 min-w-11 shrink-0" disabled={!canNavigate(-1)} onClick={() => navigate(-1)} aria-label="Período anterior">‹</button>
          <TimelinePeriodPicker view={view} anchor={anchor} semesterId={semesterId} semesters={data.semesters} label={periodLabel}
            onDate={selectDate} onSemester={selectSemester} minDate={semester?.startDate} maxDate={semester?.endDate} />
          <button type="button" className="btn-quiet min-h-11 min-w-11 shrink-0" disabled={!canNavigate(1)} onClick={() => navigate(1)} aria-label="Próximo período">›</button>
          </div>
        </div>
      </div>
      <FilterBar embedded>
        {view !== "semester" && <Field label="Semestre"><select className="field" value={semesterId} onChange={(event) => selectSemester(event.target.value)}>
          <option value="">Selecione</option>{data.semesters.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></Field>}
        {admin && <InstructorSearch teachers={data.teachers} value={teacherId} onChange={setTeacherId} />}
        <Field label="Turno"><select className="field" value={shiftId} onChange={event => setShiftId(event.target.value)}>
          <option value="">Todos</option>{data.shifts.map(shift => <option key={shift.id} value={shift.id}>{shift.name} · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}</option>)}
        </select></Field>
      </FilterBar>
    </Card>
    {catalogError && <Notice message={"Não foi possível carregar os cadastros: " + catalogError} />}
    {!catalogLoading && !catalogError && !semester && <Notice message="Selecione um semestre cadastrado para consultar a agenda." />}
    {error && <Notice message={error} />}
    {(catalogLoading || loading) && <Busy />}
    {ready && semester && <>
      <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-muted-ink" aria-label="Legenda da agenda">
        <span className="border-l-2 border-skybrand-500 pl-2">Aula</span><span className="border-l-2 border-rose-500 pl-2">Conflito</span><span className="border-l-2 border-amber-500 pl-2">Dia especial</span><span>— Sem aula registrada; disponibilidade não confirmada.</span>
      </div>
      <InstructorSchedule personal={!admin} onDate={selectDate} teachers={teachers} occupations={(items ?? []).filter(item => !shiftId || String(item.shiftId) === shiftId)} shifts={data.shifts.filter(shift => !shiftId || String(shift.id) === shiftId)} semester={semester} anchor={anchor} view={view}
        renderActivity={(item, continuous) => <Activity item={item} continuous={continuous} onSelect={item => { setManaging(false); setSelected(item); }} />} onMonth={month => { selectDate(month); setView("month"); }} />
    </>}
    {semester && shiftId && <p className="mb-3 text-sm text-muted-ink">O filtro de turno se aplica à grade presencial; as aulas EAD são exibidas separadamente.</p>}
    {semester && <OnlineLessons semester={semester} teacherId={teacherId} from={view === "week" ? week : view === "month" ? monthStart : undefined} to={view === "week" ? nextDate(week, 6) : view === "month" ? nextDate(monthEnd, -1) : undefined} refreshKey={revision} />}
    {selected && <Modal title={managing ? "Gerenciar alocação" : "Detalhes da atividade"} onClose={() => setSelected(null)}><dl className="grid sm:grid-cols-2 gap-3 text-sm">
      {[["Instrutor efetivo", selected.actualTeacherName], ["Turma", selected.actualClassGroupName], ["Ambiente", selected.roomName], ["Data", dateBR(selected.date)],
        ["Turno", selected.shiftName ? selected.shiftName + " · " + selected.startsAt.slice(11, 16) + "–" + selected.endsAt.slice(11, 16) : "Não identificado"],
        ["Curso", selected.courseName], ["UC", selected.curricularUnitName], ["Capacidade", selected.curricularCapabilityDescription],
        ["Estado", occupationStatusNames[selected.status] ?? statusText(selected.status)], ["Reserva", selected.bookingStatus ? statusText(selected.bookingStatus) : null],
        ["Origem", sourceNames[selected.source] ?? "Registro de ocupação"], ["Calendário", special(selected) || "Sem situação especial informada"],
        ["Empréstimo", selected.isBorrowed ? "Instrutor efetivo de empréstimo aprovado" : null],
        ["Conflitos", selected.conflicts.length ? selected.conflicts.map((entry) => conflictNames[entry] ?? "Inconsistência").join(", ") : "Nenhum indicado"]]
        .filter((pair) => pair[1] && (!managing || ["Turma", "Ambiente", "Data", "Turno"].includes(pair[0]!))).map(([label, value]) => <div key={label}><dt className="font-semibold text-ink">{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {managing && (admin || selected.originalTeacherId === user.id) && <div ref={managementRef} className="mt-5 border-t border-line pt-5"><OccupationManager key={selected.id} occ={selected} actions={activityActions} onSaved={async () => {
      setSelected(null);
      setManaging(false);
      setRevision(value => value + 1);
      await onChanged?.();
    }} /></div>}
    {!managing && <div className="flex flex-wrap gap-2 mt-5">{activityActions}</div>}</Modal>}
  </>;
}
