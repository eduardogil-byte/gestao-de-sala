using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Models;

namespace SalaGest.Api.Data;

public sealed class InstallationException(string message) : Exception(message);

public static class DbSeed
{
    public static async Task<bool> InstallAsync(IServiceProvider services, IConfiguration config, string database)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var connection = db.Database.GetDbConnection();
        if (connection.Database != database || database.ToLowerInvariant() is "master" or "model" or "msdb" or "tempdb")
            throw new InstallationException("O banco informado deve corresponder ao banco da conexão e ser um banco da aplicação.");

        // Exige um destino existente e impede que o EF crie um banco por engano.
        await db.Database.OpenConnectionAsync();
        if (connection.Database != database)
            throw new InstallationException("O banco conectado difere do destino informado.");
        await db.Database.MigrateAsync();
        return await InitializeFirstAdminAsync(scope.ServiceProvider, config);
    }

    public static async Task<bool> InitializeFirstAdminAsync(IServiceProvider scoped, IConfiguration config)
    {
        var db = scoped.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
        if (await db.Users.AnyAsync())
        {
            if (!await HasActiveAdminAsync(db))
                throw new InstallationException("O banco já possui usuários, mas nenhum administrador. Revise as contas existentes.");
            return false;
        }
        if (string.IsNullOrWhiteSpace(config["Seed:AdminEmail"]) || string.IsNullOrWhiteSpace(config["Seed:AdminPassword"]))
            throw new InstallationException("Configure Seed:AdminEmail e Seed:AdminPassword para criar o primeiro administrador.");
        await InitializeInScopeAsync(scoped, config);
        await transaction.CommitAsync();
        return true;
    }

    private static Task<bool> HasActiveAdminAsync(AppDbContext db) =>
        db.Users.AnyAsync(user => !user.IsArchived && db.UserRoles.Any(link => link.UserId == user.Id &&
            db.Roles.Any(role => role.Id == link.RoleId && role.NormalizedName == "ADMIN")));

    public static bool ShouldRunAtStartup(IConfiguration config, IHostEnvironment environment)
    {
        if (!config.GetValue<bool>("Bootstrap:EnableDevelopmentSeed"))
            return false;

        if (!environment.IsDevelopment())
            throw new InvalidOperationException(
                "Bootstrap:EnableDevelopmentSeed só pode ser habilitado no ambiente Development.");

        return true;
    }

    public static async Task InitializeAsync(IServiceProvider services, IConfiguration config)
    {
        using var scope = services.CreateScope();
        await InitializeInScopeAsync(scope.ServiceProvider, config);
    }

    private static async Task InitializeInScopeAsync(IServiceProvider scoped, IConfiguration config)
    {
        var db = scoped.GetRequiredService<AppDbContext>();
        var roles = scoped.GetRequiredService<RoleManager<IdentityRole>>();
        var users = scoped.GetRequiredService<UserManager<AppUser>>();
        foreach (var role in new[] { "Admin", "Professor" })
            if (!await roles.RoleExistsAsync(role))
            {
                var result = await roles.CreateAsync(new IdentityRole(role));
                if (!result.Succeeded) throw new InstallationException("Não foi possível criar os perfis de acesso.");
            }

        if (!await db.Shifts.AnyAsync())
        {
            db.Shifts.AddRange(
                new SchoolShift { Name = "Manhã", StartsAt = new TimeOnly(8, 0), EndsAt = new TimeOnly(12, 0) },
                new SchoolShift { Name = "Tarde", StartsAt = new TimeOnly(13, 30), EndsAt = new TimeOnly(17, 30) },
                new SchoolShift { Name = "Noite", StartsAt = new TimeOnly(18, 30), EndsAt = new TimeOnly(22, 30) });
            await db.SaveChangesAsync();
        }

        var adminEmail = config["Seed:AdminEmail"]?.Trim();
        var adminPassword = config["Seed:AdminPassword"];
        if (!string.IsNullOrWhiteSpace(adminEmail) && !string.IsNullOrWhiteSpace(adminPassword))
        {
            // O e-mail de instalação pode ter sido alterado ou a conta pode ter mudado de perfil.
            if (await HasActiveAdminAsync(db)) return;
            var admin = await users.FindByEmailAsync(adminEmail);
            var newlyCreated = admin is null;
            if (admin is null)
            {
                admin = new AppUser
                {
                    Email = adminEmail,
                    UserName = adminEmail,
                    DisplayName = "Administrador",
                    EmailConfirmed = true
                };
                var result = await users.CreateAsync(admin, adminPassword);
                if (!result.Succeeded)
                    throw new InstallationException("Confira o e-mail e a senha inicial. A senha deve ter pelo menos 8 caracteres e um número.");
            }
            if (!await users.IsInRoleAsync(admin, "Admin"))
            {
                // Se a conta já existia, não promovemos um usuário comum a administrador
                // só porque seu e-mail apareceu na configuração de inicialização.
                if (admin.EmailConfirmed != true)
                    throw new InvalidOperationException("Conta do admin já existe sem confirmação; configure outro e-mail de seed.");
                // Conta recém-criada tem EmailConfirmed=true; conta preexistente não recebe elevação automática.
                if (!newlyCreated)
                    throw new InvalidOperationException("E-mail do admin já cadastrado como usuário comum. Configure outro Seed:AdminEmail.");
                var roleResult = await users.AddToRoleAsync(admin, "Admin");
                if (!roleResult.Succeeded)
                    throw new InvalidOperationException("Falha ao atribuir papel Admin");
            }
        }
    }
}
