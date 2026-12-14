import { useEffect, useState, type ReactNode } from "react";
import { put, post, read } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, resultMessage } from "../lib/utils";
import { PlanningRoomPicker } from "./planning/PlanningRoomPicker";
import { Checkbox, Field, Notice, useConfirmation } from "./UI";
import type { Occupation, RoomOption } from "../types";

type TransferOccurrence = { id: number; startsAt: string; endsAt: string };

export function RoomTransferSummary({ from, to }: { from: string; to: string }) {
  return <p role="status" aria-label="Transferência de sala" className="rounded-control border border-line bg-canvas p-3 text-sm text-ink [overflow-wrap:anywhere]">
    <span className="sr-only">Sala atual: </span><strong>{from}</strong>
    <span aria-hidden="true" className="px-2">→</span><span className="sr-only"> para a sala escolhida: </span>
    <strong>{to}</strong>
  </p>
;
}

export function OccupationManager({
  occ,
  onSaved,
  actions,
  allocationEditor,
  allocationBusy = false,
}: {
  occ: Occupation;
  onSaved: () => Promise<void>;
  actions?: ReactNode;
  allocationEditor?: ReactNode;
  allocationBusy?: boolean;
}) {
  const { data } = useData();
  const canTransferRoom = !allocationEditor;
  const [status, setStatus] = useState(occ.dayStatus || "Letivo");
  const [choosingRoom, setChoosingRoom] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [sequence, setSequence] = useState<TransferOccurrence[]>([]);
  const [includeConsecutive, setIncludeConsecutive] = useState(false);
  const ask = useConfirmation();
  const [options, setOptions] = useState<RoomOption[]>([]),
    [room, setRoom] = useState("");
  const currentRoomName = data.rooms.find(option => option.id === occ.roomId)?.name
    ?? options.find(option => option.id === occ.roomId)?.name ?? `Sala #${occ.roomId}`;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const selectedRoom = options.find(option => option.id === Number(room));
  const technicalReasons = selectedRoom?.technicalReasons ?? [];
  useEffect(() => {
    if (!canTransferRoom) return;
    let active = true;
    setSequence([]);
    setIncludeConsecutive(false);
    read<TransferOccurrence[]>(`/occupations/${occ.id}/consecutive`)
      .then(rows => { if (active) setSequence(rows); })
      .catch(() => { if (active) setError("Não foi possível consultar os dias consecutivos. Feche e abra o gerenciamento para tentar novamente."); });
    return () => { active = false; };
  }, [occ.id, canTransferRoom]);
  useEffect(() => {
    setStatus(occ.dayStatus || "Letivo");
    if (!canTransferRoom) return;
    let active = true;
    setLoadingRooms(true);
    setOptions([]);
    setRoom("");
    read<RoomOption[]>(`/occupations/${occ.id}/${includeConsecutive ? "consecutive-room-options" : "room-options"}`)
      .then(rows => { if (active) setOptions(rows); })
      .catch((e) => { if (active) setError(resultMessage(e)); })
      .finally(() => { if (active) setLoadingRooms(false); });
    return () => { active = false; };
  }, [occ.id, occ.dayStatus, includeConsecutive, canTransferRoom]);
  async function run(operation: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await operation();
      await onSaved();
      setSuccess(message);
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const pending = busy || allocationBusy;
  return (
    <div className="space-y-4">
      {error && <Notice message={error} />}{" "}
      {success && <Notice type="success" message={success} />}
      {allocationEditor && <fieldset className="min-w-0" disabled={busy}>{allocationEditor}</fieldset>}
      <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
        <Field label="Situação deste dia">
          <select
            className="field"
            value={status}
            disabled={pending}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="Letivo">Letivo</option>
            <option value="Ead">EAD</option>
            <option value="NaoLetivo">Não letivo / recesso</option>
          </select>
        </Field>
        <button
          className="btn-secondary"
          disabled={pending || status === occ.dayStatus}
          onClick={() =>
            void run(
              () => put(`/occupations/${occ.id}/day-status`, { status }),
              "Situação letiva atualizada. A reserva da sala permanece ativa.",
            )
          }
        >
          Salvar situação
        </button>
      </div>
      {(status === "Ead" || status === "NaoLetivo") && <p className="text-sm text-muted-ink" role="status">
        A sala continua reservada. Para liberá-la, use <strong>Liberar esta data</strong>.
      </p>}
      {canTransferRoom && <div className="border-t border-line pt-4 space-y-3">
        <h3 className="text-sm font-bold">Transferir para outra sala</h3>
        <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={pending || loadingRooms} onClick={() => setChoosingRoom(true)}>{loadingRooms ? "Consultando salas…" : room ? "Trocar sala" : "Escolher sala"}</button>
        {sequence.length > 1 && <div className="space-y-2 rounded-control border border-line bg-canvas p-3">
          <Checkbox label="Transferir também os dias consecutivos" checked={includeConsecutive} disabled={pending || loadingRooms} onChange={value => { setRoom(""); setOptions([]); setLoadingRooms(true); setIncludeConsecutive(value); }} />
          <p className="text-sm text-muted-ink">{sequence.length} datas: {sequence.map(item => dateBR(item.startsAt)).join(", ")}.</p>
        </div>}
        {includeConsecutive && !loadingRooms && !options.some(option => option.id !== occ.roomId && option.available && (option.compatible || option.technicalExceptionAvailable)) &&
          <Notice type="info" message="Nenhuma sala pode ser escolhida em todas as datas. Confira os impedimentos em Escolher sala." />}
        {selectedRoom && <RoomTransferSummary from={currentRoomName} to={selectedRoom.name} />}
        {room && (
          <p className="text-sm text-muted-ink">
            {options.find((r) => r.id === Number(room))?.incompatibility ||
              options.find((r) => r.id === Number(room))?.purpose ||
              "A disponibilidade e a compatibilidade da sala serão verificadas ao confirmar."}
          </p>
        )}
        <button
          className="btn-secondary"
          disabled={
            pending || loadingRooms ||
            !room ||
            !(selectedRoom?.compatible || selectedRoom?.technicalExceptionAvailable) ||
            !options.find((r) => r.id === Number(room))?.available
          }
          onClick={() => {
            void ask({ title: technicalReasons.length ? "Confira os avisos da sala" : includeConsecutive ? "Transferir dias consecutivos" : "Transferir ocorrência", message: (includeConsecutive
              ? `As ${sequence.length} datas (${sequence.map(item => dateBR(item.startsAt)).join(", ")}) serão transferidas juntas para a sala selecionada. Se alguma não estiver disponível, nenhuma reserva será alterada.`
              : "Esta ocorrência será transferida para a sala selecionada. As demais datas não serão alteradas.") + (technicalReasons.length ? `\n\nA sala não atende a todos os requisitos:\n${technicalReasons.map(reason => `• ${reason}`).join("\n")}\nDeseja aceitar os avisos e continuar?` : ""), confirmLabel: technicalReasons.length ? "Aceitar avisos e transferir" : "Transferir sala" }).then((confirmed) => {
              if (confirmed) {
                void run(
                  () => put(`/occupations/${occ.id}/room`, {
                    roomId: Number(room),
                    ...(includeConsecutive ? { consecutiveOccupationIds: sequence.map(item => item.id) } : {}),
                    ...(technicalReasons.length ? { acceptedTechnicalReasons: technicalReasons } : {}),
                  }),
                  "Sala alterada.",
                );
              }
            });
          }}
        >
          Confirmar transferência
        </button>
      </div>}
      <div className="flex items-start gap-2 border-t border-line pt-4">
        {actions && <div className="flex min-w-0 flex-1 flex-wrap gap-2">{actions}</div>}
        <button
          className="btn-danger ml-auto shrink-0"
          disabled={pending}
          onClick={() => {
            void ask({ title: "Liberar esta data", message: "A sala será liberada somente nesta ocorrência. As demais datas da reserva permanecerão ativas.", confirmLabel: "Liberar data", danger: true }).then((confirmed) => {
              if (confirmed) {
                void run(
                  () => post(`/occupations/${occ.id}/release`, { confirm: true }),
                  "Data liberada.",
                );
              }
            });
          }}
        >
          Liberar esta data
        </button>
      </div>
      {canTransferRoom && choosingRoom && <PlanningRoomPicker label="Ambientes sugeridos para transferência" selected={room ? Number(room) : null}
        context={`${includeConsecutive ? sequence.map(item => dateBR(item.startsAt)).join(", ") : dateBR(occ.startsAt)} · ${occ.startsAt.slice(11, 16)}–${occ.endsAt.slice(11, 16)}. ${includeConsecutive ? "A sala precisa estar disponível em todas as datas. Nenhuma transferência parcial será feita." : "A transferência altera somente esta data."}`}
        rooms={options.filter(option => option.id !== occ.roomId).map(option => ({
          id: option.id, name: option.name, location: option.location, seats: option.seats, computers: option.computers,
          available: option.available, classification: option.compatible ? "Compatible" : "Incompatible",
          technicalExceptionAvailable: option.technicalExceptionAvailable, technicalReasons: option.technicalReasons,
          availabilityLabel: includeConsecutive && option.unavailableDates?.length ? `Indisponível em: ${option.unavailableDates.map(dateBR).join(", ")}` : undefined,
          reasons: option.compatible ? (option.purpose ? [option.purpose] : []) : [option.incompatibility || "Sala incompatível com esta aula."],
        }))} onClose={() => setChoosingRoom(false)} onSelect={id => { setRoom(String(id)); setChoosingRoom(false); }} />}
    </div>
  );
}
