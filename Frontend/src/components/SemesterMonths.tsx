import { useId } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { movePeriod } from "../lib/roomTimeline";
import type { AgendaOccupation, Semester } from "../types";
import { Card } from "./UI";

export function SemesterMonths({ semester, items, unit, onMonth }: {
  semester: Semester;
  items: AgendaOccupation[];
  unit: "aula" | "ocupação";
  onMonth: (date: string) => void;
}) {
  const titleId = useId();
  const months = new Map<string, { date: string; count: number; conflicts: number }>();
  for (let date = semester.startDate; date <= semester.endDate; date = movePeriod("month", date, 1).slice(0, 7) + "-01") {
    months.set(date.slice(0, 7), { date, count: 0, conflicts: 0 });
  }

  for (const item of items) {
    if (item.date < semester.startDate || item.date > semester.endDate) continue;
    const month = months.get(item.date.slice(0, 7));
    if (!month) continue;
    month.count++;
    if (item.conflicts.length) month.conflicts++;
  }

  const plural = unit === "aula" ? "aulas" : "ocupações";
  const countLabel = (count: number) => `${count} ${count === 1 ? unit : plural}`;

  return <section className="mb-4" aria-labelledby={titleId}>
    <h2 id={titleId} className="mb-2 px-1 text-base font-semibold text-ink">Meses do semestre</h2>
    <Card className="min-w-0">
      <ul className="divide-y divide-line">
        {[...months.values()].map(({ date, count, conflicts }) => <li key={date}>
          <button type="button" className="flex min-h-14 w-full items-center gap-3 rounded-control px-3 py-2.5 text-left text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500 sm:px-4"
            onClick={() => onMonth(date)}>
            <span className="flex min-w-0 flex-1 flex-col gap-1 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3">
              <span className="break-words font-semibold capitalize">
                <span className="sr-only">Abrir </span>{new Date(date + "T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="tabular-nums text-muted-ink">{countLabel(count)}</span>
                {conflicts > 0 && <span className="inline-flex max-w-full items-center gap-1.5 font-medium text-ink">
                  <TriangleAlert size={16} className="shrink-0" aria-hidden="true" />
                  {countLabel(conflicts)} com conflito
                </span>}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted-ink" aria-hidden="true" />
          </button>
        </li>)}
      </ul>
    </Card>
  </section>;
}
