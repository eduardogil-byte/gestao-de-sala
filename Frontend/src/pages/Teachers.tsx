import { InfoTooltip } from "../components/InfoTooltip";
import { useEffect, useState, type FormEvent } from "react";
import { Plus, Search } from "lucide-react";
import { useData } from "../lib/data";
import { put, read, register } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { TeacherProfile } from "../components/TeacherProfile";
import { Busy, Card, Empty, Field, MetricCard, Modal, Notice, SectionHeading, SubmitButton, Title, useConfirmation } from "../components/UI";
import type { Teacher, User } from "../types";

export function Teachers({ user, onImport }: { user: User; onImport?: () => void }) {
  const admin = user.roles.includes("Admin");
  const { data, reload, loading, revision } = useData();
  const [accounts, setAccounts] = useState<Teacher[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(admin);
  const directory = admin ? accounts : data.teachers;
  const [teacherId, setTeacherId] = useState(admin ? "" : user.id);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileState, setProfileState] = useState({ busy: false, dirty: false });
  const confirm = useConfirmation();
  const [account, setAccount] = useState<{ name: string; email: string; registrationNumber: string } | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const accountDirty = () => {
    const current = directory.find((item) => item.id === teacherId);
    return !!account && !!current && (account.name !== current.displayName || account.email !== (current.email ?? "") ||
      account.registrationNumber !== (current.registrationNumber ?? ""));
  };
  const discard = (message: string) => confirm({ title: "Descartar alterações?", message, confirmLabel: "Descartar alterações", danger: true });
  async function closeProfile() {
    if (profileState.busy || accountBusy) return;
    if (accountDirty() && !await discard("As alterações dos dados do docente ainda não foram salvas.")) return;
    if (profileState.dirty && !await discard("As alterações das informações profissionais ainda não foram salvas.")) return;
    setProfileOpen(false);
    setAccount(null);
    setProfileState({ busy: false, dirty: false });
  }
  async function cancelAccount() {
    if (accountBusy) return;
    if (accountDirty() && !await discard("As alterações dos dados do docente ainda não foram salvas.")) return;
    setAccount(null); setError("");
  }
  async function saveAccount(event: FormEvent) {
    event.preventDefault();
    if (!admin || accountBusy || !account) return;
    setAccountBusy(true); setError(""); setSuccess("");
    try {
      await put(`/teachers/${encodeURIComponent(teacherId)}`, account);
      await reload();
      setAccount(null);
      setSuccess("Dados do docente atualizados.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setAccountBusy(false); }
  }
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [role, setRole] = useState<"Professor" | "Admin">("Professor");
  const roleLabel = (value?: string) => value === "Admin" ? "Administrador" : "Instrutor";
  useEffect(() => {
    if (!admin) return;
    let active = true;
    setAccountsLoading(true);
    read<Teacher[]>("/accounts").then((items) => { if (active) setAccounts(items); })
      .catch((cause) => { if (active) setError(resultMessage(cause)); })
      .finally(() => { if (active) setAccountsLoading(false); });
    return () => { active = false; };
  }, [admin, revision]);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!admin || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await register(name, email, password, registrationNumber, role);
      await reload();
      setName(""); setEmail(""); setPassword(""); setRegistrationNumber(""); setRole("Professor");
      setCreateOpen(false);
      setSuccess(`${roleLabel(role)} cadastrado.`);
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  const shown = directory.filter((item) => (admin || item.id === user.id) && `${item.displayName} ${admin ? `${item.email ?? ""} ${item.registrationNumber ?? ""} ${roleLabel(item.role)}` : ""}`
    .toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  const selected = directory.find((item) => item.id === teacherId);
  const showProfile = (id: string) => { setTeacherId(id); setProfileOpen(true); setError(""); setSuccess(""); };
  const teacherName = (item: typeof data.teachers[number]) => <button type="button" aria-label={`Abrir perfil de ${item.displayName}`} onClick={() => showProfile(item.id)}
    className="rounded text-left font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-skybrand-500">{item.displayName}</button>;
  if (!admin) return <div className="space-y-5"><Title title="Meu perfil" subtitle="Consulte e atualize seus dados e suas capacidades." /><Card className="p-4 sm:p-5">
    <TeacherProfile teacherId={user.id} admin={false} />
  </Card></div>;
  return <div className="space-y-5">
    <Title title="Instrutores"
      subtitle="Cadastre e acompanhe os instrutores e suas capacidades."
      action={admin && onImport ? <button type="button" className="btn-secondary" onClick={onImport}>Importar docentes</button> : undefined} />
    {error && !createOpen && !profileOpen && <Notice message={error} onClose={() => setError("")} />}
    {success && <Notice type="success" message={success} onClose={() => setSuccess("")} />}
    {admin && <div className="grid gap-3 sm:grid-cols-2"><MetricCard label="Contas cadastradas" value={directory.length} detail="Instrutores e administradores" />
      <MetricCard label="Contas exibidas" value={shown.length} detail="Resultado da busca atual" tone="slate" /></div>}
    <Card className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><SectionHeading title="Contas cadastradas" />
          {!createOpen && !profileOpen && <InfoTooltip label="Informações sobre os instrutores">Selecione um instrutor ou administrador para consultar o cadastro.</InfoTooltip>}
        </div>
        {admin && <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
          <label className="relative min-w-0"><span className="sr-only">Buscar docente</span><Search size={17} aria-hidden="true" className="absolute left-3 top-3.5 text-muted-ink" /><input aria-label="Buscar docente" className="field !pl-10" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, e-mail, matrícula ou tipo" /></label>
          <button type="button" className="btn-primary shrink-0" onClick={() => { setError(""); setSuccess(""); setCreateOpen(true); }}><Plus size={17} aria-hidden="true" />Cadastrar instrutor</button>
        </div>}
      </div>
      {loading || accountsLoading ? <Busy /> : directory.length === 0 ? <Empty text="Ainda não existem contas cadastradas." /> : shown.length === 0 ?
        <Empty title="Nenhuma conta encontrada" text="Tente outro termo de busca." /> : <>
          <div role="region" aria-label="Lista de instrutores cadastrados" tabIndex={0} className="hidden md:block data-table-wrap max-h-[min(60dvh,28rem)] !overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"><table className="w-full text-left text-sm"><thead><tr>
            <th scope="col" className="table-head sticky top-0 z-10 p-3">Nome</th><th scope="col" className="table-head sticky top-0 z-10 p-3">E-mail</th>
            <th scope="col" className="table-head sticky top-0 z-10 p-3">Matrícula</th><th scope="col" className="table-head sticky top-0 z-10 p-3">Tipo</th>
          </tr></thead><tbody>{shown.map((item) => <tr key={item.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) showProfile(item.id); }} className="cursor-pointer border-t border-line transition-colors hover:bg-canvas focus-within:bg-canvas">
            <td className="p-3 font-semibold text-ink">{teacherName(item)}</td>{admin && <td className="p-3 text-muted-ink">{item.email || "Não informado"}</td>}
            <td className="p-3 text-muted-ink">{item.registrationNumber || "Não informada"}</td>
            <td className="p-3"><span className="inline-flex whitespace-nowrap rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink">{roleLabel(item.role)}</span></td>
          </tr>)}</tbody></table></div>
          <div role="region" aria-label="Lista de instrutores cadastrados" tabIndex={0} className="md:hidden max-h-[min(60dvh,28rem)] overflow-auto overscroll-contain space-y-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">{shown.map((item) => <div key={item.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) showProfile(item.id); }} className="cursor-pointer rounded-xl border border-line p-3 space-y-2 transition-colors hover:bg-canvas focus-within:bg-canvas">
            <p className="font-semibold text-ink">{teacherName(item)}</p>{admin && item.email && <p className="text-sm text-muted-ink break-all">{item.email}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink"><span>Matrícula: {item.registrationNumber || "Não informada"}</span><span className="rounded-full border border-line bg-canvas px-2.5 py-1 font-medium text-ink">{roleLabel(item.role)}</span></div>
          </div>)}</div>
        </>}
    </Card>
    {profileOpen && teacherId && (selected || !admin) && <Modal title={selected?.displayName ?? user.displayName} width="max-w-2xl" onClose={() => void closeProfile()}><div className="space-y-4">
      {admin && selected && <div className="space-y-1 break-words text-sm text-muted-ink">
        {selected.email && <p>{selected.email}</p>}
        <p>Matrícula: {selected.registrationNumber || "Não informada"}</p>
        <p>Tipo: {roleLabel(selected.role)}</p>
      </div>}
      {error && !account && <Notice message={error} />}
      {success && <Notice type="success" message={success} />}
      {admin && account && <Modal title="Editar dados do docente" width="max-w-xl" onClose={() => void cancelAccount()}>
        {error && <div className="mb-4"><Notice message={error} /></div>}
        <form onSubmit={(event) => void saveAccount(event)} aria-label="Editar dados do docente"><fieldset disabled={accountBusy} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome do docente" className="sm:col-span-2"><input className="field" required maxLength={120} autoFocus value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} /></Field>
        <Field label="E-mail"><input type="email" className="field" required maxLength={256} value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></Field>
        <Field label="Matrícula"><input className="field" maxLength={30} value={account.registrationNumber} onChange={(event) => setAccount({ ...account, registrationNumber: event.target.value })} /></Field>
        <p className="text-sm text-muted-ink sm:col-span-2">O e-mail é usado no login. Ao alterá-lo, o docente precisará entrar novamente com o novo endereço.</p>
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={() => void cancelAccount()}>Cancelar</button><SubmitButton busy={accountBusy}>Salvar dados</SubmitButton></div>
      </fieldset></form></Modal>}
      {selected?.role !== "Admin" && <TeacherProfile key={`${teacherId}|${selected?.displayName ?? ""}`} teacherId={teacherId} admin={admin} onStateChange={setProfileState} />}
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        {admin && selected && selected.role !== "Admin" && <button type="button" className="btn-secondary" disabled={profileState.busy} aria-haspopup="dialog"
          onClick={() => { setError(""); setSuccess(""); setAccount({ name: selected.displayName, email: selected.email ?? "", registrationNumber: selected.registrationNumber ?? "" }); }}>Editar</button>}
        <button type="button" className="btn-secondary" disabled={profileState.busy || accountBusy} onClick={() => void closeProfile()}>Fechar</button>
      </div>
    </div></Modal>}
    {admin && createOpen && <Modal title="Cadastrar usuário" width="max-w-xl" onClose={() => { if (!busy) { setCreateOpen(false); setPassword(""); setError(""); } }}>
      {error && <div className="mb-3"><Notice message={error} /></div>}
      <form onSubmit={(event) => void create(event)}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome"><input className="field" required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="E-mail"><input type="email" className="field" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Field label="Matrícula (opcional)"><input className="field" maxLength={30} autoComplete="off" value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} /></Field>
        <Field label="Tipo de conta"><select className="field" value={role} onChange={(event) => setRole(event.target.value as "Professor" | "Admin")}><option value="Professor">Instrutor</option><option value="Admin">Administrador</option></select></Field>
        {role === "Admin" && <p className="text-sm text-muted-ink sm:col-span-2">Administradores podem gerenciar cadastros e criar outras contas.</p>}
        <Field label="Senha inicial" className="sm:col-span-2"><input type="password" minLength={8} required autoComplete="new-password" className="field" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => { setCreateOpen(false); setPassword(""); setError(""); }}>Cancelar</button><SubmitButton busy={busy}>Criar {roleLabel(role).toLocaleLowerCase("pt-BR")}</SubmitButton></div>
      </fieldset></form>
    </Modal>}
  </div>;
}
