import { InfoTooltip } from "../components/InfoTooltip";
import { useEffect, useState, type FormEvent } from "react";
import { Archive, ChevronRight, Copy, KeyRound, Plus, RotateCcw, Search } from "lucide-react";
import { useData } from "../lib/data";
import { post, put, read, register } from "../lib/api";
import { resultMessage } from "../lib/utils";
import { PasswordInput } from "../components/PasswordInput";
import { TeacherProfile } from "../components/TeacherProfile";
import { Busy, Card, Empty, Field, MetricCard, Modal, Notice, SectionHeading, SubmitButton, Title, useConfirmation } from "../components/UI";
import type { Teacher, User } from "../types";

type AccountRole = NonNullable<Teacher["role"]>;
const roleLabel = (role?: AccountRole) => role === "Admin" ? "Administrador" : "Instrutor";

function AccessProfileField({ value, onChange, disabled }: { value: AccountRole; onChange: (role: AccountRole) => void; disabled?: boolean }) {
  return <Field label="Perfil de acesso"><select className="field" value={value} disabled={disabled}
    onChange={(event) => onChange(event.target.value as AccountRole)}>
    <option value="Professor">Instrutor</option><option value="Admin">Administrador</option>
  </select></Field>;
}

function TemporaryPasswordDelivery({ password, onClose }: { password: string; onClose: () => void }) {
  const [copyMessage, setCopyMessage] = useState("");
  async function copyPassword() {
    try { await navigator.clipboard.writeText(password); setCopyMessage("Senha copiada."); }
    catch { setCopyMessage("Mostre a senha e copie manualmente."); }
  }
  return <>
    <Field label="Senha temporária"><PasswordInput className="font-mono" autoComplete="off" readOnly value={password} /></Field>
    {copyMessage && <p role="status" className="text-sm text-muted-ink">{copyMessage}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={() => void copyPassword()}><Copy size={16} aria-hidden="true" />Copiar senha</button>
      <button type="button" className="btn-primary" onClick={onClose}>Concluir</button>
    </div>
  </>;
}

export function Teachers({ user, onAgenda, onOwnEmailChanged }: {
  user: User; onAgenda?: (teacherId: string) => void; onOwnEmailChanged?: () => void;
}) {
  const admin = user.roles.includes("Admin");
  const { data, reload, loading, revision } = useData();
  const [accounts, setAccounts] = useState<Teacher[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(admin);
  const directory = admin ? accounts : data.teachers;
  const [teacherId, setTeacherId] = useState(admin ? "" : user.id);
  const [profileOpen, setProfileOpen] = useState(false);
  const [archivesOpen, setArchivesOpen] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [profileState, setProfileState] = useState({ busy: false, dirty: false });
  const confirm = useConfirmation();
  const [account, setAccount] = useState<{ name: string; email: string; registrationNumber: string; role: AccountRole; weeklyHours: string; semesterHours: string } | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const accountDirty = () => {
    const current = directory.find((item) => item.id === teacherId);
    return !!account && !!current && (account.name !== current.displayName || account.email !== (current.email ?? "") ||
      account.registrationNumber !== (current.registrationNumber ?? "") || account.role !== (current.role ?? "Professor") ||
      account.weeklyHours !== String(current.weeklyWorkloadLimitHours ?? "") || account.semesterHours !== String(current.semesterWorkloadLimitHours ?? ""));
  };
  const discard = (message: string) => confirm({ title: "Descartar alterações?", message, confirmLabel: "Descartar alterações", danger: true });
  async function closeProfile() {
    if (profileState.busy || accountBusy || resetBusy) return false;
    if (accountDirty() && !await discard("As alterações da conta ainda não foram salvas.")) return false;
    if (profileState.dirty && !await discard("As alterações das informações profissionais ainda não foram salvas.")) return false;
    setProfileOpen(false);
    setAccount(null);
    closeReset();
    setProfileState({ busy: false, dirty: false });
    return true;
  }
  async function cancelAccount() {
    if (accountBusy) return;
    if (accountDirty() && !await discard("As alterações da conta ainda não foram salvas.")) return;
    setAccount(null); setError("");
  }
  function closeReset() {
    if (resetBusy) return;
    setResetOpen(false); setResetError(""); setTemporaryPassword("");
  }
  async function resetPassword() {
    if (!admin || !teacherId || teacherId === user.id || resetBusy || temporaryPassword) return;
    setResetBusy(true); setResetError("");
    try {
      const route = directory.find(item => item.id === teacherId)?.role === "Admin" ? "accounts" : "teachers";
      const result = await post<{ temporaryPassword: string }>(`/${route}/${encodeURIComponent(teacherId)}/reset-password`);
      setTemporaryPassword(result.temporaryPassword);
    } catch (cause) { setResetError(resultMessage(cause)); }
    finally { setResetBusy(false); }
  }
  async function changeArchiveStatus(item: Teacher) {
    const isArchived = !item.isArchived;
    const action = isArchived ? "Arquivar conta" : "Reativar conta";
    if (!await confirm({
      title: action,
      message: isArchived
        ? `${item.displayName} perderá o acesso. As aulas, reservas e o histórico serão mantidos.`
        : `${item.displayName} poderá acessar o sistema novamente.`,
      confirmLabel: action, danger: isArchived,
    })) return;
    setAccountBusy(true); setError("");
    try {
      await put(`/accounts/${encodeURIComponent(item.id)}/archive`, { isArchived });
      await reload();
      setProfileOpen(false);
      setSuccess(isArchived ? "Conta arquivada." : "Conta reativada.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setAccountBusy(false); }
  }
  async function saveAccount(event: FormEvent) {
    event.preventDefault();
    if (!admin || accountBusy || !account) return;
    setAccountBusy(true); setError(""); setSuccess("");
    try {
      await put(`/accounts/${encodeURIComponent(teacherId)}`, {
        name: account.name, email: account.email, registrationNumber: account.registrationNumber, role: account.role,
        ...(account.role === "Professor" ? { workloadLimits: { weeklyHours: account.weeklyHours === "" ? null : Number(account.weeklyHours),
          semesterHours: account.semesterHours === "" ? null : Number(account.semesterHours) } } : {}),
      });
      if (teacherId === user.id && account.email.trim() !== selected?.email && onOwnEmailChanged) {
        onOwnEmailChanged();
        return;
      }
      if (account.role === "Admin") setProfileState({ busy: false, dirty: false });
      await reload();
      setAccount(null);
      setSuccess("Conta atualizada.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setAccountBusy(false); }
  }
  const [createOpen, setCreateOpen] = useState(false);
  const [createdAccount, setCreatedAccount] = useState<{ name: string; password: string } | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [role, setRole] = useState<AccountRole>("Professor");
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
      const result = await register(name, email, registrationNumber, role);
      if (result.temporaryPassword) setCreatedAccount({ name: name.trim(), password: result.temporaryPassword });
      setName(""); setEmail(""); setRegistrationNumber(""); setRole("Professor");
      setCreateOpen(false);
      setSuccess(result.temporaryPassword ? `${roleLabel(role)} cadastrado.` : `${roleLabel(role)} cadastrado. Redefina a senha para entregar o acesso.`);
      await reload();
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  const activeAccounts = accounts.filter(item => !item.isArchived);
  const archivedAccounts = accounts.filter(item => item.isArchived);
  const matches = (item: Teacher, search: string) =>
    `${item.displayName} ${item.email ?? ""} ${item.registrationNumber ?? ""} ${roleLabel(item.role)}`
      .toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR"));
  const shown = activeAccounts.filter(item => matches(item, query));
  const matchingArchives = archivedAccounts.filter(item => matches(item, archiveSearch));
  const selected = directory.find((item) => item.id === teacherId);
  const showProfile = (id: string) => { setTeacherId(id); setProfileOpen(true); setError(""); setSuccess(""); };
  const teacherName = (item: typeof data.teachers[number]) => <button type="button" aria-label={`Abrir perfil de ${item.displayName}`} onClick={() => showProfile(item.id)}
    className="rounded text-left font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-skybrand-500">{item.displayName}</button>;
  if (!admin) return <div className="space-y-5"><Title title="Meu perfil" /><Card className="p-4 sm:p-5">
    <TeacherProfile teacherId={user.id} admin={false} />
  </Card></div>;
  return <div className="space-y-5">
    <Title title="Usuários"
      action={<button type="button" className="btn-secondary min-h-11" aria-haspopup="dialog" disabled={accountsLoading}
        onClick={() => { setArchiveSearch(""); setError(""); setSuccess(""); setArchivesOpen(true); }}>
        <Archive size={18} aria-hidden="true" />Ver arquivados
      </button>} />
    {error && !createOpen && !profileOpen && !archivesOpen && <Notice message={error} onClose={() => setError("")} />}
    {success && !archivesOpen && <Notice type="success" message={success} onClose={() => setSuccess("")} />}
    {admin && <div className="grid gap-3 sm:grid-cols-2"><MetricCard label="Contas cadastradas" value={activeAccounts.length} detail="Instrutores e administradores ativos" />
      <MetricCard label="Contas exibidas" value={shown.length} detail="Resultado da busca atual" tone="slate" /></div>}
    <Card className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><SectionHeading title="Contas cadastradas" />
          {!createOpen && !profileOpen && <InfoTooltip label="Informações sobre as contas">Selecione um instrutor ou administrador para consultar a conta.</InfoTooltip>}
        </div>
        {admin && <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
          <label className="relative min-w-0"><span className="sr-only">Buscar usuário</span><Search size={17} aria-hidden="true" className="absolute left-3 top-3.5 text-muted-ink" /><input aria-label="Buscar usuário" className="field !pl-10" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, e-mail, matrícula ou perfil" /></label>
          <button type="button" className="btn-primary shrink-0" onClick={() => { setError(""); setSuccess(""); setCreateOpen(true); }}><Plus size={17} aria-hidden="true" />Cadastrar usuário</button>
        </div>}
      </div>
      {loading || accountsLoading ? <Busy /> : activeAccounts.length === 0 ? <Empty text="Nenhuma conta ativa." /> : shown.length === 0 ?
        <Empty title="Nenhuma conta encontrada" text="Tente outro termo de busca." /> : <>
          <div role="region" aria-label="Lista de contas cadastradas" tabIndex={0} className="hidden md:block data-table-wrap max-h-[min(60dvh,28rem)] !overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"><table className="w-full text-left text-sm"><thead><tr>
            <th scope="col" className="table-head sticky top-0 z-10 p-3">Nome</th><th scope="col" className="table-head sticky top-0 z-10 p-3">E-mail</th>
            <th scope="col" className="table-head sticky top-0 z-10 p-3">Matrícula</th><th scope="col" className="table-head sticky top-0 z-10 p-3">Perfil de acesso</th>
          </tr></thead><tbody>{shown.map((item) => <tr key={item.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) showProfile(item.id); }} className="cursor-pointer border-t border-line transition-colors hover:bg-canvas focus-within:bg-canvas">
            <td className="p-3 font-semibold text-ink">{teacherName(item)}</td>{admin && <td className="p-3 text-muted-ink">{item.email || "Não informado"}</td>}
            <td className="p-3 text-muted-ink">{item.registrationNumber || "Não informada"}</td>
            <td className="p-3"><span className="inline-flex whitespace-nowrap rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink">{roleLabel(item.role)}</span></td>
          </tr>)}</tbody></table></div>
          <div role="region" aria-label="Lista de contas cadastradas" tabIndex={0} className="md:hidden max-h-[min(60dvh,28rem)] overflow-auto overscroll-contain space-y-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">{shown.map((item) => <div key={item.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) showProfile(item.id); }} className="cursor-pointer rounded-xl border border-line p-3 space-y-2 transition-colors hover:bg-canvas focus-within:bg-canvas">
            <p className="font-semibold text-ink">{teacherName(item)}</p>{admin && item.email && <p className="text-sm text-muted-ink break-all">{item.email}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink"><span>Matrícula: {item.registrationNumber || "Não informada"}</span><span className="rounded-full border border-line bg-canvas px-2.5 py-1 font-medium text-ink">{roleLabel(item.role)}</span></div>
          </div>)}</div>
        </>}
    </Card>
    {archivesOpen && <Modal title="Usuários arquivados"
      onClose={() => { if (!accountBusy) setArchivesOpen(false); }}
      footer={<button type="button" className="btn-secondary" disabled={accountBusy} onClick={() => setArchivesOpen(false)}>Fechar</button>}>
      {error && <div className="mb-4"><Notice message={error} onClose={() => setError("")} /></div>}
      {success && <div className="mb-4"><Notice type="success" message={success} onClose={() => setSuccess("")} /></div>}
      <Field label="Buscar nos arquivados">
        <input type="search" className="field" value={archiveSearch} placeholder="Nome, e-mail, matrícula ou perfil"
          onChange={event => setArchiveSearch(event.target.value)} />
      </Field>
      {accountsLoading ? <Busy /> : !archivedAccounts.length ? <Empty title="Nenhum usuário arquivado" /> :
        !matchingArchives.length ? <Empty title="Nenhum resultado para a busca" text="Tente outro termo." /> :
        <ul className="mt-3 divide-y divide-line">
          {matchingArchives.map(item => <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
            <button type="button" className="btn-quiet min-w-0 flex-1 min-h-11 py-3 text-left justify-between gap-3"
              disabled={accountBusy} onClick={() => showProfile(item.id)}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink break-words">{item.displayName}</span>
                <span className="block text-sm text-muted-ink break-words">{[roleLabel(item.role), item.email, item.registrationNumber].filter(Boolean).join(" · ")}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="shrink-0" />
            </button>
            <button type="button" className="btn-secondary" disabled={accountBusy} aria-label={`Reativar ${item.displayName}`}
              onClick={() => void changeArchiveStatus(item)}>
              <RotateCcw size={18} aria-hidden="true" />Reativar
            </button>
          </li>)}
        </ul>}
    </Modal>}
    {profileOpen && teacherId && (selected || !admin) && <Modal title={selected?.displayName ?? user.displayName} width="max-w-2xl" onClose={() => void closeProfile()}><div className="space-y-4">
      {admin && selected && <div className="space-y-1 break-words text-sm text-muted-ink">
        {selected.email && <p>{selected.email}</p>}
        <p>Matrícula: {selected.registrationNumber || "Não informada"}</p>
        <p>Perfil de acesso: {roleLabel(selected.role)}</p>
        {selected.role !== "Admin" && <p>Limites de carga: {selected.weeklyWorkloadLimitHours == null ? "—" : `${selected.weeklyWorkloadLimitHours} h/semana`} · {selected.semesterWorkloadLimitHours == null ? "—" : `${selected.semesterWorkloadLimitHours} h/semestre`}</p>}
      </div>}
      {error && !account && <Notice message={error} />}
      {success && <Notice type="success" message={success} />}
      {admin && account && <Modal title="Editar conta" width="max-w-xl" onClose={() => void cancelAccount()}>
        {error && <div className="mb-4"><Notice message={error} /></div>}
        <form onSubmit={(event) => void saveAccount(event)} aria-label="Editar conta"><fieldset disabled={accountBusy} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" className="sm:col-span-2"><input className="field" required maxLength={120} autoFocus value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} /></Field>
        <Field label="E-mail"><input type="email" className="field" required maxLength={256} value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></Field>
        <Field label="Matrícula"><input className="field" maxLength={30} value={account.registrationNumber} onChange={(event) => setAccount({ ...account, registrationNumber: event.target.value })} /></Field>
        <AccessProfileField value={account.role} disabled={teacherId === user.id}
          onChange={(role) => setAccount({ ...account, role })} />
        {teacherId === user.id && <p className="self-center text-sm text-muted-ink">Outro administrador pode alterar seu perfil de acesso.</p>}
        {account.role === "Professor" && <>
          <Field label="Limite semanal (h)"><input className="field" type="number" min={0.01} max={999999.99} step={0.01} placeholder="Padrão institucional" value={account.weeklyHours} onChange={event => setAccount({ ...account, weeklyHours: event.target.value })} /></Field>
          <Field label="Limite semestral (h)"><input className="field" type="number" min={0.01} max={999999.99} step={0.01} placeholder="Padrão institucional" value={account.semesterHours} onChange={event => setAccount({ ...account, semesterHours: event.target.value })} /></Field>
        </>}
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={() => void cancelAccount()}>Cancelar</button><SubmitButton busy={accountBusy}>Salvar dados</SubmitButton></div>
      </fieldset></form></Modal>}
      {selected?.role !== "Admin" && <TeacherProfile key={`${teacherId}|${selected?.displayName ?? ""}`} teacherId={teacherId}
        admin={admin} readOnly={selected?.isArchived} onStateChange={setProfileState} />}
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        {admin && selected?.role !== "Admin" && onAgenda && <button type="button" className="btn-secondary" disabled={profileState.busy || accountBusy} onClick={async () => { if (await closeProfile()) onAgenda(teacherId); }}>Ver agenda</button>}
        {admin && selected && teacherId !== user.id && <button type="button" className="btn-secondary" aria-haspopup="dialog"
          disabled={profileState.busy || profileState.dirty || accountBusy} onClick={() => void changeArchiveStatus(selected)}>
          {selected.isArchived ? "Reativar conta" : "Arquivar conta"}
        </button>}
        {admin && selected && !selected.isArchived && teacherId !== user.id && <button type="button" className="btn-secondary" disabled={profileState.busy || accountBusy} aria-haspopup="dialog" onClick={() => setResetOpen(true)}><KeyRound size={16} aria-hidden="true" />Redefinir senha</button>}
        {admin && selected && !selected.isArchived && <button type="button" className="btn-secondary" disabled={profileState.busy || accountBusy} aria-haspopup="dialog"
          onClick={() => { setError(""); setSuccess(""); setAccount({ name: selected.displayName, email: selected.email ?? "", registrationNumber: selected.registrationNumber ?? "", role: selected.role ?? "Professor", weeklyHours: String(selected.weeklyWorkloadLimitHours ?? ""), semesterHours: String(selected.semesterWorkloadLimitHours ?? "") }); }}>Editar</button>}
      </div>
    </div></Modal>}
    {resetOpen && selected && teacherId !== user.id && <Modal title="Redefinir senha" width="max-w-md" onClose={closeReset}>
      <div className="space-y-4">
        <p className="font-semibold text-ink break-words">{selected.displayName}</p>
        {resetError && <Notice message={resetError} />}
        {temporaryPassword ? <>
          <Notice type="success" message="Senha redefinida. Entregue a senha temporária ao usuário." />
          <TemporaryPasswordDelivery password={temporaryPassword} onClose={closeReset} />
        </> : <>
          <p className="text-sm text-muted-ink">As sessões anteriores serão encerradas. O usuário deverá trocar a senha no próximo acesso.</p>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" disabled={resetBusy} onClick={closeReset}>Cancelar</button><button type="button" className="btn-primary" disabled={resetBusy} onClick={() => void resetPassword()}>{resetBusy ? "Redefinindo…" : "Redefinir senha"}</button></div>
        </>}
      </div>
    </Modal>}
    {admin && createOpen && <Modal title="Cadastrar usuário" width="max-w-xl" onClose={() => { if (!busy) { setCreateOpen(false); setError(""); } }}>
      {error && <div className="mb-3"><Notice message={error} /></div>}
      <form onSubmit={(event) => void create(event)}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome"><input className="field" required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="E-mail"><input type="email" className="field" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Field label="Matrícula (opcional)"><input className="field" maxLength={30} autoComplete="off" value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} /></Field>
        <AccessProfileField value={role} onChange={setRole} />
        {role === "Admin" && <p className="text-sm text-muted-ink sm:col-span-2">Administradores podem gerenciar cadastros e criar outras contas.</p>}
        <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => { setCreateOpen(false); setError(""); }}>Cancelar</button><SubmitButton busy={busy}>Criar {roleLabel(role).toLocaleLowerCase("pt-BR")}</SubmitButton></div>
      </fieldset></form>
    </Modal>}
    {createdAccount && <Modal title="Usuário cadastrado" width="max-w-md" onClose={() => setCreatedAccount(null)}>
      <div className="space-y-4">
        <p className="break-words font-semibold text-ink">{createdAccount.name}</p>
        <p className="text-sm text-muted-ink">Entregue a senha ao usuário. A troca é obrigatória no primeiro acesso.</p>
        <TemporaryPasswordDelivery password={createdAccount.password} onClose={() => setCreatedAccount(null)} />
      </div>
    </Modal>}
  </div>;
}
