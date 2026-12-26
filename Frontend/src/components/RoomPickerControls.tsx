import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { roomKind } from "../lib/utils";
import { Field } from "./UI";
import { RoomPickerFilters } from "./RoomPickerFilters";

export function matchesRoomSearch(value: string, search: string) {
  const normalize = (text: string) => text.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
  return normalize(value).includes(normalize(search.trim()));
}

type SearchableRoom = {
  name: string; code?: string | null; location?: string | null; purpose?: string | null;
  hasProjector?: boolean; hasTeacherComputer?: boolean; hasInternet?: boolean;
  resources?: { name: string; type?: string; quantity: number; operationalQuantity: number | null }[];
  computerGroups?: { quantity: number; operationalQuantity?: number | null; software: { name: string; installedQuantity: number }[] }[];
};

export function operationalRoomComputers(room: SearchableRoom): number | null {
  const groups = room.computerGroups ?? [];
  return groups.length > 0 && groups.every(group => group.operationalQuantity != null)
    ? groups.reduce((total, group) => total + group.operationalQuantity!, 0) : null;
}

function inventoryLabels(room: SearchableRoom) {
  const resources = room.resources ?? [];
  const labels = resources.map(resource => ({
    searchable: [resource.name, resource.type].filter(Boolean).join(" "),
    label: `${resource.name} · ${resource.operationalQuantity == null ? "Operação não informada" : `${resource.operationalQuantity} ${resource.operationalQuantity === 1 ? "operacional" : "operacionais"}`}`,
  }));
  for (const [name, available] of [["Projetor", room.hasProjector], ["PC do instrutor", room.hasTeacherComputer], ["Internet", room.hasInternet]] as const) {
    if (available && !resources.some(resource => matchesRoomSearch(resource.name, name))) labels.push({ searchable: name, label: name });
  }
  const installed = new Map<string, number>();
  for (const group of room.computerGroups ?? []) {
    for (const software of group.software ?? []) installed.set(software.name, (installed.get(software.name) ?? 0) + software.installedQuantity);
  }
  for (const [name, quantity] of installed) labels.push({ searchable: name, label: `${name} · ${quantity} ${quantity === 1 ? "instalação" : "instalações"}` });
  if (room.computerGroups?.length) {
    const count = operationalRoomComputers(room);
    labels.push({ searchable: "Computadores PC", label: count === null ? "Computadores · Quantidade operacional não informada" : `${count} PCs operacionais` });
  }
  return labels;
}

export function matchesRoomInventory(room: SearchableRoom, search: string) {
  return matchesRoomSearch([room.name, room.code, room.location, ...inventoryLabels(room).map(item => item.searchable)].filter(Boolean).join(" "), search);
}

export function matchingRoomResources(room: SearchableRoom, search: string) {
  return search.trim() ? inventoryLabels(room).filter(item => matchesRoomSearch(item.searchable, search)).map(item => item.label) : [];
}

export function roomRequirementLabels(findings: { requirement: string; status: string; detail: string }[], software: { id: number; name: string }[]) {
  const labels = new Map<string, boolean>();
  for (const item of findings) {
    const label = item.requirement === "projector" ? "Projetor" : item.requirement === "teacherComputer" ? "PC do instrutor" :
      item.requirement === "computers" ? "Computadores" : item.requirement.startsWith("resource:") ? item.requirement.split(":").slice(2).join(":") :
      /^(booking-)?software:/.test(item.requirement) ? software.find(program => program.id === Number(item.requirement.split(":")[1]))?.name : undefined;
    if (label) labels.set(label, (labels.get(label) ?? true) && item.status === "Met");
  }
  return [...labels].map(([label, met]) => ({ label, met })).sort((a, b) => Number(a.met) - Number(b.met));
}

export function RoomPickerSearch({ search, onSearch, type, onType, kinds, extraFilters, extraFilterCount = 0, placeholder = "Nome, código ou localização" }: {
  search: string; onSearch: (value: string) => void; type: string; onType: (value: string) => void;
  kinds: string[]; extraFilters?: ReactNode; extraFilterCount?: number; placeholder?: string;
}) {
  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
    <Field label="Buscar sala"><input type="search" className="field" placeholder={placeholder} value={search} onChange={event => onSearch(event.target.value)} /></Field>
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
