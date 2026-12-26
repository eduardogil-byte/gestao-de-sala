using SalaGest.Api.Contracts;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public static class EnvironmentCompatibility
{
    public static EnvironmentCompatibilityResponse Evaluate(CapabilityEnvironmentRequirement? requirement,
        Room room, int? students, DateOnly today, bool oneComputerPerStudent = false,
        IReadOnlyList<CurricularUnitResourceRequirement>? unitResources = null,
        RoomNeed? additional = null, bool requireConfiguredCriteria = true,
        IReadOnlyDictionary<int, string>? additionalSoftwareNames = null,
        IReadOnlyList<BookingResourceRequirement>? bookingResources = null)
    {
        var findings = new List<RequirementFinding>();
        if (requireConfiguredCriteria && (unitResources is null || unitResources.Count == 0) && !HasCriteria(requirement))
            findings.Add(new("requirements", "Unknown", "Requisitos técnicos não cadastrados"));
        if (additional is not null && !room.Active)
            findings.Add(new("active", "UnmetCritical", "Ambiente inativo"));
        if (requirement?.RequiresProjector == true || additional?.Projector == true)
            AddEquipmentFinding(findings, room, "projector", "PROJETOR", "Projetor", room.HasProjector);
        if (additional?.TeacherComputer == true)
            AddEquipmentFinding(findings, room, "teacherComputer", "PC DO INSTRUTOR", "Computador do instrutor", room.HasTeacherComputer);
        if (requirement is not null)
        {
            if (requirement.RoomKind is RoomKind kind)
                findings.Add(new("roomKind", room.Kind == kind ? "Met" : "UnmetCritical",
                    room.Kind == kind ? "Tipo de ambiente atendido" : $"Tipo exigido: {kind}; ambiente: {room.Kind}"));
            foreach (var required in requirement.Resources)
            {
                AddResourceFinding(findings, room, required.ResourceCatalogItemId,
                    required.NormalizedName, required.NormalizedType, required.Name, required.Type,
                    required.Quantity, required.Critical);
            }
        }
        EvaluateComputers(requirement, room, findings, students, oneComputerPerStudent, additional, additionalSoftwareNames);
        foreach (var required in unitResources ?? [])
            AddResourceFinding(findings, room, required.ResourceCatalogItemId,
                required.ResourceCatalogItem.NormalizedName,
                string.Join(' ', required.ResourceCatalogItem.Category.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant(),
                required.ResourceCatalogItem.Name, required.ResourceCatalogItem.Category,
                required.Quantity, true);
        foreach (var required in bookingResources ?? [])
            AddResourceFinding(findings, room, required.ResourceCatalogItemId,
                required.ResourceCatalogItem.NormalizedName,
                string.Join(' ', required.ResourceCatalogItem.Category.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant(),
                required.ResourceCatalogItem.Name, required.ResourceCatalogItem.Category,
                required.Quantity, false, warningOnly: true);
        if (students is int count)
            findings.Add(new("seats", room.Seats >= count ? "Met" : "UnmetCritical",
                $"Lugares: {room.Seats}; alunos: {count}"));
        var classification = findings.Any(x => x.Status == "UnmetCritical") ? "Incompatible" :
            findings.All(x => x.Status is "Met" or "Warning") ? "Compatible" : "Partial";
        return new(room.Id, room.Name, classification, findings);
    }

    public static bool HasCriteria(CapabilityEnvironmentRequirement? requirement) => requirement is not null &&
        (requirement.RoomKind is not null || requirement.RequiresProjector || requirement.RequiredComputers is not null ||
            requirement.StudentsPerComputer is not null || requirement.Resources.Count > 0 || requirement.Software.Count > 0);

    private static void AddEquipmentFinding(List<RequirementFinding> findings, Room room,
        string key, string normalizedName, string label, bool legacy)
    {
        var resources = room.Resources.Where(x => x.NormalizedName == normalizedName).ToArray();
        var status = resources.Any(x => x.OperationalQuantity > 0) || (resources.Length == 0 && legacy) ? "Met" :
            resources.Any(x => x.Quantity > 0 && x.OperationalQuantity is null) ? "Unknown" : "UnmetCritical";
        findings.Add(new(key, status, status switch
        {
            "Met" => $"{label}: disponível",
            "Unknown" => $"{label}: quantidade operacional não informada",
            _ => $"{label}: indisponível no ambiente"
        }));
    }

    private static void AddResourceFinding(List<RequirementFinding> findings, Room room, int? catalogId,
        string normalizedName, string normalizedType, string name, string type, int quantity, bool critical,
        bool warningOnly = false)
    {
        var resource = room.Resources.FirstOrDefault(r => catalogId is int id && r.ResourceCatalogItemId == id)
            ?? room.Resources.FirstOrDefault(r => (catalogId is null || r.ResourceCatalogItemId is null) &&
                r.NormalizedName == normalizedName && r.NormalizedType == normalizedType);
        var available = resource?.OperationalQuantity;
        var total = resource?.Quantity ?? 0;
        var status = resource is null || total < quantity || available < quantity
            ? critical ? "UnmetCritical" : "Partial" : available is null ? "Unknown" : "Met";
        if (warningOnly && status != "Met") status = "Warning";
        var detail = resource is null ? $"{name}: não cadastrado; necessários {quantity}" :
            total < quantity ? $"{name}: {total} cadastrados; necessários {quantity}" :
            available is null ? $"{name}: {total} cadastrados, quantidade disponível desconhecida; necessários {quantity}" :
            $"{name}: {available} disponíveis; necessários {quantity}";
        findings.Add(new($"resource:{type}:{name}", status, detail));
    }

    private static void EvaluateComputers(CapabilityEnvironmentRequirement? requirement, Room room,
        List<RequirementFinding> findings, int? students, bool oneComputerPerStudent, RoomNeed? additional,
        IReadOnlyDictionary<int, string>? additionalSoftwareNames)
    {
        var softwareRequirements = requirement?.Software ?? [];
        var extraSoftware = additional?.SoftwareIds ?? [];
        var needsAdditionalComputers = additional is not null && (additional.StudentComputers || extraSoftware.Count > 0 ||
            additional.MinRamGb > 0 || additional.MinTier != HardwareTier.Basico || additional.DedicatedGpu);
        var ratio = requirement?.StudentsPerComputer;
        if (requirement?.RequiredComputers is null && ratio is null && softwareRequirements.Count == 0 && !needsAdditionalComputers) return;
        var requiredComputers = requirement?.RequiredComputers ?? 1;
        if (ratio is int perComputer)
        {
            var count = students ?? additional?.Students;
            if (count is null)
            {
                findings.Add(new("computers", "Unknown", "Informe a quantidade de alunos para calcular os computadores necessários."));
                return;
            }
            requiredComputers = (int)Math.Ceiling((double)count.Value / perComputer);
        }
        else
        {
            if (oneComputerPerStudent) requiredComputers = Math.Max(requiredComputers, students ?? 0);
            if (needsAdditionalComputers && additional is not null)
                requiredComputers = Math.Max(requiredComputers, (int)Math.Ceiling((double)additional.Students / Math.Max(1, additional.StudentsPerComputer)));
        }
        var minRam = Math.Max(requirement?.MinRamGb ?? 0, additional?.MinRamGb ?? 0);
        var minTier = additional?.MinTier ?? HardwareTier.Basico;
        var softwareIds = softwareRequirements.Select(x => x.SoftwareId).Union(extraSoftware).ToArray();
        var confirmed = 0;
        var possible = 0;
        foreach (var group in room.ComputerGroups)
        {
            if (group.RamGb != 0 && group.RamGb < minRam) continue;
            var unknownTier = minTier > HardwareTier.Basico && !Enum.IsDefined(group.Tier);
            if ((!unknownTier && minTier > HardwareTier.Basico && group.Tier < minTier) ||
                (additional?.DedicatedGpu == true && !group.DedicatedGpu)) continue;
            var installations = RoomCompatibility.InstalledComputers(group, softwareIds);
            possible += installations.Possible;
            if (!unknownTier && (minRam == 0 || group.RamGb != 0)) confirmed += installations.Confirmed;
        }
        foreach (var software in softwareRequirements)
        {
            var present = room.ComputerGroups.Any(g => g.Software.Any(x => x.SoftwareId == software.SoftwareId));
            findings.Add(new($"software:{software.SoftwareId}", present ? "Met" :
                software.Critical ? "UnmetCritical" : "Partial",
                present ? $"Software {software.Software.Name} cadastrado em grupos específicos" :
                    $"Software {software.Software.Name} não cadastrado nos grupos"));
        }
        foreach (var softwareId in extraSoftware)
        {
            if (room.ComputerGroups.Any(g => g.Software.Any(x => x.SoftwareId == softwareId && x.InstalledQuantity > 0))) continue;
            var name = additionalSoftwareNames?.GetValueOrDefault(softwareId) ?? $"Software #{softwareId}";
            findings.Add(new($"booking-software:{softwareId}", "UnmetCritical", $"{name}: sem instalação no ambiente"));
        }
        var computerStatus = confirmed >= requiredComputers ? "Met" :
            possible >= requiredComputers ? "Unknown" :
            needsAdditionalComputers || requirement?.ComputersCritical == true ? "UnmetCritical" : "Partial";
        var operational = room.ComputerGroups.Count > 0 && room.ComputerGroups.All(g => g.OperationalQuantity.HasValue)
            ? room.ComputerGroups.Sum(g => g.OperationalQuantity!.Value).ToString() : "não informados";
        var compatible = computerStatus == "Met" || confirmed == possible
            ? $"{confirmed}" : $"{confirmed} confirmados, até {possible} possíveis";
        findings.Add(new("computers", computerStatus,
            $"PCs operacionais: {operational} · Compatíveis: {compatible} · Necessários: {requiredComputers}."));
    }
}
