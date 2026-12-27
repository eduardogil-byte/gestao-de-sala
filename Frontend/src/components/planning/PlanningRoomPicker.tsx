import { useState, type ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Checkbox, Field, Modal } from "../UI";
import { RoomPickerFilters } from "../RoomPickerFilters";
import { PlanningMessages } from "./PlanningMessages";
import { RoomChoiceFacts } from "../RoomChoiceFacts";
import { RoomChoiceModal, RoomDateStatus } from "../RoomChoiceModal";
import { useData } from "../../lib/data";
import type { Suggestion } from "../../types";
import { dateBR, roomKind } from "../../lib/utils";
import { matchingRoomResources, matchesRoomInventory, operationalRoomComputers, RoomPickerCard, roomRequirementLabels } from "../RoomPickerControls";

export type PlanningRoom = {
  id: number; name: string; classification: string; available: boolean; reasons: string[];
  technicalExceptionAvailable?: boolean; technicalReasons?: string[];
  availabilityLabel?: string;
  code?: string; location?: string; seats?: number; computers?: number | null; kind?: string;
  technicalFindings?: { requirement: string; status: string; detail: string }[];
};
export const canChooseRoom = (room: PlanningRoom) => room.available &&
  (room.classification === "Compatible" || room.technicalExceptionAvailable === true);
export const roomCompatibility = (room: PlanningRoom) => room.classification === "Compatible" ? "Compatível" :
  room.technicalExceptionAvailable ? "Com avisos" : room.classification === "Partial" ? "Parcial" : "Incompatível";

export function PlanningRoomPicker({ rooms, selected, context, onSelect, onClose, inspectBeforeChoice = false, dates = [], label = "Ambientes sugeridos para o planejamento" }: {
  rooms: PlanningRoom[]; selected: number | null; context: ReactNode; onSelect: (id: number) => void; onClose: () => void;
  label?: string; inspectBeforeChoice?: boolean; dates?: string[];
}) {
  const [search, setSearch] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [onlyCompatible, setOnlyCompatible] = useState(false);
  const [inspectedId, setInspectedId] = useState<number | null>(null);
  const { data } = useData();
  const catalog = new Map(data.rooms.map(room => [room.id, room]));
  const inventoryOf = (room: PlanningRoom) => ({ ...catalog.get(room.id), name: room.name, code: room.code ?? catalog.get(room.id)?.code,
    location: room.location ?? catalog.get(room.id)?.location });
  const computersOf = (room: PlanningRoom) => (inspectBeforeChoice && room.computers !== undefined) || !catalog.has(room.id)
    ? room.computers : operationalRoomComputers(inventoryOf(room));
  const locationOf = (room: PlanningRoom) => {
    const kind = room.kind ?? catalog.get(room.id)?.kind;
    return [kind && roomKind(kind), inventoryOf(room).location].filter(Boolean).join(" · ");
  };
  const fullyCompatible = (room: PlanningRoom) => room.classification === "Compatible" && !room.technicalReasons?.length &&
    !room.technicalFindings?.some(item => item.status !== "Met");
  const visible = rooms.filter(room => (!onlyFree || room.available) && (!onlyCompatible || fullyCompatible(room)) && matchesRoomInventory(inventoryOf(room), search))
    .sort((a, b) => Number(b.available && fullyCompatible(b)) - Number(a.available && fullyCompatible(a)) || Number(b.available) - Number(a.available) ||
      Number(canChooseRoom(b)) - Number(canChooseRoom(a)) || Number(fullyCompatible(b)) - Number(fullyCompatible(a)));
  const recommended = visible.find(room => room.available && fullyCompatible(room));
  const inspected = rooms.find(room => room.id === inspectedId);
  return <><Modal title="Escolher sala" onClose={onClose} width="max-w-4xl">
    <div className="space-y-4">
      <div className="break-words text-sm text-muted-ink">{context}</div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <Field label="Buscar sala"><input type="search" className="field" placeholder="Nome, código, recurso ou software" value={search} onChange={event => setSearch(event.target.value)} /></Field>
        <RoomPickerFilters count={Number(onlyFree) + Number(onlyCompatible)}><Checkbox label="Somente salas livres" checked={onlyFree} onChange={setOnlyFree} />
          <Checkbox label="Somente salas compatíveis" checked={onlyCompatible} onChange={setOnlyCompatible} /></RoomPickerFilters>
      </div>
      <div className="grid gap-3 sm:grid-cols-2" aria-label={label}>
        {visible.map(room => {
          const firstWarning = fullyCompatible(room) ? undefined : room.technicalFindings?.find(item => item.status !== "Met")?.detail ??
            room.reasons[0] ?? room.technicalReasons?.[0] ?? "Recursos precisam de atenção";
          const datedConflict = firstWarning != null && /^\d{2}\/\d{2}:/.test(firstWarning);
          const warning = datedConflict ? "Conflito nas datas escolhidas" : firstWarning;
          const details = [...new Set([...room.reasons, ...(room.technicalFindings ?? []).map(item => item.detail)])].filter(reason => datedConflict || reason !== warning);
          const facts = <RoomChoiceFacts location={inspectBeforeChoice ? locationOf(room) : room.location} seats={room.seats}
            computers={inspectBeforeChoice ? computersOf(room) : room.technicalFindings !== undefined ? room.computers : computersOf(room)} free={room.available}
            availability={room.availabilityLabel ?? (room.available ? "Livre em todas as datas" : "Indisponível nas datas escolhidas")}
            warning={warning} resources={roomRequirementLabels(room.technicalFindings ?? [], data.software)}
            resourceMatches={matchingRoomResources(inventoryOf(room), search)} />;
          if (inspectBeforeChoice) return <RoomPickerCard key={room.id} name={room.name} code={inventoryOf(room).code}
            selected={inspectedId === room.id} opensDialog recommended={room.id === recommended?.id} onSelect={() => setInspectedId(room.id)}>
            {selected === room.id && <span className="block text-sm font-medium text-ink">Sala selecionada</span>}
            {facts}
          </RoomPickerCard>;
          return <div key={room.id} className="room-choice min-w-0 rounded-panel border border-line bg-surface">
          <button type="button" aria-pressed={selected === room.id} disabled={!canChooseRoom(room)} onClick={() => onSelect(room.id)}
            className={`min-h-11 w-full space-y-2 rounded-panel p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 disabled:cursor-not-allowed ${selected === room.id ? "ring-2 ring-inset ring-skybrand-500 bg-canvas" : "enabled:hover:bg-canvas"}`}>
            <span className="block break-words text-lg font-semibold text-ink">{room.code ? `${room.code} · ` : ""}{room.name}</span>
            <span className="block text-sm font-medium text-ink">{roomCompatibility(room)}</span>
            {room.id === recommended?.id && <span className="block text-sm font-semibold text-ink">Recomendada</span>}
            {facts}
            <span className="room-choice-action">{selected === room.id ? "Selecionada" : canChooseRoom(room) ? "Usar esta sala" : "Não disponível para escolha"}{selected === room.id ? <Check size={18} aria-hidden="true" /> : canChooseRoom(room) && <ArrowRight size={18} aria-hidden="true" />}</span>
          </button>
          {details.length > 0 && <details className="px-4 pb-3 text-sm text-muted-ink"><summary className="min-h-11 cursor-pointer py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Ver detalhes</summary><PlanningMessages messages={details} /></details>}
        </div>})}
      </div>
      {!visible.length && <div className="space-y-2"><p role="status" className="text-sm text-muted-ink">Nenhuma sala encontrada.</p>{(search || onlyFree || onlyCompatible) && <button type="button" className="btn-secondary min-h-11" onClick={() => { setSearch(""); setOnlyFree(false); setOnlyCompatible(false); }}>Limpar filtros</button>}</div>}
    </div>
  </Modal>
  {inspected && <PlanningRoomDetails room={{ ...inspected, computers: computersOf(inspected) }} inventory={inventoryOf(inspected)} dates={dates}
    context={context} onClose={() => setInspectedId(null)} onSelect={onSelect} />}</>;
}

export type PlanningRoomInventory = Partial<Pick<Suggestion, "kind" | "active" | "purpose" | "hasProjector" | "hasTeacherComputer" | "resources" | "computerGroups">> & { code?: string | null; location?: string };

export function PlanningRoomDetails({ room: inspected, inventory, dates, context, onClose, onSelect }: {
  room: PlanningRoom; inventory?: PlanningRoomInventory; dates: string[]; context: ReactNode;
  onClose: () => void; onSelect?: (id: number) => void;
}) {
  const conflicts = inspected.reasons.filter(reason => /^\d{2}\/\d{2}:/.test(reason));
  const inspectedWarnings = [...new Set([...inspected.reasons,
    ...(inspected.technicalFindings ?? []).filter(item => item.status !== "Met").map(item => item.detail),
    ...(inspected.technicalReasons ?? [])])].filter(reason => !conflicts.includes(reason));
  const kind = inspected.kind ?? inventory?.kind;
  const location = [kind && roomKind(kind), inspected.location ?? inventory?.location].filter(Boolean).join(" · ");
  return <RoomChoiceModal room={{ ...inventory, ...inspected, code: inspected.code ?? inventory?.code, compatible: inspected.classification === "Compatible" }}
    location={location} computers={inspected.computers} onClose={onClose}
    context={context} warnings={inspectedWarnings}
    warningNote={onSelect && inspectedWarnings.length && canChooseRoom(inspected) ? "Você pode escolher a sala com estes avisos." : undefined}
    actions={onSelect ? <>
      <button type="button" className="btn-secondary min-h-11" onClick={onClose}>Escolher outra sala</button>
      <button type="button" className="btn-primary min-h-11" disabled={!canChooseRoom(inspected)} onClick={() => onSelect(inspected.id)}>
        <Check size={17} aria-hidden="true" />Usar esta sala
      </button>
    </> : <button type="button" className="btn-secondary min-h-11" onClick={onClose}>Fechar</button>}>
    <RoomDateStatus free={inspected.available} title={inspected.availabilityLabel ?? (inspected.available ? "Livre em todas as datas" : "Indisponível nas datas escolhidas")}
      detail={dates.length > 0 ? `${dates.length} ${dates.length === 1 ? "data solicitada" : "datas solicitadas"}` : undefined}>
      {conflicts.length > 0 && <div className="room-choice-warning !block space-y-2">
        <h4 className="font-semibold">Conflitos de horário</h4>
        <PlanningMessages messages={conflicts} />
      </div>}
      {dates.length > 0 && <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium text-ink">Ver todas as datas ({dates.length})</summary>
        <ul className="space-y-2 pt-2 text-muted-ink">{dates.map(date => <li key={date}>{dateBR(date)}</li>)}</ul>
      </details>}
    </RoomDateStatus>
  </RoomChoiceModal>;
}
