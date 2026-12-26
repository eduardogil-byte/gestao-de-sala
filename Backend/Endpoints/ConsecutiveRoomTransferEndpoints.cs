using System.Data;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private sealed record TransferRoomOccupant(int Id, string? TeacherId, int? ClassGroupId);
    private sealed record TransferRoomOption
    {
        public int Id { get; init; }
        public string Name { get; init; } = "";
        public string Location { get; init; } = "";
        public string Purpose { get; init; } = "";
        public RoomKind Kind { get; init; }
        public int Seats { get; init; }
        public int Computers { get; init; }
        public bool Compatible { get; init; }
        public bool TechnicalExceptionAvailable { get; init; }
        public string[] TechnicalReasons { get; init; } = [];
        public string[] Blocks { get; init; } = [];
        public string? TechnicalClassification { get; init; }
        public IReadOnlyList<RequirementFinding> TechnicalFindings { get; init; } = [];
        public string? Incompatibility { get; init; }
        public bool Available { get; init; }
        public List<TransferRoomOccupant> OccupiedBy { get; init; } = new();
        public int Score { get; init; }
        public List<DateOnly> UnavailableDates { get; init; } = new();
    }

    private static void MapConsecutiveRoomTransfers(RouteGroupBuilder api)
    {
        api.MapGet("/{id:int}/consecutive", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var anchor = await db.Occupations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
            if (anchor is null) return Results.NotFound();
            if (anchor.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            var sequence = await ConsecutiveOccupations(db, anchor);
            return Results.Ok(sequence.Select(o => new { o.Id, o.StartsAt, o.EndsAt }));
        });
        api.MapGet("/{id:int}/consecutive-room-options", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var anchor = await db.Occupations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
            if (anchor is null) return Results.NotFound();
            if (anchor.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            var sequence = await ConsecutiveOccupations(db, anchor);
            var byDate = new List<(DateOnly Date, List<TransferRoomOption> Rooms)>();
            foreach (var occurrence in sequence)
            {
                var result = await GetTransferRoomOptions(occurrence.Id, current, db);
                if (result is not IValueHttpResult { Value: List<TransferRoomOption> rooms }) return result;
                byDate.Add((DateOnly.FromDateTime(occurrence.StartsAt), rooms));
            }
            return Results.Ok(byDate[0].Rooms.Select(room =>
            {
                var alternatives = byDate.Select(day => (day.Date, Room: day.Rooms.First(r => r.Id == room.Id))).ToList();
                return room with
                {
                    Available = alternatives.All(day => day.Room.Available),
                    Compatible = alternatives.All(day => day.Room.Compatible),
                    TechnicalExceptionAvailable = alternatives.All(day => day.Room.Compatible || day.Room.TechnicalExceptionAvailable) && alternatives.Any(day => day.Room.TechnicalExceptionAvailable),
                    Blocks = alternatives.SelectMany(day => day.Room.Blocks).Distinct().ToArray(),
                    TechnicalFindings = alternatives.SelectMany(day => day.Room.TechnicalFindings).Distinct().ToArray(),
                    TechnicalReasons = alternatives.SelectMany(day => day.Room.TechnicalReasons).Distinct().OrderBy(reason => reason, StringComparer.Ordinal).ToArray(),
                    Incompatibility = string.Join("; ", alternatives.Where(day => !day.Room.Compatible)
                        .Select(day => $"{day.Date:dd/MM/yyyy}: {day.Room.Incompatibility}")),
                    UnavailableDates = alternatives.Where(day => !day.Room.Available).Select(day => day.Date).ToList(),
                    OccupiedBy = alternatives.SelectMany(day => day.Room.OccupiedBy).Distinct().ToList()
                };
            }).ToList());
        });
    }

    private static async Task<List<RoomOccupation>> ConsecutiveOccupations(AppDbContext db, RoomOccupation anchor)
    {
        if (anchor.Kind == OccupationKind.Bloqueio) return new() { anchor };
        var query = db.Occupations.AsNoTracking().Where(o => o.CancelledAtUtc == null &&
            o.RoomId == anchor.RoomId && o.TeacherId == anchor.TeacherId && o.ClassGroupId == anchor.ClassGroupId &&
            o.Kind == anchor.Kind && o.DayStatus == anchor.DayStatus);
        if (anchor.BookingRequestId is int bookingId) query = query.Where(o => o.BookingRequestId == bookingId);
        else if (anchor.PlanProposalId is int proposalId) query = query.Where(o => o.PlanProposalId == proposalId);
        else if (anchor.ScheduleUnitMeetingId is int meetingId)
        {
            var planId = await db.ScheduleUnitMeetings.Where(m => m.Id == meetingId).Select(m => m.ScheduleUnitPlanId).FirstAsync();
            query = query.Where(o => o.ScheduleUnitMeeting != null && o.ScheduleUnitMeeting.ScheduleUnitPlanId == planId);
        }
        else if (anchor.WeeklyClassId is int weeklyId)
        {
            var weekly = await db.WeeklyClasses.AsNoTracking().FirstAsync(w => w.Id == weeklyId);
            var relatedIds = await db.WeeklyClasses.Where(w => w.ScheduleId == weekly.ScheduleId && w.AssignmentId == weekly.AssignmentId)
                .Select(w => w.Id).ToListAsync();
            query = query.Where(o => o.WeeklyClassId != null && relatedIds.Contains(o.WeeklyClassId.Value));
        }
        else return new() { anchor };
        var candidates = (await query.ToListAsync()).Where(o => o.StartsAt.TimeOfDay == anchor.StartsAt.TimeOfDay &&
            o.EndsAt.TimeOfDay == anchor.EndsAt.TimeOfDay && o.EndsAt.Date == o.StartsAt.Date).ToList();
        var sequence = new List<RoomOccupation> { anchor };
        foreach (var direction in new[] { -1, 1 })
        {
            for (var date = anchor.StartsAt.Date.AddDays(direction); ; date = date.AddDays(direction))
            {
                var matches = candidates.Where(o => o.StartsAt.Date == date).ToList();
                if (matches.Count != 1) break;
                sequence.Add(matches[0]);
            }
        }
        return sequence.OrderBy(o => o.StartsAt).ToList();
    }

    private static async Task<IResult> TransferConsecutiveRooms(int id, MoveOccupation input, ClaimsPrincipal current, AppDbContext db)
    {
        var ids = input.ConsecutiveOccupationIds!;
        if (ids.Count < 2 || ids.Count > 366 || ids.Distinct().Count() != ids.Count || !ids.Contains(id))
            return Error("Selecione uma sequência válida de 2 a 366 datas");
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var anchor = await db.Occupations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
        if (anchor is null) return Results.NotFound();
        if (anchor.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
        var sequence = await ConsecutiveOccupations(db, anchor);
        if (!sequence.Select(o => o.Id).Order().SequenceEqual(ids.Order()))
            return Results.Conflict(new ApiError("As datas da sequência mudaram. Atualize a agenda e confira novamente. Nenhuma reserva foi alterada."));
        var warningsById = new Dictionary<int, string[]>();
        foreach (var occurrence in sequence)
        {
            var options = await GetTransferRoomOptions(occurrence.Id, current, db);
            if (options is not IValueHttpResult { Value: List<TransferRoomOption> rooms }) return options;
            var selected = rooms.FirstOrDefault(room => room.Id == input.RoomId);
            if (selected is null) return Results.NotFound();
            warningsById[occurrence.Id] = selected.TechnicalReasons;
        }
        var reasons = warningsById.Values.SelectMany(value => value).Distinct().OrderBy(reason => reason, StringComparer.Ordinal).ToArray();
        if (!TransferWarningsAccepted(input, reasons))
            return Results.Conflict(new { Error = "Confira e aceite os avisos técnicos atuais. Nenhuma reserva foi alterada.", TechnicalReasons = reasons });
        foreach (var occurrence in sequence)
        {
            var result = await TransferOccupationRoom(occurrence.Id, new MoveOccupation(input.RoomId, input.NotifyTeachers,
                AcceptedTechnicalReasons: warningsById[occurrence.Id].ToList()), current, db, ownTransaction: false);
            if (result is not IStatusCodeHttpResult { StatusCode: >= 200 and < 300 })
                return Results.Conflict(new ApiError($"Não foi possível transferir a data {occurrence.StartsAt:dd/MM/yyyy}. A sala pode estar ocupada, ser incompatível ou ter um empréstimo. Nenhuma reserva foi alterada."));
        }
        await transaction.CommitAsync();
        return Results.Ok(new { OccupationIds = ids, input.RoomId });
    }
}
