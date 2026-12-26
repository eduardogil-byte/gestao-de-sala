import type { ReactNode } from "react";
import { AlertTriangle, Check, ChevronDown } from "lucide-react";
import type { Suggestion } from "../types";
import { roomDetailsTitle } from "../lib/utils";
import { RoomChoiceDetails } from "./RoomChoiceFacts";
import { Modal } from "./UI";

type RoomDetails = Pick<Suggestion, "name" | "active" | "compatible" | "technicalFindings" | "hasProjector" | "hasTeacherComputer" | "resources">
  & Partial<Pick<Suggestion, "location" | "purpose" | "seats" | "computerGroups" | "incompatibility">>
  & { code?: string | null };

function compatibilityLabel(room: RoomDetails) {
  if (room.active === false) return "Inativo";
  if (room.compatible) return room.technicalFindings?.some(item => item.status === "Warning") ? "Compatível com avisos" : "Compatível";
  const findings = room.technicalFindings ?? [];
  if (findings.some(item => item.status === "UnmetCritical" || item.status === "Partial")) return "Requisitos não atendidos";
  if (findings.some(item => item.requirement === "requirements" && item.status === "Unknown")) return "Requisitos não cadastrados";
  if (findings.some(item => item.status === "Unknown")) return "Compatibilidade não comprovada";
  return "Requisitos não atendidos";
}

export function RoomDateStatus({ free, partial, title, detail, children }: {
  free: boolean; partial?: boolean; title: string; detail?: ReactNode; children?: ReactNode;
}) {
  return <div className="space-y-3 rounded-panel border border-line p-4">
    <p role="status" className={`room-choice-status ${free ? "is-free" : partial ? "is-partial" : "is-unavailable"}`}>
      {free ? <Check size={19} aria-hidden="true" /> : <AlertTriangle size={19} aria-hidden="true" />}
      <span><strong className="block text-lg">{title}</strong>
        {detail && <span className="block text-sm font-normal">{detail}</span>}
      </span>
    </p>
    {children}
  </div>;
}

export function RoomChoiceModal({ room: selected, location, computers, context, children, warnings, warningNote, afterWarnings, actions, onClose }: {
  room: RoomDetails; location: string; computers?: number | null; context: ReactNode; children: ReactNode;
  warnings: string[]; warningNote?: string; afterWarnings?: ReactNode; actions: ReactNode; onClose: () => void;
}) {
  const fulfilled = selected.technicalFindings?.filter(item => item.status === "Met" && item.requirement !== "seats" && item.requirement !== "active") ?? [];
  return <Modal title={roomDetailsTitle(selected)} width="max-w-2xl" onClose={onClose} initialFocus="dialog">
    <section className="room-choice space-y-4" aria-label="Detalhes da sala selecionada">
      <div className="space-y-3">
        <RoomChoiceDetails location={location} seats={selected.seats} computers={computers} />
        <div className="space-y-1 border-b border-line pb-3 text-sm">{context}</div>
      </div>
      {children}
      {warnings.length > 0 && <div role="status" className="room-choice-warning !block space-y-2">
        <h4 className="flex items-center gap-2 font-semibold"><AlertTriangle size={17} aria-hidden="true" />Avisos de recursos</h4>
        <ul className="list-disc space-y-2 pl-5">{warnings.map((message, index) => <li key={index} className="break-words">{message}</li>)}</ul>
        {warningNote && <p>{warningNote}</p>}
      </div>}
      {afterWarnings}
      {fulfilled.length > 0 && <section className="space-y-2" aria-label="Recursos para esta aula">
        <h3 className="text-sm font-semibold text-ink">Recursos para esta aula</h3>
        <ul className="divide-y divide-line rounded-panel border border-line bg-canvas px-3">{fulfilled.map((item, index) => <li key={index} className="flex items-start gap-2 py-3 text-sm text-ink"><Check size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{item.detail}</span></li>)}</ul>
      </section>}
      <details className="group rounded-panel border border-line p-4">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-ink">Ver detalhes técnicos<ChevronDown size={18} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
        <div className="space-y-4 text-sm break-words">
          <p className="text-muted-ink">{[selected.location, selected.seats != null && `${selected.seats} lugares`, selected.purpose].filter(Boolean).join(" · ")}</p>
          <section>
            <h3 className="font-semibold text-ink">{compatibilityLabel(selected)}</h3>
            {selected.technicalFindings?.length ? <ul className="mt-2 space-y-1 text-muted-ink">
              {selected.technicalFindings.map((finding, index) => <li key={`${finding.requirement}-${index}`}>
                {finding.status === "Met" ? "Atendido" : finding.status === "Warning" ? "Aviso" : finding.status === "Unknown" ? "Não comprovado" : "Não atendido"}: {finding.detail}
              </li>)}
            </ul> : selected.incompatibility && <p className="muted">{selected.incompatibility}</p>}
          </section>
          <section className="border-t border-line pt-3 space-y-2">
            <h3 className="font-semibold text-ink">Equipamentos e recursos</h3>
            {(selected.hasProjector || selected.hasTeacherComputer) && <p className="muted">{[selected.hasProjector && "Projetor", selected.hasTeacherComputer && "Computador do instrutor"].filter(Boolean).join(" · ")}</p>}
            {selected.resources?.map((item, index) => <p className="muted" key={`${item.name}-${index}`}>{item.name}: {item.quantity} cadastrado(s) · {item.operationalQuantity == null ? "quantidade operacional não informada" : `${item.operationalQuantity} operacional(is)`}</p>)}
            {!selected.resources?.length && !selected.hasProjector && !selected.hasTeacherComputer && <p className="muted">Nenhum recurso informado.</p>}
          </section>
          <section className="border-t border-line pt-3 space-y-2">
            <h3 className="font-semibold text-ink">Computadores e softwares</h3>
            {selected.computerGroups?.length ? selected.computerGroups.map((group, index) => <p className="muted" key={index}>
              {group.quantity} computadores · {group.operationalQuantity == null ? "operacionais não informados" : `${group.operationalQuantity} operacionais`} · {group.ramGb} GB RAM<br />
              {group.software.map(software => `${software.name} (${software.installedQuantity})`).join(", ") || "Sem softwares cadastrados"}
            </p>) : <p className="muted">Sem computadores cadastrados.</p>}
          </section>
        </div>
      </details>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">{actions}</div>
    </section>
  </Modal>;
}
