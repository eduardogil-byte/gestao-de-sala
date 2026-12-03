import { useEffect, useMemo, useState } from "react";
import { Check, RefreshCcw } from "lucide-react";
import { api } from "../lib/api";
import { useData } from "../lib/data";
import { agendaErrorMessage, loadSemesterAgenda } from "../lib/instructorAgenda";
import { movePeriod, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, formatMonthWeek, localDate, nextDate, statusText } from "../lib/utils";
import { Busy, Card, Field, FilterBar, Modal, Notice, Title } from "../components/UI";
import { InstructorSearch } from "../components/InstructorSearch";
import { InstructorSchedule } from "../components/InstructorSchedule";
import { TimelinePeriodPicker } from "../components/TimelinePeriodPicker";
import type { AgendaOccupation, User } from "../types";
import { OnlineLessons } from "../components/OnlineLessons";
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
function Activity({ item, onSelect }: { item: AgendaOccupation; onSelect: (item: AgendaOccupation) => void }) {
  const { data } = useData();
  const classGroup = data.classes.find((entry) => entry.id === item.actualClassGroupId);
  const room = data.rooms.find((entry) => entry.id === item.roomId);
  const status = item.conflicts.length ? "Conflito" : item.bookingStatus && item.bookingStatus !== "Aprovada" ? statusText(item.bookingStatus) : item.isBorrowed ? "Empréstimo" : occupationStatusNames[item.status] ?? statusText(item.status);
  const confirmed = status === "Confirmada";
  return <button type="button" onClick={() => onSelect(item)}
    aria-label={`Detalhes: ${confirmed ? "Ocupação confirmada" : status}, ${classGroup?.code ? `${classGroup.code} | ` : ""}${item.actualClassGroupName ?? "Turma não informada"}, ${item.roomName}${room?.location ? `, ${room.location}` : ""}, ${dateBR(item.date)}`}
    className="instructor-activity block min-h-11 w-full rounded-lg border border-l-4 border-line bg-canvas p-3 text-left text-sm leading-5 text-ink [overflow-wrap:anywhere] transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
    <strong className="instructor-activity-subject block">{classGroup?.code ? `${classGroup.code} | ` : ""}{item.actualClassGroupName ?? classGroup?.name ?? "Turma não informada"} · {item.curricularUnitName || "UC não informada"}</strong>
    <span className="block break-words text-muted-ink">{[item.roomName, room?.location].filter(Boolean).join(" · ")}</span>
    <span className="flex items-center gap-1">{confirmed && <Check size={15} aria-hidden="true" className="shrink-0" />}{item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)} · {status}</span>
    {special(item) && <span className="block font-medium">{special(item)}</span>}
  </button>;
}

export function InstructorAgenda({ user, onOpenRelated, onManage }: { user: User; onOpenRelated?: (type: "Booking" | "Loan", id: number) => void; onManage?: (date: string, roomId: number, occupationId: number) => void }) {
  const { data, loading: catalogLoading, error: catalogError } = useData();
  const admin = user.roles.includes("Admin");
  const [semesterId, setSemesterId] = useState("");
  const [teacherId, setTeacherId] = useState(admin ? "" : user.id);
  const [view, setView] = useState<TimelineView>("week");
  const [anchor, setAnchor] = useState(localDate(new Date()));
  const [items, setItems] = useState<AgendaOccupation[] | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<AgendaOccupation | null>(null);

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
    } else setAnchor(movePeriod(view, anchor, direction));
  }
  function changeView(next: TimelineView) {
    setView(next);
  }
  return <>
    <Title title={admin ? "Agenda dos Instrutores" : "Minha Agenda"}
      action={<button type="button" className="btn-secondary min-h-11 min-w-11 !px-2" aria-label="Atualizar agenda" title="Atualizar agenda" aria-busy={loading} disabled={loading || catalogLoading} onClick={() => setRevision((value) => value + 1)}><RefreshCcw size={18} aria-hidden="true" className={loading ? "animate-spin" : ""} /></button>} />
    <Card className="relative p-3 sm:p-4 mb-4 space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Visualização da agenda">{(["week", "month", "semester"] as TimelineView[]).map((choice) => <button key={choice} type="button"
          aria-pressed={view === choice} onClick={() => changeView(choice)} className={view === choice ? "btn-primary" : "btn-secondary"}>{viewNames[choice]}</button>)}
        </div>
        <div className="min-w-0 space-y-2">
          {view === "week" && <p className="text-sm font-semibold text-ink text-center" aria-live="polite">{formatMonthWeek(anchor)}</p>}
          <div className="flex min-w-0 items-center gap-1 rounded-control border border-line bg-surface p-1 md:min-w-[20rem]" aria-label="Navegação entre períodos">
          <button type="button" className="btn-quiet shrink-0" onClick={() => navigate(-1)} aria-label="Período anterior">‹</button>
          <TimelinePeriodPicker view={view} anchor={anchor} semesterId={semesterId} semesters={data.semesters} label={periodLabel}
            onDate={setAnchor} onSemester={selectSemester} />
          <button type="button" className="btn-quiet shrink-0" onClick={() => navigate(1)} aria-label="Próximo período">›</button>
          </div>
        </div>
      </div>
      <FilterBar embedded>
        <Field label="Semestre"><select className="field" value={semesterId} onChange={(event) => selectSemester(event.target.value)}>
          <option value="">Selecione</option>{data.semesters.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></Field>
        {admin && <InstructorSearch teachers={data.teachers} value={teacherId} onChange={setTeacherId} />}
      </FilterBar>
    </Card>
    {catalogError && <Notice message={"Não foi possível carregar os cadastros: " + catalogError} />}
    {!catalogLoading && !catalogError && !semester && <Notice message="Selecione um semestre cadastrado para consultar a agenda." />}
    {error && <Notice message={error} />}
    {(catalogLoading || loading) && <Busy />}
    {ready && semester && <InstructorSchedule teachers={teachers} occupations={items ?? []} shifts={data.shifts} semester={semester} anchor={anchor} view={view}
      renderActivity={item => <Activity item={item} onSelect={setSelected} />} onMonth={month => { setAnchor(month); setView("month"); }} />}
    {semester && <OnlineLessons semester={semester} teacherId={teacherId} from={view === "week" ? week : view === "month" ? monthStart : undefined} to={view === "week" ? nextDate(week, 6) : view === "month" ? nextDate(monthEnd, -1) : undefined} refreshKey={revision} />}
    {selected && <Modal title="Detalhes da atividade" onClose={() => setSelected(null)}><dl className="grid sm:grid-cols-2 gap-3 text-sm">
      {[["Instrutor efetivo", selected.actualTeacherName], ["Turma", selected.actualClassGroupName], ["Ambiente", selected.roomName], ["Data", dateBR(selected.date)],
        ["Turno", selected.shiftName ? selected.shiftName + " · " + selected.startsAt.slice(11, 16) + "–" + selected.endsAt.slice(11, 16) : "Não identificado"],
        ["Curso", selected.courseName], ["UC", selected.curricularUnitName], ["Capacidade", selected.curricularCapabilityDescription],
        ["Estado", occupationStatusNames[selected.status] ?? statusText(selected.status)], ["Reserva", selected.bookingStatus ? statusText(selected.bookingStatus) : null],
        ["Origem", sourceNames[selected.source] ?? "Registro de ocupação"], ["Calendário", special(selected) || "Sem situação especial informada"],
        ["Empréstimo", selected.isBorrowed ? "Instrutor efetivo de empréstimo aprovado" : null],
        ["Conflitos", selected.conflicts.length ? selected.conflicts.map((entry) => conflictNames[entry] ?? "Inconsistência").join(", ") : "Nenhum indicado"]]
        .filter((pair) => pair[1]).map(([label, value]) => <div key={label}><dt className="font-semibold text-ink">{label}</dt><dd>{value}</dd></div>)}
    </dl><div className="flex flex-wrap gap-2 mt-5">
      {selected.bookingRequestId && (admin || selected.originalTeacherId === user.id) && <button type="button" className="btn-secondary" onClick={() => onOpenRelated?.("Booking", selected.bookingRequestId!)}>Abrir reserva</button>}
      {loansEnabled && selected.loanId && <button type="button" className="btn-secondary" onClick={() => onOpenRelated?.("Loan", selected.loanId!)}>Abrir empréstimo</button>}
      {(admin || selected.originalTeacherId === user.id) && onManage && <button type="button" className="btn-secondary" onClick={() => onManage(selected.date, selected.roomId, selected.id)}>Gerenciar esta ocupação</button>}
    </div></Modal>}
  </>;
}
