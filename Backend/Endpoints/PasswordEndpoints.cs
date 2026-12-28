using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints
{
    public static partial class ApiEndpoints
    {
        private static void MapPasswords(IEndpointRouteBuilder app)
        {
            app.MapPost("/api/auth/change-password", async (
            ChangePasswordRequest input,
            ClaimsPrincipal current,
            UserManager<AppUser> manager, AppDbContext db) =>
        {
            var required = PasswordResetPolicy.RequiresChange(current);
            if ((!required && string.IsNullOrWhiteSpace(input.CurrentPassword)) ||
                string.IsNullOrWhiteSpace(input.NewPassword))
            {
                return Error("Informe a senha atual e a nova senha.");
            }

            var user = await manager.FindByIdAsync(UserId(current));

            if (user is null)
                return Results.Unauthorized();

            if (required && await manager.CheckPasswordAsync(user, input.NewPassword))
                return Error("Escolha uma senha diferente da senha temporária.");

            await using var transaction = required ? await db.Database.BeginTransactionAsync() : null;
            var result = required
                ? await manager.ResetPasswordAsync(user, await manager.GeneratePasswordResetTokenAsync(user), input.NewPassword)
                : await manager.ChangePasswordAsync(user, input.CurrentPassword, input.NewPassword);

            if (!result.Succeeded)
            {
                var messages = result.Errors.Select(error =>
                    error.Code == "PasswordMismatch"
                        ? "A senha atual está incorreta."
                        : error.Description
                );

                return Error(string.Join("; ", messages));
            }

            if (required)
            {
                var claims = (await manager.GetClaimsAsync(user)).Where(claim => claim.Type == PasswordResetPolicy.RequiredClaim).ToArray();
                var removed = await manager.RemoveClaimsAsync(user, claims);
                if (!removed.Succeeded) return Results.Problem("Não foi possível concluir a troca de senha.");
                AuditTrail.Add(db, "Account", user.Id, "Senha temporária substituída", user.Id, null, new { RequiresPasswordChange = false });
                await db.SaveChangesAsync();
                await transaction!.CommitAsync();
            }
            return Results.Ok(new
            {
                message = "Senha alterada com sucesso. Entre novamente para continuar."
            });
        })
        .RequireAuthorization()
        .WithTags("Autenticação");

            app.MapPost("/api/teachers/{teacherId}/reset-password", (string teacherId,
                ClaimsPrincipal current, UserManager<AppUser> manager, AppDbContext db, HttpContext context) =>
                ResetAccountPassword(teacherId, current, manager, db, context, allowAdministrator: false))
                .RequireAuthorization("Admin").WithTags("Instrutores");

            app.MapPost("/api/accounts/{id}/reset-password", (string id,
                ClaimsPrincipal current, UserManager<AppUser> manager, AppDbContext db, HttpContext context) =>
                ResetAccountPassword(id, current, manager, db, context, allowAdministrator: true))
                .RequireAuthorization("Admin").WithTags("Usuários");
        }

        private static async Task<IResult> ResetAccountPassword(string id, ClaimsPrincipal current,
            UserManager<AppUser> manager, AppDbContext db, HttpContext context, bool allowAdministrator)
        {
            if (id == UserId(current)) return Results.Forbid();
            await using var transaction = await db.Database.BeginTransactionAsync();
            var account = await manager.FindByIdAsync(id);
            if (account is null) return Results.NotFound();
            if (account.IsArchived) return Results.Conflict(new ApiError("Reative a conta antes de redefinir a senha."));

            var isAdministrator = await manager.IsInRoleAsync(account, "Admin");
            var isInstructor = await manager.IsInRoleAsync(account, "Professor");
            if (!isInstructor && (!allowAdministrator || !isAdministrator)) return Results.NotFound();
            if (isAdministrator && !allowAdministrator) return Results.Forbid();

            var temporaryPassword = PasswordResetPolicy.CreateTemporaryPassword();

            var claims = await manager.GetClaimsAsync(account);
            if (!claims.Any(claim => claim.Type == PasswordResetPolicy.RequiredClaim && claim.Value == "true"))
            {
                var added = await manager.AddClaimAsync(account, new Claim(PasswordResetPolicy.RequiredClaim, "true"));
                if (!added.Succeeded) return Results.Problem("Não foi possível preparar a redefinição de senha.");
            }
            var token = await manager.GeneratePasswordResetTokenAsync(account);
            var result = await manager.ResetPasswordAsync(account, token, temporaryPassword);
            if (!result.Succeeded) return Error(string.Join("; ", result.Errors.Select(error => error.Description)));

            AuditTrail.Add(db, "Account", account.Id, "Senha temporária definida", UserId(current), null, new { RequiresPasswordChange = true });
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { temporaryPassword });
        }
    }
}
