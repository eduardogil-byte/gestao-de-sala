import { useState, type ReactNode } from "react";
import { teacherActivities } from "../lib/instructorAgenda";
import { datesBetween, movePeriod, weekStart, type TimelineView } from "../lib/roomTimeline";
import { dateBR, localDate, nextDate } from "../lib/utils";
import type { AgendaOccupation, Semester, Shift } from "../types";
import { Card } from "./UI";

export function InstructorSchedule({ teachers, occupations, shifts, semester, anchor, view, renderActivity, onMonth }: {
  teachers: { id: string; displayName: string }[]; occupations: AgendaOccupation[]; shifts: Shift[];
  semester: Semester; anchor: string; view: TimelineView; renderActivity: (item: AgendaOccupation) => ReactNode;
  onMonth: (month: string) => void;
}) {
  const [mobileGrid, setMobileGrid] = useState(false);
  const first = view === "week" ? weekStart(anchor) : anchor.slice(0, 7) + "-01";
  const dates = datesBetween(first, view === "week" ? nextDate(first, 7) : movePeriod("month", first, 1).slice(0, 7) + "-01");
  const months: string[] = [];
  if (view === "semester") for (let date = semester.startDate.slice(0, 7) + "-01"; date <= semester.endDate; date = movePeriod("month", date, 1).slice(0, 7) + "-01") months.push(date);
  const sortedShifts = [...shifts].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const inside = (date: string) => date >= semester.startDate && date <= semester.endDate;
  return <Card className="instructor-schedule mb-5 min-w-0 overflow-hidden">
    <div className="border-b border-line p-3 sm:p-4"><h2 className="font-semibold text-ink">{view === "week" ? "Agenda da semana" : view === "month" ? "Agenda do mês" : "Distribuição no semestre"}</h2>
      {view !== "semester" && <div className="mt-3 flex flex-wrap gap-2 md:hidden" role="group" aria-label="Formato do cronograma dos instrutores">
        <button type="button" aria-pressed={!mobileGrid} className={mobileGrid ? "btn-secondary" : "btn-primary"} onClick={() => setMobileGrid(false)}>Lista por dia</button>
        <button type="button" aria-pressed={mobileGrid} className={mobileGrid ? "btn-primary" : "btn-secondary"} onClick={() => setMobileGrid(true)}>Grade</button>
      </div>}
    </div>
    <div className="space-y-4 p-3 sm:p-4">
      {!teachers.length && <p className="text-sm text-muted-ink">Nenhum instrutor encontrado.</p>}
      {teachers.map(teacher => {
        const all = teacherActivities(occupations, teacher.id).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        const records = view === "semester" ? all : all.filter(item => dates.includes(item.date));
        return <details key={`${teacher.id}-${view}`} open={records.length > 0} className="instructor-schedule-group overflow-hidden rounded-lg border border-line">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 bg-canvas p-3 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500">
            <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{teacher.displayName}</h3><span className="text-sm text-muted-ink">{records.length} {records.length === 1 ? "aula" : "aulas"}</span>
          </summary>
          {view === "semester" ? <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2 xl:grid-cols-3">{months.map(month => {
            const count = records.filter(item => item.date.slice(0, 7) === month.slice(0, 7)).length;
            return <button type="button" key={month} className="min-h-11 rounded-lg border border-line p-3 text-left text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => onMonth(month)}>
              <span className="block font-semibold capitalize">{new Date(`${month}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" })}</span><span className="text-sm text-muted-ink">{count} {count === 1 ? "aula" : "aulas"}</span>
            </button>;
          })}</div> : <>
            <div className={`${mobileGrid ? "hidden" : "md:hidden"} space-y-4 border-t border-line p-3`}>
              {!records.length && <p className="text-sm text-muted-ink">Sem aulas registradas neste período.</p>}
              {dates.filter(date => records.some(item => item.date === date)).map(date => <section key={date} className="space-y-3">
                <h4 className="font-semibold text-ink">{dateBR(date)}</h4>
                {sortedShifts.map(shift => {
                  const rows = records.filter(item => item.date === date && item.shiftId === shift.id);
                  return rows.length > 0 && <div key={shift.id} className="space-y-2 border-l-2 border-line pl-3"><p className="text-sm text-muted-ink">{shift.name}</p>{rows.map(item => <div key={item.id}>{renderActivity(item)}</div>)}</div>;
                })}
              </section>)}
            </div>
            <div className={`${mobileGrid ? "" : "hidden md:block"} overflow-x-auto border-t border-line`} role="region" tabIndex={0} aria-label={`Grade ${view === "week" ? "semanal" : "mensal"} de ${teacher.displayName}`}>
              <table className="w-full table-fixed text-sm" style={{ minWidth: Math.max(1150, dates.length * 144 + 96) }}>
                <caption className="sr-only">Dias e turnos de {teacher.displayName}</caption>
                <thead><tr><th scope="col" className="sticky left-0 z-10 w-24 bg-surface p-3 text-left text-ink">Turno</th>{dates.map(date => <th scope="col" key={date} aria-current={date === localDate(new Date()) ? "date" : undefined}
                  className={`p-3 text-left text-ink ${[0, 6].includes(new Date(`${date}T12:00:00`).getDay()) ? "bg-skybrand-500/10" : ""}`}>
                  {new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}
                </th>)}</tr></thead>
                <tbody>{sortedShifts.map(shift => <tr key={shift.id} className="border-t border-line"><th scope="row" className="sticky left-0 z-10 bg-surface p-3 text-left align-top text-ink">{shift.name}</th>{dates.map(date => {
                  const rows = records.filter(item => item.date === date && item.shiftId === shift.id);
                  return <td key={date} className="border-l border-line p-2 align-top">{!inside(date) ? <span className="text-xs text-muted-ink">Fora do semestre</span> : rows.length ? <div className="space-y-2">{rows.map(item => <div key={item.id}>{renderActivity(item)}</div>)}</div> : <span className="text-muted-ink" aria-label="Sem aula registrada">—</span>}</td>;
                })}</tr>)}</tbody>
              </table>
            </div>
            {records.filter(item => !shifts.some(shift => shift.id === item.shiftId)).map(item => <div key={item.id} className="space-y-2 border-t border-line p-3"><p className="text-sm text-muted-ink">{dateBR(item.date)} · Turno não identificado</p>{renderActivity(item)}</div>)}
            {!shifts.length && <p className="p-3 text-sm text-muted-ink">Não há turnos cadastrados para montar a grade.</p>}
          </>}
        </details>;
      })}
    </div>
  </Card>;
}
