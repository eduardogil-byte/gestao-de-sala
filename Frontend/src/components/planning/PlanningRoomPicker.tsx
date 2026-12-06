import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Checkbox, Field, Modal } from "../UI";
import { RoomPickerFilters } from "../RoomPickerFilters";
import { RoomChoiceFacts } from "../RoomChoiceFacts";

export type PlanningRoom = {
  id: number; name: string; classification: string; available: boolean; reasons: string[];
  technicalExceptionAvailable?: boolean; technicalReasons?: string[];
  availabilityLabel?: string;
  code?: string; location?: string; seats?: number; computers?: number; kind?: string;
};
export const canChooseRoom = (room: PlanningRoom) => room.available &&
  (room.classification === "Compatible" || room.technicalExceptionAvailable === true);
export const roomCompatibility = (room: PlanningRoom) => room.classification === "Compatible" ? "Compatível" :
  room.technicalExceptionAvailable ? "Com avisos" : room.classification === "Partial" ? "Parcial" : "Incompatível";

export function PlanningRoomPicker({ rooms, selected, context, onSelect, onClose, label = "Ambientes sugeridos para o planejamento" }: {
  rooms: PlanningRoom[]; selected: number | null; context: string; onSelect: (id: number) => void; onClose: () => void;
  label?: string;
}) {
  const [search, setSearch] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const visible = rooms.filter(room => (!onlyFree || room.available) &&
    `${room.code ?? ""} ${room.name} ${room.location ?? ""}`.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")))
    .sort((a, b) => Number(b.available) - Number(a.available) || Number(canChooseRoom(b)) - Number(canChooseRoom(a)) || Number(b.classification === "Compatible") - Number(a.classification === "Compatible"));
  const recommended = rooms.find(room => room.available && room.classification === "Compatible");
  return <Modal title="Escolher sala" onClose={onClose} width="max-w-4xl">
    <div className="space-y-4">
      <p className="break-words text-sm text-muted-ink">{context}</p>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <Field label="Buscar sala"><input type="search" className="field" placeholder="Nome, código ou localização" value={search} onChange={event => setSearch(event.target.value)} /></Field>
        <RoomPickerFilters count={Number(onlyFree)}><Checkbox label="Somente salas livres" checked={onlyFree} onChange={setOnlyFree} /></RoomPickerFilters>
      </div>
      <div className="grid gap-3 sm:grid-cols-2" aria-label={label}>
        {visible.map(room => <div key={room.id} className="room-choice min-w-0 rounded-panel border border-line bg-surface">
          <button type="button" aria-pressed={selected === room.id} disabled={!canChooseRoom(room)} onClick={() => onSelect(room.id)}
            className={`min-h-11 w-full space-y-2 rounded-panel p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 disabled:cursor-not-allowed ${selected === room.id ? "ring-2 ring-inset ring-skybrand-500 bg-canvas" : "enabled:hover:bg-canvas"}`}>
            <span className="block break-words text-lg font-semibold text-ink">{room.code ? `${room.code} · ` : ""}{room.name}</span>
            <span className="block text-sm font-medium text-ink">{roomCompatibility(room)}</span>
            {room.id === recommended?.id && <span className="block text-sm font-semibold text-ink">Recomendada</span>}
            <RoomChoiceFacts location={room.location} seats={room.seats} computers={room.computers} free={room.available}
              availability={room.availabilityLabel ?? (room.available ? "Livre em todas as datas" : "Indisponível nas datas escolhidas")}
              warning={room.classification === "Compatible" ? undefined : room.reasons[0] || room.technicalReasons?.[0] || "Recursos precisam de atenção"} />
            <span className="room-choice-action">{selected === room.id ? "Selecionada" : canChooseRoom(room) ? "Usar esta sala" : "Não disponível para escolha"}{selected === room.id ? <Check size={18} aria-hidden="true" /> : canChooseRoom(room) && <ArrowRight size={18} aria-hidden="true" />}</span>
          </button>
          {room.reasons.length > (room.classification === "Compatible" ? 0 : 1) && <details className="px-4 pb-3 text-sm text-muted-ink"><summary className="min-h-11 cursor-pointer py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Ver detalhes</summary><ul className="space-y-2 break-words">{room.reasons.slice(room.classification === "Compatible" ? 0 : 1).map(reason => <li key={reason}>{reason}</li>)}</ul></details>}
        </div>)}
      </div>
      {!visible.length && <div className="space-y-2"><p role="status" className="text-sm text-muted-ink">Nenhuma sala encontrada.</p>{(search || onlyFree) && <button type="button" className="btn-secondary min-h-11" onClick={() => { setSearch(""); setOnlyFree(false); }}>Limpar filtros</button>}</div>}
    </div>
  </Modal>;
}
