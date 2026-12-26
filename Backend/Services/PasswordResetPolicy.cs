using System.Security.Claims;
using System.Security.Cryptography;

namespace SalaGest.Api.Services;

internal static class PasswordResetPolicy
{
    public const string RequiredClaim = "salagest:password-change-required";

    public static string CreateTemporaryPassword() => Convert.ToHexString(RandomNumberGenerator.GetBytes(8)) + "a1!";

    public static bool RequiresChange(ClaimsPrincipal principal) => principal.HasClaim(RequiredClaim, "true");
}
