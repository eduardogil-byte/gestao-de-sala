import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useData } from "../lib/data";
import { loadSemesterAgenda, teacherWorkload } from "../lib/instructorAgenda";
import { weekStart } from "../lib/roomTimeline";
import { dateBR, localDate, nextDate } from "../lib/utils";
import type { AgendaOccupation, Shift } from "../types";
import { InfoTooltip } from "./InfoTooltip";

type Workload = ReturnType<typeof teacherWorkload>;
const format = (value: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

function allocatedWorkload(items: AgendaOccupation[], shifts: Shift[], userId: string) {
  return teacherWorkload(items.filter(item => item.dayStatus !== "NaoLetivo" &&
    !["Holiday", "Recess", "Planning", "NonTeaching", "NaoLetivo"].includes(item.calendarKind ?? "")), shifts, userId);
}

function WorkloadCard({ title, period, workload, limit, loading, unavailable }: {
  title: string; period: string; workload: Workload | null; limit?: number | null; loading: boolean; unavailable: boolean;
}) {
  const partial = !!workload?.withoutRegisteredShift;
  const showLimit = limit != null && Number.isFinite(limit) && limit > 0;
  const percentage = workload && showLimit && !partial ? workload.hours / limit * 100 : null;
  const excess = percentage != null && percentage > 100;
  return <div className="card min-h-[116px] border-l-[3px] border-l-sky-400 p-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <h2 className="text-xs font-bold uppercase tracking-wide text-muted-ink">{title}</h2>
      <InfoTooltip label={`Sobre ${title.toLocaleLowerCase("pt-BR")}`}>Horas físicas de turnos confirmados, sem duplicar horários sobrepostos. Dias não letivos ficam de fora.</InfoTooltip>
    </div>
    <p className="text-2xl font-extrabold text-ink tabular-nums">{loading ? "Carregando…" : unavailable || !workload ? "Indisponível" : `${format(workload.hours)} h`}
      {!loading && workload && showLimit && <span className="text-sm font-normal text-muted-ink"> / {format(limit)} h</span>}
    </p>
    <p className="text-xs text-muted-ink">{period}</p>
    {partial && <p className="text-xs text-muted-ink">Carga parcial · {workload!.withoutRegisteredShift} atividade(s) sem turno identificado</p>}
    {workload && percentage != null && <>
      <div role="img" aria-label={`${format(percentage)}% do limite de carga`} className="h-2.5 rounded-full border border-line bg-canvas overflow-hidden">
        <div className={`h-full ${excess ? "bg-[var(--color-remove-ink)]" : "bg-[var(--color-action)]"}`} style={{ width: `${Math.min(100, percentage)}%` }} />
      </div>
      <div className={`flex flex-wrap justify-between gap-2 text-xs ${excess ? "font-semibold text-[var(--color-remove-ink)]" : "text-muted-ink"}`}>
        <span>{format(percentage)}%</span><span>{excess ? `${format(workload.hours - limit!)} h excedentes` : `${format(limit! - workload.hours)} h restantes`}</span>
      </div>
    </>}
    {!showLimit && <p className="text-xs text-muted-ink">Limite não configurado</p>}
  </div>;
}

export function InstructorWorkloadCards({ userId, occupations, agendaLoading = false, agendaError }: {
  userId: string; occupations: AgendaOccupation[]; agendaLoading?: boolean; agendaError?: string;
}) {
  const { data, loading, error, revision } = useData();
  const today = localDate(new Date());
  const weekFrom = weekStart(today);
  const weekTo = nextDate(weekFrom, 7);
  const semesters = [...data.semesters].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const semester = semesters.find(item => item.endDate >= today) ?? semesters.at(-1);
  const teacher = data.teachers.find(item => item.id === userId);
  const key = `${userId}|${semester?.id ?? ""}|${revision}`;
  const [result, setResult] = useState<{ key: string; workload: Workload | null } | null>(null);

  useEffect(() => {
    if (!semester || loading || error) return;
    const controller = new AbortController();
    let active = true;
    setResult(null);
    loadSemesterAgenda(semester, userId, controller.signal, (path, signal) => api<unknown>(path, { signal }))
      .then(rows => { if (active) setResult({ key, workload: allocatedWorkload(rows, data.shifts, userId) }); })
      .catch(() => { if (active) setResult({ key, workload: null }); });
    return () => { active = false; controller.abort(); };
  }, [semester, key, loading, error, data.shifts, userId, occupations]);

  const semesterResult = result?.key === key ? result : null;
  const weekWorkload = loading || error || agendaLoading || agendaError ? null : allocatedWorkload(
    occupations.filter(item => item.date >= weekFrom && item.date < weekTo), data.shifts, userId);
  return <section aria-label="Carga horária" className="grid gap-3 sm:grid-cols-2 mb-5">
    <WorkloadCard title="Carga horária do semestre" period={semester?.name ?? "Nenhum semestre cadastrado"}
      workload={semesterResult?.workload ?? null} limit={teacher?.semesterWorkloadLimitHours}
      loading={loading || (!!semester && !error && !semesterResult)} unavailable={!!error || !semester || (!!semesterResult && !semesterResult.workload)} />
    <WorkloadCard title="Carga horária da semana" period={`${dateBR(weekFrom)} a ${dateBR(nextDate(weekTo, -1))}`}
      workload={weekWorkload} limit={teacher?.weeklyWorkloadLimitHours} loading={loading || agendaLoading} unavailable={!!error || !!agendaError} />
  </section>;
}
