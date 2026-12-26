using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public record RoomNeed(int Students, bool Projector, bool TeacherComputer, bool StudentComputers,
    HardwareTier MinTier, IReadOnlyCollection<int> SoftwareIds, int MinRamGb, bool DedicatedGpu, int StudentsPerComputer = 1);

public static class RoomCompatibility
{
    public static string? Incompatibility(Room room, RoomNeed need, DateOnly? date = null)
    {
        if (!room.Active) return "Sala inativa";
        if (room.Seats < need.Students) return "Capacidade de alunos insuficiente";
        if (need.Projector && !HasOperationalOrLegacy(room, "PROJETOR", room.HasProjector)) return "Sem projetor";
        if (need.TeacherComputer && !HasOperationalOrLegacy(room, "PC DO INSTRUTOR", room.HasTeacherComputer))
            return "Sem computador do instrutor";

        var software = need.SoftwareIds.Distinct().ToArray();
        var requiresStudentPcs = need.StudentComputers || software.Length > 0 ||
            need.MinTier != HardwareTier.Basico || need.MinRamGb > 0 || need.DedicatedGpu;
        if (!requiresStudentPcs) return null;

        var compatibleComputers = 0;
        foreach (var group in room.ComputerGroups)
        {
            if (group.Tier < need.MinTier || group.RamGb < need.MinRamGb ||
                (need.DedicatedGpu && !group.DedicatedGpu) || group.OperationalQuantity is null) continue;
            compatibleComputers += InstalledComputers(group, software).Confirmed;
        }
        return compatibleComputers >= (int)Math.Ceiling((double)need.Students / Math.Max(1, need.StudentsPerComputer)) ? null : "Computadores ou softwares insuficientes";
    }

    internal static (int Confirmed, int Possible) InstalledComputers(ComputerGroup group, IReadOnlyCollection<int> softwareIds)
    {
        var possible = group.OperationalQuantity ?? group.Quantity;
        var confirmed = group.OperationalQuantity ?? 0;
        foreach (var id in softwareIds)
        {
            var installed = Math.Min(group.Quantity, group.Software.FirstOrDefault(s => s.SoftwareId == id)?.InstalledQuantity ?? 0);
            possible = Math.Min(possible, installed);
            // Sem identificar cada PC, as instalações ausentes podem estar em máquinas operacionais diferentes.
            confirmed = Math.Max(0, confirmed - (group.Quantity - installed));
        }
        return (confirmed, possible);
    }

    private static bool HasOperationalOrLegacy(Room room, string normalizedName, bool legacy)
    {
        var resources = room.Resources.Where(x => x.NormalizedName == normalizedName).ToArray();
        return resources.Length == 0 ? legacy : resources.Any(x => x.OperationalQuantity > 0);
    }

    public static int Score(Room room, RoomNeed need)
    {
        var excessSeats = Math.Max(0, room.Seats - need.Students);
        var requiredPCs = need.StudentComputers || need.SoftwareIds.Count != 0 ||
            need.MinTier != HardwareTier.Basico || need.MinRamGb > 0 || need.DedicatedGpu;
        var totalPCs = room.ComputerGroups.Sum(x => x.Quantity);
        var highestTier = room.ComputerGroups.Where(x => x.OperationalQuantity > 0).Select(x => (int)x.Tier).DefaultIfEmpty(0).Max();
        var waste = requiredPCs
            ? Math.Max(0, totalPCs - need.Students) - Math.Max(0, highestTier - (int)need.MinTier)
            : totalPCs * 2 + highestTier * 10;
        return 1000 - excessSeats * 2 - waste;
    }
}
