// Adaptadores entre a interface do Planejamento e os contratos reais da API.
import { useEffect, useState } from "react";
import { api, read } from "../../lib/api";
import { useData } from "../../lib/data";
import { agendaErrorMessage, loadSemesterAgenda } from "../../lib/instructorAgenda";
import { nextDate, resultMessage } from "../../lib/utils";
import type { AgendaOccupation, Booking, ScheduleDetails, Semester, User } from "../../types";
import { bookingLabels } from "../../lib/bookingDisplay";

export type PlanningTab = "overview" | "reservations" | "grade";
export type PlanningTarget = "academic" | "teachers" | "rooms" | "pedagogical-catalog" | "bookings";

export const dateLabel = (date: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${date.slice(0, 10)}T12:00:00Z`));
export const weekdayShort = (date: string) => ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][new Date(`${date.slice(0, 10)}T12:00:00Z`).getUTCDay()];
/** Segunda-feira da semana da data informada. */
export const mondayOf = (date: string) => nextDate(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
export const formatNumber = (value: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

export const bookingStatus = (status: string) => ({ label: bookingLabels[status],
  tone: status === "Aprovada" ? "is-confirmed" : status === "Pendente" ? "is-pending" : "is-warning" });
export const proposalStatus = (status: string) => ({ label: status,
  tone: status === "Aprovada" || status === "Publicada" ? "is-confirmed" : status === "Rejeitada" ? "is-warning" : "is-pending" });
export const isEad = (item: AgendaOccupation) => item.dayStatus === "Ead" || item.calendarKind === "Ead";

/** Reservas cujo período (data inicial até o fim da recorrência) cruza o semestre. */
export const semesterBookings = (bookings: Booking[], semester: Semester) => bookings.filter((item) =>
  item.startsAt.slice(0, 10) <= semester.endDate.slice(0, 10) &&
  (item.repeatUntil ?? item.startsAt).slice(0, 10) >= semester.startDate.slice(0, 10));

/** Ocupações efetivas do semestre (o Professor consulta somente as próprias). */
export function useSemesterAgenda(semester: Semester, user: User) {
  const { revision } = useData();
  const admin = user.roles.includes("Admin");
  const [items, setItems] = useState<AgendaOccupation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    loadSemesterAgenda(semester, admin ? null : user.id, controller.signal, (path, signal) => api<unknown>(path, { signal }))
      .then((rows) => { if (!controller.signal.aborted) setItems(rows.filter((item) => item.kind !== "Bloqueio")); })
      .catch((cause) => { if (!controller.signal.aborted) { setItems([]); setError(agendaErrorMessage(cause)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [semester.id, semester.startDate, semester.endDate, user.id, admin, revision]);
  return { items, loading, error };
}

/** Grade de referência do Admin: a publicada ou a versão mais recente do semestre. */
export function useGrade(scheduleId: number | undefined) {
  const { data, revision } = useData();
  const summary = data.schedules.find((item) => item.id === scheduleId);
  const [grade, setGrade] = useState<ScheduleDetails | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    if (!scheduleId) { setGrade(null); return; }
    let active = true;
    setGrade((current) => current?.id === scheduleId ? current : null);
    read<ScheduleDetails>(`/schedules/${scheduleId}`)
      .then((value) => { if (active && value?.id === scheduleId) setGrade(value); })
      .catch((cause) => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, [scheduleId, summary?.status, summary?.unallocatedMeetings, summary?.allocatedMeetings, revision]);
  return { grade, error };
}
