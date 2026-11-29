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
        var assignments = await db.Assignments.AsNoTracking().Include(a => a.Software)
            .Where(a => a.TeacherId == booking.TeacherId && a.ClassGroupId == booking.ClassGroupId &&
                a.CurricularUnitId == booking.CurricularUnitId && a.EndedAtUtc == null).ToListAsync();
        if (booking.ClassGroupId is int classId)
            booking.Students = await db.Classes.Where(c => c.Id == classId).Select(c => c.Students).SingleAsync();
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
        return EnvironmentCompatibility.Evaluate(requirement, room, booking.Students, date,
            unitResources: resources, additional: need, additionalSoftwareNames: softwareNames,
            requireConfiguredCriteria: false, bookingResources: booking.Resources);
    }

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
                .Select(x => new { x.CurricularUnitId, x.ResourceCatalogItem.Name, x.Quantity }).ToListAsync())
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
                Resources = resources[x.CurricularUnitId!.Value].Select(r => new { r.Name, r.Quantity }),
                Capabilities = capabilities.Where(c => c.CurricularUnitId == x.CurricularUnitId)
                    .Select(c => new { c.Id, c.Description, Requirements = BookingRequirementView(requirements.GetValueOrDefault(c.Id)) })
            }));
        }).RequireAuthorization(policy => policy.RequireRole("Admin", "Professor")).WithTags("Reservas por turno");
    }

    private static object? BookingRequirementView(CapabilityEnvironmentRequirement? requirement) =>
        !EnvironmentCompatibility.HasCriteria(requirement) || requirement is null ? null : new
        {
            requirement.RoomKind, requirement.RequiresProjector, requirement.RequiredComputers, requirement.MinRamGb,
            Resources = requirement.Resources.Select(r => new { r.Name, r.Quantity }),
            Software = requirement.Software.Select(s => new { s.Software.Name, s.RequiredLicenses })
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
