import type { ReactNode } from "react";
import { useData } from "../lib/data";
import { bookingDisplayStatus, bookingLabels, currentBookingRooms } from "../lib/bookingDisplay";
import { dateBR } from "../lib/utils";
import type { Booking } from "../types";
import { AuditHistory } from "./AuditHistory";
import { Badge, Modal, Notice } from "./UI";

function occurrenceLabel(item: NonNullable<Booking["occurrences"]>[number]) {
  if (item.cancelledAtUtc) {
    if (item.cancellationAction === "Substituida") return "Substituída";
    if (item.cancellationAction === "Liberada") return "Liberada";
    return "Cancelada";
  }
  if (item.dayStatus === "Ead") return "EAD · Sala mantida";
  if (item.dayStatus === "NaoLetivo") return "Não letivo · Sala mantida";
  return "Confirmada";
}

export function BookingDetailsModal({ booking, onClose, error, actions, agendaDetails }: {
  booking: Booking; onClose: () => void; error?: string; actions?: ReactNode; agendaDetails?: ReactNode;
}) {
  const { data } = useData();
  const status = bookingDisplayStatus(booking);
  const group = data.classes.find(item => item.id === booking.classGroupId);
  const teacher = data.teachers.find(item => item.id === booking.teacherId)?.displayName || "Instrutor não identificado";
  const initialRoom = data.rooms.find(item => item.id === booking.approvedRoomId);
  const resources = [booking.needsProjector && "Projetor", booking.needsTeacherComputer && "Computador do instrutor",
    booking.needsStudentComputers && "Computadores para alunos", booking.needsDedicatedGpu && "GPU dedicada",
    (booking.needsStudentComputers || booking.softwareIds.length > 0) && booking.minRamGb > 0 && `${booking.minRamGb} GB RAM`,
    ...booking.softwareIds.map(id => data.software.find(item => item.id === id)?.name ?? "Software registrado"),
    ...(booking.resources ?? []).map(item => `${item.quantity} × ${item.name} · ${item.category}`)].filter(Boolean);

  return <Modal title={`Detalhes da reserva #${booking.id}`} width="max-w-3xl" onClose={onClose}>
    <div className="space-y-5">
      {error && <Notice message={error} />}
      <div className="space-y-2">
        <Badge status={status} label={bookingLabels[status]} />
        <h3 className="break-words font-semibold text-ink">{group?.code && `${group.code} · `}{group?.name || "Turma não informada"}</h3>
        {booking.curricularUnitId && <p className="break-words text-sm text-ink">{booking.curricularUnitName || "Unidade curricular registrada"}</p>}
        {booking.curricularCapabilityId != null && booking.curricularCapabilityDescription && <p className="break-words text-sm text-muted-ink">{booking.curricularCapabilityDescription}</p>}
      </div>
      <dl className="grid gap-4 rounded-panel border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-muted-ink">Instrutor responsável</dt><dd className="break-words font-medium text-ink">{teacher}</dd></div>
        <div className="min-w-0"><dt className="text-muted-ink">Sala atual</dt><dd className="break-words font-medium text-ink">{booking.status === "Pendente" ? "Aguardando escolha" : currentBookingRooms(booking, data.rooms)}</dd></div>
        {booking.approvedRoomId && booking.occurrences?.some(item => item.roomId !== booking.approvedRoomId) && <div className="min-w-0"><dt className="text-muted-ink">Sala aprovada inicialmente</dt><dd className="break-words font-medium text-ink">{initialRoom?.name ?? "Sala registrada"}</dd></div>}
        <div className="min-w-0"><dt className="text-muted-ink">Período solicitado</dt><dd className="break-words font-medium text-ink">{dateBR(booking.startsAt)}{booking.repeatUntil && ` a ${dateBR(booking.repeatUntil)}`}</dd></div>
        <div><dt className="text-muted-ink">Horário</dt><dd className="font-medium text-ink">{booking.startsAt.slice(11, 16)}–{booking.endsAt.slice(11, 16)}</dd></div>
        <div><dt className="text-muted-ink">Alunos</dt><dd className="font-medium text-ink">{booking.students}</dd></div>
        <div className="min-w-0"><dt className="text-muted-ink">Semestre</dt><dd className="break-words font-medium text-ink">{data.semesters.find(item => item.id === group?.semesterId)?.name ?? "Não informado"}</dd></div>
        <div className="min-w-0"><dt className="text-muted-ink">Frequência</dt><dd className="break-words font-medium text-ink">{booking.recurrence === "Nenhuma" ? booking.repeatUntil ? "Datas específicas" : "Data única" : `Semanal: ${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => booking.weekdaysMask ? (booking.weekdaysMask & (1 << day)) !== 0 : day === new Date(booking.startsAt).getDay()).join(", ")}`}</dd></div>
        {booking.recurringEadWeekday != null && <div><dt className="text-muted-ink">Dia com EAD</dt><dd className="font-medium text-ink">{["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][booking.recurringEadWeekday]}</dd></div>}
        <div className="min-w-0"><dt className="text-muted-ink">Atividade</dt><dd className="break-words font-medium text-ink">{booking.reason}</dd></div>
      </dl>
      {agendaDetails}
      {!!booking.occurrences?.length && <section aria-label="Salas por data" className="space-y-2">
        <h3 className="font-semibold text-ink">Salas por data</h3>
        <div role="region" aria-label="Lista de salas por data" tabIndex={0}
          className="max-h-[min(20rem,45dvh)] overflow-y-auto rounded-panel border border-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
          <table className="w-full table-fixed text-left text-sm text-ink">
            <caption className="sr-only">Sala e situação de cada data da reserva</caption>
            <thead className="sticky top-0 z-10 bg-canvas"><tr className="border-b border-line"><th scope="col" className="w-28 p-3 sm:w-40">Data e horário</th><th scope="col" className="p-3">Sala</th></tr></thead>
            <tbody className="divide-y divide-line bg-surface">{booking.occurrences.map(item => <tr key={item.id}>
              <th scope="row" className="p-3 align-top font-medium tabular-nums">{dateBR(item.startsAt)}<span className="mt-1 block text-xs font-normal text-muted-ink">{item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</span></th>
              <td className="break-words p-3">{item.roomName}<span className="mt-1 block text-xs text-muted-ink">{occurrenceLabel(item)}</span></td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}
      <section aria-label="Recursos solicitados" className="space-y-2 text-sm">
        <h3 className="font-semibold text-ink">Recursos solicitados</h3>
        <p className="break-words text-muted-ink">{resources.join(", ") || "Nenhum recurso adicional solicitado."}</p>
        {(booking.needsStudentComputers || booking.softwareIds.length > 0) && <p className="text-muted-ink">Potência mínima: {booking.minTier === "Alto" ? "Alta" : booking.minTier === "Intermediario" ? "Intermediária" : "Básica"}. {booking.studentsPerComputer} aluno(s) por computador.</p>}
        {booking.lessonPlanLink && /^https?:\/\//i.test(booking.lessonPlanLink) && <a href={booking.lessonPlanLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded font-medium text-ink underline">Abrir plano de ensino</a>}
      </section>
      <details aria-label="Histórico da reserva" className="border-t border-line pt-3">
        <summary className="min-h-11 cursor-pointer rounded py-3 font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Histórico da reserva</summary>
        <div className="pt-3 [overflow-wrap:anywhere]"><AuditHistory key={`${booking.id}-${booking.version}-${booking.status}`} type="Booking" id={booking.id} scrollable={false} /></div>
      </details>
      {actions && <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">{actions}</div>}
    </div>
  </Modal>;
}
