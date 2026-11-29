using SalaGest.Api.Contracts;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

// Reservations may proceed after explicit acceptance of technical warnings.
// Inactive rooms and incompatible room types remain blocked.
public static class BookingTechnicalException
{
    public static string[]? Common(Room room, RoomNeed need, DateOnly date)
    {
        if (!room.Active) return null;
        var reason = RoomCompatibility.Incompatibility(room, need, date);
        if (reason is null) return [];
        return [reason, $"RAM exigida: {need.MinRamGb} GB; maior RAM operacional disponível: " +
            $"{room.ComputerGroups.Where(g => g.OperationalQuantity > 0).Select(g => g.RamGb).DefaultIfEmpty(0).Max()} GB"];
    }

    public static string[]? Pedagogical(CapabilityEnvironmentRequirement? requirement, Room room,
        EnvironmentCompatibilityResponse evaluation, RoomNeed? additional = null)
    {
        if (!room.Active) return null;
        var unmet = evaluation.Findings.Where(f => f.Status is not ("Met" or "Warning")).ToArray();
        if (unmet.Any(f =>
            f.Requirement is not ("projector" or "teacherComputer" or "computers" or "seats") &&
            !f.Requirement.StartsWith("resource:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("software:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("licenses:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("booking-software:", StringComparison.Ordinal))) return null;
        if (unmet.Any(f => f.Status == "Unknown" && f.Requirement is "projector" or "teacherComputer")) return null;
        var reasons = unmet.Select(f => f.Detail).ToList();
        if (unmet.Any(f => f.Requirement == "computers") && requirement?.MinRamGb is int ram)
            reasons.Add($"RAM exigida: {ram} GB; maior RAM operacional disponível: " +
                $"{room.ComputerGroups.Where(g => g.OperationalQuantity > 0).Select(g => g.RamGb).DefaultIfEmpty(0).Max()} GB");
        return reasons.ToArray();
    }
}
