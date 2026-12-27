import type { Booking, Room } from "../types";

export const bookingLabels: Record<string, string> = {
  Pendente: "Aguardando sala", Aprovada: "Confirmada", Rejeitada: "Descartada", Cancelada: "Cancelada",
};

// A aprovação original permanece no histórico mesmo após o cancelamento de todas as ocupações.
export function bookingDisplayStatus(booking: Booking) {
  if (booking.status === "Aprovada" && booking.occurrences?.length &&
      booking.occurrences.every(item => item.cancelledAtUtc)) return "Cancelada";
  return booking.status;
}

export function currentBookingRooms(booking: Booking, rooms: Pick<Room, "id" | "name">[]) {
  if (!booking.occurrences && booking.approvedRoomId)
    return rooms.find(room => room.id === booking.approvedRoomId)?.name ?? "Sala registrada";
  const names = booking.occurrences?.filter(item => !item.cancelledAtUtc).map(item => item.roomName);
  return [...new Set(names)].join(", ") || (booking.status === "Aprovada" ? "Nenhuma data ativa" : "Nenhuma sala confirmada");
}
