export function PlanningMessages({ messages }: { messages: string | string[] }) {
  const plain: string[] = [];
  const conflicts = new Map<string, Set<string>>();
  const entries = (typeof messages === "string" ? [messages] : messages)
    .flatMap(message => message.split(/\n+|\s+(?=\d{2}\/\d{2}:\s)/).map(part => part.trim()).filter(Boolean));
  for (const message of entries) {
    const match = /^(?:(Proposta \d+), )?(\d{2}\/\d{2}(?:\/\d{4})?):\s*(.+)$/.exec(message);
    if (!match) { if (!plain.includes(message)) plain.push(message); continue; }
    const [, proposal, date, cause] = match;
    const reason = proposal ? `${proposal} · ${cause}` : cause;
    if (!conflicts.has(reason)) conflicts.set(reason, new Set());
    conflicts.get(reason)!.add(date);
  }

  return <div className="space-y-2 break-words">
    {plain.map(message => <p key={message}>{message}</p>)}
    {[...conflicts].map(([reason, dates]) => {
      const days = [...dates];
      return days.length === 1 ? <p key={reason}>{days[0]} · {reason}</p> :
        <details key={reason}>
          <summary className="min-h-11 cursor-pointer py-2 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
            {reason === "A turma já possui uma aula ou reserva nesse horário" ? `A turma possui conflitos em ${days.length} datas` : `${reason} (${days.length} datas)`} · Ver datas
          </summary>
          <p className="max-h-40 overflow-y-auto overscroll-contain pl-4 pb-2">{days.join(", ")}</p>
        </details>;
    })}
  </div>;
}
