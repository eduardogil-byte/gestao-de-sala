using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private static async Task UpdatePlanReviewNotifications(AppDbContext db, int planId, string teacherId, string actor, bool submitted)
    {
        var count = await db.PlanProposals.CountAsync(p => p.SemesterPlanId == planId &&
            p.Assignment.TeacherId == teacherId && p.Status == PlanProposalStatus.Enviada);
        var unread = await db.Notifications.Where(n => n.RelatedType == "PlanReview" && n.RelatedId == planId &&
            n.ActorId == teacherId && n.ReadAtUtc == null).ToListAsync();
        if (count == 0)
        {
            foreach (var notification in unread) notification.ReadAtUtc = DateTime.UtcNow;
            return;
        }
        var name = await db.Users.Where(u => u.Id == teacherId).Select(u => u.DisplayName).FirstOrDefaultAsync() ?? "Instrutor";
        var message = $"{name} tem {count} {(count == 1 ? "capacidade aguardando" : "capacidades aguardando")} revisão.";
        foreach (var notification in unread)
        {
            notification.Message = message;
            if (submitted) notification.CreatedAtUtc = DateTime.UtcNow;
        }
        if (!submitted) return;
        var administrators = await db.UserRoles.Where(link => db.Roles.Any(role => role.Id == link.RoleId && role.NormalizedName == "ADMIN"))
            .Select(link => link.UserId).Distinct().ToListAsync();
        foreach (var administrator in administrators.Where(id => id != actor && !unread.Any(n => n.UserId == id)))
            AuditTrail.Notify(db, administrator, teacherId, "Planejamento para revisão", message, "PlanReview", planId);
    }
}
