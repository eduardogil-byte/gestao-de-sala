using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Endpoints;
using SalaGest.Api.Models;
using SalaGest.Api.Services;
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class TeachingAssignmentTests
{
    [Fact]
    public async Task ClassStudentCountCanBeUpdatedWithoutChangingExistingBookings()
    {
        await using var host = await AssignmentHost.CreateAsync();
        var route = $"/api/classes/{host.ClassId}";
        var update = new ClassUpdate("M1", null, Students: 32);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(route, update)).StatusCode);
        host.AsAdmin();
        foreach (var count in new[] { 0, 501 })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(route, update with { Students = count })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(route, update)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(route, update with { Students = null })).StatusCode);
        var preview = (await host.Client.GetFromJsonAsync<ClassShiftChangePreview>($"{route}/shift-change?shiftId={host.ShiftId}"))!;
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"{route}/shift-change",
            new ClassShiftChangeInput(host.ShiftId, true, preview.PreviewToken, Students: 35))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var group = (await db.Classes.FindAsync(host.ClassId))!;
        Assert.Equal(35, group.Students);
        Assert.Equal(host.ShiftId, group.ShiftId);
        Assert.Equal(25, (await db.Bookings.FindAsync(host.BookingId))!.Students);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ConfirmedShiftChangePreservesAllLinkedData(bool changeCurriculum)
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        int target;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.Classes.FindAsync(host.ClassId))!.ShiftId = host.ShiftId;
            var shift = new SchoolShift { Name = "Tarde", StartsAt = new(13, 0), EndsAt = new(17, 0) };
            db.Shifts.Add(shift); await db.SaveChangesAsync(); target = shift.Id;
        }
        var assignment = (await (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3))
            .Content.ReadFromJsonAsync<AssignmentResponse>())!;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var room = new Room { Name = "Sala", Location = "Bloco", Seats = 30, Desks = 30 };
            db.Occupations.Add(new RoomOccupation { Room = room, ClassGroupId = host.ClassId,
                TeacherId = host.TeacherId, StartsAt = new(2027, 3, 3, 8, 0, 0), EndsAt = new(2027, 3, 3, 12, 0, 0) });
            if (!await db.ClassUnitOfferings.AnyAsync(x => x.ClassGroupId == host.ClassId && x.CurricularUnitId == host.UnitId))
                db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = host.ClassId, CurricularUnitId = host.UnitId, DeliveryMode = UnitDeliveryMode.Presencial });
            db.ScheduleUnitPlans.Add(new ScheduleUnitPlan { ClassGroupId = host.ClassId, CurricularUnitId = host.UnitId,
                Schedule = new Schedule { SemesterId = host.SemesterId, Status = ScheduleStatus.Publicada }, TeacherId = host.TeacherId });
            db.PlanProposals.Add(new PlanProposal { AssignmentId = assignment.Id, Room = room, ShiftId = host.ShiftId,
                SemesterPlan = new SemesterPlan { SemesterId = host.SemesterId }, StartDate = new(2027, 3, 3), EndDate = new(2027, 3, 3) });
            await db.SaveChangesAsync();
        }
        var before = await LinkedShiftSnapshot(host);
        var route = $"/api/classes/{host.ClassId}/shift-change";
        var preview = (await host.Client.GetFromJsonAsync<ClassShiftChangePreview>($"{route}?shiftId={target}"))!;
        Assert.Equal(host.ShiftId, preview.CurrentShiftId);
        Assert.Equal(5, preview.Links.Count);
        Assert.All(preview.Links, link => Assert.Equal(1, link.Count));
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(route,
            new ClassShiftChangeInput(target, false, preview.PreviewToken))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(route,
            new ClassShiftChangeInput(target, true, "invalid"))).StatusCode);
        int? targetModuleId = null;
        if (changeCurriculum)
        {
            using (var scope = host.App.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var module = new CourseModule { CourseId = host.OtherCourseId, Name = "Destino",
                    NormalizedName = "DESTINO", Order = 2 };
                db.CourseModules.Add(module); await db.SaveChangesAsync(); targetModuleId = module.Id;
            }
            var update = new ClassUpdate("Turma atualizada", "T2", target, host.OtherCourseId,
                targetModuleId, true, true, preview.PreviewToken);
            var updateRoute = $"/api/classes/{host.ClassId}";
            foreach (var invalid in new[] {
                update with { CurriculumChangeConfirmed = false },
                update with { ShiftChangeConfirmed = false },
                update with { ShiftPreviewToken = null },
                update with { CourseId = host.CourseId },
                update with { ShiftId = -1 }
            }) Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(updateRoute, invalid)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(updateRoute,
                update with { ShiftPreviewToken = "stale-preview" })).StatusCode);
            host.AsTeacher();
            Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(updateRoute, update)).StatusCode);
            host.AsAdmin();
            using (var scope = host.App.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var unchanged = (await db.Classes.FindAsync(host.ClassId))!;
                Assert.Equal(host.ShiftId, unchanged.ShiftId); Assert.Equal(host.CourseId, unchanged.CourseId);
                Assert.Equal("M1", unchanged.Name); Assert.Null(unchanged.CourseModuleId);
                Assert.Empty(await db.AuditEntries.Where(x => x.Action == "TurnoOficialAlterado").ToListAsync());
            }
            Assert.Equal(before, await LinkedShiftSnapshot(host));
            Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(updateRoute, update)).StatusCode);
        }
        else
            Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(route,
                new { ShiftId = target, Confirmed = true, preview.PreviewToken, Name = "Não salvar", Code = "Não salvar" })).StatusCode);
        Assert.Equal(before, await LinkedShiftSnapshot(host));
        using var check = host.App.Services.CreateScope();
        var verify = check.ServiceProvider.GetRequiredService<AppDbContext>();
        var turma = (await verify.Classes.FindAsync(host.ClassId))!;
        Assert.Equal(target, turma.ShiftId); Assert.Equal(changeCurriculum ? "Turma atualizada" : "M1", turma.Name);
        Assert.Equal(changeCurriculum ? "T2" : null, turma.Code);
        Assert.Equal(targetModuleId, turma.CourseModuleId);
        Assert.Equal(25, turma.Students); Assert.Equal(host.SemesterId, turma.SemesterId);
        Assert.Equal(changeCurriculum ? host.OtherCourseId : host.CourseId, turma.CourseId);
        Assert.Single(await verify.AuditEntries.Where(x => x.Action == "TurnoOficialAlterado").ToListAsync());
    }

    [Fact]
    public async Task ShiftChangeRequiresAdminValidTargetAndFreshPreview()
    {
        await using var host = await AssignmentHost.CreateAsync();
        var route = $"/api/classes/{host.ClassId}/shift-change";
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync($"{route}?shiftId={host.ShiftId}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(route, new ClassShiftChangeInput(host.ShiftId, true, "token"))).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.GetAsync($"{route}?shiftId=99999")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.GetAsync($"/api/classes/99999/shift-change?shiftId={host.ShiftId}")).StatusCode);
        var preview = (await host.Client.GetFromJsonAsync<ClassShiftChangePreview>($"{route}?shiftId={host.ShiftId}"))!;
        Assert.Equal(HttpStatusCode.Created, (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(route,
            new ClassShiftChangeInput(host.ShiftId, true, preview.PreviewToken))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        Assert.Null((await scope.ServiceProvider.GetRequiredService<AppDbContext>().Classes.FindAsync(host.ClassId))!.ShiftId);
    }

    private static async Task<string> LinkedShiftSnapshot(AssignmentHost host)
    {
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return System.Text.Json.JsonSerializer.Serialize(new {
            Assignments = await db.Assignments.AsNoTracking().OrderBy(x => x.Id).ToListAsync(),
            Bookings = await db.Bookings.AsNoTracking().OrderBy(x => x.Id).ToListAsync(),
            Occupations = await db.Occupations.AsNoTracking().OrderBy(x => x.Id).ToListAsync(),
            Plans = await db.ScheduleUnitPlans.AsNoTracking().OrderBy(x => x.Id).ToListAsync(),
            Proposals = await db.PlanProposals.AsNoTracking().OrderBy(x => x.Id).ToListAsync(),
            Offerings = await db.ClassUnitOfferings.AsNoTracking().OrderBy(x => x.ClassGroupId).ThenBy(x => x.CurricularUnitId).ToListAsync()
        });
    }

    [Fact]
    public async Task ClassShiftIsRequiredForNewClassesAndProtectedAfterAssignment()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var create = new ClassCreate(host.SemesterId, "Nova turma", 25, CourseId: host.CourseId, Code: "N1");
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/classes", create)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/classes",
            create with { ShiftId = 99999 })).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/classes",
            create with { ShiftId = host.ShiftId })).StatusCode);
        var classes = await host.Client.GetFromJsonAsync<List<ClassGroup>>("/api/classes");
        Assert.Contains(classes!, c => c.Name == "Nova turma" && c.ShiftId == host.ShiftId);
        Assert.Contains(classes!, c => c.Id == host.ClassId && c.ShiftId == null);
        var newClass = classes!.Single(c => c.Name == "Nova turma");
        int otherShift;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var afternoon = new SchoolShift { Name = "Tarde", StartsAt = new TimeOnly(13, 0), EndsAt = new TimeOnly(17, 0) };
            db.Shifts.Add(afternoon); await db.SaveChangesAsync(); otherShift = afternoon.Id;
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync($"/api/classes/{newClass.Id}",
            new ClassUpdate("Nova turma", "N1", 99999))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"/api/classes/{newClass.Id}",
            new ClassUpdate("Nova turma", "N1", otherShift))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"/api/classes/{newClass.Id}",
            new ClassUpdate("Nova turma", "N1", host.ShiftId))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.CreateAssignment(host.TeacherId, newClass.Id,
            host.UnitId, 3, otherShift)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await host.CreateAssignment(host.TeacherId, newClass.Id, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/classes/{newClass.Id}",
            new ClassUpdate("Nova turma", "N1", otherShift))).StatusCode);
        using var verifyScope = host.App.Services.CreateScope();
        Assert.Equal(host.ShiftId, await verifyScope.ServiceProvider.GetRequiredService<AppDbContext>()
            .Classes.Where(c => c.Id == newClass.Id).Select(c => c.ShiftId).SingleAsync());
    }

    [Fact]
    public async Task MultipleTeachersClassesUnitsAndDaysAreQueryableWithQualificationAlert()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var first = await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        var firstView = await first.Content.ReadFromJsonAsync<AssignmentResponse>();
        Assert.NotNull(firstView);
        Assert.False(firstView.QualificationWarning);
        Assert.Equal(host.SemesterId, firstView.SemesterId);
        Assert.Equal(host.CourseId, firstView.CourseId);

        var second = await host.CreateAssignment(host.OtherTeacherId, host.ClassId, host.OtherUnitId, 4);
        Assert.Equal(HttpStatusCode.Created, second.StatusCode);
        var secondView = await second.Content.ReadFromJsonAsync<AssignmentResponse>();
        Assert.True(secondView!.QualificationWarning);
        Assert.Equal(HttpStatusCode.Created,
            (await host.CreateAssignment(host.TeacherId, host.OtherClassId, host.OtherUnitId, 5)).StatusCode);
        var byClass = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>(
            $"/api/assignments?classGroupId={host.ClassId}");
        Assert.NotNull(byClass);
        Assert.Equal(2, byClass.Count);
        Assert.Contains(byClass, a => a.TeacherId == host.TeacherId && a.Weekday == 3);
        Assert.Contains(byClass, a => a.TeacherId == host.OtherTeacherId && a.Weekday == 4);
        var byTeacher = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>(
            $"/api/assignments?teacherId={host.TeacherId}");
        Assert.Equal(2, byTeacher!.Count);
        var bySemester = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>(
            $"/api/assignments?semesterId={host.SemesterId}");
        Assert.Equal(3, bySemester!.Count);
        var otherSemester = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>(
            $"/api/assignments?semesterId={host.OtherSemesterId}");
        Assert.Empty(otherSemester!);

        host.AsTeacher();
        var own = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>("/api/assignments");
        Assert.Equal(2, own!.Count);
        Assert.All(own, a => Assert.Equal(host.TeacherId, a.TeacherId));
        Assert.Equal(HttpStatusCode.Forbidden,
            (await host.Client.GetAsync($"/api/assignments?teacherId={host.OtherTeacherId}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await host.Client.GetAsync($"/api/assignments/{secondView.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 2)).StatusCode);
    }

    [Fact]
    public async Task InvalidReferencesCourseMismatchDuplicatesAndSlotCollisionsAreRejected()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.CreateAssignment("missing", host.ClassId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.CreateAssignment(host.TeacherId, 99999, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, 99999, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.ForeignUnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 0)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.Client.PostAsJsonAsync("/api/assignments", new
            { ClassGroupId = host.ClassId, TeacherId = host.TeacherId, CurricularUnitId = host.UnitId,
                Weekday = 3, PreferredShiftId = 99999 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.CreateAssignment(host.TeacherId, host.ClassWithoutCourseId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await host.Client.PutAsJsonAsync($"/api/classes/{host.ClassWithoutCourseId}/course",
                new ClassCourseInput(99999))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await host.Client.PutAsJsonAsync($"/api/classes/{host.ClassWithoutCourseId}/course",
                new ClassCourseInput(host.CourseId))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.Client.PutAsJsonAsync($"/api/classes/{host.ClassWithoutCourseId}/course",
                new ClassCourseInput(host.OtherCourseId))).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.CreateAssignment(host.OtherTeacherId, host.ClassId, host.OtherUnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.CreateAssignment(host.TeacherId, host.OtherClassId, host.OtherUnitId, 3)).StatusCode);
    }

    [Fact]
    public async Task UpdateAndEndPreserveExistingBookingsAndHistoricalAssignments()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var created = await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3);
        var item = (await created.Content.ReadFromJsonAsync<AssignmentResponse>())!;
        var updated = await host.Client.PutAsJsonAsync($"/api/assignments/{item.Id}/pedagogical",
            new PedagogicalAssignmentUpdate(host.OtherTeacherId, host.OtherUnitId, 4, host.ShiftId));
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        Assert.True((await updated.Content.ReadFromJsonAsync<AssignmentResponse>())!.QualificationWarning);
        Assert.Equal(HttpStatusCode.NoContent,
            (await host.Client.PostAsync($"/api/assignments/{item.Id}/end", null)).StatusCode);
        var ended = await host.Client.GetFromJsonAsync<AssignmentResponse>($"/api/assignments/{item.Id}");
        Assert.NotNull(ended);
        Assert.NotNull(ended.EndedAtUtc);
        Assert.Empty((await host.Client.GetFromJsonAsync<List<AssignmentResponse>>(
            "/api/assignments?activeOnly=true"))!);
        Assert.Equal(HttpStatusCode.Created,
            (await host.CreateAssignment(host.OtherTeacherId, host.ClassId, host.OtherUnitId, 4)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.True(await db.Assignments.AnyAsync(a => a.Id == item.Id));
        Assert.True(await db.Bookings.AnyAsync(b => b.Id == host.BookingId && b.Status == BookingStatus.Aprovada));
        Assert.True(await db.Users.AnyAsync(u => u.Id == host.TeacherId));
        Assert.True(await db.CurricularUnits.AnyAsync(u => u.Id == host.UnitId));
    }

    [Fact]
    public async Task AssignmentAuditKeepsSequenceAndNotificationsRespectPermissions()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var created = await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3);
        var item = (await created.Content.ReadFromJsonAsync<AssignmentResponse>())!;
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync(
            $"/api/assignments/{item.Id}/pedagogical",
            new PedagogicalAssignmentUpdate(host.OtherTeacherId, host.OtherUnitId, 4, host.ShiftId))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync(
            $"/api/assignments/{item.Id}/pedagogical",
            new PedagogicalAssignmentUpdate(host.OtherTeacherId, host.OtherUnitId, 4, host.ShiftId))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await host.Client.PostAsync($"/api/assignments/{item.Id}/end", null)).StatusCode);
        var history = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/audit/Assignment/{item.Id}");
        Assert.NotNull(history);
        Assert.Equal(new[] { "Criada", "Alterada", "Encerrada" },
            history.Select(row => row.GetProperty("action").GetString()).ToArray());
        Assert.All(history, row => Assert.False(string.IsNullOrWhiteSpace(
            row.GetProperty("actorName").GetString())));
        Assert.Contains(host.TeacherId, history[1].GetProperty("beforeJson").GetString());
        Assert.Contains(host.OtherTeacherId, history[1].GetProperty("afterJson").GetString());
        Assert.DoesNotContain("password", history[1].ToString(), StringComparison.OrdinalIgnoreCase);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(3, await db.AuditEntries.CountAsync(a => a.EntityType == "Assignment" &&
            a.EntityId == item.Id.ToString()));
        Assert.Equal(3, await db.AuditEntries.CountAsync(a => a.EntityType == "Assignment" &&
            a.EntityId == item.Id.ToString() && a.ActorId == "admin"));
        Assert.Equal(2, await db.Notifications.CountAsync(n => n.UserId == host.TeacherId));
        Assert.Equal(2, await db.Notifications.CountAsync(n => n.UserId == host.OtherTeacherId));
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden,
            (await host.Client.GetAsync($"/api/audit/Assignment/{item.Id}")).StatusCode);
    }

    [Fact]
    public async Task PublishedWeeklyClassBlocksChangesAndLegacyAssignmentRemainsReadable()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var item = (await (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3))
            .Content.ReadFromJsonAsync<AssignmentResponse>())!;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var room = new Room { Name = "Sala", Location = "Bloco", Seats = 30, Desks = 30 };
            var schedule = new Schedule { SemesterId = host.SemesterId, Status = ScheduleStatus.Publicada };
            db.WeeklyClasses.Add(new WeeklyClass { Schedule = schedule, AssignmentId = item.Id,
                Weekday = 3, ShiftId = host.ShiftId, Room = room });
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Created,
            (await host.Client.PostAsJsonAsync("/api/assignments", new
            {
                ClassGroupId = host.ClassWithoutCourseId, TeacherId = host.TeacherId,
                DisciplineName = "Disciplina legada", MeetingsPerWeek = 1,
                PreferredShiftId = (int?)null, NeedsProjector = false,
                NeedsTeacherComputer = false, NeedsStudentComputers = false,
                MinTier = HardwareTier.Basico, SoftwareIds = Array.Empty<int>(),
                LessonPlanLink = (string?)null
            })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.Client.PutAsJsonAsync($"/api/assignments/{item.Id}/pedagogical",
                new PedagogicalAssignmentUpdate(host.OtherTeacherId, host.UnitId, 4, host.ShiftId))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await host.Client.PostAsync($"/api/assignments/{item.Id}/end", null)).StatusCode);
        var all = await host.Client.GetFromJsonAsync<List<AssignmentResponse>>("/api/assignments");
        Assert.Contains(all!, a => a.DisciplineName == "Disciplina legada" &&
            a.CurricularUnitId is null && a.IsQualifiedForUnit is null);
    }

    [Fact]
    public async Task ExistingGeneratorUsesAssignedWeekdayAndIgnoresEndedAssignments()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        var item = (await (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3))
            .Content.ReadFromJsonAsync<AssignmentResponse>())!;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Rooms.Add(new Room { Name = "Sala", Location = "Bloco", Seats = 30, Desks = 30,
                Kind = RoomKind.Comum, Active = true });
            db.Availabilities.AddRange(
                new TeacherAvailability { TeacherId = host.TeacherId, Weekday = 2, ShiftId = host.ShiftId },
                new TeacherAvailability { TeacherId = host.TeacherId, Weekday = 3, ShiftId = host.ShiftId });
            await db.SaveChangesAsync();
            var (schedule, error) = await new ScheduleGenerator(db).GenerateAsync(host.SemesterId);
            Assert.Null(error);
            Assert.NotNull(schedule);
            Assert.Single(schedule.WeeklyClasses);
            Assert.Equal(3, schedule.WeeklyClasses[0].Weekday);
            schedule.Status = ScheduleStatus.Arquivada;
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.NoContent,
            (await host.Client.PostAsync($"/api/assignments/{item.Id}/end", null)).StatusCode);
        using var secondScope = host.App.Services.CreateScope();
        var secondDb = secondScope.ServiceProvider.GetRequiredService<AppDbContext>();
        var (_, afterEndError) = await new ScheduleGenerator(secondDb).GenerateAsync(host.SemesterId);
        Assert.Equal("Cadastre pelo menos uma disciplina atribuída a uma turma", afterEndError);
    }

    [Fact]
    public async Task DatabaseRejectsDuplicateAndIncompletePedagogicalSlots()
    {
        await using var host = await AssignmentHost.CreateAsync();
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.Created,
            (await host.CreateAssignment(host.TeacherId, host.ClassId, host.UnitId, 3)).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Assignments.Add(new TeachingAssignment { ClassGroupId = host.ClassId,
                TeacherId = host.TeacherId, CurricularUnitId = host.UnitId,
                DisciplineName = "Desenho", Weekday = 3, PreferredShiftId = host.ShiftId });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Assignments.Add(new TeachingAssignment { ClassGroupId = host.OtherClassId,
                TeacherId = host.TeacherId, CurricularUnitId = host.UnitId,
                  DisciplineName = "Desenho", Weekday = 3 });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
    }

    private sealed class AssignmentHost : IAsyncDisposable
    {
        private readonly SqliteConnection connection;
        public WebApplication App { get; }
        public HttpClient Client { get; }
        public string TeacherId { get; private set; } = "";
        public string OtherTeacherId { get; private set; } = "";
        public int CourseId { get; private set; }
        public int OtherCourseId { get; private set; }
        public int ClassId { get; private set; }
        public int OtherClassId { get; private set; }
        public int ClassWithoutCourseId { get; private set; }
        public int SemesterId { get; private set; }
        public int OtherSemesterId { get; private set; }
        public int UnitId { get; private set; }
        public int OtherUnitId { get; private set; }
        public int ForeignUnitId { get; private set; }
        public int ShiftId { get; private set; }
        public int BookingId { get; private set; }

        private AssignmentHost(WebApplication app, SqliteConnection connection)
        {
            App = app;
            this.connection = connection;
            Client = app.GetTestClient();
        }

        public static async Task<AssignmentHost> CreateAsync()
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlite(connection));
            builder.Services.AddIdentityCore<AppUser>()
                .AddRoles<IdentityRole>().AddEntityFrameworkStores<AppDbContext>().AddSignInManager();
            builder.Services.AddAuthentication("Test")
                .AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>("Test", _ => { });
            builder.Services.AddAuthorization(o => o.AddPolicy("Admin", p => p.RequireRole("Admin")));
            var app = builder.Build();
            app.UseAuthentication();
            app.UseAuthorization();
            app.MapSalaGestEndpoints();
            await app.StartAsync();
            var host = new AssignmentHost(app, connection);
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole>>();
            await roles.CreateAsync(new IdentityRole("Professor"));
            await roles.CreateAsync(new IdentityRole("Admin"));
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var teacher = new AppUser { UserName = "teacher", DisplayName = "João" };
            var other = new AppUser { UserName = "other", DisplayName = "Pedro" };
            Assert.True((await users.CreateAsync(teacher)).Succeeded);
            Assert.True((await users.CreateAsync(other)).Succeeded);
            Assert.True((await users.AddToRoleAsync(teacher, "Professor")).Succeeded);
            Assert.True((await users.AddToRoleAsync(other, "Professor")).Succeeded);
            host.TeacherId = teacher.Id;
            host.OtherTeacherId = other.Id;

            var course = new Course { Code = "C1", NormalizedCode = "C1", Name = "Mecânica", NormalizedName = "MECANICA" };
            var otherCourse = new Course { Code = "C2", NormalizedCode = "C2", Name = "Elétrica", NormalizedName = "ELETRICA" };
            var module = new CourseModule { Course = course, Name = "Módulo", NormalizedName = "MODULO", Order = 1 };
            var foreignModule = new CourseModule { Course = otherCourse, Name = "Outro", NormalizedName = "OUTRO", Order = 1 };
            var unit = new CurricularUnit { CourseModule = module, Code = "U1", NormalizedCode = "U1",
                Name = "Desenho", NormalizedName = "DESENHO" };
            var otherUnit = new CurricularUnit { CourseModule = module, Code = "U2", NormalizedCode = "U2",
                Name = "Metrologia", NormalizedName = "METROLOGIA" };
            var foreignUnit = new CurricularUnit { CourseModule = foreignModule, Code = "U3", NormalizedCode = "U3",
                Name = "Circuitos", NormalizedName = "CIRCUITOS" };
            var semester = new Semester { Name = "2027.1", StartDate = new DateOnly(2027, 1, 1),
                EndDate = new DateOnly(2027, 6, 30) };
            var otherSemester = new Semester { Name = "2027.2", StartDate = new DateOnly(2027, 7, 1),
                EndDate = new DateOnly(2027, 12, 31) };
            var classGroup = new ClassGroup { Name = "M1", Students = 25, Course = course, Semester = semester };
            var otherClass = new ClassGroup { Name = "M2", Students = 20, Course = course, Semester = semester };
            var classWithoutCourse = new ClassGroup { Name = "Legada", Students = 18, Semester = semester };
            var shift = new SchoolShift { Name = "Manhã", StartsAt = new TimeOnly(8, 0), EndsAt = new TimeOnly(12, 0) };
            db.CurricularUnits.AddRange(unit, otherUnit, foreignUnit);
            db.Classes.AddRange(classGroup, otherClass, classWithoutCourse);
            db.Semesters.Add(otherSemester);
            db.Shifts.Add(shift);
            await db.SaveChangesAsync();
            db.TeacherUnitQualifications.Add(new TeacherUnitQualification { TeacherId = teacher.Id, CurricularUnitId = unit.Id });
            var booking = new BookingRequest { TeacherId = teacher.Id, ClassGroupId = classGroup.Id,
                StartsAt = new DateTime(2027, 3, 3, 8, 0, 0), EndsAt = new DateTime(2027, 3, 3, 12, 0, 0),
                Students = 25, Reason = "Reserva anterior", Status = BookingStatus.Aprovada };
            db.Bookings.Add(booking);
            await db.SaveChangesAsync();
            host.CourseId = course.Id; host.OtherCourseId = otherCourse.Id;
            host.ClassId = classGroup.Id; host.OtherClassId = otherClass.Id;
            host.ClassWithoutCourseId = classWithoutCourse.Id;
            host.SemesterId = semester.Id; host.OtherSemesterId = otherSemester.Id;
            host.UnitId = unit.Id; host.OtherUnitId = otherUnit.Id;
            host.ForeignUnitId = foreignUnit.Id; host.ShiftId = shift.Id;
            host.BookingId = booking.Id;
            return host;
        }

        public Task<HttpResponseMessage> CreateAssignment(string teacherId, int classId, int unitId, int weekday, int? shiftId = null) =>
            Client.PostAsJsonAsync("/api/assignments", new
            { ClassGroupId = classId, TeacherId = teacherId, CurricularUnitId = unitId,
                Weekday = weekday, PreferredShiftId = shiftId ?? ShiftId });

        public void AsAdmin() => SetIdentity("admin", "Admin");
        public void AsTeacher() => SetIdentity(TeacherId, "Professor");
        private void SetIdentity(string id, string role)
        {
            Client.DefaultRequestHeaders.Remove("X-Test-User");
            Client.DefaultRequestHeaders.Remove("X-Test-Role");
            Client.DefaultRequestHeaders.Add("X-Test-User", id);
            Client.DefaultRequestHeaders.Add("X-Test-Role", role);
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await App.DisposeAsync();
            await connection.DisposeAsync();
        }
    }

    private sealed class HeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger, UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-User", out var id) ||
                !Request.Headers.TryGetValue("X-Test-Role", out var role))
                return Task.FromResult(AuthenticateResult.NoResult());
            var claims = new[] { new Claim(ClaimTypes.NameIdentifier, id.ToString()),
                new Claim(ClaimTypes.Role, role.ToString()) };
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(
                new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme.Name)), Scheme.Name)));
        }
    }
}
