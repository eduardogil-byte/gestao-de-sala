using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private static void MapClassUnitOfferings(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/classes/{id:int}/units", async (int id, AppDbContext db,
            System.Security.Claims.ClaimsPrincipal current) =>
        {
            var classGroup = await db.Classes.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
            if (classGroup is null) return Results.NotFound();
            var units = await db.ClassUnitOfferings.AsNoTracking()
                .Where(x => x.ClassGroupId == id).OrderBy(x => x.CurricularUnit.Code)
                .Select(x => new
                {
                    x.CurricularUnitId, x.CurricularUnit.Code, x.CurricularUnit.Name,
                    x.CurricularUnit.CourseModuleId,
                    x.CurricularUnit.PlannedHours, x.DeliveryMode, x.EadScheduleMode,
                    TeacherId = db.Assignments.Where(a => a.ClassGroupId == id &&
                        a.CurricularUnitId == x.CurricularUnitId && a.EndedAtUtc == null)
                        .OrderBy(a => a.Id).Select(a => a.TeacherId).FirstOrDefault() ?? x.TeacherId,
                    QualificationWarning = x.TeacherId != null && !db.TeacherUnitQualifications.Any(q => q.TeacherId == x.TeacherId && q.CurricularUnitId == x.CurricularUnitId),
                    Resources = x.CurricularUnit.ResourceRequirements.Select(r => new
                    { r.ResourceCatalogItemId, r.ResourceCatalogItem.Name,
                        Category = r.ResourceCatalogItem.Category, r.Quantity }).ToList()
                }).ToListAsync();
            var currentUnits = units.Where(x => x.CourseModuleId == classGroup.CourseModuleId).ToList();
            var previousUnits = units.Where(x => x.CourseModuleId != classGroup.CourseModuleId).ToList();
            var availableUnits = current.IsInRole("Admin")
                ? await ActiveUnitsForClass(db, classGroup).Where(unit => !db.ClassUnitOfferings
                        .Any(offer => offer.ClassGroupId == id && offer.CurricularUnitId == unit.Id))
                    .OrderBy(unit => unit.Name).Select(unit => new { CurricularUnitId = unit.Id, unit.Code, unit.Name }).ToListAsync()
                : null;
            return Results.Ok(new
            {
                classGroup.Id, classGroup.CourseId, classGroup.CourseModuleId,
                LegacyWithoutModule = classGroup.CourseModuleId is null,
                Links = current.IsInRole("Admin") ? new
                {
                    Assignments = await db.Assignments.CountAsync(x => x.ClassGroupId == id),
                    Bookings = await db.Bookings.CountAsync(x => x.ClassGroupId == id),
                    Occupations = await db.Occupations.CountAsync(x => x.ClassGroupId == id),
                    Plans = await db.ScheduleUnitPlans.CountAsync(x => x.ClassGroupId == id)
                } : null,
                PreviousUnits = previousUnits.Select(x => new { x.CurricularUnitId, x.Code, x.Name }),
                AvailableUnits = availableUnits,
                Units = currentUnits.Select(x => new
                {
                    x.CurricularUnitId, x.Code, x.Name, x.PlannedHours, x.DeliveryMode,
                    x.EadScheduleMode, x.Resources, x.QualificationWarning,
                    x.TeacherId
                }),
                PresentialHours = currentUnits.Where(x => x.DeliveryMode == UnitDeliveryMode.Presencial)
                    .Sum(x => x.PlannedHours ?? 0),
                EadHours = currentUnits.Where(x => x.DeliveryMode == UnitDeliveryMode.Ead)
                    .Sum(x => x.PlannedHours ?? 0),
                UnitsWithoutHours = currentUnits.Count(x => x.PlannedHours is null)
            });
        }).RequireAuthorization();

        app.MapPost("/api/classes/{id:int}/units/{unitId:int}",
            async (int id, int unitId, AppDbContext db, System.Security.Claims.ClaimsPrincipal current) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var classGroup = await db.Classes.FindAsync(id);
            if (classGroup is null) return Results.NotFound();
            if (!await ActiveUnitsForClass(db, classGroup).AnyAsync(unit => unit.Id == unitId))
                return Error("Selecione uma UC ativa do curso e módulo da turma.");
            if (await db.ClassUnitOfferings.AnyAsync(offer => offer.ClassGroupId == id && offer.CurricularUnitId == unitId))
                return Results.NoContent();

            var offering = new ClassUnitOffering { ClassGroupId = id, CurricularUnitId = unitId, DeliveryMode = UnitDeliveryMode.Presencial };
            db.ClassUnitOfferings.Add(offering);
            AuditTrail.Add(db, "ClassUnitOffering", $"{id}:{unitId}", "UC adicionada à turma", UserId(current),
                null, new { offering.ClassGroupId, offering.CurricularUnitId, offering.DeliveryMode });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        app.MapDelete("/api/classes/{id:int}/units/{unitId:int}",
            async (int id, int unitId, AppDbContext db, System.Security.Claims.ClaimsPrincipal current) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var offering = await db.ClassUnitOfferings.FirstOrDefaultAsync(x => x.ClassGroupId == id &&
                x.CurricularUnitId == unitId && x.ClassGroup.CourseModuleId == x.CurricularUnit.CourseModuleId &&
                x.ClassGroup.CourseId == x.CurricularUnit.CourseModule.CourseId);
            if (offering is null) return Results.NotFound();

            var assignments = db.Assignments.Where(x => x.ClassGroupId == id && x.CurricularUnitId == unitId);
            var assignmentIds = assignments.Select(x => x.Id);
            if (await db.Bookings.AnyAsync(x => x.ClassGroupId == id && x.CurricularUnitId == unitId) ||
                await db.ScheduleUnitPlans.AnyAsync(x => x.ClassGroupId == id && x.CurricularUnitId == unitId) ||
                await db.WeeklyClasses.AnyAsync(x => assignmentIds.Contains(x.AssignmentId)) ||
                await db.PlanProposals.AnyAsync(x => assignmentIds.Contains(x.AssignmentId)))
                return Results.Conflict(new ApiError("Esta UC tem reservas ou planejamentos vinculados à turma e não pode ser retirada."));

            var activeAssignments = await assignments.Where(x => x.EndedAtUtc == null).ToListAsync();
            var endedAt = DateTime.UtcNow;
            foreach (var assignment in activeAssignments) assignment.EndedAtUtc = endedAt;
            db.ClassUnitOfferings.Remove(offering);
            AuditTrail.Add(db, "ClassUnitOffering", $"{id}:{unitId}", "UC retirada da turma", UserId(current),
                new { offering.ClassGroupId, offering.CurricularUnitId, offering.DeliveryMode, offering.EadScheduleMode,
                    offering.TeacherId, EndedAssignmentIds = activeAssignments.Select(x => x.Id).ToArray() }, null);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        app.MapGet("/api/classes/{id:int}/units/{unitId:int}/eligible-teachers",
            async (int id, int unitId, AppDbContext db) =>
        {
            var offering = await db.ClassUnitOfferings.AsNoTracking()
                .Where(x => x.ClassGroupId == id && x.CurricularUnitId == unitId &&
                    x.ClassGroup.CourseModuleId == x.CurricularUnit.CourseModuleId)
                .Select(x => new { CourseId = x.ClassGroup.CourseId,
                    UnitCourseId = x.CurricularUnit.CourseModule.CourseId }).FirstOrDefaultAsync();
            if (offering is null || offering.CourseId != offering.UnitCourseId) return Results.NotFound();
            var teachers = await db.Users.AsNoTracking()
                .Where(x => db.UserRoles.Any(role => role.UserId == x.Id &&
                    db.Roles.Any(r => r.Id == role.RoleId && r.Name == "Professor")))
                .OrderBy(x => x.DisplayName)
                .Select(x => new { TeacherId = x.Id, x.DisplayName,
                    QualificationWarning = !db.TeacherUnitQualifications.Any(q => q.TeacherId == x.Id && q.CurricularUnitId == unitId) })
                .ToListAsync();
            return Results.Ok(teachers);
        }).RequireAuthorization("Admin");

        app.MapPut("/api/classes/{id:int}/units/{unitId:int}/teacher",
            async (int id, int unitId, ClassUnitTeacherInput input, AppDbContext db,
                Microsoft.AspNetCore.Identity.UserManager<AppUser> users,
                System.Security.Claims.ClaimsPrincipal current) =>
        {
            if (string.IsNullOrWhiteSpace(input.TeacherId)) return Error("Selecione um instrutor");
            var offering = await db.ClassUnitOfferings.Include(x => x.ClassGroup)
                .Include(x => x.CurricularUnit).ThenInclude(x => x.CourseModule)
                .FirstOrDefaultAsync(x => x.ClassGroupId == id && x.CurricularUnitId == unitId);
            if (offering is null) return Results.NotFound();
            if (offering.ClassGroup.CourseModuleId != offering.CurricularUnit.CourseModuleId ||
                offering.ClassGroup.CourseId != offering.CurricularUnit.CourseModule.CourseId)
                return Error("A UC não pertence ao curso e módulo da turma");
            if (await FindTeacher(users, input.TeacherId) is null) return Error("Instrutor não encontrado");
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var previous = offering.TeacherId;
            await SetOfferingTeacher(db, offering, input.TeacherId);
            AuditTrail.Add(db, "ClassUnitOffering", $"{id}:{unitId}", "Instrutor atribuído", UserId(current),
                new { TeacherId = previous }, new { offering.TeacherId });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        app.MapPut("/api/classes/{id:int}/units/teachers", async (int id, ClassUnitTeachersInput input, AppDbContext db,
            Microsoft.AspNetCore.Identity.UserManager<AppUser> users, System.Security.Claims.ClaimsPrincipal current) =>
        {
            if (input.UnitIds is null || input.UnitIds.Length == 0 || input.UnitIds.Distinct().Count() != input.UnitIds.Length ||
                string.IsNullOrWhiteSpace(input.TeacherId)) return Error("Selecione as UCs e o instrutor.");
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            if (await FindTeacher(users, input.TeacherId) is null) return Error("Instrutor não encontrado");
            var offerings = await db.ClassUnitOfferings.Include(x => x.ClassGroup).Include(x => x.CurricularUnit).ThenInclude(x => x.CourseModule)
                .Where(x => x.ClassGroupId == id && input.UnitIds.Contains(x.CurricularUnitId)).ToListAsync();
            if (offerings.Count != input.UnitIds.Length || offerings.Any(x => x.ClassGroup.CourseModuleId != x.CurricularUnit.CourseModuleId ||
                x.ClassGroup.CourseId != x.CurricularUnit.CourseModule.CourseId)) return Error("Selecione somente UCs do módulo atual da turma.");
            foreach (var offering in offerings)
            {
                var previous = offering.TeacherId;
                await SetOfferingTeacher(db, offering, input.TeacherId);
                AuditTrail.Add(db, "ClassUnitOffering", $"{id}:{offering.CurricularUnitId}", "Instrutor atribuído", UserId(current),
                    new { TeacherId = previous }, new { offering.TeacherId });
            }
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        app.MapPut("/api/classes/{id:int}/units/{unitId:int}/delivery-mode",
            async (int id, int unitId, ClassUnitOfferingInput input, AppDbContext db,
                System.Security.Claims.ClaimsPrincipal current) =>
        {
            if (input.CurricularUnitId != unitId || !Enum.IsDefined(input.DeliveryMode) ||
                (input.DeliveryMode == UnitDeliveryMode.Ead && (input.EadScheduleMode is null || !Enum.IsDefined(input.EadScheduleMode.Value))) ||
                (input.DeliveryMode == UnitDeliveryMode.Presencial && input.EadScheduleMode is not null))
                return Error("Selecione uma modalidade válida.");
            var offering = await db.ClassUnitOfferings.Include(o => o.ClassGroup)
                .Include(o => o.CurricularUnit).FirstOrDefaultAsync(o => o.ClassGroupId == id && o.CurricularUnitId == unitId);
            if (offering is null) return Results.NotFound();
            if (offering.ClassGroup.CourseModuleId != offering.CurricularUnit.CourseModuleId)
                return Error("A UC não pertence ao módulo atual da turma.");
            var before = new { offering.DeliveryMode, offering.EadScheduleMode };
            offering.DeliveryMode = input.DeliveryMode; offering.EadScheduleMode = input.EadScheduleMode;
            AuditTrail.Add(db, "ClassUnitOffering", $"{id}:{unitId}", "Modalidade alterada", UserId(current),
                before, new { offering.DeliveryMode, offering.EadScheduleMode, ExistingOccupationsPreserved = true });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");
    }
    private static IQueryable<CurricularUnit> ActiveUnitsForClass(AppDbContext db, ClassGroup classGroup) =>
        db.CurricularUnits.AsNoTracking().Where(unit => unit.CourseModuleId == classGroup.CourseModuleId &&
            unit.CourseModule.CourseId == classGroup.CourseId && !unit.IsDeleted && !unit.CourseModule.IsDeleted &&
            !unit.CourseModule.Course.IsDeleted);

    private static async Task SetOfferingTeacher(AppDbContext db, ClassUnitOffering offering, string teacherId)
    {
        var active = await db.Assignments.Where(a => a.ClassGroupId == offering.ClassGroupId &&
            a.CurricularUnitId == offering.CurricularUnitId && a.EndedAtUtc == null).ToListAsync();
        foreach (var previous in active.Where(a => a.TeacherId != teacherId))
            previous.EndedAtUtc = DateTime.UtcNow;
        if (!active.Any(a => a.TeacherId == teacherId))
            db.Assignments.Add(new TeachingAssignment { ClassGroup = offering.ClassGroup,
                CurricularUnitId = offering.CurricularUnitId, TeacherId = teacherId,
                DisciplineName = await db.CurricularUnits.Where(u => u.Id == offering.CurricularUnitId).Select(u => u.Name).SingleAsync(),
                PreferredShiftId = offering.ClassGroup.ShiftId, MeetingsPerWeek = 1 });
        offering.TeacherId = teacherId;
    }

}
