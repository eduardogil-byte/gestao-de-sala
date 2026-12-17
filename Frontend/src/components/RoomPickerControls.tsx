import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { roomKind } from "../lib/utils";
import { Field } from "./UI";
import { RoomPickerFilters } from "./RoomPickerFilters";

export function matchesRoomSearch(value: string, search: string) {
  const normalize = (text: string) => text.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
  return normalize(value).includes(normalize(search.trim()));
}

export function RoomPickerSearch({ search, onSearch, type, onType, kinds, extraFilters, extraFilterCount = 0 }: {
  search: string; onSearch: (value: string) => void; type: string; onType: (value: string) => void;
  kinds: string[]; extraFilters?: ReactNode; extraFilterCount?: number;
}) {
  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
    <Field label="Buscar sala"><input type="search" className="field" placeholder="Nome, código ou localização" value={search} onChange={event => onSearch(event.target.value)} /></Field>
    <RoomPickerFilters count={Number(!!type) + extraFilterCount}>
      <Field label="Tipo de sala"><select className="field" value={type} onChange={event => onType(event.target.value)}>
        <option value="">Todos os tipos</option>{kinds.map(kind => <option key={kind} value={kind}>{roomKind(kind)}</option>)}
      </select></Field>
      {extraFilters}
    </RoomPickerFilters>
  </div>;
}

export function RoomPickerCard({ name, code, selected, opensDialog, disabled, recommended, onSelect, children }: {
  name: string; code?: string | null; selected: boolean; opensDialog?: boolean; disabled?: boolean;
  recommended?: boolean; onSelect: () => void; children: ReactNode;
}) {
  const border = selected ? "border-skybrand-500 bg-canvas ring-1 ring-skybrand-500" : "border-line hover:border-skybrand-500";
  return <button type="button" aria-haspopup={opensDialog ? "dialog" : undefined} aria-expanded={opensDialog ? selected : undefined}
    aria-pressed={opensDialog ? undefined : selected} disabled={disabled} onClick={onSelect}
    className={"room-choice min-w-0 space-y-3 rounded-panel border bg-surface p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 " + border}>
    <p className="break-words text-lg font-semibold text-ink">{code && code + " · "}{name}</p>
    {recommended && <span className="inline-block rounded-control border border-line bg-canvas px-2 py-1 text-sm font-medium text-ink">Recomendada</span>}
    {children}
    <span className="room-choice-action">Ver sala<ArrowRight size={18} aria-hidden="true" /></span>
  </button>;
}
