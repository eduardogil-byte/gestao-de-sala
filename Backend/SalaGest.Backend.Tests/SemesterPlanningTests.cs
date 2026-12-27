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
using SalaGest.Api.Data;
using SalaGest.Api.Endpoints;
using SalaGest.Api.Models;
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class SemesterPlanningTests
{
    [Fact]
    public async Task PersonalDraftIsPrivateAndSubmissionGroupsReviewNotifications()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var planId = await host.CreatePlan();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Roles.Add(new IdentityRole { Id = "review-admin", Name = "Admin", NormalizedName = "ADMIN" });
            db.UserRoles.Add(new IdentityUserRole<string> { RoleId = "review-admin", UserId = "admin" });
            await db.SaveChangesAsync();
        }
        var route = $"/api/semester-plans/{planId}";
        var form = new { startDate = "2027-03-01", weekdaysMask = 8, lines = new[] {
            new { capabilityId = capabilities[0], hours = 4, roomId = (int?)null, startDate = "2027-03-03" },
            new { capabilityId = capabilities[1], hours = 0, roomId = (int?)null, startDate = "2027-03-10" } } };
        host.AsTeacher();
        var response = await host.Client.PostAsJsonAsync($"{route}/drafts", new { assignmentId = host.AssignmentId, form });
        response.EnsureSuccessStatusCode();
        var saved = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        var draftId = saved.GetProperty("id").GetInt32();
        var version = saved.GetProperty("version").GetInt32();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(route);
        Assert.Equal(2, detail.GetProperty("drafts")[0].GetProperty("form").GetProperty("lines").GetArrayLength());
        Assert.Equal(0, detail.GetProperty("proposals").GetArrayLength());
        host.AsAdmin();
        Assert.Equal(0, (await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(route)).GetProperty("drafts").GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PostAsJsonAsync($"{route}/drafts", new { assignmentId = host.AssignmentId, form, draftId, version })).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"{route}/drafts", new { assignmentId = host.AssignmentId, form, draftId, version = 0 })).StatusCode);
        object Submission(int capabilityId, string date, int? personalDraftId = null) => new {
            assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8, submit = true,
            draftId = personalDraftId, draftVersion = personalDraftId is null ? (int?)null : version,
            lines = new[] { new { capabilityId, hours = 4, roomId = host.RoomId, dates = new[] { date } } } };
        (await host.Client.PostAsJsonAsync($"{route}/prepared", Submission(capabilities[0], "2027-03-03", draftId))).EnsureSuccessStatusCode();
        (await host.Client.PostAsJsonAsync($"{route}/prepared", Submission(capabilities[1], "2027-03-10"))).EnsureSuccessStatusCode();
        detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(route);
        Assert.Equal(0, detail.GetProperty("drafts").GetArrayLength());
        Assert.Equal(2, detail.GetProperty("proposals").GetArrayLength());
        host.AsAdmin();
        var notifications = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/notifications");
        var notification = Assert.Single(notifications.EnumerateArray());
        Assert.Equal("PlanReview", notification.GetProperty("relatedType").GetString());
        Assert.Equal(host.SemesterId, notification.GetProperty("relatedSemesterId").GetInt32());
        Assert.Contains("2 capacidades", notification.GetProperty("message").GetString());
    }

    [Fact]
    public async Task InstructorDraftIsHiddenFromAdminUntilSubmitted()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.CreatePlan();
        host.AsTeacher();
        var proposalId = await host.CreateProposal(planId);

        async Task AssertVisibility(int count)
        {
            var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{planId}");
            Assert.Equal(count, detail.GetProperty("proposals").GetArrayLength());
            var plans = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
                $"/api/semester-plans?semesterId={host.SemesterId}");
            Assert.Equal(count, Assert.Single(plans!).GetProperty("proposalCount").GetInt32());
            var history = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
                $"/api/semester-plans/{planId}/history");
            Assert.Equal(count > 0, history!.Any(entry => entry.GetProperty("entityType").GetString() == "PlanProposal" &&
                entry.GetProperty("entityId").GetString() == proposalId.ToString()));
        }

        await AssertVisibility(1);
        host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync($"/api/semester-plans/{planId}")).StatusCode);
        host.AsAdmin();
        await AssertVisibility(0);
        var roomDetails = $"/api/semester-plans/{planId}/proposals/{proposalId}/room-details";
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.GetAsync(roomDetails)).StatusCode);
        host.AsTeacher();
        (await host.Client.PostAsync($"/api/semester-plans/{planId}/proposals/{proposalId}/submit", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(roomDetails)).StatusCode);
        host.AsAdmin();
        await AssertVisibility(1);
        var inspection = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(roomDetails);
        Assert.Equal(host.RoomId, inspection.GetProperty("room").GetProperty("id").GetInt32());
        Assert.Equal("2027-03-01", inspection.GetProperty("dates")[0].GetString());

        // Administrators can still see drafts they create themselves.
        var ownDraftId = await host.CreateProposal(planId);
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{planId}");
        Assert.Contains(detail.GetProperty("proposals").EnumerateArray(), item => item.GetProperty("id").GetInt32() == ownDraftId);
    }

    [Fact]
    public async Task PublicationWarningShowsWorkloadForTheClassAndUnitWithoutBlocking()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan();
        host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared",
            PreparedInput(host, capabilities, "2027-03-01"))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var assignment = await db.Assignments.Include(item => item.CurricularUnit).SingleAsync(item => item.Id == host.AssignmentId);
            assignment.CurricularUnit!.PlannedHours = 120;
            await db.SaveChangesAsync();
        }
        var preview = await host.Preview(plan);
        var warning = Assert.Single(preview.GetProperty("workloadWarnings").EnumerateArray());
        Assert.Equal(12m, warning.GetProperty("publishedHours").GetDecimal());
        Assert.Equal(120m, warning.GetProperty("expectedHours").GetDecimal());
        Assert.Contains("12 de 120 h após publicar", Assert.Single(preview.GetProperty("warnings").EnumerateArray()).GetString());
        Assert.True(preview.GetProperty("allowed").GetBoolean());
    }

    [Fact]
    public async Task PublicationUsesOnlyTheApprovedSelectionFromItsPreview()
    {
        await using var host = await Host.CreateAsync();
        var plan = await host.ApprovedPlan();
        var first = (await host.Preview(plan)).GetProperty("checks")[0].GetProperty("proposalId").GetInt32();
        var path = $"/api/semester-plans/{plan}";
        host.AsTeacher();
        var create = await host.Client.PostAsJsonAsync($"{path}/proposals", new {
            host.AssignmentId, host.RoomId, host.ShiftId, startDate = "2027-03-08", endDate = "2027-03-08" });
        create.EnsureSuccessStatusCode();
        var second = (await create.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();

        host.AsAdmin();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"{path}/publish-preview",
            new { proposalIds = new[] { second } })).StatusCode);
        host.AsTeacher();
        (await host.Client.PostAsync($"{path}/proposals/{second}/submit", null)).EnsureSuccessStatusCode();
        host.AsAdmin();
        (await host.Client.PostAsJsonAsync($"{path}/proposals/{second}/decision?decision=approve", new { })).EnsureSuccessStatusCode();

        var response = await host.Client.PostAsJsonAsync($"{path}/publish-preview", new { proposalIds = new[] { first } });
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(first, Assert.Single(preview.GetProperty("checks").EnumerateArray()).GetProperty("proposalId").GetInt32());

        Task<HttpResponseMessage> PublishSelection(int proposalId) => host.Client.PostAsJsonAsync($"{path}/publish", new {
            confirm = true, expectedRevision = preview.GetProperty("revision").GetInt32(),
            expectedSignature = preview.GetProperty("signature").GetString(), proposalIds = new[] { proposalId } });
        Assert.Equal(HttpStatusCode.Conflict, (await PublishSelection(second)).StatusCode);
        (await PublishSelection(first)).EnsureSuccessStatusCode();

        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(PlanProposalStatus.Publicada, (await db.PlanProposals.FindAsync(first))!.Status);
        Assert.Equal(PlanProposalStatus.Aprovada, (await db.PlanProposals.FindAsync(second))!.Status);
        Assert.Equal(first, (await db.Occupations.SingleAsync()).PlanProposalId);
    }

    [Fact]
    public async Task EmptyPlanHistoryIsAvailableOnlyToLinkedInstructor()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.CreatePlan();
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync($"/api/semester-plans/{planId}/history")).StatusCode);
        host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync($"/api/semester-plans/{planId}/history")).StatusCode);
    }

    [Fact]
    public async Task FlexibleResponsibilityPlansOnlyTeachingDates()
    {
        await using var host = await Host.CreateAsync();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.Assignments.FindAsync(host.AssignmentId))!.Weekday = null;
            db.AcademicCalendarEvents.Add(new AcademicCalendarEvent { SemesterId = host.SemesterId,
                StartDate = new(2027, 3, 8), EndDate = new(2027, 3, 8), Kind = AcademicDayKind.Holiday, Description = "Feriado" });
            await db.SaveChangesAsync();
        }
        var planId = await host.CreatePlan(); host.AsTeacher();
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{planId}/proposals",
            new { assignmentId = host.AssignmentId, roomId = host.RoomId, shiftId = host.ShiftId,
                startDate = "2027-03-01", endDate = "2027-03-15" });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync($"/api/semester-plans/{planId}/proposals/{id}/submit", null)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/decision?decision=approve", new { })).StatusCode);
        var preview = await host.Preview(planId);
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(2, preview.GetProperty("toCreate").GetInt32());
        Assert.Equal(HttpStatusCode.OK, (await host.Publish(planId, preview)).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(new[] { 1, 15 }, (await context.Occupations.OrderBy(o => o.StartsAt).ToListAsync()).Select(o => o.StartsAt.Day));
    }

    [Fact]
    public async Task TeacherSubmitsAdminApprovesAndPublicationCreatesExactlyOneOccupation()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.CreatePlan();
        host.AsTeacher();
        var proposalId = await host.CreateProposal(planId);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{proposalId}/submit", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{proposalId}/decision?decision=approve", new { })).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{proposalId}/decision?decision=approve", new { })).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Occupations.ToListAsync());
        var preview = await host.Preview(planId);
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(1, preview.GetProperty("toCreate").GetInt32());
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Publish(planId, preview)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.OK, (await host.Publish(planId, preview)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(planId, preview)).StatusCode);
        var occupation = Assert.Single(await db.Occupations.AsNoTracking().ToListAsync());
        Assert.Equal(proposalId, occupation.PlanProposalId);
        Assert.Equal(host.RoomId, occupation.RoomId);
        Assert.Equal(new DateTime(2027, 3, 1, 8, 0, 0), occupation.StartsAt);
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.RelatedType == "SemesterPlan"));
        Assert.Equal(1, await db.AuditEntries.CountAsync(a => a.EntityType == "SemesterPlan" && a.Action == "Publicada"));
        var agenda = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            "/api/agenda?from=2027-03-01T00:00:00&to=2027-03-02T00:00:00");
        Assert.Equal("Planning", Assert.Single(agenda!).GetProperty("source").GetString());
    }

    [Fact]
    public async Task ConfirmedDailyBookingAfterPreviewBlocksPublicationWithoutChangingBooking()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.ApprovedPlan();
        var preview = await host.Preview(planId);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var booking = new BookingRequest { TeacherId = "other", StartsAt = new(2027, 3, 1, 8, 0, 0),
            EndsAt = new(2027, 3, 1, 12, 0, 0), Students = 1, Reason = "Reserva direta",
            Status = BookingStatus.Aprovada, ApprovedRoomId = host.RoomId };
        db.Bookings.Add(booking);
        await db.SaveChangesAsync();
        db.Occupations.Add(new RoomOccupation { RoomId = host.RoomId, BookingRequestId = booking.Id,
            TeacherId = "other", StartsAt = booking.StartsAt, EndsAt = booking.EndsAt,
            Kind = OccupationKind.Avulsa });
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(planId, preview)).StatusCode);
        var occupation = Assert.Single(await db.Occupations.AsNoTracking().ToListAsync());
        Assert.Null(occupation.PlanProposalId);
        Assert.Equal(booking.Id, occupation.BookingRequestId);
        var conflict = (await host.Preview(planId)).GetProperty("blockDetails")[0];
        Assert.Equal("booking", conflict.GetProperty("kind").GetString());
        Assert.Equal("other", conflict.GetProperty("teacherId").GetString());
        Assert.Equal("2027-03-01", conflict.GetProperty("date").GetString());
        Assert.False((await db.SemesterPlans.AsNoTracking().SingleAsync()).Published);
        Assert.False(await db.Notifications.AnyAsync(n => n.RelatedType == "SemesterPlan"));
    }

    [Fact]
    public async Task OtherTeacherCannotCreateProposalAndRevisionInvalidatesPreview()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.CreatePlan();
        host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals", host.Input())).StatusCode);
        host.AsTeacher();
        var id = await host.CreateProposal(planId);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/submit", null)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/decision?decision=approve", new { })).StatusCode);
        var preview = await host.Preview(planId);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals", host.Input())).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(planId, preview)).StatusCode);
    }

    [Fact]
    public async Task RejectionNeedsReasonAndCanReturnToDraftWithoutOccupyingRoom()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.CreatePlan(); host.AsTeacher();
        var id = await host.CreateProposal(planId);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/submit", null)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/decision?decision=reject", new { reason = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/decision?decision=reject",
            new { reason = "Sala reservada para manutenção" })).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Occupations.ToListAsync());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/submit", null)).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{id}/revise", null)).StatusCode);
        Assert.Equal(PlanProposalStatus.Rascunho, (await db.PlanProposals.AsNoTracking().SingleAsync()).Status);
        Assert.True(await db.AuditEntries.AnyAsync(a => a.EntityType == "PlanProposal" && a.Action == "Rejeitada"));
    }

    [Fact]
    public async Task EquivalentApprovedBookingIsLinkedWithoutCreatingDuplicate()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.ApprovedPlan();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var assignment = await db.Assignments.AsNoTracking().SingleAsync();
        var booking = new BookingRequest { TeacherId = "teacher", ClassGroupId = assignment.ClassGroupId,
            CurricularUnitId = assignment.CurricularUnitId, StartsAt = new(2027, 3, 1, 8, 0, 0),
            EndsAt = new(2027, 3, 1, 12, 0, 0), Students = 20,
            Reason = "Reserva cotidiana", Status = BookingStatus.Aprovada, ApprovedRoomId = host.RoomId };
        db.Bookings.Add(booking); await db.SaveChangesAsync();
        db.Occupations.Add(new RoomOccupation { RoomId = host.RoomId,
            TeacherId = "teacher", ClassGroupId = assignment.ClassGroupId,
            BookingRequestId = booking.Id, StartsAt = booking.StartsAt, EndsAt = booking.EndsAt,
            Kind = OccupationKind.Avulsa });
        await db.SaveChangesAsync();
        var preview = await host.Preview(planId);
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(0, preview.GetProperty("toCreate").GetInt32());
        Assert.Equal(1, preview.GetProperty("existing").GetInt32());
        Assert.Equal(HttpStatusCode.OK, (await host.Publish(planId, preview)).StatusCode);
        var occupation = Assert.Single(await db.Occupations.AsNoTracking().ToListAsync());
        Assert.Equal(booking.Id, occupation.BookingRequestId);
        Assert.NotNull(occupation.PlanProposalId);
    }

    [Fact]
    public async Task CalendarAndChangedAssignmentOrRoomBlockPublication()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.ApprovedPlan();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AcademicCalendarEvents.Add(new AcademicCalendarEvent { SemesterId = host.SemesterId,
            StartDate = new(2027, 3, 1), EndDate = new(2027, 3, 1),
            Kind = AcademicDayKind.Holiday, Description = "Feriado" });
        await db.SaveChangesAsync();
        var calendar = await host.Preview(planId);
        Assert.False(calendar.GetProperty("allowed").GetBoolean());
        Assert.Contains("calendário", calendar.GetProperty("blocks").ToString());
        Assert.Equal("calendar", calendar.GetProperty("blockDetails")[0].GetProperty("kind").GetString());
        db.AcademicCalendarEvents.RemoveRange(db.AcademicCalendarEvents);
        var room = await db.Rooms.SingleAsync(); room.Seats = 5;
        await db.SaveChangesAsync();
        var technical = await host.Preview(planId);
        Assert.True(technical.GetProperty("allowed").GetBoolean());
        Assert.Contains("Lugares", technical.GetProperty("technicalReasons").ToString());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(planId, technical)).StatusCode);
        room.Seats = 30;
        var assignment = await db.Assignments.SingleAsync(); assignment.EndedAtUtc = DateTime.UtcNow;
        await db.SaveChangesAsync();
        var ended = await host.Preview(planId);
        Assert.False(ended.GetProperty("allowed").GetBoolean());
        Assert.Contains("Atribuição", ended.GetProperty("blocks").ToString());
        Assert.Equal("assignment", ended.GetProperty("blockDetails")[0].GetProperty("kind").GetString());
        Assert.Empty(await db.Occupations.ToListAsync());
    }

    [Fact]
    public async Task ConflictingApprovedProposalsRejectEntirePublication()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.ApprovedPlan();
        var second = await host.CreateProposal(planId);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsync(
            $"/api/semester-plans/{planId}/proposals/{second}/submit", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/semester-plans/{planId}/proposals/{second}/decision?decision=approve", new { })).StatusCode);
        var preview = await host.Preview(planId);
        Assert.False(preview.GetProperty("allowed").GetBoolean());
        Assert.Contains("Conflito entre propostas", preview.GetProperty("blocks").ToString());
        var detail = preview.GetProperty("blockDetails")[0];
        Assert.Equal("class", detail.GetProperty("kind").GetString());
        Assert.Equal(second, detail.GetProperty("proposalId").GetInt32());
        Assert.NotEqual(second, detail.GetProperty("otherProposalId").GetInt32());
        Assert.Equal("2027-03-01", detail.GetProperty("date").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(planId, preview)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Occupations.ToListAsync());
        Assert.False((await db.SemesterPlans.AsNoTracking().SingleAsync()).Published);
    }

    [Fact]
    public async Task NotificationWriteFailureRollsBackPublicationAndOccupations()
    {
        await using var host = await Host.CreateAsync();
        var planId = await host.ApprovedPlan();
        var preview = await host.Preview(planId);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.ExecuteSqlRawAsync("CREATE TRIGGER fail_plan_notice BEFORE INSERT ON Notifications BEGIN SELECT RAISE(ABORT, 'notification failure'); END;");
        }
        await Assert.ThrowsAnyAsync<Exception>(() => host.Publish(planId, preview));
        using var checkScope = host.App.Services.CreateScope();
        var check = checkScope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False((await check.SemesterPlans.AsNoTracking().SingleAsync()).Published);
        Assert.Empty(await check.Occupations.ToListAsync());
        Assert.False(await check.AuditEntries.AnyAsync(a => a.EntityType == "SemesterPlan" && a.Action == "Publicada"));
    }

    [Fact]
    public async Task PlannedStudentsApplyToAllCapabilitiesWithoutChangingClassSize()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan();
        host.AsTeacher();
        var path = $"/api/semester-plans/{plan}";
        var options = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement[]>($"/api/semester-plans/options?semesterId={host.SemesterId}");
        Assert.Equal(20, Assert.Single(options!).GetProperty("students").GetInt32());
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Rooms.SingleAsync()).Seats = 15;
        await db.SaveChangesAsync();
        foreach (var invalid in new[] { 0, 501 })
        {
            var rejected = await host.Client.PostAsJsonAsync($"{path}/prepared", PreparedInput(host, capabilities, "2027-03-01", students: invalid));
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        var input = PreparedInput(host, capabilities, "2027-03-01", students: 12);
        var preview = await host.Client.PostAsJsonAsync($"{path}/prepare", input);
        var result = await preview.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(result.GetProperty("allowed").GetBoolean());
        Assert.All(result.GetProperty("lines").EnumerateArray(), line =>
            Assert.Equal("Compatible", line.GetProperty("rooms")[0].GetProperty("classification").GetString()));
        (await host.Client.PostAsJsonAsync($"{path}/prepared", input)).EnsureSuccessStatusCode();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(path);
        Assert.All(detail.GetProperty("proposals").EnumerateArray(), proposal =>
            Assert.Equal(12, proposal.GetProperty("students").GetInt32()));
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        Assert.Equal(20, await db.Classes.Select(group => group.Students).SingleAsync());
    }

    [Fact]
    public async Task PreparedCapabilitiesCalculateCalendarPublishAndAppendWithoutDuplicates()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = PreparedInput(host, capabilities, "2027-03-01");
        var previewResponse = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare", input);
        previewResponse.EnsureSuccessStatusCode();
        var preview = await previewResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        var lines = preview.GetProperty("lines");
        Assert.Equal("2027-03-03", lines[0].GetProperty("startDate").GetString());
        Assert.Equal("2027-03-08", lines[0].GetProperty("endDate").GetString());
        Assert.Equal("2027-03-10", lines[1].GetProperty("endDate").GetString());
        var saved = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input);
        saved.EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        var first = await host.Preview(plan);
        (await host.Publish(plan, first)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(plan, first)).StatusCode);
        host.AsTeacher();
        var complement = PreparedInput(host, capabilities.Take(1).ToArray(), "2027-03-15");
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", complement)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(5, await db.Occupations.CountAsync());
        Assert.Equal(5, await db.Set<PlanProposalMeeting>().CountAsync());
        Assert.Equal(3, await db.PlanProposals.CountAsync(p => p.Status == PlanProposalStatus.Publicada));
    }

    [Fact]
    public async Task NewPlanningUsesOfficialClassShiftAfterChangeAndPreservesPublishedMeetings()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan();
        var path = $"/api/semester-plans/{plan}";
        host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"{path}/prepared",
            PreparedInput(host, [capabilities[0]], "2027-03-01"))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();

        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var afternoon = new SchoolShift { Name = "Tarde", StartsAt = new(13, 0), EndsAt = new(17, 0), PedagogicalHours = 6 };
        (await db.Classes.SingleAsync()).Shift = afternoon;
        await db.SaveChangesAsync();

        host.AsTeacher();
        var options = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/options?semesterId={host.SemesterId}");
        var option = Assert.Single(options.EnumerateArray());
        Assert.Equal(afternoon.Id, option.GetProperty("shiftId").GetInt32());
        Assert.Equal(6, option.GetProperty("pedagogicalHours").GetDecimal());
        var warning = option.GetProperty("shiftWarning").GetString()!;
        Assert.Contains("Tarde", warning);

        var input = PreparedInput(host, [capabilities[1]], "2027-03-15");
        var previewResponse = await host.Client.PostAsJsonAsync($"{path}/prepare", input);
        previewResponse.EnsureSuccessStatusCode();
        var preview = await previewResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Contains(preview.GetProperty("warnings").EnumerateArray(), item => item.GetString() == warning);
        Assert.Equal(6, preview.GetProperty("lines")[0].GetProperty("dates")[0].GetProperty("hours").GetDecimal());
        var legacy = await host.Client.PostAsJsonAsync($"{path}/proposals", new
        {
            assignmentId = host.AssignmentId, roomId = host.RoomId, shiftId = host.ShiftId,
            startDate = "2027-03-15", endDate = "2027-03-15"
        });
        Assert.Equal(HttpStatusCode.BadRequest, legacy.StatusCode);
        Assert.Contains("turno atual da turma", await legacy.Content.ReadAsStringAsync());

        (await host.Client.PostAsJsonAsync($"{path}/prepared", input)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();

        var proposals = await db.PlanProposals.AsNoTracking().OrderBy(p => p.Id).ToListAsync();
        Assert.Equal(new[] { host.ShiftId, afternoon.Id }, proposals.Select(p => p.ShiftId));
        var occupations = await db.Occupations.AsNoTracking().OrderBy(o => o.StartsAt).ToListAsync();
        Assert.Equal(new[] { 8, 8, 13, 13 }, occupations.Select(o => o.StartsAt.Hour));
        Assert.Equal(host.ShiftId, (await db.Assignments.AsNoTracking().SingleAsync()).PreferredShiftId);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PreparedEadIsVisibleWithoutPhysicalOccupationAndReservesOnlyFixedTime(bool flexible)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host, true, flexible);
        var plan = await host.CreatePlan(); host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared",
            PreparedInput(host, capabilities, "2027-03-01", true))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        host.AsTeacher();
        var rows = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/online?semesterId={host.SemesterId}");
        Assert.Equal(flexible ? 2 : 3, rows.GetArrayLength());
        host.AsOther();
        var others = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/online?semesterId={host.SemesterId}");
        Assert.Equal(0, others.GetArrayLength());
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Occupations.ToListAsync());
        var conflict = await SalaGest.Api.Services.ReservationRules.ConflictAsync(db, host.RoomId,
            new DateTime(2027, 3, 3, 8, 0, 0), new DateTime(2027, 3, 3, 12, 0, 0), "teacher", null);
        Assert.Equal(flexible, conflict is null);
    }

    [Fact]
    public async Task WithdrawRejectedProposalPreservesReasonAndDoesNotPreventPublication()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01"))).EnsureSuccessStatusCode();
        host.AsAdmin();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{plan}");
        var proposals = detail.GetProperty("proposals").EnumerateArray().ToArray();
        var rejectedId = proposals[0].GetProperty("id").GetInt32();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/proposals/{rejectedId}/decision?decision=reject", new { reason = "Rever período" })).EnsureSuccessStatusCode();
        var approvedId = proposals[1].GetProperty("id").GetInt32();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/proposals/{approvedId}/decision?decision=approve", new { })).EnsureSuccessStatusCode();
        Assert.True((await host.Preview(plan)).GetProperty("allowed").GetBoolean());
        (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{rejectedId}/withdraw", null)).EnsureSuccessStatusCode();
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{approvedId}/withdraw", null)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var rejected = await db.PlanProposals.FindAsync(rejectedId);
        Assert.Equal(PlanProposalStatus.Retirada, rejected!.Status);
        Assert.Equal("Rever período", rejected.RejectionReason);
        Assert.True(await db.AuditEntries.AnyAsync(a => a.EntityId == rejectedId.ToString() && a.Action == "Retirada"));
        Assert.Single(await db.Occupations.ToListAsync());
    }

    [Fact]
    public async Task PreparationRejectsForeignAssignmentInvalidHoursCalendarAndWrongCapability()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01"))).StatusCode);
        host.AsTeacher();
        foreach (var input in new object[] {
            new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 10, lines = new[] { new { capabilityId = capabilities[0], hours = 0, roomId = host.RoomId } } },
            new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 10, lines = new[] { new { capabilityId = 9999, hours = 4, roomId = host.RoomId } } },
            new { assignmentId = host.AssignmentId, startDate = "2027-03-31", weekdaysMask = 10, lines = new[] { new { capabilityId = capabilities[0], hours = 800, roomId = host.RoomId } } }
        }) Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        Assert.Empty(await scope.ServiceProvider.GetRequiredService<AppDbContext>().PlanProposals.ToListAsync());
    }

    [Theory]
    [InlineData(8, 8, "há 1 data disponível para 2 encontros")]
    [InlineData(4, 2, "não há datas disponíveis para 1 encontro")]
    public async Task PreparationExplainsInsufficientDates(int hours, int weekdaysMask, string expected)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan();
        host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-31", weekdaysMask,
            lines = new[] { new { capabilityId = capabilities[0], hours } } };
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare?includeRooms=false", input);
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.False(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal($"Primeira: {expected} até 31/03. Antecipe o início ou escolha outros dias.",
            preview.GetProperty("blocks")[0].GetString());
    }

    [Theory]
    [InlineData(null, 4)]
    [InlineData(6, 6)]
    public async Task PlanningDefaultsToFourHoursAndPreservesConfiguredValue(int? configured, int expected)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var shift = await db.Shifts.SingleAsync();
        shift.PedagogicalHours = configured;
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = PreparedInput(host, capabilities, "2027-03-01");
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare", input);
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(expected, preview.GetProperty("lines")[0].GetProperty("dates")[0].GetProperty("hours").GetDecimal());
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        Assert.Equal(expected, (await db.Set<PlanProposalMeeting>().OrderBy(m => m.Id).FirstAsync()).Hours);
        Assert.Equal(configured is int hours ? (decimal?)hours : null,
            await db.Shifts.AsNoTracking().Select(s => s.PedagogicalHours).SingleAsync());
    }

    private static object PreparedInput(Host host, int[] capabilities, string start, bool ead = false, string[]? acceptedTechnicalReasons = null, int? students = null) => new {
        assignmentId = host.AssignmentId, startDate = start, weekdaysMask = 10, submit = true,
        acceptedTechnicalReasons, students,
        lines = capabilities.Select((id, i) => new { capabilityId = id, hours = i == 0 ? 8 : 4,
            roomId = ead ? (int?)null : host.RoomId, needsStudentComputers = false, resources = Array.Empty<object>() }).ToArray()
    };

    [Theory]
    [InlineData("unit-resource")]
    [InlineData("capability-resource")]
    [InlineData("seats")]
    [InlineData("computers")]
    [InlineData("installations")]
    [InlineData("roomKind")]
    [InlineData("projector")]
    public async Task PlanningTechnicalWarningsRequireCurrentAcceptanceOnSaveAndPublication(string shortage)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var unitId = (await db.Assignments.SingleAsync()).CurricularUnitId!.Value;
        var room = await db.Rooms.SingleAsync();
        if (shortage == "unit-resource")
            db.CurricularUnitResourceRequirements.Add(new CurricularUnitResourceRequirement { CurricularUnitId = unitId, Quantity = 1,
                ResourceCatalogItem = new ResourceCatalogItem { Name = "Equipamento obrigatório", NormalizedName = "EQUIPAMENTO OBRIGATORIO", Category = "Equipamento", Active = true } });
        if (shortage == "seats") room.Seats = 1;
        if (shortage is not ("unit-resource" or "seats"))
        {
            var requirement = new CapabilityEnvironmentRequirement { CurricularCapabilityId = capabilities[0] };
            db.CapabilityEnvironmentRequirements.Add(requirement);
            if (shortage == "capability-resource") requirement.Resources.Add(new CapabilityResourceRequirement {
                Name = "Kit", NormalizedName = "KIT", Type = "Equipamento", NormalizedType = "EQUIPAMENTO", Quantity = 1, Critical = true });
            if (shortage == "computers") requirement.RequiredComputers = 20;
            if (shortage == "roomKind") requirement.RoomKind = RoomKind.Comum;
            if (shortage == "projector")
            {
                requirement.RequiresProjector = true;
                room.Resources.Add(new RoomResource { Name = "Projetor", NormalizedName = "PROJETOR", Type = "Equipamento", NormalizedType = "EQUIPAMENTO", Quantity = 1, OperationalQuantity = null });
            }
            if (shortage == "installations")
            {
                var software = new Software { Name = "Editor" };
                requirement.RequiredComputers = 20;
                requirement.Software.Add(new CapabilitySoftwareRequirement { Software = software, RequiredLicenses = 20 });
                room.ComputerGroups.Add(new ComputerGroup { Quantity = 20, OperationalQuantity = 20, RamGb = 16,
                    Software = { new GroupSoftware { Software = software, InstalledQuantity = 1, LicenseQuantity = 20 } } });
            }
        }
        await db.SaveChangesAsync();
        host.AsTeacher();
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare", PreparedInput(host, capabilities, "2027-03-01"));
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("lines")[0].GetProperty("rooms")[0].GetProperty("technicalExceptionAvailable").GetBoolean());
        var warned = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01"));
        Assert.Equal(HttpStatusCode.Conflict, warned.StatusCode);
        var reasons = (await warned.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("technicalReasons").EnumerateArray().Select(r => r.GetString()!).ToArray();
        Assert.NotEmpty(reasons);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared",
            PreparedInput(host, capabilities, "2027-03-01", acceptedTechnicalReasons: ["aviso antigo"]))).StatusCode);
        Assert.Empty(await db.PlanProposals.ToListAsync());
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01", acceptedTechnicalReasons: reasons))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        var saved = await db.PlanProposals.AsNoTracking().SingleAsync(p => p.CurricularCapabilityId == capabilities[0]);
        var inspection = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(
            $"/api/semester-plans/{plan}/proposals/{saved.Id}/room-details");
        var suggested = preview.GetProperty("lines")[0];
        Assert.Equal(suggested.GetProperty("rooms")[0].GetProperty("technicalFindings").GetRawText(),
            inspection.GetProperty("room").GetProperty("technicalFindings").GetRawText());
        Assert.Equal(suggested.GetProperty("dates").EnumerateArray().Select(d => d.GetProperty("date").GetString()),
            inspection.GetProperty("dates").EnumerateArray().Select(d => d.GetString()));
        var publication = await host.Preview(plan);
        Assert.True(publication.GetProperty("allowed").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(plan, publication)).StatusCode);
        var accepted = publication.GetProperty("technicalReasons").EnumerateArray().Select(r => r.GetString()!).ToArray();
        var grouped = publication.GetProperty("technicalWarnings").EnumerateArray()
            .SelectMany(warning => warning.GetProperty("reasons").EnumerateArray()
                .Select(reason => $"Proposta {warning.GetProperty("proposalId").GetInt32()} — {room.Name}: {reason.GetString()}"))
            .OrderBy(reason => reason, StringComparer.Ordinal);
        Assert.Equal(accepted, grouped);
        room.Seats = 2; await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(plan, publication, accepted)).StatusCode);
        Assert.Empty(await db.Occupations.ToListAsync());
        publication = await host.Preview(plan);
        accepted = publication.GetProperty("technicalReasons").EnumerateArray().Select(r => r.GetString()!).ToArray();
        (await host.Publish(plan, publication, accepted)).EnsureSuccessStatusCode();
        Assert.Equal(3, await db.Occupations.CountAsync());
        var audit = await db.AuditEntries.SingleAsync(a => a.EntityType == "SemesterPlan" && a.Action == "Publicada");
        Assert.Contains("AcceptedTechnicalReasons", audit.AfterJson);
    }

    [Fact]
    public async Task CalendarChangeAfterApprovalRequiresCorrectionAndKeepsPublicationAtomic()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01"))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        var before = await host.Preview(plan);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var meetingsBefore = await db.Set<PlanProposalMeeting>().OrderBy(m => m.Id).Select(m => new { m.Id, m.Date, m.Hours }).ToArrayAsync();
        db.AcademicCalendarEvents.Add(new AcademicCalendarEvent { SemesterId = host.SemesterId,
            StartDate = new(2027, 3, 3), EndDate = new(2027, 3, 3), Kind = AcademicDayKind.Holiday, Description = "Novo feriado" });
        await db.SaveChangesAsync();
        var changed = await host.Preview(plan);
        Assert.False(changed.GetProperty("allowed").GetBoolean());
        var block = changed.GetProperty("blockDetails")[0];
        Assert.Equal("calendar", block.GetProperty("kind").GetString());
        Assert.Equal("2027-03-03", block.GetProperty("date").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(plan, before)).StatusCode);
        Assert.Empty(await db.Occupations.ToListAsync());
        Assert.Equal(meetingsBefore, await db.Set<PlanProposalMeeting>().OrderBy(m => m.Id).Select(m => new { m.Id, m.Date, m.Hours }).ToArrayAsync());
    }

    [Fact]
    public async Task AdvancedGeneratorCannotPublishOverSemesterPlanning()
    {
        await using var host = await Host.CreateAsync();
        await host.CreatePlan();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var schedule = new Schedule { SemesterId = host.SemesterId };
        db.Schedules.Add(schedule); await db.SaveChangesAsync();
        var response = await host.Client.PostAsync($"/api/schedules/{schedule.Id}/publish", null);
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Empty(await db.Occupations.ToListAsync());
    }

    [Fact]
    public async Task CapacityDaysAndResourceOverridesArePublishedWithoutChangingTheCatalog()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var unitId = (await db.Assignments.SingleAsync()).CurricularUnitId!.Value;
        var resource = new ResourceCatalogItem { Name = "Projetor", NormalizedName = "PROJETOR", Category = "Audiovisual", Active = true };
        db.ResourceCatalog.Add(resource); await db.SaveChangesAsync();
        db.CurricularUnitResourceRequirements.Add(new CurricularUnitResourceRequirement { CurricularUnitId = unitId, ResourceCatalogItemId = resource.Id, Quantity = 2 });
        db.CapabilityEnvironmentRequirements.Add(new CapabilityEnvironmentRequirement { CurricularCapabilityId = capabilities[0],
            Resources = { new CapabilityResourceRequirement { ResourceCatalogItemId = resource.Id, Name = "Projetor", Type = "Audiovisual",
                NormalizedName = "PROJETOR", NormalizedType = "AUDIOVISUAL", Quantity = 3, Critical = true } } });
        db.RoomResources.Add(new RoomResource { RoomId = host.RoomId, ResourceCatalogItemId = resource.Id, Name = "Projetor", Type = "Audiovisual",
            NormalizedName = "PROJETOR", NormalizedType = "AUDIOVISUAL", Quantity = 1, OperationalQuantity = 1 });
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var options = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/options?semesterId={host.SemesterId}");
        Assert.Equal(3, options[0].GetProperty("capabilities")[0].GetProperty("resources")[0].GetProperty("quantity").GetInt32());
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2, submit = true,
            lines = new[] {
                new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId, weekdaysMask = 8, useResourceOverrides = true,
                    resources = new[] { new SalaGest.Api.Contracts.BookingResourceInput(resource.Id, 1) } },
                new { capabilityId = capabilities[1], hours = 4, roomId = host.RoomId, weekdaysMask = 4, useResourceOverrides = true,
                    resources = Array.Empty<SalaGest.Api.Contracts.BookingResourceInput>() }
            } };
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        var proposals = await db.PlanProposals.Include(p => p.Resources).OrderBy(p => p.Id).ToListAsync();
        Assert.Equal(new DateOnly(2027, 3, 10), proposals[0].EndDate);
        Assert.Equal(new DateOnly(2027, 3, 16), proposals[1].StartDate);
        Assert.Equal(8, proposals[0].WeekdaysMask); Assert.Equal(4, proposals[1].WeekdaysMask);
        Assert.All(proposals, p => Assert.True(p.UseResourceOverrides));
        Assert.Equal(1, Assert.Single(proposals[0].Resources).Quantity);
        Assert.Empty(proposals[1].Resources);
        Assert.Equal(3, await db.Occupations.CountAsync());
        Assert.Equal(2, (await db.CurricularUnitResourceRequirements.SingleAsync()).Quantity);
        Assert.Equal(3, (await db.CapabilityResourceRequirements.SingleAsync()).Quantity);
    }

    [Fact]
    public async Task ActivityOverridesSurvivePublicationAndInstructorTransfer()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Assignments.SingleAsync()).NeedsProjector = true;
        db.CapabilityEnvironmentRequirements.Add(new CapabilityEnvironmentRequirement
        {
            CurricularCapabilityId = capabilities[0], RequiredComputers = 20, MinRamGb = 16
        });
        var destination = new Room { Name = "Outra sala", Seats = 40 };
        db.Rooms.Add(destination);
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan();
        host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2, submit = true,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId,
                useResourceOverrides = true, requirementOverrides = new ActivityRequirements(NeedsTeacherComputer: true) } } };
        (await db.Rooms.FindAsync(host.RoomId))!.HasTeacherComputer = true;
        await db.SaveChangesAsync();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        var occurrence = await db.Occupations.FirstAsync();
        host.AsTeacher();
        var path = $"/api/occupations/{occurrence.Id}";
        var options = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(path + "/room-options");
        var alternative = options!.Single(room => room.GetProperty("id").GetInt32() == destination.Id);
        var warning = Assert.Single(alternative.GetProperty("technicalReasons").EnumerateArray());
        Assert.Contains("Computador do instrutor", warning.GetString());
        var transfer = await host.Client.PutAsJsonAsync(path + "/room", new { roomId = destination.Id });
        Assert.Equal(HttpStatusCode.Conflict, transfer.StatusCode);
        Assert.Equal(20, (await db.CapabilityEnvironmentRequirements.SingleAsync()).RequiredComputers);
    }

    [Fact]
    public async Task CapacityDaysCannotOverrideFixedAssignmentDays()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Assignments.SingleAsync()).Weekday = 1;
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId, weekdaysMask = 4 } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
        Assert.Empty(await db.PlanProposals.ToListAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task LocalCapabilityPublishesAndCanBeRegisteredLaterOnlyByAdmin(bool ead)
    {
        await using var host = await Host.CreateAsync();
        await ConfigurePreparation(host, ead);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var adminRole = new IdentityRole { Name = "Admin", NormalizedName = "ADMIN" };
        db.Roles.Add(adminRole);
        db.Users.Add(new AppUser { Id = "second-admin", UserName = "second-admin", DisplayName = "Outro administrador" });
        db.UserRoles.AddRange(new IdentityUserRole<string> { UserId = "admin", RoleId = adminRole.Id },
            new IdentityUserRole<string> { UserId = "second-admin", RoleId = adminRole.Id });
        db.CurricularCapabilities.RemoveRange(await db.CurricularCapabilities.ToListAsync());
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId = -1, localCapabilityDescription = "Capacidade do instrutor", hours = 8,
                roomId = host.RoomId, useResourceOverrides = true } } };
        var preview = await (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare", input)).Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(-1, preview.GetProperty("lines")[0].GetProperty("capabilityId").GetInt32());
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        var proposal = await db.PlanProposals.SingleAsync();
        Assert.Null(proposal.CurricularCapabilityId);
        Assert.Equal("Capacidade do instrutor", proposal.LocalCapabilityDescription);
        Assert.Empty(await db.CurricularCapabilities.ToListAsync());
        var url = $"/api/semester-plans/{plan}/proposals/{proposal.Id}";
        host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync(url + "/catalog-request", null)).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync(url + "/catalog-decision?decision=approve", null)).StatusCode);
        (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
        (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
        var notices = await db.Notifications.AsNoTracking().Where(n => n.Subject == "Solicitação de cadastro na UC" && n.RelatedId == proposal.Id)
            .OrderBy(n => n.UserId).ToListAsync();
        Assert.Equal(new[] { "admin", "second-admin" }, notices.Select(n => n.UserId).ToArray());
        host.AsAdmin();
        var inbox = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/notifications");
        Assert.Contains(inbox.EnumerateArray(), n => n.GetProperty("relatedId").GetInt32() == proposal.Id &&
            n.GetProperty("relatedSemesterId").GetInt32() == host.SemesterId);
        var draftPlan = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{plan}");
        Assert.Contains(draftPlan.GetProperty("proposals").EnumerateArray(), p => p.GetProperty("id").GetInt32() == proposal.Id &&
            p.GetProperty("catalogReviewOnly").GetBoolean());
        host.AsTeacher();
        (await host.Client.PostAsync(url + "/submit", null)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        Assert.Equal(ead ? 0 : 2, await db.Occupations.CountAsync());
        Assert.Equal(2, await db.Set<PlanProposalMeeting>().CountAsync());
        host.AsTeacher();
        (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
        (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
        host.AsAdmin();
        (await host.Client.PostAsync(url + "/catalog-decision?decision=reject", null)).EnsureSuccessStatusCode();
        Assert.Empty(await db.CurricularCapabilities.ToListAsync());
        host.AsTeacher();
        (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
        host.AsAdmin();
        (await host.Client.PostAsync(url + "/catalog-decision?decision=approve", null)).EnsureSuccessStatusCode();
        (await host.Client.PostAsync(url + "/catalog-decision?decision=approve", null)).EnsureSuccessStatusCode();
        db.ChangeTracker.Clear();
        var capability = await db.CurricularCapabilities.SingleAsync();
        Assert.Equal("Capacidade do instrutor", capability.Description); Assert.Equal(8, capability.RequiredHours);
        proposal = await db.PlanProposals.SingleAsync();
        Assert.Equal(capability.Id, proposal.RegisteredCapabilityId);
        Assert.Null(proposal.CurricularCapabilityId); Assert.Equal(PlanProposalStatus.Publicada, proposal.Status);
        Assert.Equal(CapabilityCatalogRequestStatus.Approved, proposal.CatalogRequestStatus);
        Assert.Equal(ead ? 0 : 2, await db.Occupations.CountAsync());
        Assert.Equal(2, await db.Set<PlanProposalMeeting>().CountAsync());
    }

    [Fact]
    public async Task LocalCapabilitiesRejectInvalidInputAndReuseOnlyMatchingCatalogHours()
    {
        await using var host = await Host.CreateAsync();
        await ConfigurePreparation(host, ead: true, flexible: true);
        var plan = await host.CreatePlan(); host.AsTeacher();
        object Input(string? description, decimal hours = 4, int capabilityId = -1) => new {
            assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId, localCapabilityDescription = description, hours, useResourceOverrides = true } } };
        foreach (var invalid in new[] { Input(null), Input(" "), Input(new string('a', 301)), Input("Teste", 0),
            Input("Teste", 4.001m), Input("Teste", 4, 0), Input("Teste", 4, 999) })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", invalid)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.PlanProposals.ToListAsync());
        foreach (var hours in new[] { 4, 4, 8 })
        {
            host.AsTeacher();
            (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input("Nova capacidade", hours))).EnsureSuccessStatusCode();
            var id = await db.PlanProposals.MaxAsync(p => p.Id);
            var url = $"/api/semester-plans/{plan}/proposals/{id}";
            (await host.Client.PostAsync(url + "/catalog-request", null)).EnsureSuccessStatusCode();
            host.AsAdmin();
            var decision = await host.Client.PostAsync(url + "/catalog-decision?decision=approve", null);
            Assert.Equal(hours == 8 ? HttpStatusCode.Conflict : HttpStatusCode.OK, decision.StatusCode);
        }
        Assert.Single(await db.CurricularCapabilities.Where(c => c.Description == "Nova capacidade").ToListAsync());
        Assert.Equal(4, (await db.CurricularCapabilities.SingleAsync(c => c.Description == "Nova capacidade")).RequiredHours);
    }

    [Fact]
    public async Task ReplacingLocalCapabilityPreservesHistoryAndBlocksTheOldCatalogRequest()
    {
        await using var host = await Host.CreateAsync();
        await ConfigurePreparation(host, ead: true, flexible: true);
        var plan = await host.CreatePlan(); host.AsTeacher();
        object Input(string name, int? replace = null) => new {
            assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2, replaceProposalId = replace,
            lines = new[] { new { capabilityId = -1, localCapabilityDescription = name, hours = 4, useResourceOverrides = true } } };
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input("Antes"))).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var oldId = await db.PlanProposals.Select(p => p.Id).SingleAsync();
        (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{oldId}/catalog-request", null)).EnsureSuccessStatusCode();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input("Depois", oldId))).EnsureSuccessStatusCode();
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{oldId}/catalog-decision?decision=approve", null)).StatusCode);
        var rows = await db.PlanProposals.OrderBy(p => p.Id).ToListAsync();
        Assert.Equal(PlanProposalStatus.Retirada, rows[0].Status); Assert.Equal("Antes", rows[0].LocalCapabilityDescription);
        Assert.Equal(PlanProposalStatus.Rascunho, rows[1].Status); Assert.Equal("Depois", rows[1].LocalCapabilityDescription);
        host.AsTeacher();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{plan}");
        Assert.Equal("Depois", detail.GetProperty("proposals")[1].GetProperty("capabilityName").GetString());
        (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{rows[1].Id}/submit", null)).EnsureSuccessStatusCode();
        Assert.False(await db.CurricularCapabilities.AnyAsync(c => c.Description == "Antes" || c.Description == "Depois"));
    }

    [Fact]
    public async Task SelectedDatesRoundTripAndPublishExactlyThoseDatesWithPartialLastMeeting()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var dates = new[] { "2027-03-03", "2027-03-17" };
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8, submit = false,
            lines = new[] { new { capabilityId = capabilities[0], hours = 6, roomId = host.RoomId, dates } } };
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{plan}");
        var proposal = detail.GetProperty("proposals")[0];
        Assert.Equal(dates, proposal.GetProperty("selectedDates").EnumerateArray().Select(d => d.GetString()));
        using (var scope = host.App.Services.CreateScope())
            Assert.Empty(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Occupations.ToListAsync());
        var proposalId = proposal.GetProperty("id").GetInt32();
        (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{proposalId}/submit", null)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        var preview = await host.Preview(plan);
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(dates, preview.GetProperty("checks").EnumerateArray().Select(c => c.GetProperty("startsAt").GetString()![..10]));
        (await host.Publish(plan, preview)).EnsureSuccessStatusCode();
        using var publishedScope = host.App.Services.CreateScope();
        var db = publishedScope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(2, await db.Occupations.CountAsync());
        var meetings = await db.Set<PlanProposalMeeting>().OrderBy(m => m.Date).ToListAsync();
        Assert.Equal(new decimal[] { 4, 2 }, meetings.Select(m => m.Hours));
        Assert.Equal(dates, meetings.Select(m => m.Date!.Value.ToString("yyyy-MM-dd")));
    }

    [Theory]
    [InlineData("2027-03-03", "2027-03-03", 8)] // duplicadas
    [InlineData("2027-03-01", "2027-03-08", 2)] // feriado
    [InlineData("2027-03-03", "2027-04-07", 8)] // fora do semestre
    [InlineData("2027-03-03", "2027-03-17", 2)] // dia da semana incorreto
    [InlineData("2027-03-06", "2027-03-13", 8)] // fim de semana
    public async Task InvalidSelectedDatesCannotBeSaved(string first, string second, int mask)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = mask,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId, dates = new[] { first, second } } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        Assert.Empty(await scope.ServiceProvider.GetRequiredService<AppDbContext>().PlanProposals.ToListAsync());
    }

    [Fact]
    public async Task SelectedDatesRecheckConflictsBeforeSaveAndPublication()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8, submit = true,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId, dates = new[] { "2027-03-03", "2027-03-17" } } } };
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Occupations.Add(new RoomOccupation { RoomId = host.RoomId, TeacherId = "admin",
            StartsAt = new(2027, 3, 17, 8, 0, 0), EndsAt = new(2027, 3, 17, 12, 0, 0), Kind = OccupationKind.Aula });
        await db.SaveChangesAsync();
        var preview = await host.Preview(plan);
        Assert.False(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Publish(plan, preview)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
        Assert.Equal(1, await db.Occupations.CountAsync());
    }

    [Fact]
    public async Task SelectedDatesRespectMeetingCountAndFixedAssignmentDayWithoutForcingSequence()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        object Input(int hours, params string[] dates) => new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8,
            lines = new[] { new { capabilityId = capabilities[0], hours, roomId = host.RoomId, dates } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input(8, "2027-03-03"))).StatusCode);
        var sequence = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8,
            lines = new[] {
                new { capabilityId = capabilities[0], hours = 4, roomId = host.RoomId, dates = new[] { "2027-03-17" } },
                new { capabilityId = capabilities[1], hours = 4, roomId = host.RoomId, dates = new[] { "2027-03-03" } } } };
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", sequence)).StatusCode);
        var duplicateDate = sequence with { lines = new[] {
            new { capabilityId = capabilities[0], hours = 4, roomId = host.RoomId, dates = new[] { "2027-03-17" } },
            new { capabilityId = capabilities[1], hours = 4, roomId = host.RoomId, dates = new[] { "2027-03-17" } } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", duplicateDate)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Assignments.FindAsync(host.AssignmentId))!.Weekday = 1;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input(4, "2027-03-03"))).StatusCode);
    }

    [Fact]
    public async Task SelectedDatesAreRevalidatedWhenCalendarChangesAndDoNotApplyToFlexibleEad()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 8, submit = true,
            lines = new[] { new { capabilityId = capabilities[0], hours = 4, roomId = host.RoomId, dates = new[] { "2027-03-17" } } } };
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AcademicCalendarEvents.Add(new AcademicCalendarEvent { SemesterId = host.SemesterId, StartDate = new(2027, 3, 17), EndDate = new(2027, 3, 17), Kind = AcademicDayKind.Holiday, Description = "Novo feriado" });
        await db.SaveChangesAsync();
        host.AsAdmin();
        var proposalId = await db.PlanProposals.Select(p => p.Id).SingleAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/proposals/{proposalId}/decision?decision=approve", new { })).StatusCode);
        var assignment = await db.Assignments.SingleAsync();
        db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = assignment.ClassGroupId, CurricularUnitId = assignment.CurricularUnitId!.Value,
            TeacherId = "teacher", DeliveryMode = UnitDeliveryMode.Ead, EadScheduleMode = EadScheduleMode.SemHorarioFixo });
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
    }

    [Fact]
    public async Task CapacityStartDatesDriveLightweightSuggestionsAndSaving()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] {
                new { capabilityId = capabilities[0], hours = 4, roomId = host.RoomId, startDate = "2027-03-08" },
                new { capabilityId = capabilities[1], hours = 4, roomId = host.RoomId, startDate = "2027-03-22" } } };
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare?includeRooms=false", input);
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean());
        Assert.Equal(new[] { "2027-03-08", "2027-03-22" }, preview.GetProperty("lines").EnumerateArray().Select(l => l.GetProperty("startDate").GetString()));
        Assert.All(preview.GetProperty("lines").EnumerateArray(), line => Assert.Equal(0, line.GetProperty("rooms").GetArrayLength()));
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var dates = await scope.ServiceProvider.GetRequiredService<AppDbContext>().PlanProposals.OrderBy(p => p.Id).Select(p => p.StartDate).ToArrayAsync();
        Assert.Equal(new[] { new DateOnly(2027, 3, 8), new DateOnly(2027, 3, 22) }, dates);
    }

    [Theory]
    [InlineData("2027-02-28")]
    [InlineData("2027-04-01")]
    public async Task CapacityStartDateMustStayInsidePlanningPeriod(string start)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId = capabilities[0], hours = 4, roomId = host.RoomId, startDate = start } } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
    }

    [Theory]
    [InlineData("teacher", "2027-03-15")]
    [InlineData("class", "2027-03-15")]
    [InlineData("cancelled", "2027-03-08")]
    [InlineData("otherShift", "2027-03-08")]
    [InlineData("roomOnly", "2027-03-08")]
    public async Task SuggestionsSkipOnlyConfirmedAssignmentConflictsAndPersistExactDates(string kind, string firstDate)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var assignment = await db.Assignments.SingleAsync();
        db.Occupations.Add(new RoomOccupation { RoomId = host.RoomId,
            TeacherId = kind is "teacher" or "cancelled" or "otherShift" ? "teacher" : "other",
            ClassGroupId = kind == "class" ? assignment.ClassGroupId : null,
            StartsAt = new(2027, 3, 8, kind == "otherShift" ? 13 : 8, 0, 0),
            EndsAt = new(2027, 3, 8, kind == "otherShift" ? 17 : 12, 0, 0),
            CancelledAtUtc = kind == "cancelled" ? DateTime.UtcNow : null, Kind = OccupationKind.Aula });
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2, submit = true,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId } } };
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare?includeRooms=false", input);
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.True(preview.GetProperty("allowed").GetBoolean(), preview.ToString());
        Assert.Equal(firstDate, preview.GetProperty("lines")[0].GetProperty("startDate").GetString());
        Assert.Equal(0, preview.GetProperty("lines")[0].GetProperty("rooms").GetArrayLength());
        if (kind is "teacher" or "class")
        {
            (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).EnsureSuccessStatusCode();
            Assert.Equal(new[] { new DateOnly(2027, 3, 15), new DateOnly(2027, 3, 22) },
                await db.Set<PlanProposalMeeting>().OrderBy(m => m.Date).Select(m => m.Date!.Value).ToArrayAsync());
            await ApprovePrepared(host, plan);
            (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
            Assert.Equal(3, await db.Occupations.CountAsync());
        }
    }

    [Fact]
    public async Task CalendarMarksBusyDatesWithoutExposingOtherInstructorsAndManualBusyDatesAreBlocked()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var assignment = await db.Assignments.SingleAsync();
        db.Occupations.Add(new RoomOccupation { RoomId = host.RoomId, TeacherId = "teacher",
            StartsAt = new(2027, 3, 8, 8, 0, 0), EndsAt = new(2027, 3, 8, 12, 0, 0), Kind = OccupationKind.Aula });
        await db.SaveChangesAsync();
        var plan = await host.CreatePlan(); host.AsTeacher();
        var url = $"/api/academic-calendar/preview?semesterId={host.SemesterId}&from=2027-03-01&to=2027-03-31&weekdaysMask=62&classGroupId={assignment.ClassGroupId}&assignmentId={host.AssignmentId}";
        var calendar = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(url);
        var busy = calendar.GetProperty("dates").EnumerateArray().Single(d => d.GetProperty("date").GetString() == "2027-03-08");
        Assert.True(busy.GetProperty("unavailable").GetBoolean());
        Assert.Contains("instrutor", busy.GetProperty("availabilityReason").GetString());
        Assert.False(calendar.GetProperty("dates").EnumerateArray().Single(d => d.GetProperty("date").GetString() == "2027-03-15").GetProperty("unavailable").GetBoolean());
        var input = new { assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId = capabilities[0], hours = 8, roomId = host.RoomId, dates = new[] { "2027-03-08", "2027-03-15" } } } };
        var response = await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepare?includeRooms=false", input);
        var preview = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.False(preview.GetProperty("allowed").GetBoolean());
        Assert.Contains("08/03", preview.GetProperty("blocks").ToString());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", input)).StatusCode);
        host.AsOther();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(url)).StatusCode);
        host.AsAdmin();
        assignment.EndedAtUtc = DateTime.UtcNow; await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.GetAsync(url)).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task AvailabilityUsesEffectiveInstructorAfterAnApprovedLoan(bool borrowedByInstructor)
    {
        await using var host = await Host.CreateAsync();
        await ConfigurePreparation(host);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var occupation = new RoomOccupation { RoomId = host.RoomId, TeacherId = borrowedByInstructor ? "other" : "teacher",
            StartsAt = new(2027, 3, 8, 8, 0, 0), EndsAt = new(2027, 3, 8, 12, 0, 0), Kind = OccupationKind.Aula };
        db.Loans.Add(new RoomLoan { RoomOccupation = occupation, BorrowerId = borrowedByInstructor ? "teacher" : "other", Status = LoanStatus.Aprovado,
            BookingRequest = new BookingRequest { TeacherId = borrowedByInstructor ? "teacher" : "other", StartsAt = occupation.StartsAt, EndsAt = occupation.EndsAt } });
        await db.SaveChangesAsync();
        var conflicts = await SalaGest.Api.Services.ReservationRules.AssignmentConflictsAsync(db, "teacher", -1,
            new(2027, 3, 8), new(2027, 3, 8), new(8, 0), new(12, 0));
        Assert.Equal(borrowedByInstructor, conflicts.ContainsKey(new(2027, 3, 8)));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task AvailabilityIncludesPublishedEadOnlyWhenItHasScheduledTime(bool flexible)
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host, true, flexible);
        var plan = await host.CreatePlan(); host.AsTeacher();
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", PreparedInput(host, capabilities, "2027-03-01", true))).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var conflicts = await SalaGest.Api.Services.ReservationRules.AssignmentConflictsAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>(),
            "teacher", -1, new(2027, 3, 3), new(2027, 3, 3), new(8, 0), new(12, 0));
        Assert.Equal(!flexible, conflicts.ContainsKey(new(2027, 3, 3)));
    }

    [Theory]
    [InlineData(ScheduleStatus.Publicada, 8, true)]
    [InlineData(ScheduleStatus.Publicada, 13, false)]
    [InlineData(ScheduleStatus.Rascunho, 8, false)]
    public async Task AvailabilityIncludesOnlyPublishedLegacyOnlineMeetingsInTheSameTimeRange(ScheduleStatus status, int hour, bool busy)
    {
        await using var host = await Host.CreateAsync();
        await ConfigurePreparation(host, true);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var assignment = await db.Assignments.SingleAsync();
        var shift = new SchoolShift { Name = "Outro horário", StartsAt = new(hour, 0), EndsAt = new(hour + 4, 0) };
        db.ScheduleUnitMeetings.Add(new ScheduleUnitMeeting { Date = new(2027, 3, 8), Shift = shift,
            Plan = new ScheduleUnitPlan { TeacherId = "teacher", ClassGroupId = assignment.ClassGroupId,
                CurricularUnitId = assignment.CurricularUnitId!.Value, Schedule = new Schedule { SemesterId = host.SemesterId, Status = status } } });
        await db.SaveChangesAsync();
        var conflicts = await SalaGest.Api.Services.ReservationRules.AssignmentConflictsAsync(db, "teacher", -1,
            new(2027, 3, 8), new(2027, 3, 8), new(8, 0), new(12, 0));
        Assert.Equal(busy, conflicts.ContainsKey(new(2027, 3, 8)));
    }

    [Fact]
    public async Task CatalogCapabilityDescriptionCanBeAdjustedOnlyInTheProposal()
    {
        await using var host = await Host.CreateAsync();
        var capabilities = await ConfigurePreparation(host, ead: true, flexible: true);
        var plan = await host.CreatePlan(); host.AsTeacher();
        object Input(string description, int capabilityId) => new {
            assignmentId = host.AssignmentId, startDate = "2027-03-01", weekdaysMask = 2,
            lines = new[] { new { capabilityId, localCapabilityDescription = description, hours = 4, useResourceOverrides = true } }
        };
        foreach (var description in new[] { " ", new string('a', 301) })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input(description, capabilities[0]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input("Descrição ajustada", 999999))).StatusCode);
        (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/prepared", Input("Descrição ajustada", capabilities[0]))).EnsureSuccessStatusCode();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var proposal = await db.PlanProposals.SingleAsync();
        Assert.Equal(capabilities[0], proposal.CurricularCapabilityId);
        Assert.Equal("Descrição ajustada", proposal.LocalCapabilityDescription);
        Assert.Equal("Primeira", (await db.CurricularCapabilities.SingleAsync(c => c.Id == capabilities[0])).Description);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{proposal.Id}/catalog-request", null)).StatusCode);
        (await host.Client.PostAsync($"/api/semester-plans/{plan}/proposals/{proposal.Id}/submit", null)).EnsureSuccessStatusCode();
        await ApprovePrepared(host, plan);
        (await host.Publish(plan, await host.Preview(plan))).EnsureSuccessStatusCode();
    }

    private static async Task<int[]> ConfigurePreparation(Host host, bool ead = false, bool flexible = false)
    {
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var assignment = await db.Assignments.Include(a => a.ClassGroup).Include(a => a.CurricularUnit).SingleAsync();
        assignment.Weekday = null;
        assignment.ClassGroup.ShiftId = host.ShiftId;
        assignment.CurricularUnit!.PlannedHours = 12;
        (await db.Shifts.SingleAsync()).PedagogicalHours = 4;
        var capabilities = new[] {
            new CurricularCapability { CurricularUnitId = assignment.CurricularUnitId!.Value, Description = "Primeira", NormalizedDescription = "PRIMEIRA", RequiredHours = 8, Order = 1 },
            new CurricularCapability { CurricularUnitId = assignment.CurricularUnitId.Value, Description = "Segunda", NormalizedDescription = "SEGUNDA", RequiredHours = 4, Order = 2 }
        };
        db.CurricularCapabilities.AddRange(capabilities);
        db.AcademicCalendarEvents.Add(new AcademicCalendarEvent { SemesterId = host.SemesterId,
            StartDate = new(2027, 3, 1), EndDate = new(2027, 3, 1), Kind = AcademicDayKind.Holiday, Description = "Feriado" });
        if (ead) db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = assignment.ClassGroupId,
            CurricularUnitId = assignment.CurricularUnitId.Value, TeacherId = "teacher", DeliveryMode = UnitDeliveryMode.Ead,
            EadScheduleMode = flexible ? EadScheduleMode.SemHorarioFixo : EadScheduleMode.HorarioDefinido });
        await db.SaveChangesAsync();
        return capabilities.Select(c => c.Id).ToArray();
    }

    private static async Task ApprovePrepared(Host host, int plan)
    {
        host.AsAdmin();
        var detail = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/semester-plans/{plan}");
        foreach (var proposal in detail.GetProperty("proposals").EnumerateArray().Where(p => p.GetProperty("status").GetInt32() == (int)PlanProposalStatus.Enviada))
            (await host.Client.PostAsJsonAsync($"/api/semester-plans/{plan}/proposals/{proposal.GetProperty("id").GetInt32()}/decision?decision=approve", new { })).EnsureSuccessStatusCode();
    }

    private sealed class Host : IAsyncDisposable
    {
        private readonly SqliteConnection connection;
        public WebApplication App { get; }
        public HttpClient Client { get; }
        public int SemesterId { get; private set; }
        public int AssignmentId { get; private set; }
        public int RoomId { get; private set; }
        public int ShiftId { get; private set; }
        private Host(WebApplication app, SqliteConnection connection)
        { App = app; this.connection = connection; Client = app.GetTestClient(); }
        public void AsTeacher() => SetUser("teacher", "Professor");
        public void AsOther() => SetUser("other", "Professor");
        public void AsAdmin() => SetUser("admin", "Admin");
        private void SetUser(string id, string role)
        {
            Client.DefaultRequestHeaders.Remove("X-Test-User"); Client.DefaultRequestHeaders.Remove("X-Test-Role");
            Client.DefaultRequestHeaders.Add("X-Test-User", id); Client.DefaultRequestHeaders.Add("X-Test-Role", role);
        }
        public object Input() => new { assignmentId = AssignmentId, roomId = RoomId, shiftId = ShiftId,
            startDate = "2027-03-01", endDate = "2027-03-01", curricularCapabilityId = (int?)null };
        public async Task<int> CreatePlan()
        {
            AsAdmin();
            var response = await Client.PostAsync($"/api/semester-plans/{SemesterId}", null);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        }
        public async Task<int> CreateProposal(int planId)
        {
            var response = await Client.PostAsJsonAsync($"/api/semester-plans/{planId}/proposals", Input());
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        }
        public async Task<int> ApprovedPlan()
        {
            var planId = await CreatePlan(); AsTeacher();
            var proposalId = await CreateProposal(planId);
            Assert.Equal(HttpStatusCode.OK, (await Client.PostAsync(
                $"/api/semester-plans/{planId}/proposals/{proposalId}/submit", null)).StatusCode);
            AsAdmin();
            Assert.Equal(HttpStatusCode.OK, (await Client.PostAsJsonAsync(
                $"/api/semester-plans/{planId}/proposals/{proposalId}/decision?decision=approve", new { })).StatusCode);
            return planId;
        }
        public async Task<System.Text.Json.JsonElement> Preview(int planId)
        {
            var response = await Client.GetAsync($"/api/semester-plans/{planId}/publish-preview");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var value = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            Assert.True(value.TryGetProperty("revision", out _), value.ToString());
            return value;
        }
        public Task<HttpResponseMessage> Publish(int planId, System.Text.Json.JsonElement preview, string[]? acceptedTechnicalReasons = null) =>
            Client.PostAsJsonAsync($"/api/semester-plans/{planId}/publish", new
            { confirm = true, expectedRevision = preview.GetProperty("revision").GetInt32(),
                expectedSignature = preview.GetProperty("signature").GetString(), acceptedTechnicalReasons });
        public static async Task<Host> CreateAsync()
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer(); builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlite(connection));
            builder.Services.AddIdentityCore<AppUser>().AddRoles<IdentityRole>()
                .AddEntityFrameworkStores<AppDbContext>().AddSignInManager();
            builder.Services.AddAuthentication("Test")
                .AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>("Test", _ => { });
            builder.Services.AddAuthorization(o => o.AddPolicy("Admin", p => p.RequireRole("Admin")));
            var app = builder.Build();
            app.UseAuthentication(); app.UseAuthorization(); app.MapSalaGestEndpoints();
            await app.StartAsync();
            var host = new Host(app, connection); host.AsAdmin();
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            db.Users.AddRange(new AppUser { Id = "teacher", UserName = "teacher", DisplayName = "Professor" },
                new AppUser { Id = "other", UserName = "other", DisplayName = "Outro" },
                new AppUser { Id = "admin", UserName = "admin", DisplayName = "Admin" });
            var semester = new Semester { Name = "2027.1", StartDate = new(2027, 3, 1), EndDate = new(2027, 3, 31) };
            var shift = new SchoolShift { Name = "Manhã", StartsAt = new(8, 0), EndsAt = new(12, 0) };
            var course = new Course { Code = "C", NormalizedCode = "C", Name = "Curso", NormalizedName = "CURSO" };
            var module = new CourseModule { Course = course, Name = "Módulo", NormalizedName = "MODULO", Order = 1 };
            var unit = new CurricularUnit { CourseModule = module, Code = "U", NormalizedCode = "U", Name = "UC", NormalizedName = "UC" };
            var group = new ClassGroup { Name = "Turma", Semester = semester, Course = course, Students = 20 };
            var assignment = new TeachingAssignment { TeacherId = "teacher", ClassGroup = group,
                CurricularUnit = unit, DisciplineName = "UC", Weekday = 1, PreferredShift = shift };
            var room = new Room { Name = "Laboratório", Kind = RoomKind.Laboratorio, Seats = 30 };
            db.Assignments.Add(assignment); db.Rooms.Add(room);
            await db.SaveChangesAsync();
            host.SemesterId = semester.Id; host.AssignmentId = assignment.Id;
            host.RoomId = room.Id; host.ShiftId = shift.Id;
            return host;
        }
        public async ValueTask DisposeAsync()
        { Client.Dispose(); await App.DisposeAsync(); await connection.DisposeAsync(); }
    }
    private sealed class HeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger, UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-User", out var id))
                return Task.FromResult(AuthenticateResult.NoResult());
            var role = Request.Headers["X-Test-Role"].ToString();
            var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString()),
                new Claim(ClaimTypes.Role, role)], "Test");
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(
                new ClaimsPrincipal(identity), "Test")));
        }
    }
}
