import { useEffect, useRef, useState, type ReactNode } from "react";
import { post } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, resultMessage, roomKind as roomKindName } from "../lib/utils";
import type { AgendaOccupation, OccupationMovePreview } from "../types";
import { OccupationManager, RoomTransferSummary } from "./OccupationManager";
import { matchesRoomSearch, RoomPickerCard, RoomPickerSearch } from "./RoomPickerControls";
import { RoomChoiceFacts } from "./RoomChoiceFacts";
import { Checkbox, ConfirmationDialog, Field, Modal, Notice } from "./UI";

type MoveRoomOption = {
  id: number; name: string; location: string; kind: string; seats: number; code?: string | null;
  computers: number | null; available: boolean; preview: OccupationMovePreview;
};

function moveTechnicalMessage(message: string) {
  const seats = /^Lugares: (\d+); alunos: (\d+)$/.exec(message);
  if (seats) return "A sala tem " + seats[1] + " lugares para " + seats[2] + " alunos.";
  const computers = /^Computadores adequados comprovados: (\d+); possíveis: \d+; necessários: (\d+);/.exec(message);
  if (computers) return "Computadores que atendem aos requisitos: " + computers[1] + " de " + computers[2] + " necessários.";
  return message;
}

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
  const [moveRoomSearch, setMoveRoomSearch] = useState("");
  const [moveRoomType, setMoveRoomType] = useState("");
  const [onlyAvailableMoveRooms, setOnlyAvailableMoveRooms] = useState(false);
  const [moveRoomOptions, setMoveRoomOptions] = useState<MoveRoomOption[] | null>(null);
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
    const findings = preview?.technicalFindings.filter(finding => finding.status !== "Met") ?? [];
    const hasSeatFinding = findings.some(finding => finding.requirement === "seats");
    const technicalNotes = [...new Set([
      ...findings.map(finding => finding.detail),
      ...(preview?.technicalReasons ?? []).filter(reason => !hasSeatFinding || reason !== "Capacidade de alunos insuficiente"),
    ].map(moveTechnicalMessage))];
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
        <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={moveBusy || !moveDate || !moveShiftId} onClick={() => { setMoveRoomSearch(""); setMoveRoomType(""); setOnlyAvailableMoveRooms(false); setMoveRoomOptions(null); setMoveRoomsError(""); setChoosingMoveRoom(true); }}>{preview && !preview.allowed ? "Escolher outra sala" : "Escolher sala"}</button>
        {destinationRoom && destinationRoom.id !== item.roomId && <RoomTransferSummary from={item.roomName} to={destinationRoom.name} />}
      </div>
      <Field label="Motivo (opcional)"><input className="field" maxLength={500} value={moveReason} disabled={moveBusy} onChange={(event) => setMoveReason(event.target.value)} /></Field>
      {moveError && <Notice message={moveError} />}
      {moveBusy && <p role="status">Processando...</p>}
      {preview && <div role="status" className="space-y-2 rounded-control border border-line bg-canvas p-4">
        <p className="font-semibold text-ink">{!preview.allowed ? "Não é possível usar este destino" : requiresAcceptance ? "A sala tem avisos técnicos" : "Destino disponível"}</p>
        <p>{preview.destination.roomName} · {dateBR(preview.destination.date)} · {preview.destination.shiftName}</p>
        {(preview.blocks.length > 0 || technicalNotes.length > 0) && <ul className="list-disc space-y-1 pl-5">
          {preview.blocks.filter(block => !technicalNotes.length || block !== "A sala não atende aos requisitos técnicos da atividade.")
            .map(block => <li key={block}>{block}</li>)}
          {technicalNotes.map(note => <li key={note}>{note}</li>)}
        </ul>}
        {preview.allowed && preview.technicalClassification === "Unknown" &&
          <p className="text-muted-ink">A compatibilidade técnica detalhada não pôde ser verificada.</p>}
      </div>}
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
    post<MoveRoomOption[]>("/occupations/" + roomPickerOccupationId + "/move-room-options", {
      date: moveDate, shiftId: Number(moveShiftId),
    }).then(options => {
      if (active) setMoveRoomOptions(options);
    }).catch(error => {
      if (active) setMoveRoomsError(resultMessage(error));
    });
    return () => { active = false; };
  }, [choosingMoveRoom, roomPickerOccupationId, moveDate, moveShiftId, moveRoomsRetry]);
  const moveRooms = moveRoomOptions ?? [];
  const recommendedRoom = moveRooms.find(room => room.preview.allowed && !room.preview.technicalReasons?.length && room.preview.technicalClassification === "Compatible")
    ?? moveRooms.find(room => room.preview.allowed && !room.preview.technicalReasons?.length);
  const moveRoomKinds = [...new Set(moveRooms.map(room => room.kind).filter(Boolean))];
  const filteredMoveRooms = moveRooms.filter(room => (!moveRoomType || room.kind === moveRoomType) &&
    (!onlyAvailableMoveRooms || room.available) &&
    matchesRoomSearch([room.code, room.name, room.location].filter(Boolean).join(" "), moveRoomSearch))
    .sort((a, b) => Number(b.preview.allowed) - Number(a.preview.allowed) ||
      Number(b.id === recommendedRoom?.id) - Number(a.id === recommendedRoom?.id) || Number(b.available) - Number(a.available));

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
    {choosingMoveRoom && <Modal title="Escolher sala" width="max-w-4xl" onClose={() => setChoosingMoveRoom(false)}>
      <div className="space-y-5">
        <div className="space-y-1 rounded-panel border border-line bg-canvas p-4 text-sm">
          <h3 className="break-words font-semibold text-ink">{item.actualClassGroupName || item.description}</h3>
          <p className="text-muted-ink">{moveDate ? dateBR(moveDate) : "Data não selecionada"} · {data.shifts.find(shift => String(shift.id) === moveShiftId)?.name ?? "Turno não selecionado"}</p>
        </div>
        {moveRooms.length > 0 && <RoomPickerSearch search={moveRoomSearch} onSearch={setMoveRoomSearch}
          type={moveRoomType} onType={setMoveRoomType} kinds={moveRoomKinds} extraFilterCount={Number(onlyAvailableMoveRooms)}
          extraFilters={<Checkbox label="Com disponibilidade neste horário" checked={onlyAvailableMoveRooms} onChange={setOnlyAvailableMoveRooms} />} />}
        {moveRoomsError ? <div className="space-y-2">
          <Notice message={moveRoomsError} />
          <button type="button" className="btn-secondary" onClick={() => { setMoveRoomsError(""); setMoveRoomsRetry(value => value + 1); }}>Tentar novamente</button>
        </div> : moveRoomOptions === null && <p role="status" className="text-sm text-muted-ink">Consultando disponibilidade…</p>}
        <div className="grid gap-3 sm:grid-cols-2" aria-label="Ambientes para remanejamento">
          {filteredMoveRooms.map(room => <RoomPickerCard key={room.id} name={room.name} code={room.code}
            selected={room.id === Number(moveRoomId)} recommended={room.id === recommendedRoom?.id} onSelect={() => {
              setChoosingMoveRoom(false);
              updateMove(setMoveRoomId, String(room.id));
              if (room.id !== item.roomId || moveDate !== item.date || Number(moveShiftId) !== item.shiftId)
                void requestMovePreview(item, room.id, moveDate, Number(moveShiftId));
              else setMovePreview(room.preview);
            }}>
            <RoomChoiceFacts location={[roomKindName(room.kind), room.location].filter(Boolean).join(" · ")} seats={room.seats}
              computers={room.computers} free={room.available}
              availability={room.available ? "Livre na data e no turno" : "Indisponível para este remanejamento"}
              warning={moveTechnicalMessage(room.preview.blocks[0] ?? room.preview.technicalFindings.find(finding => finding.status !== "Met")?.detail
                ?? room.preview.technicalReasons?.[0] ?? (room.preview.technicalClassification === "Unknown" ? "Compatibilidade técnica detalhada não comprovada" : "")) || undefined} />
          </RoomPickerCard>)}
        </div>
        {moveRoomOptions?.length === 0 && <p role="status" className="text-sm text-muted-ink">Nenhuma sala cadastrada.</p>}
        {moveRooms.length > 0 && !filteredMoveRooms.length && <div className="space-y-2">
          <p role="status" className="text-sm text-muted-ink">Nenhum ambiente corresponde aos filtros.</p>
          <button type="button" className="btn-secondary min-h-11" onClick={() => { setMoveRoomSearch(""); setMoveRoomType(""); setOnlyAvailableMoveRooms(false); }}>Limpar filtros</button>
        </div>}
      </div>
    </Modal>}
  </>;
}
