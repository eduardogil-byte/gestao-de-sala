import { Check, MapPin, Monitor, TriangleAlert, Users } from "lucide-react";
import "./room-choice.css";

export function RoomChoiceDetails({ location, seats, computers }: { location?: string | null; seats?: number; computers?: number | null }) {
  return <div className="space-y-3">
    <p className="flex items-start gap-2 text-sm text-muted-ink"><MapPin size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{location || "Localização não informada"}</span></p>
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-panel border border-line bg-canvas p-3"><span className="flex items-center gap-2 text-sm text-muted-ink"><Users size={17} aria-hidden="true" />Lugares</span><strong className={`mt-1 block text-ink ${seats == null ? "text-sm" : "text-2xl tabular-nums"}`}>{seats ?? "Não informado"}</strong></div>
      <div className="rounded-panel border border-line bg-canvas p-3"><span className="flex items-center gap-2 text-sm text-muted-ink"><Monitor size={17} className="shrink-0" aria-hidden="true" />PCs operacionais</span><strong className={`mt-1 block text-ink ${computers == null ? "text-sm" : "text-2xl tabular-nums"}`}>{computers ?? "Não informado"}</strong></div>
    </div>
  </div>;
}

export function RoomChoiceFacts({ location, seats, computers, availability, free, partial = false, warning, resources = [], resourceMatches = [] }: {
  location?: string; seats?: number; computers?: number | null; availability?: string; free?: boolean; partial?: boolean;
  warning?: string; resources?: { label: string; met: boolean }[];
  resourceMatches?: string[];
}) {
  return <>
    {location && <span className="flex items-start gap-1.5 text-sm text-muted-ink"><MapPin size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{location}</span></span>}
    {availability && <span className={`room-choice-status ${free ? "is-free" : partial ? "is-partial" : "is-unavailable"}`}>
      {free ? <Check size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}{availability}
    </span>}
    {(seats != null || computers != null) && <span className="flex flex-wrap gap-3 rounded-control border border-line bg-canvas p-3 text-sm text-ink">
      {seats != null && <span className="flex items-center gap-2"><Users size={18} aria-hidden="true" /><span><strong className="text-lg tabular-nums">{seats}</strong> lugares</span></span>}
      {computers != null && <span className="flex items-center gap-2"><Monitor size={18} aria-hidden="true" /><span><strong className="text-lg tabular-nums">{computers}</strong> PCs operacionais</span></span>}
    </span>}
    {resources.length > 0 && <span className="flex flex-wrap gap-2">{resources.slice(0, 3).map((resource, index) => <span key={`${resource.label}-${index}`} className={`room-choice-resource ${resource.met ? "is-free" : "is-partial"}`}>
      {resource.met ? <Check size={14} aria-hidden="true" /> : <TriangleAlert size={14} aria-hidden="true" />}{resource.label}
    </span>)}{resources.length > 3 && <span className="self-center text-sm text-muted-ink">+{resources.length - 3} nos detalhes</span>}</span>}
    {resourceMatches.length > 0 && <span className="block text-sm text-muted-ink">{resourceMatches.slice(0, 3).join(" · ")}{resourceMatches.length > 3 && ` · +${resourceMatches.length - 3}`}</span>}
    {warning ? <span className="room-choice-warning"><TriangleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{warning}</span></span> : availability && <span className="flex items-center gap-2 text-sm text-ink"><Check size={16} aria-hidden="true" />Atende aos recursos pedidos</span>}
  </>;
}
