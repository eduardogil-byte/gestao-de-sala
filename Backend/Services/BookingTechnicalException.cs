using SalaGest.Api.Contracts;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

// Reservations may proceed after explicit acceptance of technical warnings.
// Inactive rooms and unrecognized requirements remain blocked.
public static class BookingTechnicalException
{
    public static string[]? Common(Room room, RoomNeed need, DateOnly date)
    {
        if (!room.Active) return null;
        var reason = RoomCompatibility.Incompatibility(room, need, date);
        if (reason is null) return [];
        var ramWarning = InsufficientRam(room, need.MinRamGb);
        return ramWarning is null ? [reason] : [reason, ramWarning];
    }

    public static string[]? Pedagogical(CapabilityEnvironmentRequirement? requirement, Room room,
        EnvironmentCompatibilityResponse evaluation, RoomNeed? additional = null)
    {
        if (!room.Active) return null;
        var unmet = evaluation.Findings.Where(f => f.Status is not ("Met" or "Warning")).ToArray();
        if (unmet.Any(f =>
            f.Requirement is not ("projector" or "teacherComputer" or "computers" or "seats" or "roomKind") &&
            !f.Requirement.StartsWith("resource:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("software:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("licenses:", StringComparison.Ordinal) &&
            !f.Requirement.StartsWith("booking-software:", StringComparison.Ordinal))) return null;
        var reasons = unmet.Select(f => f.Detail).ToList();
        if (unmet.Any(f => f.Requirement == "computers") &&
            InsufficientRam(room, Math.Max(requirement?.MinRamGb ?? 0, additional?.MinRamGb ?? 0)) is string ramWarning)
            reasons.Add(ramWarning);
        return reasons.ToArray();
    }

    private static string? InsufficientRam(Room room, int required)
    {
        var available = room.ComputerGroups.Where(g => g.OperationalQuantity > 0 && g.RamGb > 0)
            .Select(g => g.RamGb).DefaultIfEmpty(0).Max();
        return available > 0 && available < required
            ? $"RAM insuficiente: {available} GB disponíveis, {required} GB necessários."
            : null;
    }
}
