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

            if (required && input.NewPassword == PasswordResetPolicy.TemporaryPassword)
                return Error("Escolha uma senha diferente da senha temporária.");

            await using var transaction = required ? await db.Database.BeginTransactionAsync() : null;
            var result = await manager.ChangePasswordAsync(
                user,
                required ? PasswordResetPolicy.TemporaryPassword : input.CurrentPassword,
                input.NewPassword
            );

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

            app.MapPost("/api/teachers/{teacherId}/reset-password", async (string teacherId,
                ClaimsPrincipal current, UserManager<AppUser> manager, AppDbContext db, HttpContext context) =>
            {
                await using var transaction = await db.Database.BeginTransactionAsync();
                var teacher = await manager.FindByIdAsync(teacherId);
                if (teacher is null || !await manager.IsInRoleAsync(teacher, "Professor")) return Results.NotFound();
                if (await manager.IsInRoleAsync(teacher, "Admin")) return Results.Forbid();

                var claims = await manager.GetClaimsAsync(teacher);
                if (!claims.Any(claim => claim.Type == PasswordResetPolicy.RequiredClaim && claim.Value == "true"))
                {
                    var added = await manager.AddClaimAsync(teacher, new Claim(PasswordResetPolicy.RequiredClaim, "true"));
                    if (!added.Succeeded) return Results.Problem("Não foi possível preparar a redefinição de senha.");
                }
                var token = await manager.GeneratePasswordResetTokenAsync(teacher);
                var result = await manager.ResetPasswordAsync(teacher, token, PasswordResetPolicy.TemporaryPassword);
                if (!result.Succeeded) return Error(string.Join("; ", result.Errors.Select(error => error.Description)));

                AuditTrail.Add(db, "Account", teacher.Id, "Senha temporária definida", UserId(current), null, new { RequiresPasswordChange = true });
                await db.SaveChangesAsync();
                await transaction.CommitAsync();
                context.Response.Headers.CacheControl = "no-store";
                return Results.Ok(new { temporaryPassword = PasswordResetPolicy.TemporaryPassword });
            }).RequireAuthorization("Admin").WithTags("Instrutores");
        }
    }
}
