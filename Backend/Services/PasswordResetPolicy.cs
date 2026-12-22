using System.Security.Claims;

namespace SalaGest.Api.Services;

internal static class PasswordResetPolicy
{
    public const string TemporaryPassword = "SenhaPadrao123";
    public const string RequiredClaim = "salagest:password-change-required";

    public static bool RequiresChange(ClaimsPrincipal principal) => principal.HasClaim(RequiredClaim, "true");
}
