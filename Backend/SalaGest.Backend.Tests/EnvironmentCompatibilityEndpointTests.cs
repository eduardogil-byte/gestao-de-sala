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

public sealed class EnvironmentCompatibilityEndpointTests
{
    [Fact]
    public async Task UnitResourcesAreSharedWithRoomInventoryAndAdminOnly()
    {
        await using var host = await Host.CreateAsync();
        var catalogId = await host.AddCatalogResourceAsync();
        var path = host.Route[..host.Route.LastIndexOf("/capabilities/", StringComparison.Ordinal)] + "/resources";
        var request = new[] { new UnitResourceInput(catalogId, 2) };
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync(path)).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(path, request)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(path,
            new[] { new UnitResourceInput(catalogId, 0) })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, request)).StatusCode);
        var saved = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(path);
        Assert.Equal(catalogId, saved[0].GetProperty("resourceCatalogItemId").GetInt32());
        host.AsTeacher();
        var before = await host.Client.GetFromJsonAsync<List<EnvironmentCompatibilityResponse>>(host.Route + "/compatibility/rooms");
        Assert.Contains(before!, x => x.RoomName == "A" && x.Classification == "Incompatible");
        await host.AddRoomResourceAsync(catalogId, 2);
        var after = await host.Client.GetFromJsonAsync<List<EnvironmentCompatibilityResponse>>(host.Route + "/compatibility/rooms");
        Assert.Contains(after!, x => x.RoomName == "A" && x.Classification == "Compatible");
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, Array.Empty<UnitResourceInput>())).StatusCode);
        Assert.Equal(0, (await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(path)).GetArrayLength());
    }

    [Fact]
    public async Task EditingAndRemovingIndividualRequirementsChangesCompatibilityAndPreservesCapability()
    {
        await using var host = await Host.CreateAsync();
        host.AsAdmin();
        var path = host.Route + "/environment-requirements";
        var input = new CapabilityEnvironmentInput(RoomKind.Laboratorio, false, 30, 16, true, [], []);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync(path, input)).StatusCode);
        async Task<List<EnvironmentCompatibilityResponse>> Results() =>
            (await host.Client.GetFromJsonAsync<List<EnvironmentCompatibilityResponse>>(host.Route + "/compatibility/rooms"))!;
        Assert.DoesNotContain(await Results(), r => r.Classification == "Compatible");
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PutAsJsonAsync(path, input with { RequiredComputers = 20 })).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, input with { RequiredComputers = 20 })).StatusCode);
        Assert.Contains(await Results(), r => r.RoomName == "A" && r.Classification == "Compatible");
        var withItems = input with { RequiredComputers = 20, Resources = [new("Máquina", "Equipamento", 1, true)],
            Software = [new(host.SoftwareId, 20, true)] };
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, withItems)).StatusCode);
        Assert.DoesNotContain(await Results(), r => r.Classification == "Compatible");
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(path, input with { RequiredComputers = 20 })).StatusCode);
        var saved = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(path);
        Assert.Equal(0, saved.GetProperty("resources").GetArrayLength());
        Assert.Equal(0, saved.GetProperty("software").GetArrayLength());
        Assert.True(saved.GetProperty("registered").GetBoolean());
        Assert.Contains(await Results(), r => r.RoomName == "A" && r.Classification == "Compatible");
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync(host.Route)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(path, input with { RequiredComputers = null })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PutAsJsonAsync(path.Replace("courses/1", "courses/99999"), input)).StatusCode);
    }

    [Fact]
    public async Task RequirementsAreScopedValidatedAndAdminOnly()
    {
        await using var host = await Host.CreateAsync();
        var route = host.Route + "/environment-requirements";
        var input = new CapabilityEnvironmentInput(RoomKind.Laboratorio, false, 20, 16, false,
            new List<CapabilityResourceInput>(), new List<CapabilitySoftwareInput>
            { new(host.SoftwareId, 20) });
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync(route)).StatusCode);
        host.AsTeacher();
        Assert.Equal(HttpStatusCode.OK, (await host.Client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client.PostAsJsonAsync(route, input)).StatusCode);
        host.AsAdmin();
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.PostAsJsonAsync(
            route.Replace($"capabilities/{host.CapabilityId}", "capabilities/99999"), input)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PostAsJsonAsync(route,
            input with { Software = new List<CapabilitySoftwareInput> { new(99999) } })).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync(route, input)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await host.Client.PostAsJsonAsync(route, input)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(route,
            input with { RequiredComputers = 15, Software = new List<CapabilitySoftwareInput> { new(host.SoftwareId, 15) } })).StatusCode);
        var saved = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(route);
        Assert.Equal(15, saved.GetProperty("requiredComputers").GetInt32());
    }

    [Fact]
    public async Task StudentsPerComputerReplacesFixedCountAndRoundsUpForEachClass()
    {
        await using var host = await Host.CreateAsync();
        host.AsAdmin();
        var route = host.Route + "/environment-requirements";
        var original = new CapabilityEnvironmentInput(null, false, 20, 16, true, [], []);
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync(route, original)).StatusCode);
        var ratio = original with { RequiredComputers = null, StudentsPerComputer = 2 };
        foreach (var invalid in new[] { ratio with { StudentsPerComputer = 0 }, ratio with { StudentsPerComputer = 21 }, ratio with { RequiredComputers = 10 } })
            Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.PutAsJsonAsync(route, invalid)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client.PutAsJsonAsync(route, ratio)).StatusCode);
        var saved = await host.Client.GetFromJsonAsync<System.Text.Json.JsonElement>(route);
        Assert.Equal(2, saved.GetProperty("studentsPerComputer").GetInt32());
        Assert.Equal(System.Text.Json.JsonValueKind.Null, saved.GetProperty("requiredComputers").ValueKind);
        var results = await host.Client.GetFromJsonAsync<List<EnvironmentCompatibilityResponse>>(host.Route + "/compatibility/rooms?students=29");
        var room = Assert.Single(results!, item => item.RoomName == "B");
        Assert.Equal("Compatible", room.Classification);
        Assert.Contains("Necessários: 15", Assert.Single(room.Findings, item => item.Requirement == "computers").Detail);
    }

    [Fact]
    public async Task ResultsAreOrderedAndDoNotQueryBookings()
    {
        await using var host = await Host.CreateAsync();
        host.AsAdmin();
        var input = new CapabilityEnvironmentInput(RoomKind.Laboratorio, false, 20, 16, false,
            new List<CapabilityResourceInput>(), new List<CapabilitySoftwareInput>());
        Assert.Equal(HttpStatusCode.Created, (await host.Client.PostAsJsonAsync(
            host.Route + "/environment-requirements", input)).StatusCode);
        host.AsTeacher();
        var list = await host.Client.GetFromJsonAsync<List<EnvironmentCompatibilityResponse>>(
            host.Route + "/compatibility/rooms?students=25");
        Assert.NotNull(list);
        Assert.Equal(new[] { "Compatible", "Partial", "Incompatible" },
            list.Select(x => x.Classification));
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client.GetAsync(
            host.Route + "/compatibility/rooms/99999")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.Client.GetAsync(
            host.Route + "/compatibility/rooms?students=-1")).StatusCode);
    }

    private sealed class Host : IAsyncDisposable
    {
        private readonly SqliteConnection connection;
        private readonly WebApplication app;
        public HttpClient Client { get; }
        public int CapabilityId { get; private set; }
        public int SoftwareId { get; private set; }
        public string Route { get; private set; } = "";

        private Host(WebApplication app, SqliteConnection connection)
        { this.app = app; this.connection = connection; Client = app.GetTestClient(); }

        public static async Task<Host> CreateAsync()
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Logging.ClearProviders();
            builder.Services.AddDbContext<AppDbContext>(x => x.UseSqlite(connection));
            builder.Services.AddIdentityCore<AppUser>().AddRoles<IdentityRole>()
                .AddEntityFrameworkStores<AppDbContext>().AddSignInManager();
            builder.Services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>("Test", _ => { });
            builder.Services.AddAuthorization(x => x.AddPolicy("Admin", p => p.RequireRole("Admin")));
            var app = builder.Build();
            app.UseAuthentication(); app.UseAuthorization(); app.MapSalaGestEndpoints();
            await app.StartAsync();
            var host = new Host(app, connection);
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            var course = new Course { Code = "C", NormalizedCode = "C", Name = "Curso", NormalizedName = "CURSO" };
            var module = new CourseModule { Course = course, Name = "M", NormalizedName = "M", Order = 1 };
            var unit = new CurricularUnit { CourseModule = module, Code = "U", NormalizedCode = "U", Name = "UC", NormalizedName = "UC" };
            var capability = new CurricularCapability { CurricularUnit = unit, Description = "CAD", NormalizedDescription = "CAD", Contents = "Desenho", RequiredHours = 4, Order = 1 };
            var software = new Software { Name = "SolidWorks" };
            db.AddRange(capability, software);
            db.Rooms.AddRange(
                new Room { Name = "A", Seats = 30, Kind = RoomKind.Laboratorio,
                    ComputerGroups = { new ComputerGroup { Description = "A", Quantity = 20, OperationalQuantity = 20, RamGb = 16 } } },
                new Room { Name = "B", Seats = 30, Kind = RoomKind.Laboratorio,
                    ComputerGroups = { new ComputerGroup { Description = "B", Quantity = 15, OperationalQuantity = 15, RamGb = 16 } } },
                new Room { Name = "C", Seats = 20, Kind = RoomKind.Laboratorio });
            await db.SaveChangesAsync();
            host.CapabilityId = capability.Id;
            host.SoftwareId = software.Id;
            host.Route = $"/api/courses/{course.Id}/modules/{module.Id}/curricular-units/{unit.Id}/capabilities/{capability.Id}";
            return host;
        }

        public void AsTeacher() => SetRole("Professor");
        public async Task<int> AddCatalogResourceAsync()
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var item = new ResourceCatalogItem { Name = "Projetor portátil", NormalizedName = "PROJETOR PORTÁTIL", Category = "Equipamento" };
            db.ResourceCatalog.Add(item);
            await db.SaveChangesAsync();
            return item.Id;
        }
        public async Task AddRoomResourceAsync(int catalogId, int available)
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var room = await db.Rooms.SingleAsync(x => x.Name == "A");
            db.RoomResources.Add(new RoomResource { RoomId = room.Id, ResourceCatalogItemId = catalogId,
                Name = "Projetor portátil", NormalizedName = "PROJETOR PORTÁTIL", Type = "Equipamento",
                NormalizedType = "EQUIPAMENTO", Quantity = available, OperationalQuantity = available });
            await db.SaveChangesAsync();
        }
        public void AsAdmin() => SetRole("Admin");
        private void SetRole(string role)
        { Client.DefaultRequestHeaders.Remove("X-Test-Role"); Client.DefaultRequestHeaders.Add("X-Test-Role", role); }
        public async ValueTask DisposeAsync()
        { Client.Dispose(); await app.DisposeAsync(); await connection.DisposeAsync(); }
    }

    private sealed class HeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger, UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-Role", out var role))
                return Task.FromResult(AuthenticateResult.NoResult());
            var identity = new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, "test"),
                new Claim(ClaimTypes.Role, role.ToString()) }, "Test");
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), "Test")));
        }
    }
}
