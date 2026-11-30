using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public static class OperatingShiftRules
{
    public const int DefaultWeekdaysMask = 62; // Segunda a sexta; o calendário desconta dias não letivos.

    public static IReadOnlyList<RoomOperatingShift> Resolve(int semesterId, int roomId,
        IEnumerable<RoomOperatingShift> configured, IEnumerable<SchoolShift> shifts)
    {
        var existing = configured.Where(x => x.SemesterId == semesterId && x.RoomId == roomId).ToArray();
        if (existing.Length > 0) return existing;
        return shifts.Where(x => x.Name.Trim().ToUpperInvariant() is "MANHÃ" or "TARDE" or "NOITE")
            .Select(x => new RoomOperatingShift { SemesterId = semesterId, RoomId = roomId,
                ShiftId = x.Id, WeekdaysMask = DefaultWeekdaysMask }).ToArray();
    }

    public static async Task<IReadOnlyList<RoomOperatingShift>> ForRoom(AppDbContext db, int semesterId, int roomId)
    {
        var configured = await db.RoomOperatingShifts.AsNoTracking()
            .Where(x => x.SemesterId == semesterId && x.RoomId == roomId).ToListAsync();
        return Resolve(semesterId, roomId, configured, await db.Shifts.AsNoTracking().ToListAsync());
    }

    public static async Task<string?> Validate(AppDbContext db, IReadOnlyList<OperatingShiftInput>? input)
    {
        if (input is null || input.Count > 127 || input.Any(x => x is null || x.WeekdaysMask is < 1 or > 127) ||
            input.Select(x => x.ShiftId).Distinct().Count() != input.Count)
            return "Informe turnos distintos e dias da semana válidos";
        var ids = input.Select(x => x.ShiftId).ToArray();
        var shifts = await db.Shifts.AsNoTracking().Where(s => ids.Contains(s.Id)).ToListAsync();
        if (shifts.Count != input.Count || shifts.Any(s => s.EndsAt <= s.StartsAt))
            return "Turno não encontrado ou duração inválida";
        for (var i = 0; i < input.Count; i++)
            for (var j = i + 1; j < input.Count; j++)
            {
                var a = shifts.Single(s => s.Id == input[i].ShiftId);
                var b = shifts.Single(s => s.Id == input[j].ShiftId);
                if ((input[i].WeekdaysMask & input[j].WeekdaysMask) != 0 &&
                    a.StartsAt < b.EndsAt && b.StartsAt < a.EndsAt)
                    return "Turnos oferecidos não podem se sobrepor nos mesmos dias";
            }
        return null;
    }

    // O chamador salva a configuração na mesma transação dos demais dados do ambiente.
    public static async Task Replace(AppDbContext db, int semesterId, int roomId,
        IReadOnlyList<OperatingShiftInput> input, string userId)
    {
        var current = await db.RoomOperatingShifts.Where(x => x.SemesterId == semesterId && x.RoomId == roomId).ToListAsync();
        var before = current.Select(x => new OperatingShiftInput(x.ShiftId, x.WeekdaysMask)).ToArray();
        foreach (var old in current)
        {
            var next = input.FirstOrDefault(x => x.ShiftId == old.ShiftId);
            if (next is null) db.RoomOperatingShifts.Remove(old);
            else old.WeekdaysMask = next.WeekdaysMask;
        }
        foreach (var next in input.Where(x => current.All(old => old.ShiftId != x.ShiftId)))
            db.RoomOperatingShifts.Add(new RoomOperatingShift { SemesterId = semesterId,
                RoomId = roomId, ShiftId = next.ShiftId, WeekdaysMask = next.WeekdaysMask });
        AuditTrail.Add(db, "Room", roomId.ToString(), "Turnos oferecidos alterados", userId,
            new { SemesterId = semesterId, OperatingShifts = before },
            new { SemesterId = semesterId, OperatingShifts = input });
    }
}
