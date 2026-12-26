import { useEffect, useRef, useState, type ReactNode } from "react";
import { post } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, resultMessage } from "../lib/utils";
import type { AgendaOccupation, OccupationMovePreview } from "../types";
import { OccupationManager, RoomTransferSummary } from "./OccupationManager";
import { AllocationPreviewCard, AllocationRoomPicker, moveTechnicalMessage, type MoveRoomOption } from "./AllocationRoomPicker";
import { ConfirmationDialog, Field, Notice } from "./UI";

type AdminRoomOption = MoveRoomOption & { preview: OccupationMovePreview };

export function AdminAllocationManager({ item, busy: moveBusy, onBusyChange: setMoveBusy, onBack, onSaved, actions }: {
  item: AgendaOccupation;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onBack: () => void;
  onSaved: (message: string) => Promise<void>;
  actions?: ReactNode;
}) {
  const { data } = useData();
  const previewRequest = useRef(0);
  const dateInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { dateInputRef.current?.focus(); }, []);
  const [moveRoomId, setMoveRoomId] = useState(String(item.roomId));
  const [choosingMoveRoom, setChoosingMoveRoom] = useState(false);
  const [moveRoomOptions, setMoveRoomOptions] = useState<AdminRoomOption[] | null>(null);
  const [moveRoomsError, setMoveRoomsError] = useState("");
  const [moveRoomsRetry, setMoveRoomsRetry] = useState(0);
  const [moveDate, setMoveDate] = useState(item.date);
  const [moveShiftId, setMoveShiftId] = useState(String(item.shiftId ?? ""));
  const [editingMoveShift, setEditingMoveShift] = useState(false);
  const moveShiftSelectRef = useRef<HTMLSelectElement>(null);
  const moveShiftButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editingMoveShift) moveShiftSelectRef.current?.focus();
  }, [editingMoveShift]);
  const [moveReason, setMoveReason] = useState("");
  const [movePreview, setMovePreview] = useState<OccupationMovePreview | null>(null);
  const [confirmingMove, setConfirmingMove] = useState(false);
  const [moveError, setMoveError] = useState("");

  function updateMove(setter: (value: string) => void, value: string) {
    previewRequest.current++;
    setter(value);
    setMovePreview(null);
    setMoveError("");
  }
  async function requestMovePreview(item: AgendaOccupation, room: number, date: string, shift: number) {
    const requestId = ++previewRequest.current;
    setMoveBusy(true);
    setMoveError("");
    setMovePreview(null);
    try {
      const result = await post<OccupationMovePreview>(`/occupations/${item.id}/move-preview`,
        { roomId: room, date, shiftId: shift });
      if (requestId === previewRequest.current) setMovePreview(result);
    } catch (reason) {
      if (requestId === previewRequest.current) setMoveError(resultMessage(reason));
    } finally {
      if (requestId === previewRequest.current) setMoveBusy(false);
    }
  }
  async function confirmMove(item: AgendaOccupation, acceptedTechnicalReasons?: string[]) {
    if (!movePreview?.allowed || !previewMatches || moveBusy) return;
    setMoveBusy(true);
    setMoveError("");
    try {
      await post(`/occupations/${item.id}/move`, {
        roomId: Number(moveRoomId), date: moveDate, shiftId: Number(moveShiftId),
        expectedRoomId: movePreview.origin.roomId,
        expectedStartsAt: movePreview.origin.startsAt,
        expectedEndsAt: movePreview.origin.endsAt,
        confirm: true, reason: moveReason.trim() || null,
        acceptedTechnicalReasons,
      });
      await onSaved("Ocupação remanejada. O cronograma foi atualizado.");
    } catch (reason) {
      setMovePreview(null);
      setMoveError(resultMessage(reason));
    } finally {
      setMoveBusy(false);
    }
  }

  const previewMatches = movePreview?.destination.roomId === Number(moveRoomId) &&
    movePreview.destination.date === moveDate && movePreview.destination.shiftId === Number(moveShiftId);
  function allocationEditor(item: AgendaOccupation) {
    const preview = previewMatches ? movePreview : null;
    const requiresAcceptance = !!preview?.allowed && !!preview.technicalReasons?.length;
    const destinationRoom = data.rooms.find(room => room.id === Number(moveRoomId));
    const destinationShift = data.shifts.find(shift => shift.id === Number(moveShiftId));
    const changed = moveDate !== item.date || moveShiftId !== String(item.shiftId ?? "") || moveRoomId !== String(item.roomId);
    return <fieldset className="min-w-0 space-y-3 border-b border-line pb-4">
      <legend className="mb-2 text-sm font-semibold text-ink">Alterar alocação</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Data"><input ref={dateInputRef} type="date" className="field" value={moveDate} disabled={moveBusy} onChange={(event) => updateMove(setMoveDate, event.target.value)} /></Field>
        {editingMoveShift ? <Field label="Turno">
          <select ref={moveShiftSelectRef} className="field" value={moveShiftId} disabled={moveBusy} onChange={event => {
            updateMove(setMoveShiftId, event.target.value);
            setEditingMoveShift(false);
            requestAnimationFrame(() => moveShiftButtonRef.current?.focus());
          }}>
            <option value="" disabled>Selecione um turno</option>
            {data.shifts.map(shift => <option key={shift.id} value={shift.id}>
              {shift.name} · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}
            </option>)}
          </select>
        </Field> : <div className="min-w-0">
          <span className="field-label">Turno</span>
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
            <p className="text-sm text-ink">{destinationShift ? <><strong>{destinationShift.name}</strong> · {destinationShift.startsAt.slice(0, 5)}–{destinationShift.endsAt.slice(0, 5)}</> : "Turno não identificado"}</p>
            {(destinationShift ? data.shifts.length > 1 : data.shifts.length > 0) &&
              <button ref={moveShiftButtonRef} type="button" className="btn-quiet" disabled={moveBusy} onClick={() => setEditingMoveShift(true)}>Alterar turno</button>}
          </div>
        </div>}
      </div>
      <div className="space-y-2">
        <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={moveBusy || !moveDate || !moveShiftId} onClick={() => { setMoveRoomOptions(null); setMoveRoomsError(""); setChoosingMoveRoom(true); }}>{preview && !preview.allowed ? "Escolher outra sala" : "Escolher sala"}</button>
        {destinationRoom && destinationRoom.id !== item.roomId && <RoomTransferSummary from={item.roomName} to={destinationRoom.name} />}
      </div>
      <Field label="Motivo (opcional)"><input className="field" maxLength={500} value={moveReason} disabled={moveBusy} onChange={(event) => setMoveReason(event.target.value)} /></Field>
      {moveError && <Notice message={moveError} />}
      {moveBusy && <p role="status">Processando...</p>}
      {preview && <AllocationPreviewCard preview={preview}
        destination={`${preview.destination.roomName} · ${dateBR(preview.destination.date)} · ${preview.destination.shiftName}`} />}
      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" className="btn-secondary" disabled={moveBusy || !moveRoomId || !moveDate || !moveShiftId || !changed} onClick={() => void requestMovePreview(item, Number(moveRoomId), moveDate, Number(moveShiftId))}>Consultar prévia</button>
        <button type="button" className="btn-primary" disabled={moveBusy || !preview?.allowed} onClick={() => {
          if (requiresAcceptance) setConfirmingMove(true);
          else void confirmMove(item);
        }}>{requiresAcceptance ? "Revisar e aceitar avisos" : "Confirmar remanejamento"}</button>
      </div>
    </fieldset>;
  }

  const roomPickerOccupationId = item.id;
  useEffect(() => {
    if (!choosingMoveRoom || !moveDate || !moveShiftId) return;
    let active = true;
    post<AdminRoomOption[]>("/occupations/" + roomPickerOccupationId + "/move-room-options", {
      date: moveDate, shiftId: Number(moveShiftId),
    }).then(options => {
      if (active) setMoveRoomOptions(options);
    }).catch(error => {
      if (active) setMoveRoomsError(resultMessage(error));
    });
    return () => { active = false; };
  }, [choosingMoveRoom, roomPickerOccupationId, moveDate, moveShiftId, moveRoomsRetry]);
  return <>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {[
        ["Turma", item.actualClassGroupName],
        ["Ambiente", item.roomName],
        ["Data", dateBR(item.date)],
        ["Turno", item.shiftName ? item.shiftName + " · " + item.startsAt.slice(11, 16) + "–" + item.endsAt.slice(11, 16) : "Não identificado"],
      ].map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="font-semibold text-ink">{label}</dt>
        <dd className="[overflow-wrap:anywhere]">{value || "Não informada"}</dd>
      </div>)}
    </dl>
    <div className="mt-5 border-t border-line pt-5">
      <OccupationManager occ={item} allocationEditor={allocationEditor(item)} allocationBusy={moveBusy}
        actions={<>{actions}<button type="button" className="btn-secondary" disabled={moveBusy} onClick={onBack}>Voltar aos detalhes</button></>}
        onSaved={() => onSaved("Alocação atualizada.")} />
    </div>
    {confirmingMove && movePreview?.technicalReasons?.length ? <ConfirmationDialog options={{
      title: "Confira os avisos da sala",
      message: ["Confira os avisos antes de confirmar a mudança desta ocupação.", "",
        ...[...new Set(movePreview.technicalReasons.map(reason =>
          moveTechnicalMessage(reason === "Capacidade de alunos insuficiente"
            ? movePreview.technicalFindings.find(finding => finding.requirement === "seats")?.detail ?? reason
            : reason)))].map(reason => "• " + reason),
      ].join("\n"),
      confirmLabel: "Aceitar avisos e confirmar",
    }} onAnswer={accepted => {
      setConfirmingMove(false);
      if (accepted) void confirmMove(item, movePreview.technicalReasons);
    }} /> : null}
    {choosingMoveRoom && <AllocationRoomPicker rooms={moveRoomOptions} selectedId={Number(moveRoomId)}
      title={item.actualClassGroupName || item.description || "Sala de aula"}
      context={`${moveDate ? dateBR(moveDate) : "Data não selecionada"} · ${data.shifts.find(shift => String(shift.id) === moveShiftId)?.name ?? "Turno não selecionado"}`}
      error={moveRoomsError} onRetry={() => { setMoveRoomsError(""); setMoveRoomsRetry(value => value + 1); }}
      onClose={() => setChoosingMoveRoom(false)} onSelect={id => {
        setChoosingMoveRoom(false);
        updateMove(setMoveRoomId, String(id));
        if (id !== item.roomId || moveDate !== item.date || Number(moveShiftId) !== item.shiftId)
          void requestMovePreview(item, id, moveDate, Number(moveShiftId));
        else setMovePreview(moveRoomOptions?.find(room => room.id === id)?.preview ?? null);
      }} />}
  </>;
}
