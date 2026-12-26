// Agrupamento apenas visual: cada reserva continua com suas próprias ações.
import type { Booking, Room } from "../types";

export function currentBookingRooms(bookings: Booking[], rooms: Pick<Room, "id" | "name">[]) {
  const names = bookings.flatMap(item => item.occurrences !== undefined
    ? item.occurrences.filter(occurrence => !occurrence.cancelledAtUtc).map(occurrence => occurrence.roomName)
    : item.approvedRoomId ? [rooms.find(room => room.id === item.approvedRoomId)?.name ?? "Sala registrada"] : []);
  return [...new Set(names)].join(", ") || (bookings.some(item => item.status === "Aprovada") ? "Nenhuma data ativa" : "Nenhuma sala confirmada");
}

/** Reservas com a mesma atividade, instrutor, horário, sala e situação compartilham um cartão. */
export const bookingGroupKey = (item: Booking) => JSON.stringify([item.classGroupId, item.curricularUnitId ?? null,
  item.curricularCapabilityId ?? null, item.teacherId, item.reason, item.startsAt.slice(11, 16), item.endsAt.slice(11, 16),
  item.approvedRoomId ?? null, item.status]);

/** Mantém a ordem recebida: o grupo ocupa a posição da sua primeira reserva. */
export function groupBookings(bookings: Booking[]) {
  const groups = new Map<string, Booking[]>();
  for (const item of bookings) {
    const key = bookingGroupKey(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, items]) => ({ key, items }));
}

/** Datas solicitadas por uma reserva, como em BookingPeriods.Expand no servidor. */
export function requestedDates(item: Booking) {
  const first = item.startsAt.slice(0, 10);
  const last = item.repeatUntil?.slice(0, 10) ?? first;
  const day = new Date(`${first}T12:00:00Z`);
  const mask = item.weekdaysMask || (item.recurrence === "Semanal" ? 1 << day.getUTCDay() : 0);
  const dates: string[] = [];
  for (let index = 0; index <= 366; index++, day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    if (date > last) break;
    if (mask && !(mask & (1 << day.getUTCDay()))) continue;
    if (item.recurrence === "Diaria" && [0, 6].includes(day.getUTCDay())) continue;
    dates.push(date);
  }
  return dates;
}

export const groupDates = (items: Booking[]) => [...new Set(items.flatMap(requestedDates))].sort();

/** Cada data do grupo com a reserva correspondente; `first` marca a primeira data de cada reserva. */
export const datedBookings = (items: Booking[]) => {
  const seen = new Set<number>();
  return items.flatMap((item) => requestedDates(item).map((date) => ({ date, item })))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => {
      const first = !seen.has(entry.item.id);
      seen.add(entry.item.id);
      return { ...entry, first };
    });
};
