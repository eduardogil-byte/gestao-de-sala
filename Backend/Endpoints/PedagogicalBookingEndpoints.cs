using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Contracts;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    // A oferta registra o responsável antes da definição de dias por atribuição.
    // Uma atribuição ativa prevalece sobre esse vínculo inicial.
    private static IQueryable<ClassUnitOffering> BookingOfferings(AppDbContext db, string teacherId) =>
        db.ClassUnitOfferings.AsNoTracking().Where(x => x.TeacherId == teacherId &&
            x.ClassGroup.CourseModuleId == x.CurricularUnit.CourseModuleId &&
            x.ClassGroup.CourseId == x.CurricularUnit.CourseModule.CourseId &&
            !db.Assignments.Any(a => a.ClassGroupId == x.ClassGroupId &&
                a.CurricularUnitId == x.CurricularUnitId && a.EndedAtUtc == null));

    private static async Task<bool> HasBookingTeachingLink(AppDbContext db, string teacherId,
        int? classGroupId, int? unitId) =>
        await db.Assignments.AnyAsync(a => a.TeacherId == teacherId &&
            a.ClassGroupId == classGroupId && a.CurricularUnitId == unitId && a.EndedAtUtc == null) ||
        await BookingOfferings(db, teacherId).AnyAsync(x =>
            x.ClassGroupId == classGroupId && x.CurricularUnitId == unitId);

    private static async Task ApplyAssignmentNeeds(AppDbContext db, BookingRequest booking)
    {
        if (booking.RequirementOverrides is not null) return;
        var assignments = await db.Assignments.AsNoTracking().Include(a => a.Software)
            .Where(a => a.TeacherId == booking.TeacherId && a.ClassGroupId == booking.ClassGroupId &&
                a.CurricularUnitId == booking.CurricularUnitId && a.EndedAtUtc == null).ToListAsync();
        if (assignments.Count == 0) return;
        booking.NeedsProjector |= assignments.Any(a => a.NeedsProjector);
        booking.NeedsTeacherComputer |= assignments.Any(a => a.NeedsTeacherComputer);
        booking.NeedsStudentComputers |= assignments.Any(a => a.NeedsStudentComputers);
        booking.MinRamGb = Math.Max(booking.MinRamGb, assignments.Max(a => a.MinRamGb));
        booking.MinTier = (HardwareTier)Math.Max((int)booking.MinTier, assignments.Max(a => (int)a.MinTier));
        booking.NeedsDedicatedGpu |= assignments.Any(a => a.NeedsDedicatedGpu);
        foreach (var id in assignments.SelectMany(a => a.Software).Select(s => s.SoftwareId).Distinct())
            if (!booking.Software.Any(s => s.SoftwareId == id)) booking.Software.Add(new BookingSoftware { SoftwareId = id });
    }

    private static EnvironmentCompatibilityResponse BookingEnvironment(BookingRequest booking,
        CapabilityEnvironmentRequirement? requirement, Room room, DateOnly date, RoomNeed need,
        IReadOnlyList<CurricularUnitResourceRequirement> resources, IReadOnlyDictionary<int, string> softwareNames)
    {
        if (booking.RequirementOverrides is { } selected)
        {
            var effective = new CapabilityEnvironmentRequirement
            {
                RoomKind = selected.RoomKind,
                RequiredComputers = selected.RequiredComputers,
                Resources = (selected.Resources ?? []).Select(r => new CapabilityResourceRequirement
                {
                    Name = r.Name, Type = r.Category, Quantity = r.Quantity, Critical = true,
                    NormalizedName = NormalizeResource(r.Name), NormalizedType = NormalizeResource(r.Category)
                }).ToList(),
                Software = (selected.Software ?? []).Where(s => need.SoftwareIds.Contains(s.SoftwareId))
                    .Select(s => new CapabilitySoftwareRequirement
                    {
                        SoftwareId = s.SoftwareId, RequiredLicenses = s.RequiredLicenses,
                        Software = new Software { Id = s.SoftwareId, Name = softwareNames.GetValueOrDefault(s.SoftwareId) ?? "" }
                    }).ToList()
            };
            if (selected.RequiredComputers is int count)
                need = need with { Students = count, StudentsPerComputer = 1 };
            var requested = booking.Resources.Select(r => new CurricularUnitResourceRequirement
            {
                ResourceCatalogItemId = r.ResourceCatalogItemId, ResourceCatalogItem = r.ResourceCatalogItem,
                Quantity = r.Quantity
            }).ToList();
            return EnvironmentCompatibility.Evaluate(effective, room, booking.Students, date,
                unitResources: requested, additional: need, additionalSoftwareNames: softwareNames,
                requireConfiguredCriteria: false);
        }
        return EnvironmentCompatibility.Evaluate(requirement, room, booking.Students, date,
            unitResources: resources, additional: need, additionalSoftwareNames: softwareNames,
            requireConfiguredCriteria: false, bookingResources: booking.Resources);
    }

    private static string NormalizeResource(string value) =>
        string.Join(' ', value.Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant();

    private static bool InvalidOverrides(ActivityRequirements? selected, List<int>? softwareIds) =>
        selected is not null && (selected.RequiredComputers is < 1 or > 100000 ||
            selected.RoomKind is { } kind && !Enum.IsDefined(kind) ||
            selected.Resources?.Any(r => r is null || string.IsNullOrWhiteSpace(r.Name) ||
                r.Name.Length > 250 || r.Category is null || r.Category.Length > 250 ||
                r.Quantity is < 1 or > 100000) == true ||
            selected.Software?.Any(s => s is null || softwareIds?.Contains(s.SoftwareId) != true ||
                s.RequiredLicenses is < 1 or > 100000) == true);

    private static async Task<Dictionary<int, string>> BookingSoftwareNames(AppDbContext db, RoomNeed need) =>
        need.SoftwareIds.Count == 0 ? [] : await db.SoftwareCatalog.AsNoTracking()
            .Where(x => need.SoftwareIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);

    private static string? BookingSemesterError(Semester semester, BookingCreate input) =>
        DateOnly.FromDateTime(input.StartsAt) < semester.StartDate ||
        (input.RepeatUntil ?? DateOnly.FromDateTime(input.StartsAt)) > semester.EndDate
            ? $"Escolha datas dentro do semestre {semester.Name}, de {semester.StartDate:dd/MM/yyyy} a {semester.EndDate:dd/MM/yyyy}."
            : null;

    private static void MapPedagogicalBookingOptions(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/bookings/class-conflicts", async (int classGroupId, int curricularUnitId,
            int shiftId, DateOnly from, DateOnly to, string? teacherId, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (from > to || to.DayNumber - from.DayNumber > 366)
                return Error("Informe um período válido de até 367 dias");
            var me = UserId(current);
            if (!current.IsInRole("Admin") && teacherId is not null && teacherId != me)
                return Results.Forbid();
            teacherId ??= me;
            if (!await HasBookingTeachingLink(db, teacherId, classGroupId, curricularUnitId))
                return Results.Forbid();
            var shift = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == shiftId);
            if (shift is null) return Results.NotFound();
            var start = from.ToDateTime(TimeOnly.MinValue);
            var end = to.ToDateTime(TimeOnly.MaxValue);
            var occupations = await db.Occupations.AsNoTracking()
                .Where(o => o.CancelledAtUtc == null && o.StartsAt < end && o.EndsAt > start &&
                    (o.ClassGroupId == classGroupId || db.Loans.Any(l => l.RoomOccupationId == o.Id &&
                        l.Status == LoanStatus.Aprovado && l.BookingRequest.ClassGroupId == classGroupId)))
                .Select(o => new { o.Id, o.StartsAt, o.EndsAt, o.ClassGroupId, o.TeacherId,
                    o.Kind, RoomName = o.Room.Name,
                    CurricularUnitName = db.Bookings.Where(b => b.Id == o.BookingRequestId)
                        .Select(b => b.CurricularUnit == null ? null : b.CurricularUnit.Name).FirstOrDefault()
                        ?? db.PlanProposals.Where(p => p.Id == o.PlanProposalId)
                            .Select(p => p.Assignment.CurricularUnit == null ? null : p.Assignment.CurricularUnit.Name).FirstOrDefault()
                        ?? db.WeeklyClasses.Where(w => w.Id == o.WeeklyClassId)
                            .Select(w => w.Assignment.CurricularUnit == null ? null : w.Assignment.CurricularUnit.Name).FirstOrDefault()
                        ?? (o.ScheduleUnitMeeting == null ? null : o.ScheduleUnitMeeting.Plan.Offering.CurricularUnit.Name)
                }).ToListAsync();
            var ids = occupations.Select(o => o.Id).ToArray();
            var loans = await db.Loans.AsNoTracking().Where(l => ids.Contains(l.RoomOccupationId) &&
                l.Status != LoanStatus.Rejeitado)
                .Select(l => new { l.RoomOccupationId, l.Status, l.BorrowerId, l.BookingRequest.ClassGroupId,
                    CurricularUnitName = l.BookingRequest.CurricularUnit == null ? null : l.BookingRequest.CurricularUnit.Name })
                .ToListAsync();
            var teacherIds = occupations.Select(o => o.TeacherId).Concat(loans.Select(l => l.BorrowerId)).Distinct().ToArray();
            var teachers = await db.Users.AsNoTracking().Where(u => teacherIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => u.DisplayName);
            var conflicts = occupations.Select(o =>
            {
                var loan = loans.FirstOrDefault(l => l.RoomOccupationId == o.Id && l.Status == LoanStatus.Aprovado);
                var actualClass = loan is null ? o.ClassGroupId : loan.ClassGroupId;
                var actualTeacher = loan?.BorrowerId ?? o.TeacherId;
                var date = DateOnly.FromDateTime(o.StartsAt);
                var overlaps = o.StartsAt < date.ToDateTime(shift.EndsAt) && date.ToDateTime(shift.StartsAt) < o.EndsAt;
                return new { Date = date, o.StartsAt, o.EndsAt, o.RoomName,
                    CurricularUnitName = loan is null ? o.CurricularUnitName : loan.CurricularUnitName,
                    TeacherName = actualTeacher is null ? "Instrutor não identificado" : teachers.GetValueOrDefault(actualTeacher),
                    CanReplace = ReservationRules.CanReplaceClassOccupation(o.TeacherId, o.ClassGroupId, o.Kind,
                        o.StartsAt, o.EndsAt, teacherId, classGroupId, date.ToDateTime(shift.StartsAt), date.ToDateTime(shift.EndsAt))
                        && !loans.Any(l => l.RoomOccupationId == o.Id),
                    Matches = actualClass == classGroupId && overlaps };
            }).Where(o => o.Matches).OrderBy(o => o.StartsAt).ToList();
            var singleDates = conflicts.GroupBy(o => o.Date).Where(g => g.Count() == 1).Select(g => g.Key).ToHashSet();
            return Results.Ok(conflicts.Select(o => new { o.Date, o.StartsAt, o.EndsAt, o.RoomName, o.CurricularUnitName,
                o.TeacherName, CanReplace = o.CanReplace && singleDates.Contains(o.Date) }));
        }).RequireAuthorization(policy => policy.RequireRole("Admin", "Professor")).WithTags("Reservas por turno");

        app.MapGet("/api/bookings/pedagogical-options", async (string? teacherId, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (current.IsInRole("Admin"))
            {
                if (string.IsNullOrWhiteSpace(teacherId)) return Results.Ok(Array.Empty<object>());
            }
            else if (teacherId is not null && teacherId != UserId(current)) return Results.Forbid();
            teacherId ??= UserId(current);
            var assignments = await db.Assignments.AsNoTracking()
                .Include(x => x.ClassGroup).Include(x => x.CurricularUnit)
                .Where(x => x.EndedAtUtc == null && x.CurricularUnitId != null &&
                    (x.ClassGroup.CourseModuleId == null || x.CurricularUnit!.CourseModuleId == x.ClassGroup.CourseModuleId) &&
                    x.TeacherId == teacherId)
                .OrderBy(x => x.ClassGroup.Name).ThenBy(x => x.CurricularUnit!.Name).ToListAsync();
            var offerings = await BookingOfferings(db, teacherId)
                .Include(x => x.ClassGroup).Include(x => x.CurricularUnit).ToListAsync();
            var links = assignments.Select(x => new { x.ClassGroupId, ClassName = x.ClassGroup.Name,
                x.ClassGroup.Students, x.CurricularUnitId, UnitName = x.CurricularUnit!.Name,
                x.Weekday, x.PreferredShiftId }).Concat(offerings.Select(x => new {
                    x.ClassGroupId, ClassName = x.ClassGroup.Name, x.ClassGroup.Students,
                    CurricularUnitId = (int?)x.CurricularUnitId, UnitName = x.CurricularUnit.Name,
                    Weekday = (int?)null, PreferredShiftId = x.ClassGroup.ShiftId })).ToList();
            var unitIds = links.Select(x => x.CurricularUnitId!.Value).Distinct().ToArray();
            var capabilities = await db.CurricularCapabilities.AsNoTracking()
                .Where(x => unitIds.Contains(x.CurricularUnitId)).OrderBy(x => x.Order).ToListAsync();
            var capabilityIds = capabilities.Select(c => c.Id).ToArray();
            var requirements = (await RequirementQuery(db).AsNoTracking()
                .Where(x => capabilityIds.Contains(x.CurricularCapabilityId)).ToListAsync())
                .ToDictionary(x => x.CurricularCapabilityId);
            var resources = (await db.CurricularUnitResourceRequirements.AsNoTracking()
                .Where(x => unitIds.Contains(x.CurricularUnitId))
                .Select(x => new { x.CurricularUnitId, x.ResourceCatalogItemId, x.ResourceCatalogItem.Name, x.ResourceCatalogItem.Category, x.Quantity }).ToListAsync())
                .ToLookup(x => x.CurricularUnitId);
            var qualifications = await db.TeacherUnitQualifications.AsNoTracking()
                .Where(x => x.TeacherId == teacherId && unitIds.Contains(x.CurricularUnitId))
                .Select(x => new { x.TeacherId, x.CurricularUnitId }).ToListAsync();
            var qualified = qualifications.Select(x => (x.TeacherId, x.CurricularUnitId)).ToHashSet();
            return Results.Ok(links.Select(x => new
            {
                x.ClassGroupId, x.ClassName, x.Students,
                x.CurricularUnitId, x.UnitName,
                x.Weekday, x.PreferredShiftId,
                QualificationWarning = !qualified.Contains((teacherId, x.CurricularUnitId!.Value)),
                Resources = resources[x.CurricularUnitId!.Value].Select(r => new { r.ResourceCatalogItemId, r.Name, r.Category, r.Quantity }),
                Capabilities = capabilities.Where(c => c.CurricularUnitId == x.CurricularUnitId)
                    .Select(c => new { c.Id, c.Description, Requirements = BookingRequirementView(requirements.GetValueOrDefault(c.Id)) })
            }));
        }).RequireAuthorization(policy => policy.RequireRole("Admin", "Professor")).WithTags("Reservas por turno");
    }

    private static object? BookingRequirementView(CapabilityEnvironmentRequirement? requirement) =>
        !EnvironmentCompatibility.HasCriteria(requirement) || requirement is null ? null : new
        {
            requirement.RoomKind, requirement.RequiresProjector, requirement.RequiredComputers, requirement.StudentsPerComputer, requirement.MinRamGb,
            Resources = requirement.Resources.Select(r => new { r.ResourceCatalogItemId, r.Name, Category = r.Type, r.Quantity }),
            Software = requirement.Software.Select(s => new { s.SoftwareId, s.Software.Name, s.RequiredLicenses })
        };

    private static async Task<Dictionary<DateOnly, CalendarDateResult>> CalendarForBooking(
        AppDbContext db, BookingRequest booking)
    {
        var periods = BookingPeriods.Expand(booking);
        var dates = periods.Select(x => DateOnly.FromDateTime(x.Start)).ToArray();
        var classGroup = await db.Classes.AsNoTracking().Include(x => x.Semester)
            .SingleAsync(x => x.Id == booking.ClassGroupId);
        var from = dates.Min();
        var to = dates.Max();
        var events = await EventsFor(db, classGroup.SemesterId, from, to);
        var exceptions = await ExceptionsFor(db, classGroup.Id, from, to);
        var mask = dates.Aggregate(0, (value, day) => value | (1 << (int)day.DayOfWeek));
        var result = AcademicCalendarRules.Preview(classGroup.Semester, from, to, mask,
            classGroup, events, exceptions).Dates.ToDictionary(x => x.Date);
        if (await db.ClassUnitOfferings.AnyAsync(x => x.ClassGroupId == booking.ClassGroupId &&
            x.CurricularUnitId == booking.CurricularUnitId && x.DeliveryMode == UnitDeliveryMode.Ead))
            foreach (var date in dates.Where(x => result[x].CountsAsPresential))
                result[date] = new CalendarDateResult(date, AcademicDayKind.Ead, false, "UC em EAD");
        if (booking.RecurringEadWeekday is int eadDay)
            foreach (var date in dates.Where(x => (int)x.DayOfWeek == eadDay && result[x].CountsAsPresential))
                result[date] = new CalendarDateResult(date, AcademicDayKind.Ead, false,
                    "Dia EAD informado na solicitação");
        return result;
    }

    private static async Task<bool> PedagogicalAssignmentValid(AppDbContext db,
        BookingRequest booking, int shiftId)
    {
        if (await BookingOfferings(db, booking.TeacherId).AnyAsync(x =>
            x.ClassGroupId == booking.ClassGroupId && x.CurricularUnitId == booking.CurricularUnitId &&
            (x.ClassGroup.ShiftId == shiftId || (booking.TurnExceptionConfirmed &&
                booking.Recurrence == BookingRecurrence.Nenhuma)))) return true;
        if (await db.Assignments.AnyAsync(x => x.TeacherId == booking.TeacherId && x.ClassGroupId == booking.ClassGroupId &&
            x.CurricularUnitId == booking.CurricularUnitId && x.EndedAtUtc == null && x.Weekday == null &&
            (x.ClassGroup.ShiftId == shiftId || x.PreferredShiftId == shiftId || booking.TurnExceptionConfirmed))) return true;
        var days = BookingPeriods.Expand(booking).Select(p => (int)p.Start.DayOfWeek).Distinct().ToArray();
        var assigned = await db.Assignments.AsNoTracking()
            .Where(x => x.TeacherId == booking.TeacherId && x.ClassGroupId == booking.ClassGroupId &&
                x.CurricularUnitId == booking.CurricularUnitId &&
                (x.PreferredShiftId == shiftId || (booking.TurnExceptionConfirmed &&
                    booking.Recurrence == BookingRecurrence.Nenhuma)) &&
                x.EndedAtUtc == null && x.Weekday != null)
            .Select(x => x.Weekday!.Value).Distinct().ToListAsync();
        return days.All(assigned.Contains);
    }
}
