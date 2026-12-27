using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.OpenApi.Models;
using SalaGest.Api.Data;
using SalaGest.Api.Endpoints;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

var installing = args.FirstOrDefault() == "install";
if (installing && (args.Length != 3 || args[1] != "--database" || string.IsNullOrWhiteSpace(args[2])))
{
    Console.Error.WriteLine("Uso: install --database <nome-do-banco>");
    Environment.ExitCode = 1;
    return;
}
var builder = WebApplication.CreateBuilder(installing ? [] : args);

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("ConnectionStrings:DefaultConnection não configurada");
if (installing && !builder.Environment.IsDevelopment() &&
    string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection")))
    throw new InvalidOperationException("Configure ConnectionStrings__DefaultConnection explicitamente para a instalação.");
if (builder.Environment.IsEnvironment(HomologationSafety.EnvironmentName))
{
    if (installing) throw new InvalidOperationException("Use os comandos próprios do ambiente Homologation.");
    var manifest = HomologationSafety.LoadManifest();
    connectionString = HomologationSafety.RequiredConnection(manifest,
        Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection"),
        Environment.GetEnvironmentVariable("Bootstrap__EnableDevelopmentSeed"),
        Environment.GetEnvironmentVariable("Authentication__InstitutionalSso__Enabled"), DateTimeOffset.UtcNow);
    if (builder.Configuration.GetValue<bool>("Bootstrap:EnableDevelopmentSeed") ||
        builder.Configuration.GetValue<bool>("Authentication:InstitutionalSso:Enabled"))
        throw new InvalidOperationException("Seed ou SSO habilitado no ambiente de homologação.");
    await using var inspection = new Microsoft.Data.SqlClient.SqlConnection(connectionString);
    await HomologationSafety.VerifyAsync(inspection, manifest);
}
SqlServerConnectionPolicy.Validate(connectionString, builder.Environment);

var institutionalSso = builder.Configuration.GetSection("Authentication:InstitutionalSso")
    .Get<InstitutionalSsoOptions>() ?? new InstitutionalSsoOptions();
if (institutionalSso.Enabled) institutionalSso.Validate(builder.Environment.IsDevelopment());
builder.Services.Configure<InstitutionalSsoOptions>(
    builder.Configuration.GetSection("Authentication:InstitutionalSso"));
builder.Services.AddSingleton<InstitutionalLoginTickets>();

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(connectionString, sql => sql.UseCompatibilityLevel(120)));

var authentication = builder.Services.AddAuthentication(IdentityConstants.BearerScheme)
    .AddBearerToken(IdentityConstants.BearerScheme);
if (institutionalSso.Enabled)
{
    authentication.AddCookie(IdentityConstants.ExternalScheme, options =>
    {
        options.Cookie.Name = "SalaGest.External";
        options.Cookie.HttpOnly = true;
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        options.Cookie.SameSite = SameSiteMode.None;
        options.ExpireTimeSpan = TimeSpan.FromMinutes(5);
        options.SlidingExpiration = false;
    }).AddOpenIdConnect("InstitutionalOidc", options =>
    {
        options.Authority = institutionalSso.Authority;
        options.ClientId = institutionalSso.ClientId;
        options.ClientSecret = institutionalSso.ClientSecret;
        options.SignInScheme = IdentityConstants.ExternalScheme;
        options.CallbackPath = institutionalSso.CallbackPath;
        options.RequireHttpsMetadata = true;
        options.ResponseType = "code";
        options.UsePkce = true;
        options.SaveTokens = false;
        options.GetClaimsFromUserInfoEndpoint = false;
        options.MapInboundClaims = false;
        options.Scope.Clear();
        options.Scope.Add("openid");
        options.TokenValidationParameters.ValidateIssuer = true;
        options.TokenValidationParameters.ValidateAudience = true;
        options.TokenValidationParameters.ValidAudience = institutionalSso.ClientId;
        options.TokenValidationParameters.NameClaimType = "name";
        options.Events = new OpenIdConnectEvents
        {
            OnTokenValidated = context =>
            {
                var issuer = context.SecurityToken.Issuer;
                var subject = context.Principal?.FindFirst("sub")?.Value;
                if (string.IsNullOrWhiteSpace(issuer) || string.IsNullOrWhiteSpace(subject))
                {
                    context.Fail("A identidade institucional não contém issuer e subject válidos.");
                    return Task.CompletedTask;
                }
                if (context.Principal?.Identity is not System.Security.Claims.ClaimsIdentity identity)
                {
                    context.Fail("A identidade institucional não pôde ser validada.");
                    return Task.CompletedTask;
                }
                identity.AddClaim(new System.Security.Claims.Claim("salagest:validated-issuer", issuer));
                return Task.CompletedTask;
            },
            OnRemoteFailure = context =>
            {
                context.HandleResponse();
                context.Response.Redirect(Microsoft.AspNetCore.WebUtilities.QueryHelpers.AddQueryString(
                    institutionalSso.FrontendCallbackUrl!, "ssoError", "provider"));
                return Task.CompletedTask;
            },
        };
    });
}
builder.Services.AddIdentityCore<AppUser>(options =>
    {
        options.User.RequireUniqueEmail = true;
        options.Password.RequiredLength = 8;
        options.Password.RequireNonAlphanumeric = false;
        options.Password.RequireUppercase = false;
        options.Password.RequireLowercase = false;
        options.Password.RequireDigit = true;
        options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(1);
        options.Lockout.MaxFailedAccessAttempts = 5;
    })
    .AddRoles<IdentityRole>()
    .AddEntityFrameworkStores<AppDbContext>()
    .AddUserManager<SessionUserManager>()
    .AddSignInManager()
    .AddDefaultTokenProviders();
builder.Services.AddAuthorization(options =>
    options.AddPolicy("Admin", policy => policy.RequireRole("Admin")));
builder.Services.AddScoped<ScheduleGenerator>();
builder.Services.AddScoped<ExcelReportService>();
builder.Services.AddProblemDetails();

var origins = builder.Configuration.GetSection("Cors:FrontendOrigins").Get<string[]>()
    ?? new[] { "http://localhost:5173" };
builder.Services.AddCors(o => o.AddPolicy("React", policy =>
    policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
});
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o =>
{
    o.SwaggerDoc("v1", new OpenApiInfo { Title = "ConectaSENAI API", Version = "v1" });
    o.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "Identity Bearer Token",
        Description = "Cole apenas o accessToken retornado pelo endpoint de login"
    });
    o.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        { new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" } }, Array.Empty<string>() }
    });
});

var app = builder.Build();
if (installing)
{
    await using (app)
    {
        try
        {
            var created = await DbSeed.InstallAsync(app.Services, builder.Configuration, args[2]);
            Console.WriteLine(created ? "Instalação concluída. Primeiro administrador criado."
                : "Instalação concluída. Contas existentes preservadas.");
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex is InstallationException ? ex.Message :
                $"Falha na instalação ({ex.GetType().Name}). Confira a conexão, as permissões e as migrations.");
            Environment.ExitCode = 1;
        }
    }
    return;
}
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
else
{
    app.UseExceptionHandler();
}
app.UseCors("React");
app.UseAuthentication();
app.UseMiddleware<BearerSessionValidationMiddleware>();
app.UseAuthorization();
app.MapGet("/api/health", () => Results.Ok(new { status = "ok", service = "SalaGest" }));
app.MapGet("/health/live", () => Results.Ok(new { status = "ok" }));
app.MapGet("/health/ready", async (AppDbContext db, ILogger<Program> logger, CancellationToken cancellationToken) =>
{
    try
    {
        if (await db.Database.CanConnectAsync(cancellationToken))
            return Results.Ok(new { status = "ready" });
    }
    catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
    {
        throw;
    }
    catch (Exception exception)
    {
        logger.LogWarning("Readiness check failed ({ExceptionType}).", exception.GetType().Name);
    }

    return Results.Json(new { status = "not_ready" }, statusCode: StatusCodes.Status503ServiceUnavailable);
});
app.MapSalaGestEndpoints();

// Migrations são uma operação explícita; o seed exige opt-in exclusivo de Development.
if (DbSeed.ShouldRunAtStartup(app.Configuration, app.Environment))
    await DbSeed.InitializeAsync(app.Services, app.Configuration);
app.Run();
