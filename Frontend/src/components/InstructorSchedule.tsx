import { useState, type ReactNode } from "react";
import { instructorSlots, teacherActivities } from "../lib/instructorAgenda";
import { datesBetween, movePeriod, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, localDate, nextDate } from "../lib/utils";
import type { AgendaOccupation, Semester, Shift } from "../types";
import { Card } from "./UI";

export function InstructorActivityLabel({ item, classLabel }: { item: AgendaOccupation; classLabel?: string }) {
  const group = classLabel || item.actualClassGroupName || "Turma não informada";
  return <span className="instructor-activity-label">
    <strong className="instructor-activity-subject" title={group}>{group}</strong>
    <span className="instructor-activity-room text-muted-ink" title={item.roomName}>{item.roomName}</span>
  </span>;
}

export function InstructorSchedule({ teachers, occupations, shifts, semester, anchor, view, renderActivity, onMonth, onDate, personal = false }: {
  teachers: { id: string; displayName: string }[]; occupations: AgendaOccupation[]; shifts: Shift[];
  semester: Semester; anchor: string; view: TimelineView; renderActivity: (item: AgendaOccupation, continuous?: boolean) => ReactNode;
  onMonth: (month: string) => void;
  onDate: (date: string) => void;
  personal?: boolean;
}) {
  const [mobileGrid, setMobileGrid] = useState(false);
  const today = localDate(new Date());
  const first = view === "week" ? weekStart(anchor) : anchor.slice(0, 7) + "-01";
  const dates = datesBetween(first, view === "week" ? nextDate(first, 7) : movePeriod("month", first, 1).slice(0, 7) + "-01");
  const calendarStart = weekStart(first);
  const calendarDates = datesBetween(calendarStart, nextDate(calendarStart, Math.ceil((dates.length + new Date(`${first}T12:00:00`).getDay()) / 7) * 7));
  const months: string[] = [];
  if (view === "semester") for (let date = semester.startDate.slice(0, 7) + "-01"; date <= semester.endDate; date = movePeriod("month", date, 1).slice(0, 7) + "-01") months.push(date);
  const sortedShifts = [...shifts].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const inside = (date: string) => date >= semester.startDate && date <= semester.endDate;
  return <Card className="instructor-schedule mb-5 min-w-0 overflow-hidden">
    <div className="border-b border-line p-3 sm:p-4"><h2 className="font-semibold text-ink">{view === "week" ? "Agenda da semana" : view === "month" ? "Agenda do mês" : "Distribuição no semestre"}</h2>
      {view !== "semester" && <div className="mt-3 flex flex-wrap gap-2 md:hidden" role="group" aria-label="Formato do cronograma dos instrutores">
        <button type="button" aria-pressed={!mobileGrid} className={mobileGrid ? "btn-secondary" : "btn-primary"} onClick={() => setMobileGrid(false)}>Lista por dia</button>
        <button type="button" aria-pressed={mobileGrid} className={mobileGrid ? "btn-primary" : "btn-secondary"} onClick={() => setMobileGrid(true)}>{view === "month" ? "Calendário" : "Grade"}</button>
      </div>}
    </div>
    <div className="space-y-4 p-3 sm:p-4">
      {!teachers.length && <p className="text-sm text-muted-ink">Nenhum instrutor encontrado.</p>}
      {teachers.map(teacher => {
        const all = teacherActivities(occupations, teacher.id).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        const records = view === "semester" ? all : all.filter(item => dates.includes(item.date));
        const Group = personal ? "section" : "details";
        const activeDate = dates.includes(anchor) && inside(anchor) ? anchor : dates.find(inside) ?? first;
        return <Group key={`${teacher.id}-${view}`} {...(personal ? { "aria-label": "Minhas aulas" } : { open: records.length > 0 })} className="instructor-schedule-group overflow-hidden rounded-lg border border-line">
          {!personal && <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 bg-canvas p-3 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500">
            <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{teacher.displayName}</h3><span className="flex flex-wrap items-center gap-2 text-sm text-muted-ink">{records.length} {records.length === 1 ? "aula" : "aulas"}<span className="instructor-group-expand">Expandir</span><span className="instructor-group-collapse">Recolher</span></span>
          </summary>}
          {view === "semester" ? <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2 xl:grid-cols-3">{months.map(month => {
            const count = records.filter(item => item.date.slice(0, 7) === month.slice(0, 7)).length;
            return <button type="button" key={month} className="min-h-11 rounded-lg border border-line p-3 text-left text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => onMonth(month)}>
              <span className="block font-semibold capitalize">{new Date(`${month}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
              {month.slice(0, 7) === today.slice(0, 7) && <span className="block text-xs font-medium">Mês atual</span>}
              <span className="block text-sm text-muted-ink">{count} {count === 1 ? "aula" : "aulas"}</span><span className="mt-2 block text-sm font-medium underline underline-offset-4">Ver aulas</span>
            </button>;
          })}</div> : <>
            <div className={`${mobileGrid ? "hidden" : "md:hidden"} space-y-4 border-t border-line p-3`}>
              {!records.length && <p className="text-sm text-muted-ink">Sem aulas registradas neste período.</p>}
              {dates.filter(date => records.some(item => item.date === date)).map(date => <section key={date} className="space-y-3">
                <h4 className="font-semibold capitalize text-ink">{new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" })}, {dateBR(date)}{date === today ? " · Hoje" : ""}</h4>
                {sortedShifts.map(shift => {
                  const rows = records.filter(item => item.date === date && item.shiftId === shift.id);
                  return rows.length > 0 && <div key={shift.id} className="space-y-2"><p className="text-sm font-medium text-muted-ink">{shift.name} · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}</p>{rows.map(item => <div key={item.id}>{renderActivity(item)}</div>)}</div>;
                })}
              </section>)}
            </div>
            {view === "month" ? <div className={`${mobileGrid ? "" : "hidden md:block"} border-t border-line p-2 sm:p-3`} role="group" aria-label={`Calendário mensal de ${teacher.displayName}`}>
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-ink" aria-hidden="true">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(day => <span key={day} className="py-2">{day}</span>)}</div>
              <div className="grid grid-cols-7 gap-1">{calendarDates.map(date => {
                const inMonth = dates.includes(date);
                const rows = records.filter(item => item.date === date);
                const conflicts = rows.some(item => item.conflicts.length > 0);
                return <button type="button" key={date} disabled={!inMonth || !inside(date)} aria-current={date === today ? "date" : undefined} aria-pressed={activeDate === date} aria-controls={`instructor-day-${teacher.id}`}
                  aria-label={`${dateBR(date)}: ${rows.length} ${rows.length === 1 ? "aula" : "aulas"}${conflicts ? ", com conflito" : ""}, ver aulas do dia`}
                  onClick={() => onDate(date)} className={`min-h-16 min-w-0 rounded-control border border-line p-1 text-center text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 disabled:opacity-40 sm:min-h-20 sm:p-2 ${activeDate === date ? "bg-canvas ring-2 ring-inset ring-skybrand-500" : "bg-surface"}`}>
                  <span className={`block tabular-nums ${date === today ? "font-bold underline underline-offset-4" : ""}`}>{Number(date.slice(8))}</span>
                  {inMonth && rows.length > 0 && <span className="block text-xs">{rows.length} {rows.length === 1 ? "aula" : "aulas"}</span>}
                  {conflicts && <span className="block text-xs font-semibold">!</span>}
                </button>;
              })}</div>
            </div> : <div className={`${mobileGrid ? "" : "hidden md:block"} overflow-x-auto border-t border-line`} role="region" tabIndex={0} aria-label={`Grade semanal de ${teacher.displayName}`}>
              <table className="w-full table-fixed text-sm" style={{ minWidth: Math.max(1050, dates.length * 144) }}>
                <caption className="sr-only">Dias e turnos de {teacher.displayName}</caption>
                <thead><tr><th scope="col" className="p-3 text-left text-ink">Turno</th>{dates.map(date => <th scope="col" key={date} aria-current={date === today ? "date" : undefined}
                  className={`p-3 text-left text-ink ${[0, 6].includes(new Date(`${date}T12:00:00`).getDay()) ? "bg-skybrand-500/10" : ""} ${date === today ? "ring-2 ring-inset ring-skybrand-500" : ""}`}>
                  {new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}{date === today && <span className="block text-xs">Hoje</span>}
                </th>)}</tr></thead>
                <tbody>{sortedShifts.map(shift => <tr key={shift.id} aria-label={shift.name} className="border-t border-line"><th scope="row" className="p-3 text-left align-top text-ink">{shift.name}<span className="block text-xs font-normal text-muted-ink">{shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}</span></th>{instructorSlots(dates, records.filter(item => inside(item.date)), shift.id).map(group => {
                  const date = group.dates[0], rows = group.items;
                  return <td key={date} colSpan={group.dates.length} className="border-l border-line p-2 align-top">{!inside(date) ? <span className="text-xs text-muted-ink">Fora do semestre</span> : group.dates.length > 1 ? <div className="instructor-activity-container relative min-h-11 overflow-hidden rounded-control border border-line border-l-2 border-l-skybrand-500 bg-canvas">
                    <p className="pointer-events-none p-3 text-sm text-ink"><InstructorActivityLabel item={rows[0]} /></p>
                    <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>{rows.map(item => <div key={item.id}>{renderActivity(item, true)}</div>)}</div>
                  </div> : rows.length ? <div className="space-y-2">{rows.map(item => <div key={item.id}>{renderActivity(item)}</div>)}</div> : <span className="text-muted-ink" aria-label="Sem aula registrada; disponibilidade não confirmada">—</span>}</td>;
                })}</tr>)}</tbody>
              </table>
            </div>}
            {view === "month" && <section id={`instructor-day-${teacher.id}`} aria-label={`Aulas de ${dateBR(activeDate)}`} aria-live="polite" className={`${mobileGrid ? "" : "hidden md:block"} space-y-2 border-t border-line p-3`}>
              <h4 className="font-semibold text-ink">{dateBR(activeDate)} · Aulas do dia</h4>
              {records.filter(item => item.date === activeDate).map(item => <div key={item.id}>{renderActivity(item)}</div>)}
              {!records.some(item => item.date === activeDate) && <p className="text-sm text-muted-ink">Sem aulas registradas neste dia.</p>}
            </section>}
            {records.filter(item => !shifts.some(shift => shift.id === item.shiftId)).map(item => <div key={item.id} className="space-y-2 border-t border-line p-3"><p className="text-sm text-muted-ink">{dateBR(item.date)} · Turno não identificado</p>{renderActivity(item)}</div>)}
            {!shifts.length && <p className="p-3 text-sm text-muted-ink">Não há turnos cadastrados para montar a grade.</p>}
          </>}
        </Group>;
      })}
    </div>
  </Card>;
}
