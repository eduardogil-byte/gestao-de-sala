using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Endpoints;
using SalaGest.Api.Models;
using SalaGest.Api.Services;
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class AuthenticationPermissionTests
{
    [Fact]
    public async Task AdministrativeRegistrationIssuesDistinctTemporaryPasswordsAndRequiresFirstAccessChange()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        const string email = "first-access-instructor@example.test";
        async Task<string> Register(string address, string role)
        {
            var response = await host.Client.PostAsJsonAsync("/api/auth/register", new { name = "Conta de teste", email = address, role });
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            var password = body.GetProperty("temporaryPassword").GetString();
            Assert.False(string.IsNullOrWhiteSpace(password));
            return password!;
        }

        var password = await Register(email, "Professor");
        Assert.NotEqual(password, await Register("first-access-admin@example.test", "Admin"));
        var directory = await host.Client.GetStringAsync("/api/accounts");
        Assert.DoesNotContain(password, directory);

        async Task LoginWithPassword(string value)
        {
            var response = await host.Client.PostAsJsonAsync("/api/auth/login", new { email, password = value });
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        }

        await LoginWithPassword(password);
        Assert.True((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync("/api/teachers")).StatusCode);
        const string newPassword = "FirstAccessChanged456!";
        (await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "", newPassword })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.PostAsJsonAsync("/api/auth/login", new { email, password })).StatusCode);
        await LoginWithPassword(newPassword);
        Assert.False((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/teachers")).StatusCode);
    }

    [Fact]
    public async Task AdministratorCanResetAdministratorPasswordAndMustChangeItBeforeAccess()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        const string email = "resetadmin@example.test";
        var registered = await host.Client.PostAsJsonAsync("/api/auth/register", new
        {
            name = "Administrador de teste", email, password = "InitialTest123!", role = "Admin"
        });
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);
        var accounts = await host.Client.GetFromJsonAsync<JsonElement>("/api/accounts");
        var administratorId = accounts.EnumerateArray().Single(account => account.GetProperty("email").GetString() == email).GetProperty("id").GetString();
        var resetPath = $"/api/accounts/{administratorId}/reset-password";

        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync(resetPath, null)).StatusCode);
        await host.Login("admin");
        async Task<string> Reset()
        {
            var response = await host.Client.PostAsync(resetPath, null);
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            return body.GetProperty("temporaryPassword").GetString()!;
        }
        var firstPassword = await Reset();
        var temporaryPassword = await Reset();
        Assert.NotEqual(firstPassword, temporaryPassword);

        async Task LoginWithPassword(string password)
        {
            var response = await host.Client.PostAsJsonAsync("/api/auth/login", new { email, password });
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        }

        await LoginWithPassword(temporaryPassword);
        Assert.True((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "", newPassword = temporaryPassword })).StatusCode);
        const string newPassword = "ChangedTest456!";
        Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "", newPassword })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        await LoginWithPassword(newPassword);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/accounts")).StatusCode);

        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync(resetPath, null)).StatusCode);
        Assert.False((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        await LoginWithPassword(newPassword);
    }

    [Fact]
    public async Task AdminResetsInstructorPasswordAndRequiresChangeBeforeAccess()
    {
        await using var host = await Host.Create();
        await host.Login("teacher");
        var teacher = await host.Client.GetFromJsonAsync<JsonElement>("/api/me");
        var teacherId = teacher.GetProperty("id").GetString();
        var oldToken = host.Client.DefaultRequestHeaders.Authorization!.Parameter;
        var resetPath = $"/api/teachers/{teacherId}/reset-password";
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync(resetPath, null)).StatusCode);

        await host.Login("admin");
        var admin = await host.Client.GetFromJsonAsync<JsonElement>("/api/me");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsync($"/api/teachers/{admin.GetProperty("id").GetString()}/reset-password", null)).StatusCode);
        var reset = await host.Client.PostAsync(resetPath, null);
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
        var temporaryPassword = (await reset.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("temporaryPassword").GetString();
        Assert.False(string.IsNullOrWhiteSpace(temporaryPassword));
        var firstTemporaryPassword = temporaryPassword!;
        var secondReset = await host.Client.PostAsync(resetPath, null);
        Assert.Equal(HttpStatusCode.OK, secondReset.StatusCode);
        temporaryPassword = (await secondReset.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("temporaryPassword").GetString();
        Assert.False(string.IsNullOrWhiteSpace(temporaryPassword));
        Assert.NotEqual(firstTemporaryPassword, temporaryPassword);
        host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", oldToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);

        async Task LoginWithPassword(string password)
        {
            host.Client.DefaultRequestHeaders.Authorization = null;
            var response = await host.Client.PostAsJsonAsync("/api/auth/login", new { email = "teacher@example.test", password });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        }

        await LoginWithPassword(temporaryPassword!);
        Assert.True((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync("/api/teachers")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "", newPassword = temporaryPassword })).StatusCode);
        const string newPassword = "NovaSenha456!";
        var changed = await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "", newPassword });
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        await LoginWithPassword(newPassword);
        Assert.False((await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("requiresPasswordChange").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/teachers")).StatusCode);

        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var audit = await db.AuditEntries.Where(entry => entry.EntityId == teacherId && entry.Action.Contains("Senha temporária")).ToListAsync();
        Assert.Equal(3, audit.Count);
        Assert.All(audit, entry => {
            Assert.DoesNotContain(firstTemporaryPassword, entry.AfterJson ?? "");
            Assert.DoesNotContain(temporaryPassword!, entry.AfterJson ?? "");
        });
    }

    [Fact]
    public async Task ClassAndRoomCodesAreUniqueAndClassCorrectionKeepsIdentity()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        var semester = await host.Client.PostAsJsonAsync("/api/semesters", new
        {
            name = "2026/2", startDate = "2026-10-01", endDate = "2026-12-20"
        });
        Assert.Equal(HttpStatusCode.Created, semester.StatusCode);
        var semesterId = (await semester.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var shift = await host.Client.PostAsJsonAsync("/api/shifts", new { name = "Manhã", startsAt = "08:00:00", endsAt = "12:00:00" });
        Assert.Equal(HttpStatusCode.Created, shift.StatusCode);
        var shiftId = (await shift.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var first = await host.Client.PostAsJsonAsync("/api/classes", new { semesterId, code = "001", name = "Mecatrônica", students = 25, shiftId });
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        var classId = (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync("/api/classes",
            new { semesterId, code = " 001 ", name = "Outra", students = 20, shiftId })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"/api/classes/{classId}",
            new { name = "Mecatrônica corrigida", code = "002" })).StatusCode);
        var room = new { code = "LAB-01", name = "Laboratório", location = "Bloco A", kind = 2,
            seats = 30, desks = 30, hasProjector = false, hasTeacherComputer = false,
            hasInternet = true, active = true, computerGroups = Array.Empty<object>() };
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/rooms", room)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync("/api/rooms",
            new { room.name, room.location, room.kind, room.seats, room.desks, room.hasProjector,
                room.hasTeacherComputer, room.hasInternet, room.active, room.computerGroups, code = "lab-01" })).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var saved = await db.Classes.SingleAsync();
            Assert.Equal(classId, saved.Id);
            Assert.Equal("002", saved.Code);
            Assert.Equal(25, saved.Students);
            Assert.Equal("LAB-01", (await db.Rooms.SingleAsync()).Code);
        }
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync($"/api/classes/{classId}",
            new { name = "Indevido", code = "003" })).StatusCode);
    }
    [Fact]
    public async Task AdminBookingRequiresProfessorAndPreservesResponsibleTeacher()
    {
        await using var host = await Host.Create();
        var day = DateTime.Today.AddDays(7);
        var startsAt = day.AddHours(8);
        var endsAt = day.AddHours(12);
        string teacherId;
        string adminId;
        BookingCreate booking;
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            teacherId = (await users.FindByEmailAsync("teacher@example.test"))!.Id;
            adminId = (await users.FindByEmailAsync("admin@example.test"))!.Id;
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var shift = new SchoolShift { Name = "Manhã", StartsAt = new(8, 0), EndsAt = new(12, 0) };
            var semester = new Semester { Name = "Teste", StartDate = DateOnly.FromDateTime(day.AddDays(-7)), EndDate = DateOnly.FromDateTime(day.AddDays(7)) };
            var course = new Course { Code = "T", NormalizedCode = "T", Name = "Teste", NormalizedName = "TESTE" };
            var module = new CourseModule { Course = course, Name = "Módulo", NormalizedName = "MÓDULO", Order = 1 };
            var unit = new CurricularUnit { CourseModule = module, Code = "U", NormalizedCode = "U", Name = "UC", NormalizedName = "UC" };
            var group = new ClassGroup { Name = "Turma", Semester = semester, Course = course, CourseModule = module, Shift = shift, Students = 20 };
            db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroup = group, CurricularUnit = unit, TeacherId = teacherId, DeliveryMode = UnitDeliveryMode.Presencial });
            await db.SaveChangesAsync();
            booking = new(group.Id, startsAt, endsAt, 20, false, false, false, HardwareTier.Basico, [], "Aula", null, CurricularUnitId: unit.Id);
        }
        await host.Login("admin");
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings", booking)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/bookings",
            booking with { TeacherId = adminId })).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/bookings",
            booking with { TeacherId = teacherId })).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(teacherId, (await db.Bookings.SingleAsync()).TeacherId);
            Assert.Equal(adminId, (await db.AuditEntries.SingleAsync(x => x.EntityType == "Booking")).ActorId);
        }
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/bookings",
            booking with { TeacherId = adminId })).StatusCode);
    }
    [Fact]
    public async Task ArchiveRevokesAccessAndKeepsFutureClassesUntilReactivation()
    {
        await using var host = await Host.Create();
        await host.Login("teacher");
        var session = host.Client.DefaultRequestHeaders.Authorization;
        var teacherId = (await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("id").GetString()!;
        var path = $"/api/accounts/{teacherId}/archive";
        var archive = new AccountArchiveInput(true);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(path, archive)).StatusCode);
        var start = DateTime.Today.AddDays(10).AddHours(8);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Occupations.Add(new RoomOccupation
            {
                TeacherId = teacherId, Kind = OccupationKind.Aula, StartsAt = start, EndsAt = start.AddHours(4),
                Room = new Room { Code = "LAB", NormalizedCode = "LAB", Name = "Laboratório", Seats = 30, Desks = 30 }
            });
            await db.SaveChangesAsync();
        }
        await host.Login("admin");
        var adminId = (await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync($"/api/accounts/{adminId}/archive", archive)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(path, new { })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, archive)).StatusCode);
        var accounts = await host.Client.GetFromJsonAsync<JsonElement>("/api/accounts");
        Assert.True(accounts.EnumerateArray().Single(a => a.GetProperty("id").GetString() == teacherId).GetProperty("isArchived").GetBoolean());
        var teachers = await host.Client.GetFromJsonAsync<JsonElement>("/api/teachers");
        Assert.Contains(teachers.EnumerateArray(), t => t.GetProperty("id").GetString() == teacherId);
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var lesson = await db.Occupations.SingleAsync();
            Assert.Equal(teacherId, lesson.TeacherId);
            Assert.Equal(start, lesson.StartsAt);
            Assert.Null(lesson.CancelledAtUtc);
        }
        host.Client.DefaultRequestHeaders.Authorization = session;
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        host.Client.DefaultRequestHeaders.Authorization = null;
        var wrong = await host.Client.PostAsJsonAsync("/api/auth/login", new { email = "teacher@example.test", password = "wrong" });
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        var blocked = await host.Client.PostAsJsonAsync("/api/auth/login", new { email = "teacher@example.test", password = "SalaGest123!" });
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        var warning = await blocked.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Sua conta foi arquivada. Procure a administração.", warning.GetProperty("error").GetString());
        Assert.False(warning.TryGetProperty("accessToken", out _));
        await host.Login("admin");
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, new AccountArchiveInput(false))).StatusCode);
        host.Client.DefaultRequestHeaders.Authorization = session;
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        await host.Login("teacher");
    }

    [Fact]
    public async Task FirstAdminInstallationRollsBackInvalidCredentialsAndPreservesLoginOnRetry()
    {
        await using var host = await Host.Create(empty: true);
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        async Task<bool> Initialize()
        {
            using var attempt = host.App.Services.CreateScope();
            return await DbSeed.InitializeFirstAdminAsync(attempt.ServiceProvider, config);
        }
        await Assert.ThrowsAsync<InstallationException>(Initialize);
        config["Seed:AdminEmail"] = "bootstrap@example.test";
        config["Seed:AdminPassword"] = "short";
        await Assert.ThrowsAsync<InstallationException>(Initialize);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Roles.ToListAsync());
        Assert.Empty(await db.Shifts.ToListAsync());
        Assert.Empty(await db.Users.ToListAsync());
        config["Seed:AdminPassword"] = "SalaGest123!";
        Assert.True(await Initialize());
        config["Seed:AdminPassword"] = "Different123!";
        Assert.False(await Initialize());
        Assert.Single(await db.Users.ToListAsync());
        Assert.Equal(3, await db.Shifts.CountAsync());
        await host.Login("bootstrap");
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/accounts")).StatusCode);
    }

    [Fact]
    public async Task DevelopmentBootstrapCreatesAdminButNeverPromotesExistingProfessor()
    {
        await using var host = await Host.Create(empty: true);
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Seed:AdminEmail"] = "bootstrap@example.test",
            ["Seed:AdminPassword"] = "SalaGest123!"
        }).Build();
        // Only the isolated SQLite test database is used here, never a configured SQL Server.
        await DbSeed.InitializeAsync(host.App.Services, config);
        await host.Login("bootstrap");
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/auth/register",
            new { name = "Professor", email = "teacher@example.test", password = "SalaGest123!" })).StatusCode);
        config["Seed:AdminEmail"] = "teacher@example.test";
        await DbSeed.InitializeAsync(host.App.Services, config);
        using var scope = host.App.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        Assert.False(await users.IsInRoleAsync((await users.FindByEmailAsync("teacher@example.test"))!, "Admin"));
    }

    [Fact]
    public async Task InitialAdminCanChangeEmailWithoutRecreatingTheOldLogin()
    {
        await using var host = await Host.Create(empty: true);
        var config = host.App.Configuration;
        config["Seed:AdminEmail"] = "initial@example.test";
        config["Seed:AdminPassword"] = "SalaGest123!";
        await DbSeed.InitializeAsync(host.App.Services, config);
        await host.Login("initial");
        var id = (await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("id").GetString();
        var path = $"/api/accounts/{id}";
        var updated = new UpdateAccount("Administrador", "updated@example.test", null, "Admin");
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(path, updated with { Role = "Professor" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, updated)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        await DbSeed.InitializeAsync(host.App.Services, config);
        host.Client.DefaultRequestHeaders.Authorization = null;
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.PostAsJsonAsync("/api/auth/login",
            new LoginRequest("initial@example.test", "SalaGest123!"))).StatusCode);
        await host.Login("updated");
        var accounts = await host.Client.GetFromJsonAsync<JsonElement>("/api/accounts");
        Assert.Equal(id, accounts.EnumerateArray().Single().GetProperty("id").GetString());
    }

    [Fact]
    public async Task OnlyAnotherActiveAdminCanChangeTheInitialAdminProfile()
    {
        await using var host = await Host.Create();
        host.App.Configuration["Seed:AdminEmail"] = "admin@example.test";
        host.App.Configuration["Seed:AdminPassword"] = "SalaGest123!";
        await host.Login("admin");
        var id = (await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("id").GetString();
        var path = $"/api/accounts/{id}";
        var change = new UpdateAccount("Administrador", "admin@example.test", null, "Professor");
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(path, change)).StatusCode);
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(path, change)).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var other = (await users.FindByEmailAsync("teacher@example.test"))!;
            Assert.True((await users.AddToRoleAsync(other, "Admin")).Succeeded);
        }
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, change)).StatusCode);
        await DbSeed.InitializeAsync(host.App.Services, host.App.Configuration);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        await host.Login("admin");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/teachers")).StatusCode);
    }

    [Fact]
    public async Task WrongLoginLocksAccountButWrongCurrentPasswordDoesNotIncrementFailures()
    {
        await using var host = await Host.Create();
        await host.Login("teacher");
        for (var i = 0; i < 6; i++)
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/auth/change-password",
                new { currentPassword = "wrong", newPassword = "Changed123!" })).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            Assert.Equal(0, await users.GetAccessFailedCountAsync((await users.FindByEmailAsync("teacher@example.test"))!));
        }
        host.Client.DefaultRequestHeaders.Authorization = null;
        for (var i = 0; i < 5; i++)
            Assert.Equal(i == 4 ? HttpStatusCode.TooManyRequests : HttpStatusCode.Unauthorized,
                (await host.Client.PostAsJsonAsync("/api/auth/login", new { email = "teacher@example.test", password = "wrong" })).StatusCode);
    }

    [Fact]
    public async Task RegistrationRequiresAdminAndIgnoresAdditionalClientRoles()
    {
        await using var host = await Host.Create();
        var input = new { name = "Novo professor", email = "new@example.test", password = "SalaGest123!", role = "Professor", roles = new[] { "Admin" } };
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        await host.Login("admin");
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        Assert.Equal("admin@example.test", (await host.Client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("email").GetString());
        using var scope = host.App.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        var created = await users.FindByEmailAsync(input.email);
        Assert.NotNull(created);
        Assert.Equal(new[] { "Professor" }, await users.GetRolesAsync(created));
        await host.Login("new");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
    }

    [Fact]
    public async Task AdminCreatesAdministratorWithRegistrationAndDirectoryPreservesTeacherSelection()
    {
        await using var host = await Host.Create();
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/auth/register",
            new { name = "Admin", email = "blocked@example.test", password = "SalaGest123!", role = "Admin" })).StatusCode);
        await host.Login("admin");
        var response = await host.Client.PostAsJsonAsync("/api/auth/register", new {
            name = "Novo administrador", email = "newadmin@example.test", password = "SalaGest123!",
            registrationNumber = " ADM-01 ", role = "Admin" });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ADM-01", created.GetProperty("registrationNumber").GetString());
        Assert.Equal("Admin", created.GetProperty("role").GetString());
        var accounts = await host.Client.GetFromJsonAsync<JsonElement>("/api/accounts");
        Assert.Equal(3, accounts.GetArrayLength());
        Assert.Contains(accounts.EnumerateArray(), x => x.GetProperty("email").GetString() == "newadmin@example.test");
        var teachers = await host.Client.GetFromJsonAsync<JsonElement>("/api/teachers");
        Assert.Single(teachers.EnumerateArray());
        Assert.DoesNotContain(teachers.EnumerateArray(), x => x.GetProperty("email").GetString() == "newadmin@example.test");
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var user = (await users.FindByEmailAsync("newadmin@example.test"))!;
            Assert.Equal(new[] { "Admin" }, await users.GetRolesAsync(user));
            Assert.True(await users.CheckPasswordAsync(user, "SalaGest123!"));
        }
        await host.Login("newadmin");
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/accounts")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync("/api/auth/register", new {
            name = "Duplicado", email = "duplicate@example.test", password = "SalaGest123!", registrationNumber = "ADM-01" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/auth/register", new {
            name = "Inválido", email = "invalid@example.test", password = "SalaGest123!", role = "Gestor" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync("/api/auth/register", new {
            name = "Inválido", email = "invalid@example.test", password = "SalaGest123!", registrationNumber = new string('1', 31) })).StatusCode);
        using var finalScope = host.App.Services.CreateScope();
        Assert.Equal(4, await finalScope.ServiceProvider.GetRequiredService<AppDbContext>().Users.CountAsync());
    }

    [Fact]
    public async Task AdminUpdatesTeacherRegistrationDataAndEmailBecomesLogin()
    {
        await using var host = await Host.Create();
        string teacherId, adminId, rolelessId;
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            teacherId = (await users.FindByEmailAsync("teacher@example.test"))!.Id;
            adminId = (await users.FindByEmailAsync("admin@example.test"))!.Id;
            rolelessId = (await users.FindByEmailAsync("roleless@example.test"))!.Id;
        }
        var path = $"/api/teachers/{teacherId}";
        var input = new { name = " Docente Editado ", email = "edited@example.test", registrationNumber = " 12345 " };
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(path, input)).StatusCode);
        var teacherToken = host.Client.DefaultRequestHeaders.Authorization;
        await host.Login("admin");
        foreach (var invalid in new object[]
        {
            new { name = " ", input.email, input.registrationNumber },
            new { input.name, email = "invalido", input.registrationNumber },
            new { input.name, input.email, registrationNumber = new string('1', 31) }
        })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(path, invalid)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync(path,
            new { input.name, email = "admin@example.test", input.registrationNumber })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PutAsJsonAsync($"/api/teachers/{rolelessId}", input)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PutAsJsonAsync($"/api/teachers/{adminId}", input)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, input)).StatusCode);
        var listed = (await host.Client.GetFromJsonAsync<JsonElement>("/api/teachers")).EnumerateArray().Single();
        Assert.Equal("Docente Editado", listed.GetProperty("displayName").GetString());
        Assert.Equal("edited@example.test", listed.GetProperty("email").GetString());
        Assert.Equal("12345", listed.GetProperty("registrationNumber").GetString());
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/auth/register",
            new { name = "Outro", email = "other@example.test", password = "SalaGest123!" })).StatusCode);
        string otherId;
        using (var scope = host.App.Services.CreateScope())
        {
            otherId = (await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByEmailAsync("other@example.test"))!.Id;
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(adminId, (await db.AuditEntries.SingleAsync(x => x.EntityType == "Teacher")).ActorId);
        }
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PutAsJsonAsync($"/api/teachers/{otherId}",
            new { name = "Outro", email = "other@example.test", registrationNumber = "12345" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"/api/teachers/{otherId}",
            new { name = "Outro", email = "other@example.test", registrationNumber = "  " })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync($"/api/teachers/{otherId}",
            new { name = "Outro", email = "other@example.test" })).StatusCode);
        host.Client.DefaultRequestHeaders.Authorization = teacherToken;
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
        await host.Login("edited");
        var teacherView = (await host.Client.GetFromJsonAsync<JsonElement>("/api/teachers")).EnumerateArray().First();
        Assert.Equal(JsonValueKind.Null, teacherView.GetProperty("registrationNumber").ValueKind);
    }

    [Fact]
    public async Task RoleAssignmentFailureRollsBackUserAndAllowsRetry()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        var input = new { name = "Falha", email = "failure@example.test", password = "SalaGest123!" };
        host.Failure.Enabled = true;
        Assert.Equal(HttpStatusCode.InternalServerError, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        using (var scope = host.App.Services.CreateScope())
            Assert.Null(await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByEmailAsync(input.email));
        host.Client.DefaultRequestHeaders.Authorization = null;
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.PostAsJsonAsync("/api/auth/login", new { input.email, input.password })).StatusCode);
        host.Failure.Enabled = false;
        await host.Login("admin");
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
    }

    [Fact]
    public async Task RolelessAccountCannotUseOperationalRoutes()
    {
        await using var host = await Host.Create();
        await host.Login("roleless");
        foreach (var path in new[] { "/api/bookings", "/api/bookings/pedagogical-options", "/api/loans", "/api/occupations/1/history", "/api/semester-plans", "/api/agenda?from=2027-01-01&to=2027-01-02" })
            Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync("/api/teachers/roleless/availability", Array.Empty<object>())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync("/api/auth/register", new { name = "N", email = "x@example.test", password = "SalaGest123!" })).StatusCode);
    }

    [Theory]
    [InlineData("password")]
    [InlineData("remove-role")]
    [InlineData("remove-add-role")]
    [InlineData("delete")]
    [InlineData("disable")]
    [InlineData("stamp")]
    [InlineData("roles-with-same-stamp")]
    public async Task RevokedTokensCannotReadOrWrite(string reason)
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        if (reason == "password")
            Assert.Equal(HttpStatusCode.OK, (await host.Client.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "SalaGest123!", newPassword = "Changed123!" })).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var user = (await users.FindByEmailAsync("admin@example.test"))!;
            if (reason is "remove-role" or "remove-add-role")
                Assert.True((await users.RemoveFromRoleAsync(user, "Admin")).Succeeded);
            if (reason == "remove-add-role") Assert.True((await users.AddToRoleAsync(user, "Admin")).Succeeded);
            if (reason == "delete")
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.UserRoles.RemoveRange(await db.UserRoles.Where(x => x.UserId == user.Id).ToListAsync());
                await db.SaveChangesAsync();
                Assert.True((await users.DeleteAsync(user)).Succeeded);
            }
            // No Active column exists; indefinite Identity lockout is the existing disabling mechanism.
            if (reason == "disable") Assert.True((await users.SetLockoutEndDateAsync(user, DateTimeOffset.MaxValue)).Succeeded);
            if (reason == "stamp") Assert.True((await users.UpdateSecurityStampAsync(user)).Succeeded);
            if (reason == "roles-with-same-stamp")
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.UserRoles.RemoveRange(await db.UserRoles.Where(x => x.UserId == user.Id).ToListAsync());
                await db.SaveChangesAsync();
            }
        }
        await host.AssertRejectedWithoutWrites();
    }

    [Fact]
    public async Task TemporaryLockoutSuspendsButDoesNotRevokeToken()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            Assert.True((await users.SetLockoutEndDateAsync((await users.FindByEmailAsync("admin@example.test"))!, DateTimeOffset.UtcNow.AddMinutes(1))).Succeeded);
        }
        await host.AssertRejectedWithoutWrites();
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            Assert.True((await users.SetLockoutEndDateAsync((await users.FindByEmailAsync("admin@example.test"))!, DateTimeOffset.UtcNow.AddMinutes(-1))).Succeeded);
        }
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/me")).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task TamperedTokenOrMissingStampIsRejected(bool missingStamp)
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        var token = host.Client.DefaultRequestHeaders.Authorization!.Parameter!;
        if (missingStamp)
        {
            var options = host.App.Services.GetRequiredService<IOptionsMonitor<BearerTokenOptions>>().Get(IdentityConstants.BearerScheme);
            var ticket = options.BearerTokenProtector.Unprotect(token)!;
            var identity = (ClaimsIdentity)ticket.Principal.Identity!;
            var claimType = host.App.Services.GetRequiredService<IOptions<IdentityOptions>>().Value.ClaimsIdentity.SecurityStampClaimType;
            identity.RemoveClaim(identity.FindFirst(claimType)!);
            token = options.BearerTokenProtector.Protect(ticket);
        }
        else token = "invalid-token";
        host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        await host.AssertRejectedWithoutWrites();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StoreFailureReturns503WithoutUsingOldPrivileges(bool rolesQuery)
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        host.Failure.Reads = !rolesQuery;
        host.Failure.RoleReads = rolesQuery;
        await host.AssertRejectedWithoutWrites(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task DuplicateAndExceptionAfterRoleAssignmentLeaveNoPartialAccount()
    {
        await using var host = await Host.Create();
        await host.Login("admin");
        var input = new { name = "Professor", email = "duplicate@example.test", password = "SalaGest123!" };
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync("/api/auth/register", input)).StatusCode);
        host.Failure.AfterRole = true;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await host.Client.PostAsJsonAsync("/api/auth/register",
            new { name = "Failure", email = "exception@example.test", password = "SalaGest123!" })).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.Users.CountAsync(x => x.Email == input.email));
        Assert.False(await db.Users.AnyAsync(x => x.Email == "exception@example.test"));
        Assert.Equal(0, await db.UserRoles.CountAsync(x => !db.Users.Any(u => u.Id == x.UserId)));
    }

    [Fact]
    public async Task FailedStampUpdateRollsBackPermanentRoleChange()
    {
        await using var host = await Host.Create();
        using var scope = host.App.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        var user = (await users.FindByEmailAsync("admin@example.test"))!;
        host.Failure.Stamp = true;
        await Assert.ThrowsAsync<InvalidOperationException>(() => users.RemoveFromRoleAsync(user, "Admin"));
        using var verify = host.App.Services.CreateScope();
        var persisted = verify.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        Assert.True(await persisted.IsInRoleAsync((await persisted.FindByEmailAsync("admin@example.test"))!, "Admin"));
    }

    [Fact]
    public async Task InstitutionalExchangeIssuesBearerSubjectToSameRevocation()
    {
        await using var host = await Host.Create();
        string userId;
        using (var scope = host.App.Services.CreateScope())
            userId = (await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByEmailAsync("admin@example.test"))!.Id;
        var code = host.App.Services.GetRequiredService<InstitutionalLoginTickets>().Create(userId, forLink: false);
        var response = await host.Client.PostAsJsonAsync("/api/auth/institutional/exchange", new { code });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        host.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync("/api/me")).StatusCode);
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            Assert.True((await users.UpdateSecurityStampAsync((await users.FindByIdAsync(userId))!)).Succeeded);
        }
        await host.AssertRejectedWithoutWrites();
    }

    [Fact]
    public async Task ExpiredTokenReturns401()
    {
        await using var host = await Host.Create(TimeSpan.FromSeconds(-1));
        await host.Login("teacher");
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/me")).StatusCode);
    }

    private sealed class FailureSwitch
    {
        public bool Enabled { get; set; }
        public bool Reads { get; set; }
        public bool RoleReads { get; set; }
        public bool AfterRole { get; set; }
        public bool Stamp { get; set; }
    }

    private sealed class TestUserManager(IUserStore<AppUser> store, IOptions<IdentityOptions> options,
        IPasswordHasher<AppUser> hasher, IEnumerable<IUserValidator<AppUser>> validators,
        IEnumerable<IPasswordValidator<AppUser>> passwordValidators, ILookupNormalizer normalizer,
        IdentityErrorDescriber errors, IServiceProvider services, ILogger<UserManager<AppUser>> logger,
        FailureSwitch failure, AppDbContext db) : SessionUserManager(store, options, hasher, validators, passwordValidators, normalizer, errors, services, logger, db)
    {
        public override async Task<IdentityResult> AddToRoleAsync(AppUser user, string role)
        {
            if (failure.Enabled) return IdentityResult.Failed(new IdentityError { Code = "TestFailure" });
            var result = await base.AddToRoleAsync(user, role);
            if (failure.AfterRole) throw new SqliteException("Internal test detail", 1);
            return result;
        }
        public override Task<AppUser?> FindByIdAsync(string userId) => failure.Reads
            ? throw new SqliteException("Internal test detail", 1) : base.FindByIdAsync(userId);
        public override Task<IList<string>> GetRolesAsync(AppUser user) => failure.RoleReads
            ? throw new SqliteException("Internal test detail", 1) : base.GetRolesAsync(user);
        public override Task<IdentityResult> UpdateSecurityStampAsync(AppUser user) => failure.Stamp
            ? Task.FromResult(IdentityResult.Failed(new IdentityError { Code = "StampFailure" })) : base.UpdateSecurityStampAsync(user);
    }

    private sealed class Host(WebApplication app, SqliteConnection connection, FailureSwitch failure) : IAsyncDisposable
    {
        public WebApplication App { get; } = app;
        public HttpClient Client { get; } = app.GetTestClient();
        public FailureSwitch Failure { get; } = failure;
        public async Task AssertRejectedWithoutWrites(HttpStatusCode status = HttpStatusCode.Unauthorized)
        {
            using var scope = App.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var count = await db.Users.CountAsync();
            Assert.Equal(status, (await Client.GetAsync("/api/me")).StatusCode);
            Assert.Equal(status, (await Client.GetAsync("/api/bookings")).StatusCode);
            var response = await Client.PostAsJsonAsync("/api/auth/register", new { name = "Forbidden", email = "blocked-write@example.test", password = "SalaGest123!" });
            Assert.Equal(status, response.StatusCode);
            Assert.DoesNotContain("Internal test detail", await response.Content.ReadAsStringAsync());
            Assert.Equal(count, await db.Users.CountAsync());
            Assert.False(await db.Users.AnyAsync(u => u.Email == "blocked-write@example.test"));
        }
        public async Task Login(string name)
        {
            Client.DefaultRequestHeaders.Authorization = null;
            var response = await Client.PostAsJsonAsync("/api/auth/login", new { email = $"{name}@example.test", password = "SalaGest123!" });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        }
        public static async Task<Host> Create(TimeSpan? lifetime = null, bool empty = false)
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer(); builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlite(connection));
            builder.Services.AddIdentityCore<AppUser>(o => { o.Password.RequiredLength = 8; o.Password.RequireNonAlphanumeric = false; o.Lockout.MaxFailedAccessAttempts = 5; })
                .AddRoles<IdentityRole>().AddEntityFrameworkStores<AppDbContext>().AddSignInManager().AddDefaultTokenProviders();
            var failure = new FailureSwitch();
            builder.Services.AddSingleton(failure);
            builder.Services.AddScoped<UserManager<AppUser>, TestUserManager>();
            builder.Services.AddAuthentication(IdentityConstants.BearerScheme).AddBearerToken(IdentityConstants.BearerScheme,
                o => { if (lifetime is not null) o.BearerTokenExpiration = lifetime.Value; });
            builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
            builder.Services.AddAuthorization(o => o.AddPolicy("Admin", p => p.RequireRole("Admin")));
            builder.Services.Configure<InstitutionalSsoOptions>(o => o.Enabled = true);
            builder.Services.AddSingleton<InstitutionalLoginTickets>(); builder.Services.AddScoped<ExcelReportService>();
            var app = builder.Build(); app.UseAuthentication(); app.UseMiddleware<BearerSessionValidationMiddleware>(); app.UseAuthorization(); app.MapSalaGestEndpoints();
            await app.StartAsync();
            using (var scope = app.Services.CreateScope())
            {
                await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureCreatedAsync();
                if (empty) return new Host(app, connection, failure);
                var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole>>();
                foreach (var role in new[] { "Admin", "Professor" }) Assert.True((await roles.CreateAsync(new IdentityRole(role))).Succeeded);
                var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
                foreach (var name in new[] { "admin", "teacher", "roleless" })
                {
                    var user = new AppUser { UserName = $"{name}@example.test", Email = $"{name}@example.test", DisplayName = name };
                    Assert.True((await users.CreateAsync(user, "SalaGest123!")).Succeeded);
                    if (name != "roleless") Assert.True((await users.AddToRoleAsync(user, name == "admin" ? "Admin" : "Professor")).Succeeded);
                }
            }
            return new Host(app, connection, failure);
        }
        public async ValueTask DisposeAsync() { Client.Dispose(); await App.DisposeAsync(); await connection.DisposeAsync(); }
    }
}
