import { useEffect, useRef } from "react";

export const todayHeading = "bg-skybrand-500/20";

export function useAgendaToday(active: boolean, mobileGrid: boolean) {
  const agendaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const agenda = agendaRef.current;
      if (!agenda) return;

      for (const grid of agenda.querySelectorAll<HTMLElement>("[data-agenda-grid]")) {
        const today = grid.querySelector<HTMLElement>("th[aria-current=date]");
        const shiftHeading = grid.querySelector<HTMLElement>("th");
        if (!today || !shiftHeading || grid.clientWidth === 0) continue;

        const left = grid.scrollLeft + today.getBoundingClientRect().left - grid.getBoundingClientRect().left - shiftHeading.offsetWidth;
        grid.scrollTo({ left, behavior: "instant" });
      }

      const heading = agenda.querySelector<HTMLElement>("[data-agenda-today-list]");
      if (heading?.getClientRects().length) heading.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, mobileGrid]);

  return agendaRef;
}
