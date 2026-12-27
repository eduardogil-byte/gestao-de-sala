using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public static class ReservationRules
{
    public static bool CanReplaceClassOccupation(string? teacherId, int? classId, OccupationKind kind,
        DateTime start, DateTime end, string requestedTeacher, int? requestedClass, DateTime requestedStart, DateTime requestedEnd) =>
        requestedClass.HasValue && classId == requestedClass && teacherId == requestedTeacher &&
        kind != OccupationKind.Bloqueio && start == requestedStart && end == requestedEnd;

    internal sealed record AssignmentConflict(string Message, string Kind, string? TeacherId, int? ClassId,
        string? UnitName = null, int? RoomId = null);

    public static async Task<IReadOnlyDictionary<DateOnly, string>> AssignmentConflictsAsync(AppDbContext db,
        string teacherId, int classId, DateOnly from, DateOnly to, TimeOnly startsAt, TimeOnly endsAt) =>
        (await AssignmentConflictDetailsAsync(db, teacherId, classId, from, to, startsAt, endsAt))
            .ToDictionary(pair => pair.Key, pair => pair.Value.Message);

    internal static async Task<IReadOnlyDictionary<DateOnly, AssignmentConflict>> AssignmentConflictDetailsAsync(AppDbContext db,
        string teacherId, int classId, DateOnly from, DateOnly to, TimeOnly startsAt, TimeOnly endsAt)
    {
        if (from > to || to.DayNumber - from.DayNumber > 370 || endsAt <= startsAt)
            throw new ArgumentOutOfRangeException(nameof(to));
        var start = from.ToDateTime(startsAt); var end = to.ToDateTime(endsAt);
        var occupations = await db.Occupations.AsNoTracking()
            .Where(o => o.CancelledAtUtc == null && o.StartsAt < end && start < o.EndsAt &&
                (o.TeacherId == teacherId || o.ClassGroupId == classId || db.Loans.Any(l =>
                    l.RoomOccupationId == o.Id && l.Status == LoanStatus.Aprovado &&
                    (l.BorrowerId == teacherId || l.BookingRequest.ClassGroupId == classId))))
            .Select(o => new { o.Id, o.StartsAt, o.EndsAt, o.TeacherId, o.ClassGroupId, o.RoomId, o.BookingRequestId }).ToListAsync();
        var ids = occupations.Select(o => o.Id).ToArray();
        var loans = await db.Loans.AsNoTracking().Where(l => l.Status == LoanStatus.Aprovado && ids.Contains(l.RoomOccupationId))
            .Select(l => new { l.RoomOccupationId, l.BorrowerId, l.BookingRequest.ClassGroupId }).ToListAsync();
        var effective = occupations.Select(o => {
            var loan = loans.FirstOrDefault(l => l.RoomOccupationId == o.Id);
            return new { o.StartsAt, o.EndsAt, o.RoomId, IsBooking = o.BookingRequestId != null || loan != null,
                TeacherId = loan?.BorrowerId ?? o.TeacherId,
                ClassGroupId = loan is null ? o.ClassGroupId : loan.ClassGroupId };
        }).ToArray();
        var online = await db.Set<PlanProposalMeeting>().AsNoTracking()
            .Where(m => m.Date != null && m.Date >= from && m.Date <= to && m.Proposal.IsEad &&
                m.Proposal.Status == PlanProposalStatus.Publicada &&
                (m.Proposal.Assignment.TeacherId == teacherId || m.Proposal.Assignment.ClassGroupId == classId))
            .Select(m => new { Date = m.Date!.Value, TeacherId = (string?)m.Proposal.Assignment.TeacherId, m.Proposal.Assignment.ClassGroupId,
                m.Proposal.Shift.StartsAt, m.Proposal.Shift.EndsAt, UnitName = m.Proposal.Assignment.DisciplineName }).ToListAsync();
        var legacyOnline = await db.ScheduleUnitMeetings.AsNoTracking()
            .Where(m => m.RoomId == null && m.Date != null && m.Date >= from && m.Date <= to &&
                m.Plan.Schedule.Status == ScheduleStatus.Publicada &&
                (m.Plan.TeacherId == teacherId || m.Plan.ClassGroupId == classId))
            .Select(m => new { Date = m.Date!.Value, m.Plan.TeacherId, m.Plan.ClassGroupId,
                m.Shift!.StartsAt, m.Shift.EndsAt, UnitName = m.Plan.Offering.CurricularUnit.Name }).ToListAsync();
        online.AddRange(legacyOnline);
        var conflicts = new Dictionary<DateOnly, AssignmentConflict>();
        for (var date = from; ; date = date.AddDays(1))
        {
            var dayStart = date.ToDateTime(startsAt); var dayEnd = date.ToDateTime(endsAt);
            var daily = effective.Where(o => o.StartsAt < dayEnd && dayStart < o.EndsAt).ToArray();
            var dailyOnline = online.Where(o => o.Date == date && ScheduleGenerator.Intersects(o.StartsAt, o.EndsAt, startsAt, endsAt)).ToArray();
            var physical = daily.FirstOrDefault(o => o.TeacherId == teacherId);
            var remote = dailyOnline.FirstOrDefault(o => o.TeacherId == teacherId);
            var byTeacher = physical != null || remote != null;
            if (!byTeacher)
            {
                physical = daily.FirstOrDefault(o => o.ClassGroupId == classId);
                remote = dailyOnline.FirstOrDefault(o => o.ClassGroupId == classId);
            }
            var subject = byTeacher ? "O instrutor" : "A turma";
            if (physical != null)
                conflicts[date] = new($"{subject} já possui uma aula ou reserva nesse horário",
                    physical.IsBooking ? "booking" : "occupation", physical.TeacherId, physical.ClassGroupId, RoomId: physical.RoomId);
            else if (remote != null)
                conflicts[date] = new($"{subject} já possui encontro EAD nesse horário", "ead",
                    remote.TeacherId, remote.ClassGroupId, remote.UnitName);
            if (date == to) break;
        }
        return conflicts;
    }

    public static async Task<string?> ConflictAsync(AppDbContext db, int roomId,
        DateTime start, DateTime end, string? teacherId, int? classId,
        int? exceptOccupationId = null, IReadOnlyCollection<int>? exceptOccupationIds = null)
    {
        var conflicts = await ConflictsAsync(db, [roomId], start, end, teacherId, classId,
            exceptOccupationId, exceptOccupationIds);
        return conflicts.GetValueOrDefault(roomId);
    }

    internal static async Task<IReadOnlyDictionary<int, string>> ConflictsAsync(AppDbContext db,
        IReadOnlyCollection<int> roomIds, DateTime start, DateTime end, string? teacherId, int? classId,
        int? exceptOccupationId = null, IReadOnlyCollection<int>? exceptOccupationIds = null)
    {
        var excludedIds = exceptOccupationIds?.ToArray();
        var occupied = await db.Occupations.Where(o => o.StartsAt < end && start < o.EndsAt
            && o.CancelledAtUtc == null && (exceptOccupationId == null || o.Id != exceptOccupationId) &&
            (excludedIds == null || !excludedIds.Contains(o.Id))).ToListAsync();
        var ids = occupied.Select(o => o.Id).ToArray();
        var loans = await db.Loans.Include(l => l.BookingRequest)
            .Where(l => l.Status == LoanStatus.Aprovado && ids.Contains(l.RoomOccupationId)).ToListAsync();

        var effectiveOccupations = occupied.Select(item =>
        {
            var loan = loans.FirstOrDefault(l => l.RoomOccupationId == item.Id);
            return new { item.RoomId, TeacherId = loan?.BorrowerId ?? item.TeacherId,
                ClassId = loan is null ? item.ClassGroupId : loan.BookingRequest.ClassGroupId };
        }).ToArray();
        var conflicts = new Dictionary<int, string>();
        foreach (var roomId in roomIds)
        {
            var match = effectiveOccupations.FirstOrDefault(item => item.RoomId == roomId ||
                (teacherId is not null && item.TeacherId == teacherId) ||
                (classId is not null && item.ClassId == classId));
            if (match is not null)
                conflicts[roomId] = match.RoomId == roomId ? "A sala já está ocupada nesse horário" :
                    teacherId is not null && match.TeacherId == teacherId ? "O instrutor já possui uma aula ou reserva nesse horário" :
                    "A turma já possui uma aula ou reserva nesse horário";
        }
        if (conflicts.Count == roomIds.Count) return conflicts;

        var onlineConflict = await OnlineConflictAsync(db, start, end, teacherId, classId);
        if (onlineConflict is not null)
            foreach (var roomId in roomIds) conflicts.TryAdd(roomId, onlineConflict);
        return conflicts;
    }

    private static async Task<string?> OnlineConflictAsync(AppDbContext db, DateTime start, DateTime end,
        string? teacherId, int? classId)
    {
        if (teacherId is not null || classId is not null)
        {
            var plannedOnline = await db.Set<PlanProposalMeeting>().AsNoTracking()
                .Where(m => m.Date == DateOnly.FromDateTime(start) && m.Proposal.IsEad &&
                    m.Proposal.Status == PlanProposalStatus.Publicada &&
                    (m.Proposal.Assignment.TeacherId == teacherId || m.Proposal.Assignment.ClassGroupId == classId))
                .Select(m => new { m.Proposal.Assignment.TeacherId, m.Proposal.Shift.StartsAt, m.Proposal.Shift.EndsAt }).ToListAsync();
            foreach (var item in plannedOnline)
                if (ScheduleGenerator.Intersects(item.StartsAt, item.EndsAt, TimeOnly.FromDateTime(start), TimeOnly.FromDateTime(end)))
                    return item.TeacherId == teacherId ? "O instrutor já possui encontro EAD nesse horário" : "A turma já possui encontro EAD nesse horário";
            var online = await db.ScheduleUnitMeetings.AsNoTracking()
                .Where(x => x.RoomId == null && x.Date != null &&
                    x.Plan.Schedule.Status == ScheduleStatus.Publicada &&
                    (x.Plan.TeacherId == teacherId || x.Plan.ClassGroupId == classId) &&
                    x.Date == DateOnly.FromDateTime(start))
                .Select(x => new { x.Plan.TeacherId, x.Plan.ClassGroupId,
                    x.Shift!.StartsAt, x.Shift.EndsAt }).ToListAsync();
            foreach (var item in online)
            {
                if (ScheduleGenerator.Intersects(item.StartsAt, item.EndsAt,
                    TimeOnly.FromDateTime(start), TimeOnly.FromDateTime(end)))
                    return item.TeacherId == teacherId
                        ? "O instrutor já possui encontro on-line nesse horário"
                        : "A turma já possui encontro on-line nesse horário";
            }
        }
        return null;
    }

    public static bool LocalTimeRange(DateTime start, DateTime end)
        => start.Kind != DateTimeKind.Utc && end.Kind != DateTimeKind.Utc
           && start < end && end <= start.AddDays(1);
}
