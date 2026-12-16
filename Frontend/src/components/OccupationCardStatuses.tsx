import type { AgendaOccupation } from "../types";

export const calendarLabels: Record<string, string> = {
  Presential: "Presencial", Ead: "EAD", Holiday: "Feriado", Recess: "Recesso",
  Planning: "Planejamento", NonTeaching: "Não letivo", NaoLetivo: "Não letivo",
};

export const dayLabels: Record<string, string> = { Letivo: "Letivo", Ead: "EAD", NaoLetivo: "Não letivo" };

export function OccupationCardStatuses({ item }: { item: AgendaOccupation }) {
  const calendar = item.calendarKind && item.calendarKind !== "Presential"
    ? calendarLabels[item.calendarKind] ?? "Dia especial" : null;
  const day = item.dayStatus && item.dayStatus !== "Letivo"
    ? dayLabels[item.dayStatus] ?? "Situação especial" : null;
  const hasConflict = item.conflicts.length > 0;
  if (!hasConflict && !item.isBorrowed && !calendar && !day) return null;

  return <span className="mt-2 flex flex-wrap gap-1 text-xs">
    {hasConflict && <span className="rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-rose-800">Conflito</span>}
    {item.isBorrowed && <span className="rounded border border-line bg-surface px-1.5 py-0.5">Empréstimo efetivado</span>}
    {calendar && <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-amber-800">{calendar}</span>}
    {day && day !== calendar && <span className="rounded border border-line bg-surface px-1.5 py-0.5">{day}</span>}
  </span>;
}
