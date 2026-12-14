using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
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

public class CatalogEditingEndpointTests
{
    [Theory]
    [InlineData("course")]
    [InlineData("module")]
    [InlineData("unit")]
    public async Task CatalogDeletionPreservesChildrenAndExistingLinks(string level)
    {
        await using var host = await Host.CreateAsync();
        var course = await host.Create("/api/courses", new { code = "DEL", name = "Curso", active = true });
        var courseId = course.GetProperty("id").GetInt32();
        var coursePath = $"/api/courses/{courseId}";
        var module = await host.Create(coursePath + "/modules", new { name = "Módulo" });
        var moduleId = module.GetProperty("id").GetInt32();
        var modulePath = $"{coursePath}/modules/{moduleId}";
        var unit = await host.Create(modulePath + "/curricular-units", new { code = "UC", name = "Unidade" });
        var unitId = unit.GetProperty("id").GetInt32();
        var unitPath = $"{modulePath}/curricular-units/{unitId}";
        await host.Create(unitPath + "/capabilities", new { description = "Preservada", requiredHours = 4 });
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Users.Add(new AppUser { Id = "linked", UserName = "linked" });
            db.TeacherCourseQualifications.Add(new() { TeacherId = "linked", CourseId = courseId });
            db.TeacherUnitQualifications.Add(new() { TeacherId = "linked", CurricularUnitId = unitId });
            await db.SaveChangesAsync();
        }
        var path = level == "course" ? coursePath : level == "module" ? modulePath : unitPath;
        host.Client.DefaultRequestHeaders.Remove("X-Test-Role");
        host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Professor");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.DeleteAsync(path)).StatusCode);
        host.Client.DefaultRequestHeaders.Remove("X-Test-Role");
        host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Admin");
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.DeleteAsync(path.Replace($"/courses/{courseId}", "/courses/99999"))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.DeleteAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.DeleteAsync(path)).StatusCode);
        var listPath = level == "course" ? "/api/courses" : level == "module" ? coursePath + "/modules" : modulePath + "/curricular-units";
        Assert.Empty((await host.Client.GetFromJsonAsync<JsonElement>(listPath)).EnumerateArray());
        using (var scope = host.App.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(level == "course", (await db.Courses.SingleAsync()).IsDeleted);
            Assert.Equal(level == "module", (await db.CourseModules.SingleAsync()).IsDeleted);
            Assert.Equal(level == "unit", (await db.CurricularUnits.SingleAsync()).IsDeleted);
            Assert.Single(await db.CurricularCapabilities.ToListAsync());
            Assert.Single(await db.TeacherCourseQualifications.Include(x => x.Course).ToListAsync());
            Assert.Single(await db.TeacherUnitQualifications.Include(x => x.CurricularUnit).ToListAsync());
            Assert.Single(await db.AuditEntries.Where(x => x.Action == "Excluída").ToListAsync());
        }
        var newChild = level == "course" ? await host.Client.PostAsJsonAsync(coursePath + "/modules", new { name = "Novo" }) :
            level == "module" ? await host.Client.PostAsJsonAsync(modulePath + "/curricular-units", new { code = "NEW", name = "Nova" }) :
            await host.Client.PostAsJsonAsync(unitPath + "/capabilities", new { description = "Nova", requiredHours = 4 });
        Assert.Equal(HttpStatusCode.NotFound, newChild.StatusCode);
    }

    [Fact]
    public async Task CapabilityDeletionChecksRoleHierarchyAndLinksAndPreservesAudit()
    {
        await using var host = await Host.CreateAsync();
        var course = await host.Create("/api/courses", new { code = "DEL", name = "Curso", active = true });
        var modules = $"/api/courses/{course.GetProperty("id").GetInt32()}/modules";
        var module = await host.Create(modules, new { name = "Módulo" });
        var units = $"{modules}/{module.GetProperty("id").GetInt32()}/curricular-units";
        var unit = await host.Create(units, new { code = "UC", name = "Unidade", plannedHours = 8 });
        var unitPath = $"{units}/{unit.GetProperty("id").GetInt32()}";
        var capability = await host.Create(unitPath + "/capabilities", new { description = "Livre", requiredHours = 4 });
        var capabilityId = capability.GetProperty("id").GetInt32();
        var path = $"{unitPath}/capabilities/{capabilityId}";
        host.Client.DefaultRequestHeaders.Remove("X-Test-Role");
        host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Professor");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.DeleteAsync(path)).StatusCode);
        host.Client.DefaultRequestHeaders.Remove("X-Test-Role");
        host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Admin");
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.DeleteAsync($"{units}/999999/capabilities/{capabilityId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.DeleteAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.DeleteAsync(path)).StatusCode);
        using var scope = host.App.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.True(await db.AuditEntries.AnyAsync(x => x.EntityType == "CurricularCapability" && x.EntityId == capabilityId.ToString() && x.Action == "Excluída"));
        var linked = await host.Create(unitPath + "/capabilities", new { description = "Vinculada", requiredHours = 4 });
        var linkedId = linked.GetProperty("id").GetInt32();
        db.CapabilityEnvironmentRequirements.Add(new CapabilityEnvironmentRequirement { CurricularCapabilityId = linkedId });
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.DeleteAsync($"{unitPath}/capabilities/{linkedId}")).StatusCode);
        Assert.True(await db.CurricularCapabilities.AnyAsync(x => x.Id == linkedId));
        Assert.True(await db.CapabilityEnvironmentRequirements.AnyAsync(x => x.CurricularCapabilityId == linkedId));
    }

    [Fact]
    public async Task UnitCreationAcceptsOptionalHoursAndRejectsInvalidValues()
    {
        await using var host = await Host.CreateAsync();
        var course = await host.Create("/api/courses", new { code = "C", name = "Curso", active = true });
        var modules = $"/api/courses/{course.GetProperty("id").GetInt32()}/modules";
        var module = await host.Create(modules, new { name = "Módulo" });
        var path = $"{modules}/{module.GetProperty("id").GetInt32()}/curricular-units";
        var undefined = await host.Create(path, new { code = "U1", name = "Sem horas" });
        Assert.Equal(JsonValueKind.Null, undefined.GetProperty("plannedHours").ValueKind);
        var defined = await host.Create(path, new { code = "U2", name = "Com horas", plannedHours = 80.5m });
        Assert.Equal(80.5m, defined.GetProperty("plannedHours").GetDecimal());
        var saved = await host.Client.GetFromJsonAsync<JsonElement>($"{path}/{defined.GetProperty("id").GetInt32()}");
        Assert.Equal(80.5m, saved.GetProperty("plannedHours").GetDecimal());
        foreach (var value in new[] { 0m, -1m, 1.234m, 10000000m })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(path,
                new { code = "INV", name = "Inválida", plannedHours = value })).StatusCode);
    }

    [Fact]
    public async Task OrdersStartAtOneAndAdvanceWithinParentWhileEditingPreservesOrder()
    {
        await using var host = await Host.CreateAsync();
        var course = await host.Create("/api/courses", new { code = "C", name = "Curso", active = true });
        var coursePath = $"/api/courses/{course.GetProperty("id").GetInt32()}";
        var first = await host.Create(coursePath + "/modules", new { name = "Primeiro" });
        var second = await host.Create(coursePath + "/modules", new { name = "Segundo" });
        Assert.Equal(1, first.GetProperty("order").GetInt32());
        Assert.Equal(2, second.GetProperty("order").GetInt32());
        var otherCourse = await host.Create("/api/courses", new { code = "C2", name = "Outro curso", active = true });
        var independentModule = await host.Create($"/api/courses/{otherCourse.GetProperty("id").GetInt32()}/modules", new { name = "Primeiro" });
        Assert.Equal(1, independentModule.GetProperty("order").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(coursePath + "/modules",
            new { name = "Inválido", order = 0 })).StatusCode);
        var legacy = await host.Create(coursePath + "/modules", new { name = "Legado", order = 10 });
        Assert.Equal(10, legacy.GetProperty("order").GetInt32());
        var afterLegacy = await host.Create(coursePath + "/modules", new { name = "Depois do legado" });
        Assert.Equal(11, afterLegacy.GetProperty("order").GetInt32());
        var modulePath = coursePath + $"/modules/{first.GetProperty("id").GetInt32()}";
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(modulePath, new { name = "Renomeado" })).StatusCode);
        var edited = await host.Client.GetFromJsonAsync<JsonElement>(modulePath);
        Assert.Equal(1, edited.GetProperty("order").GetInt32());
        var unit = await host.Create(modulePath + "/curricular-units", new { code = "U", name = "UC" });
        var unitPath = modulePath + $"/curricular-units/{unit.GetProperty("id").GetInt32()}";
        var capability = await host.Create(unitPath + "/capabilities", new { description = "Primeira", requiredHours = 4 });
        Assert.Equal(1, capability.GetProperty("order").GetInt32());
        Assert.Equal("", capability.GetProperty("contents").GetString());
        var next = await host.Create(unitPath + "/capabilities", new { description = "Segunda", contents = "", requiredHours = 6 });
        Assert.Equal(2, next.GetProperty("order").GetInt32());
        var capabilityPath = unitPath + $"/capabilities/{capability.GetProperty("id").GetInt32()}";
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(capabilityPath,
            new { description = "Renomeada", requiredHours = 5, contents = (string?)null })).StatusCode);
        edited = await host.Client.GetFromJsonAsync<JsonElement>(capabilityPath);
        Assert.Equal(1, edited.GetProperty("order").GetInt32());
        Assert.Equal("", edited.GetProperty("contents").GetString());
        var another = await host.Create(modulePath + "/curricular-units", new { code = "U2", name = "UC2" });
        var independent = await host.Create(modulePath + $"/curricular-units/{another.GetProperty("id").GetInt32()}/capabilities",
            new { description = "Outra UC", requiredHours = 4 });
        Assert.Equal(1, independent.GetProperty("order").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(unitPath + "/capabilities",
            new { description = "Inválida", requiredHours = 0 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(unitPath + "/capabilities",
            new { description = "Inválida", requiredHours = 4, contents = new string('X', 4001) })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(unitPath + "/capabilities",
            new { description = "Renomeada", requiredHours = 4 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PostAsJsonAsync(coursePath + "/modules/999999/curricular-units",
            new { code = "U3", name = "Inválida" })).StatusCode);
        host.Client.DefaultRequestHeaders.Remove("X-Test-Role");
        host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Professor");
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync(unitPath + "/capabilities",
            new { description = "Não autorizado", requiredHours = 4 })).StatusCode);
    }

    [Fact]
    public async Task WorkloadSummaryDoesNotRequireShiftAndRetainsOptionalMeetingSimulation()
    {
        await using var host = await Host.CreateAsync();
        var course = await host.Create("/api/courses", new { code = "C", name = "Curso", active = true });
        var basePath = $"/api/courses/{course.GetProperty("id").GetInt32()}/modules";
        var module = await host.Create(basePath, new { name = "Módulo" });
        basePath += $"/{module.GetProperty("id").GetInt32()}/curricular-units";
        var unit = await host.Create(basePath, new { code = "U", name = "UC" });
        basePath += $"/{unit.GetProperty("id").GetInt32()}";
        await host.Client.PutAsJsonAsync(basePath + "/workload", new { plannedHours = 10 });
        await host.Create(basePath + "/capabilities", new { description = "Capacidade", requiredHours = 8 });
        var summary = await host.Client.GetFromJsonAsync<JsonElement>(basePath + "/workload-summary");
        Assert.Equal(2m, summary.GetProperty("missingHours").GetDecimal());
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("hoursPerShift").ValueKind);
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("requiredMeetings").ValueKind);
        var simulated = await host.Client.GetFromJsonAsync<JsonElement>(basePath + "/workload-summary?hoursPerShift=4");
        Assert.Equal(3, simulated.GetProperty("requiredMeetings").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.GetAsync(basePath + "/workload-summary?hoursPerShift=0")).StatusCode);
    }

    private sealed class Host(WebApplication app, SqliteConnection connection) : IAsyncDisposable
    {
        public WebApplication App => app;
        public HttpClient Client { get; } = app.GetTestClient();
        public async Task<JsonElement> Create(string path, object input)
        {
            var response = await Client.PostAsJsonAsync(path, input);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        public static async Task<Host> CreateAsync()
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer(); builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(options => options.UseSqlite(connection));
            builder.Services.AddIdentityCore<AppUser>().AddRoles<IdentityRole>().AddEntityFrameworkStores<AppDbContext>().AddSignInManager();
            builder.Services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuth>("Test", _ => { });
            builder.Services.AddAuthorization(options => options.AddPolicy("Admin", policy => policy.RequireRole("Admin")));
            var app = builder.Build();
            app.UseAuthentication(); app.UseAuthorization(); app.MapSalaGestEndpoints();
            await app.StartAsync();
            using var scope = app.Services.CreateScope();
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureCreatedAsync();
            var host = new Host(app, connection);
            host.Client.DefaultRequestHeaders.Add("X-Test-Role", "Admin");
            return host;
        }
        public async ValueTask DisposeAsync() { Client.Dispose(); await app.DisposeAsync(); await connection.DisposeAsync(); }
    }

    private sealed class TestAuth(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var identity = new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, "test"),
                new Claim(ClaimTypes.Role, Request.Headers["X-Test-Role"].ToString()) }, "Test");
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), "Test")));
        }
    }
}
