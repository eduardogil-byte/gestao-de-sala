import type { ReactNode } from "react";
import { useData } from "../../lib/data";
import { dateBR } from "../../lib/utils";
import type { Proposal } from "../../pages/SemesterPlanning";
import { PlanningMessages } from "./PlanningMessages";

export type PublicationBlock = {
  proposalId: number;
  kind: string;
  date?: string | null;
  otherProposalId?: number | null;
  teacherId?: string | null;
  classGroupId?: number | null;
  unitName?: string | null;
  roomId?: number | null;
  message?: string | null;
};

function groupBlocks(blocks: PublicationBlock[]) {
  const groups = new Map<string, { block: PublicationBlock; dates: Set<string> }>();
  for (const block of blocks) {
    const { date, ...identity } = block;
    const key = JSON.stringify(identity);
    const group = groups.get(key) ?? { block, dates: new Set<string>() };
    if (date) group.dates.add(date);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function formatDates(dates: Set<string>) {
  const sorted = [...dates].sort();
  if (sorted.length < 2) return sorted.map(dateBR).join("");
  const sameMonth = sorted.every(date => date.slice(0, 7) === sorted[0].slice(0, 7));
  const labels = sorted.map((date, index) => sameMonth && index < sorted.length - 1 ? date.slice(8) : dateBR(date));
  return `${labels.slice(0, -1).join(", ")} e ${labels.at(-1)}`;
}

const guidance = {
  class: "Ajuste as datas ou o horário de uma das aulas.",
  room: "Escolha outra sala para uma das aulas.",
  teacher: "Ajuste o horário ou troque o instrutor de uma das aulas.",
};

export function PublicationBlocks({ blocks, proposals, renderTitle, unitName }: {
  blocks: PublicationBlock[];
  proposals: Proposal[];
  renderTitle: (item: Proposal) => ReactNode;
  unitName: (item: Proposal) => string;
}) {
  const { data } = useData();
  const byId = new Map(proposals.map(item => [item.id, item]));
  const teacher = (id?: string | null) => data.teachers.find(item => item.id === id)?.displayName;
  const group = (id?: number | null) => data.classes.find(item => item.id === id)?.name;
  const room = (id?: number | null) => data.rooms.find(item => item.id === id)?.name;
  const time = (item: Proposal) => {
    const shift = data.shifts.find(value => value.id === item.shiftId);
    return shift ? [shift.startsAt, shift.endsAt].map(value => value.slice(0, 5).replace(":", "h")).join("–") : item.shiftName;
  };

  return <div role="alert" className="space-y-3">
    {groupBlocks(blocks).map(({ block, dates }, index) => {
      const item = byId.get(block.proposalId);
      const other = byId.get(block.otherProposalId ?? -1);
      if (!item) return <PlanningMessages key={index} messages={block.message ?? "Revise a seleção antes de publicar."} />;
      const className = group(item.classGroupId) ?? "selecionada";
      const instructor = teacher(item.teacherId) ?? "responsável";
      const roomName = item.roomName || "ambiente";
      const roomSubject = /^sala\b/i.test(roomName) ? `A ${roomName}` : `O ${roomName}`;
      const dateText = formatDates(dates);
      const hours = [...new Set([item, other].map(p => p && time(p)).filter(Boolean))].join(" / ");
      const schedule = dateText && <p className="tabular-nums text-muted-ink">{dateText} · {hours}</p>;
      let heading: string;
      let description: ReactNode;
      if (other && (block.kind === "class" || block.kind === "room" || block.kind === "teacher")) {
        heading = block.kind === "class" ? `A turma ${className} tem duas aulas no mesmo horário.`
          : block.kind === "teacher" ? `O instrutor ${instructor} tem duas aulas no mesmo horário.`
          : `Duas turmas precisam ${/^sala\b/i.test(roomName) ? "da" : "do"} ${roomName} no mesmo horário.`;
        description = <>
          <ul className="list-disc space-y-1 pl-5">
            {[other, item].map(p => <li key={p.id}>{renderTitle(p)} · {block.kind === "class"
              ? `Instrutor ${teacher(p.teacherId) ?? "não informado"}` : group(p.classGroupId)}
              {" · "}{block.kind === "room" ? `Instrutor ${teacher(p.teacherId) ?? "não informado"}` : p.isEad ? "EAD sem sala" : p.roomName}</li>)}
          </ul>
          <p>{guidance[block.kind]} Para publicar só uma agora, desmarque a outra.</p>
        </>;
      } else if (block.kind === "ead") {
        heading = block.classGroupId === item.classGroupId
          ? `A turma ${className} já tem aula EAD nesse horário.`
          : `O instrutor ${instructor} já tem aula EAD nesse horário.`;
        description = <p>{block.unitName && `A aula EAD é de ${block.unitName}. `}Ajuste a data ou o horário de {renderTitle(item)}.</p>;
      } else if (block.kind === "booking" || block.kind === "occupation" || block.kind === "blockedRoom") {
        const sameRoom = item.roomId != null && block.roomId === item.roomId;
        const owner = teacher(block.teacherId);
        const otherClass = group(block.classGroupId);
        const reserved = block.kind === "booking";
        const ending = roomSubject.startsWith("A ") ? "a" : "o";
        heading = block.kind === "blockedRoom" ? `${roomSubject} está bloquead${ending} nesse horário.`
          : sameRoom ? `${roomSubject} já está ${reserved ? "reservad" : "ocupad"}${ending}${otherClass ? ` pela turma ${otherClass}` : ""}.`
          : block.classGroupId === item.classGroupId ? `A turma ${className} já tem aula nesse horário.`
          : `O instrutor ${instructor} já tem aula nesse horário.`;
        const existing = room(block.roomId);
        description = <p>{reserved && `A reserva${owner ? ` do instrutor ${owner}` : ""} tem prioridade. `}
          {!sameRoom && existing && `A aula está em ${existing}. `}
          {sameRoom ? "Escolha outra sala ou altere a data de " : "Ajuste a data ou o horário de "}{renderTitle(item)}.</p>;
      } else {
        const changes: Record<string, [string, ReactNode]> = {
          inactiveRoom: [`${roomSubject} está ${roomSubject.startsWith("A ") ? "inativa" : "inativo"}.`, <>Escolha outra sala para {renderTitle(item)} antes de publicar.</>],
          missingRoom: ["A sala não está disponível.", <>Escolha outra sala para {renderTitle(item)}.</>],
          calendar: [dates.size === 1 ? `O dia ${dateText} deixou de ser letivo.` :
            dates.size > 1 ? `Os dias ${dateText} deixaram de ser letivos.` : "O calendário mudou.",
            <>Escolha novas datas para {renderTitle(item)}.</>],
          shift: [`O turno da turma ${className} mudou${block.message ? ` para ${block.message}` : ""}.`,
            <>Ajuste {renderTitle(item)} para o turno atual da turma.</>],
          toEad: [`A UC ${unitName(item)} passou para EAD.`, <>Revise {renderTitle(item)} e retire a sala.</>],
          modality: [`A modalidade de ${unitName(item)} mudou.`, <>Revise {renderTitle(item)} conforme a nova modalidade.</>],
          assignment: [`O instrutor ${instructor} deixou de ser responsável por ${unitName(item)}.`,
            <>Confira o responsável atual da turma e revise {renderTitle(item)}.</>],
          duration: ["A duração dos encontros mudou.", <>Revise as datas e a carga horária de {renderTitle(item)}.</>],
        };
        [heading, description] = changes[block.kind] ?? ["Revise a proposta antes de publicar.",
          <>{renderTitle(item)}<PlanningMessages messages={block.message ?? "Confira os dados da proposta."} /></>];
      }
      return <article key={index} className="space-y-2 rounded-control border border-[var(--color-remove-line)] bg-[var(--color-remove-soft)] p-3 text-sm text-ink">
        <h4 className="font-semibold text-[var(--color-remove-ink)]">{heading}</h4>
        {block.kind !== "calendar" && schedule}
        {description}
      </article>;
    })}
  </div>;
}
