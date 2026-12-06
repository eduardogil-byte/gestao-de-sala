import { InfoTooltip } from "./InfoTooltip";
import { ComputerGroupFields } from "./ComputerGroupFields";
import { QuickResourceCreate } from "./QuickResourceCreate";
import { RemoveIconButton } from "./RemoveIconButton";
import { Trash2 } from "lucide-react";
import type { ComputerGroup, ResourceCatalogItem, RoomResource, Software } from "../types";
import { Field, SectionHeading } from "./UI";

const optionalNumber = (value: string) => value === "" ? null : Number(value);

export function RoomInventoryFields({ groups, resources, software, catalog, onGroups, onResources, onRemoveGroup, onRemoveSoftware, onCatalogCreated }: {
  onCatalogCreated: (item: ResourceCatalogItem) => void;
  groups: ComputerGroup[]; resources: RoomResource[]; software: Software[]; catalog: ResourceCatalogItem[];
  onGroups: (groups: ComputerGroup[]) => void; onResources: (resources: RoomResource[]) => void;
  onRemoveGroup: (index: number) => void; onRemoveSoftware: (index: number, softwareId: number) => void;
}) {
  const nextGroupName = () => {
    let number = 1;
    while (groups.some((group) => group.description.trim().toLocaleLowerCase("pt-BR") === `grupo ${number}`)) number++;
    return `Grupo ${number}`;
  };
  const changeGroup = (index: number, patch: Partial<ComputerGroup>) =>
    onGroups(groups.map((group, i) => i === index ? { ...group, ...patch } : group));
  const changeResource = (index: number, patch: Partial<RoomResource>) =>
    onResources(resources.map((resource, i) => i === index ? { ...resource, ...patch } : resource));
  return <section aria-label="Inventário técnico" className="border-t border-line pt-5 space-y-6">
    <details className="rounded-panel border border-line p-4">
    <summary className="cursor-pointer font-semibold text-ink">Computadores e softwares</summary>
    <p className="muted mt-2">Especificações e licenças dos computadores do ambiente.</p>
    <div className="flex flex-wrap justify-between gap-3 items-center mt-4">
      <div className="flex items-center gap-2">
        <SectionHeading title="Grupos de computadores" />
        <InfoTooltip label="Informações sobre os computadores">Equipamentos cadastrados, condições operacionais e especificações técnicas.
            <br />Deixe em branco o que não foi verificado. Quantidade cadastrada não comprova quantidade operacional. Validade em branco significa prazo não informado.</InfoTooltip>
      </div>
      <button type="button" className="btn-secondary" onClick={() => onGroups([...groups, {
        description: nextGroupName(), operatingSystem: "Windows 11", quantity: 1, operationalQuantity: 1, ramGb: 8, storage: "256 GB", graphicsCard: "Integrada", tier: "Basico", dedicatedGpu: false, software: [],
      }])}>Adicionar grupo</button>
    </div>
    {groups.length === 0 && <p className="rounded-control border border-dashed border-line p-4 muted">Nenhum grupo de computadores cadastrado.</p>}
    {groups.map((group, index) => <fieldset key={group.id ?? `new-${index}`} className="relative rounded-panel border border-line p-4 pt-5 sm:p-5 space-y-5">
      <legend className="font-semibold px-1 pr-12 max-w-full break-words">Grupo {index + 1}{group.id ? ` · ID ${group.id}` : " · Novo"}</legend>
      <RemoveIconButton label={`Remover grupo de computadores ${group.description || index + 1}`} onClick={() => onRemoveGroup(index)} />
      <ComputerGroupFields group={group} software={software} onChange={(patch) => changeGroup(index, patch)} onRemoveSoftware={(id) => onRemoveSoftware(index, id)} />
      <button type="button" className="btn-secondary" onClick={() => onGroups([...groups, {
        ...group, id: undefined, description: nextGroupName(), operationalQuantity: null,
        software: group.software.map((item) => ({ ...item, installedQuantity: 1, licenseQuantity: null, licenseExpiresOn: null })),
      }])}>Duplicar configuração</button>
    </fieldset>)}
    </details>
    <div className="flex flex-wrap justify-between gap-3 items-center border-t border-line pt-5">
      <div className="flex items-center gap-2">
        <SectionHeading title="Equipamentos e recursos" />
        <InfoTooltip label="Informações sobre equipamentos e recursos">Máquinas, ferramentas, mobiliário e demais recursos do ambiente.</InfoTooltip>
      </div>
      <QuickResourceCreate catalog={catalog} onCreated={(item) => { onCatalogCreated(item);
        if (!resources.some((resource) => resource.resourceCatalogItemId === item.id))
          onResources([...resources, { resourceCatalogItemId: item.id, name: item.name, type: item.category, quantity: 1, operationalQuantity: 1, description: null, condition: null, technicalDetails: null, voltage: null, warrantyExpiresOn: null, licenseExpiresOn: null }]);
      }} />
    </div>
    <Field label="Adicionar recurso"><select className="field" value="" onChange={(event) => {
        const selected = catalog.find((item) => item.id === Number(event.target.value));
        if (selected) onResources([...resources, { resourceCatalogItemId: selected.id,
          name: selected.name, type: selected.category, quantity: 1, operationalQuantity: 1,
          description: null, condition: null, technicalDetails: null, voltage: null,
          warrantyExpiresOn: null, licenseExpiresOn: null }]);
      }}><option value="">Selecione um recurso</option>{catalog.filter((item) => item.active &&
        !resources.some((resource) => resource.resourceCatalogItemId === item.id ||
          (resource.name.toLocaleUpperCase("pt-BR") === item.name.toLocaleUpperCase("pt-BR") &&
            resource.type.toLocaleUpperCase("pt-BR") === item.category.toLocaleUpperCase("pt-BR"))))
        .map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}</option>)}</select></Field>
    {resources.length === 0 && <p className="rounded-control border border-dashed border-line p-4 muted">Nenhum equipamento ou recurso cadastrado.</p>}
    {resources.length > 0 && <div className="overflow-hidden rounded-panel border border-line">
      <table className="w-full table-fixed text-left text-sm text-ink">
        <caption className="sr-only">Equipamentos e recursos do ambiente</caption>
        <thead className="bg-canvas"><tr className="border-b border-line">
          <th scope="col" className="p-3 font-semibold">Recurso</th>
          <th scope="col" className="w-24 px-2 py-3 font-semibold sm:w-32">Quantidade</th>
          <th scope="col" className="w-14 px-1 py-3"><span className="sr-only">Ações</span></th>
        </tr></thead>
        <tbody className="divide-y divide-line bg-surface">
    {resources.map((resource, index) => <tr key={resource.id ?? `new-${index}`}>
      <th scope="row" className="break-words p-3 font-medium">{resource.name}<span className="mt-1 block text-xs font-normal text-muted-ink">{resource.type}{resource.id ? ` · ID ${resource.id}` : ""}</span></th>
      <td className="px-2 py-3">
      {resource.resourceCatalogItemId ? <label className="block"><span className="sr-only">Quantidade de {resource.name}</span>
          <input className="field min-h-11 w-full" type="number" min={0} max={100000} step={1}
            value={resource.operationalQuantity ?? ""} onChange={(event) => {
              const value = optionalNumber(event.target.value);
              changeResource(index, { quantity: Math.max(resource.quantity, value ?? 0), operationalQuantity: value });
            }} />
      </label> : <p className="muted">Recurso legado preservado: {resource.quantity} cadastrado(s), {resource.operationalQuantity ?? "disponibilidade não informada"} disponível(is).</p>}
      </td>
      <td className="px-1 py-3">{!resource.id && <button type="button" className="btn-quiet inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-remove-ink)]" aria-label={`Remover recurso ${resource.name}`} onClick={() => onResources(resources.filter((_, i) => i !== index))}><Trash2 size={18} aria-hidden="true" /></button>}</td>
    </tr>)}
        </tbody>
      </table>
    </div>}
  </section>;
}
