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
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class PedagogicalBookingTests
{
    [Theory]
    [InlineData(1, 500)]
    [InlineData(12, 18)]
    public async Task StudentCountIsSavedForBookingWithoutChangingClass(int initial, int updated)
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        var input = host.Request() with { Students = initial, Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var booking = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings"))!
            .Single(item => item.GetProperty("id").GetInt32() == id);
        Assert.Equal(initial, booking.GetProperty("students").GetInt32());
        var version = booking.GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(input with { Students = updated }, version))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync($"/api/bookings/{id}/suggestions")).StatusCode);
        if (updated == 18)
            Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
                new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(updated, (await db.Bookings.FindAsync(id))!.Students);
        Assert.Equal(25, (await db.Classes.FindAsync(host.ClassId))!.Students);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(501)]
    public async Task StudentCountOutsideLimitsIsRejectedOnCreateAndUpdate(int students)
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        var input = host.Request();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", input with { Students = students })).StatusCode);
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var booking = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings"))!
            .Single(item => item.GetProperty("id").GetInt32() == id);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(input with { Students = students }, booking.GetProperty("version").GetString()!))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(25, (await db.Bookings.FindAsync(id))!.Students);
    }

    [Fact]
    public async Task RoomChangeRequiresThePreviewedLessonAndPreservesItUntilConfirmed()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var request = host.Request() with { Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var previous = new BookingRequest
        {
            TeacherId = "teacher", ClassGroupId = host.ClassId, StartsAt = request.StartsAt, EndsAt = request.EndsAt,
            Status = BookingStatus.Aprovada, Students = request.Students, Reason = "Aula",
            ApprovedRoomId = await db.Rooms.Where(r => r.Name == "B").Select(r => r.Id).SingleAsync()
        };
        db.Bookings.Add(previous);
        await db.SaveChangesAsync();
        var original = new RoomOccupation
        {
            BookingRequestId = previous.Id, RoomId = previous.ApprovedRoomId.Value,
            TeacherId = "teacher", ClassGroupId = host.ClassId, Kind = OccupationKind.Avulsa,
            StartsAt = request.StartsAt, EndsAt = request.EndsAt
        };
        db.Occupations.Add(original);
        await db.SaveChangesAsync();
        var target = host.CompatibleRoomId;
        var path = $"/api/bookings/{id}";
        async Task<bool> CanReplace(int roomId)
        {
            var preview = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>($"{path}/availability?roomId={roomId}");
            return preview.GetProperty("days")[0].GetProperty("canReplace").GetBoolean();
        }
        Assert.True(await CanReplace(target));
        Assert.False(await CanReplace(original.RoomId));
        var suggestions = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"{path}/suggestions"))!;
        var room = suggestions.Single(r => r.GetProperty("id").GetInt32() == target);
        Assert.Equal(1, room.GetProperty("roomFreeOccurrences").GetInt32());
        Assert.Equal(0, room.GetProperty("availableOccurrences").GetInt32());

        var confirm = new ConfirmBooking(target, ExpectedAvailableDates: [new(2027, 3, 1)]);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"{path}/confirm", confirm)).StatusCode);
        var change = confirm with { ReplaceOwnClassBooking = true, ExpectedReplacements = [new(original.Id, original.RoomId)] };
        var source = original.RoomId;
        original.RoomId = await db.Rooms.Where(r => r.Name == "C").Select(r => r.Id).SingleAsync();
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"{path}/confirm", change)).StatusCode);
        Assert.Null((await db.Occupations.AsNoTracking().SingleAsync(o => o.Id == original.Id)).CancelledAtUtc);
        original.RoomId = source;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"{path}/confirm", change)).StatusCode);
        Assert.NotNull((await db.Occupations.AsNoTracking().SingleAsync(o => o.Id == original.Id)).CancelledAtUtc);
        var active = await db.Occupations.SingleAsync(o => o.BookingRequestId == id && o.CancelledAtUtc == null);
        Assert.Equal(target, active.RoomId);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync(
            $"/api/occupations/{active.Id}/release", new ReleaseOccupation(true))).StatusCode);
        var bookings = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var actions = bookings!.ToDictionary(b => b.GetProperty("id").GetInt32(),
            b => b.GetProperty("occurrences")[0].GetProperty("cancellationAction").GetString());
        Assert.Equal("Substituida", actions[previous.Id]);
        Assert.Equal("Liberada", actions[id]);
    }

    [Fact]
    public async Task ClassConflictPreviewReportsOtherTeacherAndIgnoresCancelledAndOtherShifts()
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.Users.FindAsync("other"))!.DisplayName = "Docente anterior";
            foreach (var (day, hour, cancelled) in new[] { (1, 8, false), (2, 13, false), (3, 8, true), (4, 8, false) })
                db.Occupations.Add(new RoomOccupation { RoomId = host.CompatibleRoomId,
                    TeacherId = day == 4 ? "teacher" : "other", ClassGroupId = host.ClassId,
                    StartsAt = new(2027, 3, day, hour, 0, 0), EndsAt = new(2027, 3, day, hour + 4, 0, 0),
                    Kind = OccupationKind.Avulsa, CancelledAtUtc = cancelled ? DateTime.UtcNow : null });
            await db.SaveChangesAsync();
        }
        var path = $"/api/bookings/class-conflicts?classGroupId={host.ClassId}&curricularUnitId={host.UnitId}&shiftId=1&from=2027-03-01&to=2027-03-04";
        var rows = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(path))!;
        Assert.Equal(2, rows.Count);
        Assert.Equal("2027-03-01", rows[0].GetProperty("date").GetString());
        Assert.Equal("Docente anterior", rows[0].GetProperty("teacherName").GetString());
        Assert.Equal("A", rows[0].GetProperty("roomName").GetString());
        Assert.False(rows[0].GetProperty("canReplace").GetBoolean());
        Assert.True(rows[1].GetProperty("canReplace").GetBoolean());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.GetAsync(path.Replace("to=2027-03-04", "to=2029-03-04"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.GetAsync(path.Replace("shiftId=1", "shiftId=999"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(path + "&teacherId=other")).StatusCode);
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(path)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync(path + "&teacherId=teacher")).StatusCode);
    }

    [Fact]
    public async Task ClassConflictPreviewUsesBorrowerClassAndTeacher()
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var loan = await db.Loans.Include(l => l.BookingRequest).SingleAsync();
            loan.BookingRequest.ClassGroupId = host.ClassId;
            (await db.Users.FindAsync("other"))!.DisplayName = "Instrutor efetivo";
            await db.SaveChangesAsync();
        }
        var rows = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/bookings/class-conflicts?classGroupId={host.ClassId}&curricularUnitId={host.UnitId}&shiftId=1&from=2027-03-08&to=2027-03-08"))!;
        var row = Assert.Single(rows);
        Assert.Equal("Instrutor efetivo", row.GetProperty("teacherName").GetString());
        Assert.False(row.GetProperty("canReplace").GetBoolean());
    }

    [Fact]
    public async Task ChangingUnitToEadPreventsNewPhysicalBookingsAndPreservesConfirmedOnes()
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        var request = host.Request() with { Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]))).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var group = (await db.Classes.FindAsync(host.ClassId))!;
            group.CourseModuleId = (await db.CurricularUnits.FindAsync(host.UnitId))!.CourseModuleId;
            db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = host.ClassId, CurricularUnitId = host.UnitId,
                TeacherId = "teacher", DeliveryMode = UnitDeliveryMode.Presencial });
            await db.SaveChangesAsync();
        }
        var mode = new ClassUnitOfferingInput(host.UnitId, UnitDeliveryMode.Ead, EadScheduleMode.SemHorarioFixo);
        var modePath = $"/api/classes/{host.ClassId}/units/{host.UnitId}/delivery-mode";
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(modePath, mode)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(modePath, mode)).StatusCode);
        host.AsTeacher();
        var next = await host.Client.PostAsJsonAsync("/api/bookings", request with {
            StartsAt = new(2027, 3, 29, 8, 0, 0), EndsAt = new(2027, 3, 29, 12, 0, 0) });
        Assert.Equal(HttpStatusCode.Created, next.StatusCode);
        var nextId = (await next.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{nextId}/confirm",
            new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 29)]))).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        var occupation = Assert.Single(await context.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
        Assert.Null(occupation.CancelledAtUtc);
        Assert.False(await context.Occupations.AnyAsync(o => o.BookingRequestId == nextId));
    }

    [Theory]
    [InlineData("qualification-only")]
    [InlineData("active-assignment")]
    [InlineData("wrong-module")]
    public async Task OfferingDoesNotBypassTeachingLinkOrActiveAssignment(string scenario)
    {
        await using var host = await Host.CreateAsync();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var assignment = await db.Assignments.SingleAsync();
            if (scenario == "active-assignment") assignment.TeacherId = "other";
            else db.Assignments.Remove(assignment);
            var group = await db.Classes.FindAsync(host.ClassId);
            group!.ShiftId = 1;
            if (scenario != "wrong-module")
                group.CourseModuleId = (await db.CurricularUnits.FindAsync(host.UnitId))!.CourseModuleId;
            if (scenario != "qualification-only")
                db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = host.ClassId,
                    CurricularUnitId = host.UnitId, TeacherId = "teacher", DeliveryMode = UnitDeliveryMode.Presencial });
            else
                db.TeacherUnitQualifications.Add(new TeacherUnitQualification {
                    TeacherId = "teacher", CurricularUnitId = host.UnitId });
            await db.SaveChangesAsync();
        }
        host.AsTeacher();
        Assert.Empty((await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            "/api/bookings/pedagogical-options"))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/bookings",
            host.Request())).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OfferingTeacherCanListCreateEditAndConfirmBooking(bool admin)
    {
        await using var host = await Host.CreateAsync();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Assignments.RemoveRange(await db.Assignments.ToListAsync());
            var group = await db.Classes.FindAsync(host.ClassId);
            group!.CourseModuleId = (await db.CurricularUnits.FindAsync(host.UnitId))!.CourseModuleId;
            group.ShiftId = 1;
            db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroupId = host.ClassId,
                CurricularUnitId = host.UnitId, TeacherId = "teacher", DeliveryMode = UnitDeliveryMode.Presencial });
            await db.SaveChangesAsync();
        }
        if (admin) host.AsAdmin(); else host.AsTeacher();
        var options = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            "/api/bookings/pedagogical-options" + (admin ? "?teacherId=teacher" : ""));
        var option = Assert.Single(options!);
        Assert.Equal(host.UnitId, option.GetProperty("curricularUnitId").GetInt32());
        Assert.Equal(System.Text.Json.JsonValueKind.Null, option.GetProperty("weekday").ValueKind);
        Assert.Single(option.GetProperty("capabilities").EnumerateArray());
        var input = host.Request() with { TeacherId = admin ? "teacher" : null,
            Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var listed = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var version = listed!.Single(x => x.GetProperty("id").GetInt32() == id).GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(input, version))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1) }))).StatusCode);
        host.AsOtherTeacher();
        Assert.Empty((await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            "/api/bookings/pedagogical-options"))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/bookings",
            input with { TeacherId = null })).StatusCode);
    }

    [Fact]
    public async Task SimultaneousConfirmationsCreateOnlyOneOccupation()
    {
        await using var host = await Host.CreateAsync(true);
        host.AsTeacher();
        var input = host.Request() with { CurricularCapabilityId = null, Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = null, WeekdaysMask = 0, Reason = "" };
        var ids = new List<int>();
        for (var i = 0; i < 2; i++)
        {
            var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            ids.Add((await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32());
        }
        var responses = await Task.WhenAll(ids.Select(id => Task.Run(() => host.Client.PostAsJsonAsync(
            $"/api/bookings/{id}/confirm", new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1) })))));
        Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.Occupations.CountAsync(o => o.BookingRequestId != null && ids.Contains(o.BookingRequestId.Value)));
    }

    [Theory]
    [InlineData("room")]
    [InlineData("teacher")]
    [InlineData("class")]
    public async Task ConfirmationBlocksRoomTeacherAndClassConflicts(string conflict)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var created = await host.Client.PostAsJsonAsync("/api/bookings", host.Request() with {
            CurricularCapabilityId = null, Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 });
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var otherRoom = await db.Rooms.Where(r => r.Id != host.CompatibleRoomId).FirstAsync();
        db.Occupations.Add(new RoomOccupation { RoomId = conflict == "room" ? host.CompatibleRoomId : otherRoom.Id,
            TeacherId = conflict == "teacher" ? "teacher" : "other", ClassGroupId = conflict == "class" ? host.ClassId : null,
            StartsAt = host.Request().StartsAt, EndsAt = host.Request().EndsAt, Kind = OccupationKind.Avulsa });
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            new ConfirmBooking(host.CompatibleRoomId))).StatusCode);
        Assert.Empty(await db.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
    }

    [Fact]
    public async Task OptionalCapabilityRequiresClassAndUnitAndUsesCalendarWithoutWrittenReason()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var input = host.Request() with { CurricularCapabilityId = null, Reason = "" };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            input with { ClassGroupId = null })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            input with { CurricularUnitId = null })).StatusCode);
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            new ConfirmBooking(host.CompatibleRoomId))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            new ConfirmBooking(host.CompatibleRoomId, true, ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1), new(2027, 3, 29) }))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var dates = await db.Occupations.Where(o => o.BookingRequestId == id).Select(o => o.StartsAt.Day).ToListAsync();
        Assert.Equal(new[] { 1, 29 }, dates.OrderBy(x => x));
        Assert.Null((await db.Bookings.FindAsync(id))!.CurricularCapabilityId);
    }

    [Fact]
    public async Task SpecificDates_PendingEdit_PartialConfirmation_AndTurnExceptionLimit()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            foreach (var day in new[] { 3, 5 })
                db.Assignments.Add(new TeachingAssignment { TeacherId = "teacher", ClassGroupId = host.ClassId,
                    CurricularUnitId = host.UnitId, Weekday = day, PreferredShiftId = 1 });
            await db.SaveChangesAsync();
        }
        var request = host.Request() with { Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = new(2027, 3, 3), WeekdaysMask = (1 << 1) | (1 << 3),
            CurricularCapabilityId = null };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var listed = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var version = listed!.Single(b => b.GetProperty("id").GetInt32() == id).GetProperty("version").GetString()!;
        var revised = request with { RepeatUntil = new(2027, 3, 5), WeekdaysMask = (1 << 1) | (1 << 5) };
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}", new BookingUpdate(revised, version))).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Occupations.Add(new RoomOccupation { RoomId = host.CompatibleRoomId, TeacherId = "other",
                StartsAt = new(2027, 3, 5, 8, 0, 0), EndsAt = new(2027, 3, 5, 12, 0, 0), Kind = OccupationKind.Avulsa });
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", new ConfirmBooking(host.CompatibleRoomId))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", new ConfirmBooking(host.CompatibleRoomId, true, ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1) }))).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(new[] { 1 }, (await context.Occupations.Where(o => o.BookingRequestId == id).ToListAsync()).Select(o => o.StartsAt.Day));
        context.Shifts.Add(new SchoolShift { Id = 2, Name = "Tarde", StartsAt = new(13, 0), EndsAt = new(17, 0) });
        (await context.Classes.SingleAsync(c => c.Id == host.ClassId)).ShiftId = 1;
        await context.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", request with {
            StartsAt = new(2027, 3, 1, 13, 0, 0), EndsAt = new(2027, 3, 1, 17, 0, 0), TurnExceptionConfirmed = true })).StatusCode);
    }
    [Theory]
    [InlineData("seats", "Lugares")]
    [InlineData("computers", "PCs operacionais: 1 · Compatíveis: 1 · Necessários: 20")]
    [InlineData("unit-resource", "Kit obrigatório")]
    [InlineData("capability-resource", "Kit obrigatório")]
    [InlineData("software", "Editor técnico")]
    [InlineData("installations", "Compatíveis: 1")]
    [InlineData("roomKind", "Tipo exigido")]
    [InlineData("projector", "Projetor")]
    [InlineData("teacherComputer", "Computador do instrutor")]
    public async Task TechnicalShortagesCanBeConfirmedAfterAcceptingCurrentWarnings(string shortage, string label)
    {
        await using var host = await Host.CreateAsync(); host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var room = (await db.Rooms.FindAsync(host.CompatibleRoomId))!;
            var computers = await db.ComputerGroups.SingleAsync(g => g.RoomId == room.Id);
            var requirement = await db.CapabilityEnvironmentRequirements.SingleAsync();
            if (shortage == "roomKind") requirement.RoomKind = RoomKind.Comum;
            if (shortage is "projector" or "teacherComputer")
            {
                requirement.RequiresProjector = shortage == "projector";
                (await db.Assignments.SingleAsync()).NeedsTeacherComputer = shortage == "teacherComputer";
                room.Resources.Add(new RoomResource { Name = shortage == "projector" ? "Projetor" : "Computador do instrutor",
                    NormalizedName = shortage == "projector" ? "PROJETOR" : "PC DO INSTRUTOR", Type = "Equipamento", NormalizedType = "EQUIPAMENTO", Quantity = 1, OperationalQuantity = null });
            }
            if (shortage == "seats") room.Seats = 1;
            if (shortage == "computers") computers.OperationalQuantity = 1;
            if (shortage == "unit-resource")
                db.CurricularUnitResourceRequirements.Add(new CurricularUnitResourceRequirement {
                    CurricularUnitId = host.UnitId, Quantity = 1,
                    ResourceCatalogItem = new ResourceCatalogItem { Name = "Kit obrigatório", NormalizedName = "KIT OBRIGATÓRIO", Category = "Equipamento" } });
            if (shortage == "capability-resource") requirement.Resources.Add(new CapabilityResourceRequirement {
                Name = "Kit obrigatório", NormalizedName = "KIT OBRIGATÓRIO", Type = "Equipamento", NormalizedType = "EQUIPAMENTO", Quantity = 1, Critical = true });
            if (shortage is "software" or "installations")
            {
                var software = new Software { Name = "Editor técnico" };
                requirement.Software.Add(new CapabilitySoftwareRequirement { Software = software, RequiredLicenses = 20 });
                if (shortage == "installations") computers.Software.Add(new GroupSoftware { Software = software, InstalledQuantity = 1, LicenseQuantity = 20 });
            }
            await db.SaveChangesAsync();
        }
        var input = host.Request() with { Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null,
            WeekdaysMask = 0, CurricularCapabilityId = shortage is "seats" or "unit-resource" ? null : host.CapabilityId };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var suggestions = (await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions"))!;
        var suggested = suggestions.Single(s => s.GetProperty("id").GetInt32() == host.CompatibleRoomId);
        Assert.False(suggested.GetProperty("compatible").GetBoolean());
        Assert.True(suggested.GetProperty("technicalExceptionAvailable").GetBoolean());
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        var warned = await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm);
        Assert.Equal(HttpStatusCode.Conflict, warned.StatusCode);
        var reasons = (await warned.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
            .GetProperty("technicalReasons").EnumerateArray().Select(r => r.GetString()!).ToList();
        Assert.Contains(reasons, r => r.Contains(label));
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            confirm with { AcceptedTechnicalReasons = ["aviso antigo"] })).StatusCode);
        using (var scope = host.App.Services.CreateScope())
            Assert.False(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Occupations.AnyAsync(o => o.BookingRequestId == id));
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            confirm with { AcceptedTechnicalReasons = reasons })).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Single(await context.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
        var audit = await context.AuditEntries.SingleAsync(a => a.EntityType == "Booking" && a.EntityId == id.ToString() && a.Action == "Confirmada");
        Assert.Contains("AcceptedTechnicalReasons", audit.AfterJson);
    }

    [Theory]
    [InlineData(true)]
    public async Task TechnicalException_RequiresCurrentReasons_AndAuditsBothBookingModes(bool pedagogical)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var group = await db.ComputerGroups.FirstAsync(g => g.RoomId == host.CompatibleRoomId);
            group.Quantity = 25;
            group.OperationalQuantity = 25;
            group.RamGb = 8;
            group.Tier = HardwareTier.Basico;
            await db.SaveChangesAsync();
        }
        var request = host.Request() with { Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = null, WeekdaysMask = 0, Students = 20, MinRamGb = 16,
            NeedsStudentComputers = !pedagogical,
            CurricularUnitId = pedagogical ? host.UnitId : null,
            CurricularCapabilityId = pedagogical ? host.CapabilityId : null };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var confirm = new ConfirmBooking(host.CompatibleRoomId,
            ExpectedAvailableDates: new() { new(2027, 3, 1) });
        var blocked = await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm);
        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
        var reasons = (await blocked.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
            .GetProperty("technicalReasons").EnumerateArray().Select(r => r.GetString()!).ToList();
        Assert.NotEmpty(reasons);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            confirm with { AcceptedTechnicalReasons = new() { "forged" } })).StatusCode);
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            confirm with { AcceptedTechnicalReasons = reasons })).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
            confirm with { AcceptedTechnicalReasons = reasons })).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        var audit = await context.AuditEntries.SingleAsync(a => a.EntityType == "Booking" &&
            a.EntityId == id.ToString() && a.Action == "Confirmada");
        Assert.Equal("teacher", audit.ActorId);
        Assert.Contains("AcceptedTechnicalReasons", audit.AfterJson);
        Assert.Single(await context.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
    }
    [Fact]
    public async Task OfficialShiftExceptionIsSingleDateAndPendingEditsRequireOwnerAndVersion()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        int softwareId;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var afternoon = new SchoolShift { Name = "Tarde", StartsAt = new TimeOnly(13, 0), EndsAt = new TimeOnly(17, 0) };
            db.Shifts.Add(afternoon);
            var software = new Software { Name = "Editor de teste" };
            db.SoftwareCatalog.Add(software);
            var computers = await db.ComputerGroups.SingleAsync(g => g.RoomId == host.CompatibleRoomId);
            computers.Quantity = 25;
            computers.OperationalQuantity = 25;
            computers.Software.Add(new GroupSoftware { Software = software, InstalledQuantity = 25, LicenseQuantity = 25 });
            var group = await db.Classes.FindAsync(host.ClassId);
            group!.ShiftId = await db.Shifts.Where(s => s.Name == "Manhã").Select(s => s.Id).SingleAsync();
            await db.SaveChangesAsync();
            softwareId = software.Id;
        }
        var single = host.Request() with { Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null,
            WeekdaysMask = 0, StartsAt = new DateTime(2027, 3, 1, 13, 0, 0),
            EndsAt = new DateTime(2027, 3, 1, 17, 0, 0), SoftwareIds = new List<int> { softwareId } };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", single)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            single with { TurnExceptionConfirmed = true, Recurrence = BookingRecurrence.Semanal,
                RepeatUntil = new DateOnly(2027, 3, 29), WeekdaysMask = 2 })).StatusCode);
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/bookings",
            single with { TurnExceptionConfirmed = true })).StatusCode);
        host.AsTeacher();
        var created = await host.Client.PostAsJsonAsync("/api/bookings", single with { TurnExceptionConfirmed = true });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var listed = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var version = listed!.Single(b => b.GetProperty("id").GetInt32() == id).GetProperty("version").GetString()!;
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(single, version))).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(single with { TurnExceptionConfirmed = true }, Guid.NewGuid().ToString()))).StatusCode);
        var revised = host.Request() with { StartsAt = new DateTime(2027, 3, 8, 8, 0, 0),
            EndsAt = new DateTime(2027, 3, 8, 12, 0, 0), Reason = "Prática editada",
            SoftwareIds = new List<int> { softwareId } };
        var updated = await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(revised, version));
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(single with { TurnExceptionConfirmed = true }, version))).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1, await db.Classes.Where(c => c.Id == host.ClassId).Select(c => c.ShiftId).SingleAsync());
            Assert.Empty(await db.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
            var edited = await db.Bookings.SingleAsync(b => b.Id == id);
            Assert.Equal(revised.StartsAt, edited.StartsAt);
            Assert.Equal(BookingRecurrence.Semanal, edited.Recurrence);
            Assert.False(edited.TurnExceptionConfirmed);
            Assert.Equal(softwareId, await db.BookingSoftware.Where(s => s.BookingRequestId == id)
                .Select(s => s.SoftwareId).SingleAsync());
        }
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/reject", new { })).StatusCode);
        var latestVersion = (await updated.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(single with { TurnExceptionConfirmed = true }, latestVersion))).StatusCode);
        var holidayRequest = await host.Client.PostAsJsonAsync("/api/bookings",
            single with { TurnExceptionConfirmed = true,
                StartsAt = new DateTime(2027, 3, 15, 13, 0, 0),
                EndsAt = new DateTime(2027, 3, 15, 17, 0, 0) });
        Assert.Equal(HttpStatusCode.Created, holidayRequest.StatusCode);
        var holidayId = (await holidayRequest.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
            .GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{holidayId}/confirm", new ConfirmBooking(host.CompatibleRoomId, true,
                ExpectedAvailableDates: new List<DateOnly>()))).StatusCode);
        var approvedRequest = await host.Client.PostAsJsonAsync("/api/bookings",
            single with { TurnExceptionConfirmed = true });
        Assert.Equal(HttpStatusCode.Created, approvedRequest.StatusCode);
        var approvedId = (await approvedRequest.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
            .GetProperty("id").GetInt32();
        int blockingId;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var blocker = new RoomOccupation { RoomId = host.CompatibleRoomId, TeacherId = "other",
                StartsAt = single.StartsAt, EndsAt = single.EndsAt, Kind = OccupationKind.Avulsa };
            db.Occupations.Add(blocker);
            await db.SaveChangesAsync();
            blockingId = blocker.Id;
        }
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{approvedId}/confirm", new ConfirmBooking(host.CompatibleRoomId, true,
                ExpectedAvailableDates: new List<DateOnly>()))).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Occupations.Remove((await db.Occupations.FindAsync(blockingId))!);
            await db.SaveChangesAsync();
        }
        var confirmation = await host.Client.PostAsJsonAsync(
            $"/api/bookings/{approvedId}/confirm", new ConfirmBooking(host.CompatibleRoomId,
                ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1) }));
        Assert.True(confirmation.StatusCode == HttpStatusCode.OK, await confirmation.Content.ReadAsStringAsync());
        var approvedList = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var approvedVersion = approvedList!.Single(b => b.GetProperty("id").GetInt32() == approvedId)
            .GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/bookings/{approvedId}",
            new BookingUpdate(single with { TurnExceptionConfirmed = true }, approvedVersion))).StatusCode);
        using var approvedScope = host.App.Services.CreateScope();
        var approvedDb = approvedScope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await approvedDb.Occupations.CountAsync(o => o.BookingRequestId == approvedId &&
            o.StartsAt == single.StartsAt && o.EndsAt == single.EndsAt));
    }

    [Fact]
    public async Task CalendarCompatibilityConflictsAndPartialConfirmationUseExistingBooking()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var request = host.Request();
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var createdJson = await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        var bookingId = createdJson.GetProperty("id").GetInt32();
        Assert.True(createdJson.GetProperty("qualificationWarning").GetBoolean());
        var listed = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        Assert.Equal("UC", Assert.Single(listed!).GetProperty("curricularUnitName").GetString());

        var suggestions = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/bookings/{bookingId}/suggestions");
        Assert.NotNull(suggestions);
        Assert.Equal(new[] { "Compatible", "Partial", "Incompatible" }, suggestions.Select(x =>
            x.GetProperty("technicalClassification").GetString()));
        Assert.False(suggestions[0].GetProperty("available").GetBoolean());
        var availability = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(
            $"/api/bookings/{bookingId}/availability?roomId={host.CompatibleRoomId}");
        Assert.Equal(5, availability.GetProperty("total").GetInt32());
        Assert.Equal(2, availability.GetProperty("available").GetInt32());
        var days = availability.GetProperty("days").EnumerateArray().ToArray();
        Assert.Equal(2, days.Count(x => x.GetProperty("calendarReason").ValueKind ==
            System.Text.Json.JsonValueKind.String));
        var acceptedDates = new List<DateOnly> { new(2027, 3, 1), new(2027, 3, 29) };
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{bookingId}/confirm", new ConfirmBooking(host.CompatibleRoomId,
                ExpectedAvailableDates: acceptedDates))).StatusCode);
        var confirmed = await host.Client.PostAsJsonAsync($"/api/bookings/{bookingId}/confirm",
            new ConfirmBooking(host.CompatibleRoomId, true, ExpectedAvailableDates: acceptedDates));
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
        var confirmedJson = await confirmed.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.Equal(2, confirmedJson.GetProperty("reservedCount").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{bookingId}/confirm", new ConfirmBooking(host.CompatibleRoomId, true))).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(2, await db.Occupations.CountAsync(x => x.BookingRequestId == bookingId));
        Assert.Equal(1, await db.Occupations.CountAsync(x => x.RoomId == host.CompatibleRoomId &&
            x.StartsAt == new DateTime(2027, 3, 8, 8, 0, 0)));
        Assert.Equal(1, await db.Loans.CountAsync(x => x.Status == LoanStatus.Aprovado));
        var audit = await db.AuditEntries.AsNoTracking().Where(a => a.EntityType == "Booking" &&
            a.EntityId == bookingId.ToString()).OrderBy(a => a.Id).ToListAsync();
        Assert.Equal(new[] { "Criada", "Confirmada" }, audit.Select(a => a.Action).ToArray());
        Assert.All(audit, entry => Assert.Equal("teacher", entry.ActorId));
        Assert.Contains("ApprovedRoomId", audit[1].AfterJson);
        Assert.Empty(await db.Notifications.Where(n => n.RelatedType == "Booking" &&
            n.RelatedId == bookingId).ToListAsync()); // confirmação própria já foi mostrada na tela
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden,
            (await host.Client.GetAsync($"/api/audit/Booking/{bookingId}")).StatusCode);
    }

    [Fact]
    public async Task InvalidPedagogicalLinksAndOtherTeachersAreRejectedWhileLegacyBookingsRemain()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            host.Request() with { CurricularCapabilityId = 99999 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            host.Request() with { CurricularUnitId = 99999 })).StatusCode);
        var owned = await host.Client.PostAsJsonAsync("/api/bookings", host.Request());
        var otherBookingId = (await owned.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
            .GetProperty("id").GetInt32();
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/bookings",
            host.Request())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(
            $"/api/bookings/{otherBookingId}/suggestions")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(
            $"/api/bookings/{otherBookingId}/availability?roomId={host.CompatibleRoomId}")).StatusCode);
        host.AsTeacher();
        var legacy = host.Request() with { CurricularUnitId = null, CurricularCapabilityId = null };
        var response = await host.Client.PostAsJsonAsync("/api/bookings", legacy);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var options = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            "/api/bookings/pedagogical-options");
        var option = Assert.Single(options!);
        Assert.True(option.GetProperty("qualificationWarning").GetBoolean());
    }

    [Fact]
    public async Task PartialRoomAndCalendarOnlyDateCannotBeConfirmed()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var created = await host.Client.PostAsJsonAsync("/api/bookings", host.Request());
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var options = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions");
        var partialRoomId = options![1].GetProperty("id").GetInt32();
        Assert.Equal("Partial", options[1].GetProperty("technicalClassification").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{id}/confirm", new ConfirmBooking(partialRoomId, true))).StatusCode);

        var holiday = host.Request() with { StartsAt = new DateTime(2027, 3, 15, 8, 0, 0),
            EndsAt = new DateTime(2027, 3, 15, 12, 0, 0), Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = null, WeekdaysMask = 0 };
        created = await host.Client.PostAsJsonAsync("/api/bookings", holiday);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var availability = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(
            $"/api/bookings/{id}/availability?roomId={host.CompatibleRoomId}");
        Assert.Equal(0, availability.GetProperty("available").GetInt32());
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{id}/confirm", new ConfirmBooking(host.CompatibleRoomId, true))).StatusCode);
    }

    [Fact]
    public async Task ConflictAddedAfterPreviewIsRecheckedBeforeSaving()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var single = host.Request() with { Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = null, WeekdaysMask = 0 };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", single);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var before = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(
            $"/api/bookings/{id}/availability?roomId={host.CompatibleRoomId}");
        Assert.Equal(1, before.GetProperty("available").GetInt32());
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Occupations.Add(new RoomOccupation { RoomId = host.CompatibleRoomId, TeacherId = "other",
                StartsAt = single.StartsAt, EndsAt = single.EndsAt, Kind = OccupationKind.Avulsa });
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(
            $"/api/bookings/{id}/confirm", new ConfirmBooking(host.CompatibleRoomId,
                ExpectedAvailableDates: new List<DateOnly> { new(2027, 3, 1) }))).StatusCode);
        using var check = host.App.Services.CreateScope();
        Assert.False(await check.ServiceProvider.GetRequiredService<AppDbContext>().Occupations
            .AnyAsync(x => x.BookingRequestId == id));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task EmptyCatalogAllowsBookingAndDraftDatesMustStayInSemester(bool withCapability)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CapabilityEnvironmentRequirements.Remove(await db.CapabilityEnvironmentRequirements.SingleAsync());
            await db.SaveChangesAsync();
        }
        var single = host.Request() with { Recurrence = BookingRecurrence.Nenhuma,
            RepeatUntil = null, WeekdaysMask = 0,
            CurricularCapabilityId = withCapability ? host.CapabilityId : null };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", single);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var suggestions = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/bookings/{id}/suggestions");
        Assert.Equal("Compatible", suggestions!.Single(x => x.GetProperty("id").GetInt32() == host.CompatibleRoomId)
            .GetProperty("technicalClassification").GetString());
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        var list = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings");
        var version = Assert.Single(list!).GetProperty("version").GetString()!;
        var outside = single with { StartsAt = new DateTime(2027, 4, 5, 8, 0, 0),
            EndsAt = new DateTime(2027, 4, 5, 12, 0, 0) };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", outside)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            host.Request() with { RepeatUntil = new DateOnly(2027, 4, 1) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(outside, version))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(single, version))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm)).StatusCode);
    }

    [Fact]
    public async Task ActivityOverridesPersistAndApplyToInstructorTransfer()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        (await db.Assignments.SingleAsync()).NeedsProjector = true;
        await db.SaveChangesAsync();
        var input = host.Request() with
        {
            Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0,
            NeedsStudentComputers = true, MinRamGb = 8, RequirementOverrides = new(RequiredComputers: 10)
        };
        var invalid = input with { RequirementOverrides = new(RequiredComputers: 0) };
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", invalid)).StatusCode);
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        created.EnsureSuccessStatusCode();
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var saved = await db.Bookings.AsNoTracking().SingleAsync(b => b.Id == id);
        Assert.Equal(10, saved.RequirementOverrides!.RequiredComputers);
        var roomB = await db.Rooms.SingleAsync(r => r.Name == "B");
        var suggestions = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions");
        Assert.Equal("Compatible", suggestions!.Single(r => r.GetProperty("id").GetInt32() == roomB.Id)
            .GetProperty("technicalClassification").GetString());
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm)).EnsureSuccessStatusCode();
        var occurrence = await db.Occupations.SingleAsync(o => o.BookingRequestId == id);
        var options = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/occupations/{occurrence.Id}/room-options");
        Assert.True(options!.Single(r => r.GetProperty("id").GetInt32() == roomB.Id).GetProperty("compatible").GetBoolean());
        var roomC = await db.Rooms.SingleAsync(r => r.Name == "C");
        var restricted = options!.Single(r => r.GetProperty("id").GetInt32() == roomC.Id);
        Assert.Contains("Necessários: 10", restricted.GetProperty("technicalReasons").ToString());
        Assert.Contains(restricted.GetProperty("technicalFindings").EnumerateArray(), finding =>
            finding.GetProperty("requirement").GetString() == "computers" &&
            finding.GetProperty("detail").GetString()!.Contains("Necessários: 10"));
        var transfer = await host.Client.PutAsJsonAsync($"/api/occupations/{occurrence.Id}/room", new MoveOccupation(roomC.Id));
        Assert.Equal(HttpStatusCode.Conflict, transfer.StatusCode);
        Assert.Equal(20, (await db.CapabilityEnvironmentRequirements.SingleAsync()).RequiredComputers);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task BookingChecksAdditionalAndCatalogRequirements(bool withCapability)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        var input = host.Request() with { CurricularCapabilityId = withCapability ? host.CapabilityId : null,
            Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0 };
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var catalog = new ResourceCatalogItem { Name = "Kit têxtil", NormalizedName = "KIT TÊXTIL", Category = "Equipamento" };
            db.CurricularUnitResourceRequirements.Add(new CurricularUnitResourceRequirement
            { CurricularUnitId = host.UnitId, ResourceCatalogItem = catalog, Quantity = 1 });
            db.RoomResources.Add(new RoomResource { RoomId = host.CompatibleRoomId, ResourceCatalogItem = catalog,
                Name = catalog.Name, NormalizedName = catalog.NormalizedName, Type = catalog.Category,
                NormalizedType = "EQUIPAMENTO", Quantity = 1, OperationalQuantity = null });
            (await db.Assignments.SingleAsync()).NeedsTeacherComputer = true;
            (await db.Rooms.FindAsync(host.CompatibleRoomId))!.HasTeacherComputer = true;
            await db.SaveChangesAsync();
        }
        var created = await host.Client.PostAsJsonAsync("/api/bookings", input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        var suggestions = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions");
        var room = suggestions!.Single(x => x.GetProperty("id").GetInt32() == host.CompatibleRoomId);
        Assert.Equal("Partial", room.GetProperty("technicalClassification").GetString());
        var unknown = await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm);
        Assert.Equal(HttpStatusCode.Conflict, unknown.StatusCode);
        Assert.Contains("technicalReasons", await unknown.Content.ReadAsStringAsync());
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.RoomResources.SingleAsync()).OperationalQuantity = 1;
            (await db.Rooms.FindAsync(host.CompatibleRoomId))!.HasTeacherComputer = false;
            await db.SaveChangesAsync();
        }
        var mismatch = await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm);
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode);
        Assert.Contains("Computador do instrutor", await mismatch.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task BookingCatalogResourcesPersistWithInventoryWarnings(bool withCapability)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        int resourceId;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var item = new ResourceCatalogItem { Name = "Máquina reta", NormalizedName = "MÁQUINA RETA", Category = "Costura" };
            db.RoomResources.Add(new RoomResource { RoomId = host.CompatibleRoomId, ResourceCatalogItem = item,
                Name = item.Name, NormalizedName = item.NormalizedName, Type = item.Category, NormalizedType = "COSTURA",
                Quantity = 4, OperationalQuantity = null });
            await db.SaveChangesAsync();
            resourceId = item.Id;
        }
        var request = host.Request() with { CurricularCapabilityId = withCapability ? host.CapabilityId : null,
            Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0,
            Resources = [new(resourceId, 2)] };
        foreach (var invalid in new List<BookingResourceInput>[] {
            [null!], [new(resourceId, 0)], [new(resourceId, 100001)], [new(int.MaxValue, 1)],
            [new(resourceId, 1), new(resourceId, 2)] })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
                request with { Resources = invalid })).StatusCode);
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var listed = Assert.Single((await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings"))!);
        Assert.Equal("Máquina reta", Assert.Single(listed.GetProperty("resources").EnumerateArray()).GetProperty("name").GetString());
        var version = listed.GetProperty("version").GetString()!;
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(request, version))).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(request with { Resources = [new(resourceId, -1)] }, version))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(request with { Resources = [new(resourceId, 3)] }, version))).StatusCode);
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        var unknown = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions");
        var unknownRoom = unknown!.Single(x => x.GetProperty("id").GetInt32() == host.CompatibleRoomId);
        Assert.True(unknownRoom.GetProperty("compatible").GetBoolean());
        Assert.Contains(unknownRoom.GetProperty("technicalFindings").EnumerateArray(),
            finding => finding.GetProperty("status").GetString() == "Warning" &&
                finding.GetProperty("detail").GetString()!.Contains("desconhecida"));
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.RoomResources.SingleAsync()).OperationalQuantity = 2;
            await db.SaveChangesAsync();
        }
        var suggestions = await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>($"/api/bookings/{id}/suggestions");
        var insufficient = suggestions!.Single(x => x.GetProperty("id").GetInt32() == host.CompatibleRoomId);
        Assert.True(insufficient.GetProperty("compatible").GetBoolean());
        Assert.Contains(insufficient.GetProperty("technicalFindings").EnumerateArray(),
            finding => finding.GetProperty("status").GetString() == "Warning" &&
                finding.GetProperty("detail").GetString()!.Contains("Máquina reta"));
        listed = Assert.Single((await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings"))!);
        Assert.Equal(3, Assert.Single(listed.GetProperty("resources").EnumerateArray()).GetProperty("quantity").GetInt32());
        version = listed.GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(request with { Resources = null }, version))).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(3, (await db.Bookings.Include(b => b.Resources).SingleAsync(b => b.Id == id)).Resources.Single().Quantity);
            (await db.RoomResources.SingleAsync()).OperationalQuantity = 3;
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm)).StatusCode);
    }

    [Theory]
    [InlineData(false, null)]
    [InlineData(true, null)]
    [InlineData(false, 0)]
    [InlineData(true, 0)]
    [InlineData(false, -1)]
    [InlineData(true, -1)]
    public async Task BookingResourcesWarnAndAllowConfirmation(bool withCapability, int? operational)
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        int resourceId;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var item = new ResourceCatalogItem { Name = "Máquina reta", NormalizedName = "MÁQUINA RETA", Category = "Costura" };
            db.ResourceCatalog.Add(item);
            if (operational != -1)
                db.RoomResources.Add(new RoomResource { RoomId = host.CompatibleRoomId, ResourceCatalogItem = item,
                    Name = item.Name, NormalizedName = item.NormalizedName, Type = item.Category, NormalizedType = "COSTURA",
                    Quantity = 2, OperationalQuantity = operational });
            await db.SaveChangesAsync(); resourceId = item.Id;
        }
        var request = host.Request() with { CurricularCapabilityId = withCapability ? host.CapabilityId : null,
            Recurrence = BookingRecurrence.Nenhuma, RepeatUntil = null, WeekdaysMask = 0, Resources = [new(resourceId, 2)] };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
        var confirm = new ConfirmBooking(host.CompatibleRoomId, ExpectedAvailableDates: [new(2027, 3, 1)]);
        host.AsOtherTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm)).StatusCode);
        host.AsTeacher();
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var smallRoom = await db.Rooms.SingleAsync(r => r.Seats == 20);
            Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm",
                confirm with { RoomId = smallRoom.Id })).StatusCode);
        }
        var confirmed = await host.Client.PostAsJsonAsync($"/api/bookings/{id}/confirm", confirm);
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
        var result = (await confirmed.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>());
        Assert.Contains("Máquina reta", Assert.Single(result.GetProperty("technicalWarnings").EnumerateArray()).GetString());
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        var audit = await context.AuditEntries.SingleAsync(a => a.EntityType == "Booking" && a.EntityId == id.ToString() && a.Action == "Confirmada");
        Assert.Contains("TechnicalWarnings", audit.AfterJson);
        Assert.Single(await context.Occupations.Where(o => o.BookingRequestId == id).ToListAsync());
    }

    [Fact]
    public async Task BookingCatalogResourceCanBeRemovedWithoutDeletingInventory()
    {
        await using var host = await Host.CreateAsync();
        host.AsTeacher();
        int resourceId;
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var item = new ResourceCatalogItem { Name = "Máquina reta", NormalizedName = "MÁQUINA RETA", Category = "Costura" };
            db.ResourceCatalog.Add(item); await db.SaveChangesAsync(); resourceId = item.Id;
        }
        var request = host.Request() with { Resources = [new(resourceId, 1)] };
        var created = await host.Client.PostAsJsonAsync("/api/bookings", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var listed = Assert.Single((await host.Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/bookings"))!);
        var id = listed.GetProperty("id").GetInt32();
        var version = listed.GetProperty("version").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PutAsJsonAsync($"/api/bookings/{id}",
            new BookingUpdate(request with { Resources = [] }, version))).StatusCode);
        using var check = host.App.Services.CreateScope();
        var context = check.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty((await context.Bookings.Include(b => b.Resources).SingleAsync(b => b.Id == id)).Resources);
        Assert.True(await context.ResourceCatalog.AnyAsync(r => r.Id == resourceId));
    }

    private sealed class Host : IAsyncDisposable
    {
        private readonly SqliteConnection connection;
        public WebApplication App { get; }
        public HttpClient Client { get; }
        public int ClassId { get; private set; }
        public int UnitId { get; private set; }
        public int CapabilityId { get; private set; }
        public int CompatibleRoomId { get; private set; }
        private Host(WebApplication app, SqliteConnection connection)
        { App = app; this.connection = connection; Client = app.GetTestClient(); }

        public static async Task<Host> CreateAsync(bool independentConnections = false)
        {
            var connection = new SqliteConnection(independentConnections
                ? $"Data Source={Path.Combine(Path.GetTempPath(), $"salagest-reservas-{Guid.NewGuid():N}.db")};Pooling=False"
                : "Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(o => {
                if (independentConnections) o.UseSqlite(connection.ConnectionString);
                else o.UseSqlite(connection);
            });
            builder.Services.AddIdentityCore<AppUser>().AddRoles<IdentityRole>()
                .AddEntityFrameworkStores<AppDbContext>().AddSignInManager();
            builder.Services.AddAuthentication("Test")
                .AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>("Test", _ => { });
            builder.Services.AddAuthorization(o => o.AddPolicy("Admin", p => p.RequireRole("Admin")));
            var app = builder.Build();
            app.UseAuthentication(); app.UseAuthorization(); app.MapSalaGestEndpoints();
            await app.StartAsync();
            var host = new Host(app, connection);
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            db.Users.AddRange(new AppUser { Id = "admin", UserName = "admin" },
                new AppUser { Id = "teacher", UserName = "teacher" },
                new AppUser { Id = "other", UserName = "other" });
            db.Roles.Add(new IdentityRole { Id = "professor-role", Name = "Professor", NormalizedName = "PROFESSOR" });
            db.UserRoles.Add(new IdentityUserRole<string> { UserId = "teacher", RoleId = "professor-role" });
            var semester = new Semester { Name = "2027.1", StartDate = new DateOnly(2027, 3, 1),
                EndDate = new DateOnly(2027, 3, 31) };
            var shift = new SchoolShift { Name = "Manhã", StartsAt = new TimeOnly(8, 0), EndsAt = new TimeOnly(12, 0) };
            var course = new Course { Code = "C", NormalizedCode = "C", Name = "Curso", NormalizedName = "CURSO" };
            var module = new CourseModule { Course = course, Name = "Módulo", NormalizedName = "MÓDULO", Order = 1 };
            var unit = new CurricularUnit { CourseModule = module, Code = "U", NormalizedCode = "U", Name = "UC", NormalizedName = "UC" };
            var capability = new CurricularCapability { CurricularUnit = unit, Description = "Modelagem", NormalizedDescription = "MODELAGEM",
                Contents = "CAD", RequiredHours = 4, Order = 1,
                EnvironmentRequirement = new CapabilityEnvironmentRequirement { RoomKind = RoomKind.Laboratorio,
                    RequiredComputers = 20, MinRamGb = 16 } };
            var classGroup = new ClassGroup { Name = "Turma", Students = 25, Semester = semester, Course = course };
            db.Assignments.Add(new TeachingAssignment { TeacherId = "teacher", ClassGroup = classGroup,
                CurricularUnit = unit, DisciplineName = "UC", Weekday = 1, PreferredShift = shift });
            db.CurricularCapabilities.Add(capability);
            var compatible = new Room { Name = "A", Kind = RoomKind.Laboratorio, Seats = 30,
                ComputerGroups = { new ComputerGroup { Description = "A", Quantity = 20, OperationalQuantity = 20, RamGb = 16 } } };
            db.Rooms.AddRange(compatible,
                new Room { Name = "B", Kind = RoomKind.Laboratorio, Seats = 30,
                    ComputerGroups = { new ComputerGroup { Description = "B", Quantity = 10, OperationalQuantity = 10, RamGb = 16 } } },
                new Room { Name = "C", Kind = RoomKind.Laboratorio, Seats = 20 });
            db.AcademicCalendarEvents.AddRange(
                new AcademicCalendarEvent { Semester = semester, StartDate = new DateOnly(2027, 3, 15),
                    EndDate = new DateOnly(2027, 3, 15), Kind = AcademicDayKind.Holiday, Description = "Feriado" },
                new AcademicCalendarEvent { Semester = semester, StartDate = new DateOnly(2027, 3, 22),
                    EndDate = new DateOnly(2027, 3, 22), Kind = AcademicDayKind.Ead, Description = "EAD" });
            await db.SaveChangesAsync();
            db.Occupations.Add(new RoomOccupation { RoomId = compatible.Id, TeacherId = "other",
                StartsAt = new DateTime(2027, 3, 8, 8, 0, 0), EndsAt = new DateTime(2027, 3, 8, 12, 0, 0),
                Kind = OccupationKind.Avulsa });
            await db.SaveChangesAsync();
            var occupied = await db.Occupations.SingleAsync();
            var loanBooking = new BookingRequest { TeacherId = "other", StartsAt = occupied.StartsAt,
                EndsAt = occupied.EndsAt, Students = 1, Reason = "Empréstimo existente", Status = BookingStatus.Aprovada };
            db.Loans.Add(new RoomLoan { RoomOccupationId = occupied.Id, BookingRequest = loanBooking,
                BorrowerId = "other", Status = LoanStatus.Aprovado, Reason = "Aula anterior" });
            await db.SaveChangesAsync();
            host.ClassId = classGroup.Id; host.UnitId = unit.Id;
            host.CapabilityId = capability.Id; host.CompatibleRoomId = compatible.Id;
            return host;
        }

        public BookingCreate Request() => new(ClassId, new DateTime(2027, 3, 1, 8, 0, 0),
            new DateTime(2027, 3, 1, 12, 0, 0), 25, false, false, false, HardwareTier.Basico,
            new List<int>(), "Modelagem", null, BookingRecurrence.Semanal, new DateOnly(2027, 3, 29),
            WeekdaysMask: 2, CurricularUnitId: UnitId, CurricularCapabilityId: CapabilityId);
        public void AsTeacher() => SetRole("teacher");
        public void AsOtherTeacher() => SetRole("other");
        public void AsAdmin() => SetRole("admin");
        private void SetRole(string id)
        { Client.DefaultRequestHeaders.Remove("X-Test-User"); Client.DefaultRequestHeaders.Add("X-Test-User", id); }
        public async ValueTask DisposeAsync()
        {
            var path = connection.DataSource;
            Client.Dispose(); await App.DisposeAsync(); await connection.DisposeAsync();
            if (!string.IsNullOrEmpty(path) && path != ":memory:") File.Delete(path);
        }
    }

    private sealed class HeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger, UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-User", out var id))
                return Task.FromResult(AuthenticateResult.NoResult());
            var identity = new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, id.ToString()),
                new Claim(ClaimTypes.Role, id == "admin" ? "Admin" : "Professor") }, "Test");
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), "Test")));
        }
    }
}
