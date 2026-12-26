import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { useData } from "../lib/data";
import { dateBR, localDate } from "../lib/utils";
import { Busy, Card, Empty, Modal, Title } from "../components/UI";
import { OccupationCardStatuses } from "../components/OccupationCardStatuses";
import { InstructorWorkloadCards } from "../components/InstructorWorkloadCards";
import { ManagerDashboard } from "../components/ManagerDashboard";
import { OccupationDetails } from "./InstructorAgenda";
import { loansEnabled } from "../lib/navigation";
import type { AgendaOccupation, User } from "../types";

export function Dashboard({
  user,
  navigate,
  occupations,
  openTimeline,
  openOpportunity,
  onExport,
  agendaLoading,
  agendaError,
  onCreateBooking,
  onChooseBooking,
}: {
  user: User;
  navigate: (page: string) => void;
  occupations: AgendaOccupation[];
  openTimeline: (semesterId: number, roomId: number) => void;
  openOpportunity: (semesterId: number, roomId: number) => void;
  onExport: (semesterId: number, secondSemesterId: number | null, roomId: number | null) => void;
  unread: number | null;
  agendaLoading?: boolean;
  agendaError?: string;
  onOpenOccupation?: (item: AgendaOccupation) => void;
  onCreateBooking?: () => void;
  onChooseBooking?: (id: number) => void;
}) {
  const { data } = useData();
  const [selected, setSelected] = useState<AgendaOccupation | null>(null);
  const admin = user.roles.includes("Admin");
  if (!admin) {
    const now = Date.now();
    const today = localDate(new Date());
    const upcoming = occupations.filter(o => o.actualTeacherId === user.id && o.kind !== "Bloqueio" && new Date(o.endsAt).getTime() > now)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 5);
    const pending = data.bookings.filter(b => b.teacherId === user.id && b.status === "Pendente")
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    function classLabel(id: number | null, fallback?: string | null) {
      const group = data.classes.find(item => item.id === id);
      return [group?.code, fallback || group?.name].filter(Boolean).join(" · ") || "Turma não informada";
    }
    const received = data.loans.filter((l) => l.borrowerId === user.id);
    const sent = data.loans.filter((l) => l.ownerTeacherId === user.id);
    const needsReply = received.filter((l) => l.status === "AguardandoDestinatario").length;
    const needsDisposition = sent.filter((l) => l.status === "AguardandoSituacaoTitular").length;
    return <>
      <Title title={`Olá, ${user.displayName.split(" ")[0]}!`} action={<button type="button" className="btn-primary" aria-haspopup="dialog" onClick={onCreateBooking ?? (() => navigate("bookings"))}><Plus size={17} aria-hidden="true" />Nova reserva</button>} />
      <InstructorWorkloadCards userId={user.id} occupations={occupations} agendaLoading={agendaLoading} agendaError={agendaError} />
      <div className="grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card className="overflow-hidden">
          <div className="p-5 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">Próximas aulas</h2>
            <button type="button" className="btn-quiet" onClick={() => navigate("instructor-agenda")}>Minha agenda</button>
          </div>
          {agendaLoading ? <Busy /> : agendaError ? <Empty title="Agenda indisponível" /> : upcoming.length === 0 ? <Empty title="Nenhuma aula nos próximos 30 dias" /> :
            <div className="divide-y divide-line">{upcoming.map(o => {
              const date = o.date || o.startsAt.slice(0, 10);
              const room = data.rooms.find(r => r.id === o.roomId);
              const roomLabel = [room?.code, o.roomName || room?.name || `Sala ${o.roomId}`].filter(Boolean).join(" · ");
              return <button key={o.id} type="button" aria-haspopup="dialog" onClick={() => setSelected(o)} className="flex w-full items-start justify-between gap-3 p-4 sm:px-5 text-left hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500">
                <span className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
                  <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-ink">
                    {date === today && <span className="pill bg-[var(--color-action-soft)] text-ink">Hoje</span>}
                    <span>{dateBR(date)} · {o.startsAt.slice(11, 16)}–{o.endsAt.slice(11, 16)}</span>
                  </span>
                  <strong className="block text-ink">{classLabel(o.actualClassGroupId, o.actualClassGroupName)}</strong>
                  {o.curricularUnitName && <span className="block text-ink">{o.curricularUnitName}</span>}
                  <span className="block text-muted-ink">{roomLabel}</span>
                  <OccupationCardStatuses item={o} />
                </span>
                <ChevronRight className="mt-1 shrink-0 text-muted-ink" size={18} aria-hidden="true" />
              </button>;
            })}</div>}
        </Card>
        <div className="space-y-5">
          <Card className="overflow-hidden"><div className="p-5 flex flex-wrap items-center justify-between gap-2"><h2 className="section-title">Reservas aguardando sala</h2>
            <span className="pill bg-canvas text-ink tabular-nums">{pending.length}</span></div>
            {pending.length ? <div role={pending.length >= 5 ? "region" : undefined} aria-label={pending.length >= 5 ? "Lista de reservas aguardando sala" : undefined} tabIndex={pending.length >= 5 ? 0 : undefined} className={`divide-y divide-line border-t border-line ${pending.length >= 5 ? "max-h-[24rem] overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" : ""}`}>
              {pending.map(booking => <button key={booking.id} type="button" aria-haspopup="dialog" className="flex w-full items-center justify-between gap-3 p-4 sm:px-5 text-left hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-skybrand-500" onClick={() => onChooseBooking ? onChooseBooking(booking.id) : navigate("bookings")}>
                <span className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]"><strong className="block text-ink">{classLabel(booking.classGroupId)}</strong>
                  {booking.curricularUnitName && <span className="block text-muted-ink">{booking.curricularUnitName}</span>}
                  <span className="block text-xs text-muted-ink">{dateBR(booking.startsAt.slice(0, 10))}{booking.repeatUntil ? ` a ${dateBR(booking.repeatUntil)}` : ""}</span></span>
                <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-ink">Escolher sala <ChevronRight size={16} aria-hidden="true" /></span>
              </button>)}
            </div> : <p className="px-5 pb-5 text-sm text-muted-ink">Nenhuma reserva pendente.</p>}
          </Card>
          {loansEnabled && <Card className="p-5"><h2 className="section-title">Empréstimos</h2>
            <p className="text-sm text-muted-ink mt-3">{received.length} recebidos · {sent.length} enviados</p>
            {(needsReply > 0 || needsDisposition > 0) && <p className="text-sm font-medium text-amber-800 mt-2">{needsReply} para responder · {needsDisposition} para definir a situação da turma</p>}
            <button type="button" className="btn-secondary mt-4" onClick={() => navigate("loans")}>Ver solicitações</button>
          </Card>}
        </div>
      </div>
      {selected && <Modal title="Detalhes da ocupação" onClose={() => setSelected(null)}><OccupationDetails item={selected} /></Modal>}
    </>;
  }
  return <ManagerDashboard admin={admin} userId={user.id} onAgenda={() => navigate("room-timeline")} onTimeline={openTimeline} onOpportunity={openOpportunity} onExport={onExport} />;
}
