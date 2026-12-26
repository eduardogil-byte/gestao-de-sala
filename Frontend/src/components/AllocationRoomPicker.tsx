import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { matchesRoomSearch, RoomPickerCard, RoomPickerSearch } from "./RoomPickerControls";
import { RoomChoiceFacts } from "./RoomChoiceFacts";
import { RoomChoiceModal, RoomDateStatus } from "./RoomChoiceModal";
import { Checkbox, Modal, Notice } from "./UI";
import { useData } from "../lib/data";
import { roomKind } from "../lib/utils";
import type { OccupationMovePreview } from "../types";

type Assessment = Pick<OccupationMovePreview, "allowed" | "blocks" | "technicalFindings" | "technicalReasons" | "technicalClassification">;
export type MoveRoomOption = {
  id: number; name: string; location: string; kind: string; seats: number; code?: string | null;
  computers: number | null; available: boolean; preview: Assessment;
  unavailableDates?: string[];
};

export function moveTechnicalMessage(message: string) {
  const seats = /^Lugares: (\d+); alunos: (\d+)$/.exec(message);
  if (seats) return `A sala tem ${seats[1]} lugares para ${seats[2]} alunos.`;
  const computers = /^Computadores adequados comprovados: (\d+); possíveis: \d+; necessários: (\d+);/.exec(message);
  if (computers) return `Computadores que atendem aos requisitos: ${computers[1]} de ${computers[2]} necessários.`;
  return message;
}

function technicalMessages(preview: Assessment) {
  const findings = preview.technicalFindings.filter(finding => finding.status !== "Met");
  const hasSeatFinding = findings.some(finding => finding.requirement === "seats");
  return [...new Set([
    ...findings.map(finding => finding.detail),
    ...(preview.technicalReasons ?? []).filter(reason => !hasSeatFinding || reason !== "Capacidade de alunos insuficiente"),
  ].map(moveTechnicalMessage))];
}

function availabilityLabel(room: MoveRoomOption) {
  if (room.unavailableDates?.length) return `Indisponível em: ${room.unavailableDates.join(", ")}`;
  return room.available ? "Livre na data e no turno" : "Indisponível para este remanejamento";
}

function roomLocation(room: MoveRoomOption) {
  return [room.kind && roomKind(room.kind), room.location].filter(Boolean).join(" · ");
}

export function AllocationPreviewCard({ preview, destination }: { preview: Assessment; destination: string }) {
  const technicalNotes = technicalMessages(preview);
  return <div role="status" className="space-y-2 rounded-control border border-line bg-canvas p-4">
    <p className="font-semibold text-ink">{!preview.allowed ? "Não é possível usar este destino" :
      preview.technicalReasons?.length ? "A sala tem avisos técnicos" : "Destino disponível"}</p>
    <p className="break-words">{destination}</p>
    {(preview.blocks.length > 0 || technicalNotes.length > 0) && <ul className="list-disc space-y-1 break-words pl-5">
      {preview.blocks.filter(block => !technicalNotes.length || block !== "A sala não atende aos requisitos técnicos da atividade.")
        .map(block => <li key={block}>{block}</li>)}
      {technicalNotes.map(note => <li key={note}>{note}</li>)}
    </ul>}
    {preview.allowed && preview.technicalClassification === "Unknown" &&
      <p className="text-muted-ink">A compatibilidade técnica detalhada não pôde ser verificada.</p>}
  </div>;
}

export function AllocationRoomPicker({ rooms, selectedId, title, context, error, onRetry, onClose, onSelect, transfer = false }: {
  rooms: MoveRoomOption[] | null; selectedId: number; title: string; context: ReactNode;
  error?: string; onRetry?: () => void; onClose: () => void; onSelect: (id: number) => void; transfer?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [inspectedId, setInspectedId] = useState<number | null>(null);
  const { data } = useData();
  const options = rooms ?? [];
  const inspected = options.find(room => room.id === inspectedId);
  const inventory = data.rooms.find(room => room.id === inspectedId);
  const warnings = inspected ? technicalMessages(inspected.preview) : [];
  const closeDetails = () => setInspectedId(null);
  const recommended = options.find(room => room.preview.allowed && !room.preview.technicalReasons?.length && room.preview.technicalClassification === "Compatible")
    ?? options.find(room => room.preview.allowed && !room.preview.technicalReasons?.length);
  const kinds = [...new Set(options.map(room => room.kind).filter(Boolean))];
  const visible = options.filter(room => (!type || room.kind === type) && (!onlyAvailable || room.available) &&
    matchesRoomSearch([room.code, room.name, room.location].filter(Boolean).join(" "), search))
    .sort((a, b) => Number(b.preview.allowed) - Number(a.preview.allowed) ||
      Number(b.id === recommended?.id) - Number(a.id === recommended?.id) || Number(b.available) - Number(a.available));
  return <><Modal title="Escolher sala" width="max-w-4xl" onClose={onClose}>
    <div className="space-y-5">
      <div className="space-y-1 rounded-panel border border-line bg-canvas p-4 text-sm">
        <h3 className="break-words font-semibold text-ink">{title}</h3>
        <p className="break-words text-muted-ink">{context}</p>
      </div>
      {options.length > 0 && <RoomPickerSearch search={search} onSearch={setSearch}
        type={type} onType={setType} kinds={kinds} extraFilterCount={Number(onlyAvailable)}
        extraFilters={<Checkbox label="Com disponibilidade neste horário" checked={onlyAvailable} onChange={setOnlyAvailable} />} />}
      {error ? <div className="space-y-2">
        <Notice message={error} />
        {onRetry && <button type="button" className="btn-secondary" onClick={onRetry}>Tentar novamente</button>}
      </div> : rooms === null && <p role="status" className="text-sm text-muted-ink">Consultando disponibilidade…</p>}
      <div className="grid gap-3 sm:grid-cols-2" aria-label={transfer ? "Ambientes sugeridos para transferência" : "Ambientes para remanejamento"}>
        {visible.map(room => <RoomPickerCard key={room.id} name={room.name} code={room.code}
          selected={room.id === selectedId} recommended={room.id === recommended?.id}
          opensDialog onSelect={() => setInspectedId(room.id)}>
          <RoomChoiceFacts location={roomLocation(room)} seats={room.seats}
            computers={room.computers} free={room.available} availability={availabilityLabel(room)}
            warning={moveTechnicalMessage(room.preview.blocks[0] ?? room.preview.technicalFindings.find(finding => finding.status !== "Met")?.detail
              ?? room.preview.technicalReasons?.[0] ?? (room.preview.technicalClassification === "Unknown" ? "Compatibilidade técnica detalhada não comprovada" : "")) || undefined} />
        </RoomPickerCard>)}
      </div>
      {rooms?.length === 0 && <p role="status" className="text-sm text-muted-ink">Nenhuma sala cadastrada.</p>}
      {options.length > 0 && !visible.length && <div className="space-y-2">
        <p role="status" className="text-sm text-muted-ink">Nenhum ambiente corresponde aos filtros.</p>
        <button type="button" className="btn-secondary min-h-11" onClick={() => { setSearch(""); setType(""); setOnlyAvailable(false); }}>Limpar filtros</button>
      </div>}
    </div>
  </Modal>
  {inspected && <RoomChoiceModal
    room={{ ...inventory, ...inspected, compatible: inspected.preview.technicalClassification === "Compatible",
      technicalFindings: inspected.preview.technicalFindings }}
    location={roomLocation(inspected)} computers={inspected.computers} onClose={closeDetails}
    context={<><p className="break-words font-semibold text-ink">{title}</p><p className="break-words text-muted-ink">{context}</p></>}
    warnings={warnings}
    warningNote={inspected.preview.allowed && warnings.length ? "Você pode escolher a sala com estes avisos." : undefined}
    actions={<>
      <button type="button" className="btn-secondary min-h-11" onClick={closeDetails}>Escolher outra sala</button>
      <button type="button" className="btn-primary min-h-11" disabled={!inspected.preview.allowed} onClick={() => onSelect(inspected.id)}>
        <Check size={17} aria-hidden="true" />Usar esta sala
      </button>
    </>}>
    <RoomDateStatus free={inspected.available} title={availabilityLabel(inspected)}>
      {inspected.preview.blocks.filter(block => !warnings.length || block !== "A sala não atende aos requisitos técnicos da atividade.")
        .map(block => <p key={block} className="break-words text-sm text-ink">{block}</p>)}
    </RoomDateStatus>
  </RoomChoiceModal>}</>;
}
