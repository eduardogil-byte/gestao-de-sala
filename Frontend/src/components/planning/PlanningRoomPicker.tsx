import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { Checkbox, Field, Modal } from "../UI";

export type PlanningRoom = {
  id: number; name: string; classification: string; available: boolean; reasons: string[];
  technicalExceptionAvailable?: boolean; technicalReasons?: string[];
  code?: string; location?: string; seats?: number; kind?: string;
};
export const canChooseRoom = (room: PlanningRoom) => room.available &&
  (room.classification === "Compatible" || room.technicalExceptionAvailable === true);
export const roomCompatibility = (room: PlanningRoom) => room.classification === "Compatible" ? "Compatível" :
  room.technicalExceptionAvailable ? "Com avisos" : room.classification === "Partial" ? "Parcial" : "Incompatível";

export function PlanningRoomPicker({ rooms, selected, context, onSelect, onClose }: {
  rooms: PlanningRoom[]; selected: number | null; context: string; onSelect: (id: number) => void; onClose: () => void;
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
      <Field label="Buscar ambiente"><input type="search" className="field" placeholder="Nome, código ou localização" value={search} onChange={event => setSearch(event.target.value)} /></Field>
      <Checkbox label="Somente salas livres" checked={onlyFree} onChange={setOnlyFree} />
      <div className="grid gap-3 sm:grid-cols-2" aria-label="Ambientes sugeridos para o planejamento">
        {visible.map(room => <div key={room.id} className="min-w-0 rounded-panel border border-line bg-surface">
          <button type="button" aria-pressed={selected === room.id} disabled={!canChooseRoom(room)} onClick={() => onSelect(room.id)}
            className={`min-h-11 w-full space-y-2 rounded-panel p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 disabled:cursor-not-allowed ${selected === room.id ? "ring-2 ring-inset ring-skybrand-500 bg-canvas" : "enabled:hover:bg-canvas"}`}>
            <span className="block break-words font-semibold text-ink">{room.code ? `${room.code} · ` : ""}{room.name}</span>
            {room.id === recommended?.id && <span className="block text-sm font-semibold text-ink">Recomendada</span>}
            {(room.location || room.seats != null) && <span className="block break-words text-sm text-muted-ink">{[room.location, room.seats != null ? `${room.seats} lugares` : null].filter(Boolean).join(" · ")}</span>}
            <span className="block text-sm text-ink">{room.available ? "Livre em todas as datas" : "Indisponível nas datas escolhidas"}</span>
            <span className="flex items-center gap-2 text-sm text-ink">{room.classification === "Compatible" ? <Check size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}{roomCompatibility(room)}</span>
            {room.reasons[0] && <span className="block break-words text-sm text-muted-ink">{room.reasons[0]}</span>}
            {selected === room.id && <span className="block text-sm font-semibold text-ink">Sala selecionada</span>}
          </button>
          {!!room.reasons.length && <details className="px-4 pb-3 text-sm text-muted-ink"><summary className="min-h-11 cursor-pointer py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Ver avisos</summary><ul className="space-y-2 break-words">{room.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></details>}
        </div>)}
      </div>
      {!visible.length && <p role="status" className="text-sm text-muted-ink">Nenhuma sala encontrada.</p>}
    </div>
  </Modal>;
}
