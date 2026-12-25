using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private sealed record PlanningDraftInput(int AssignmentId, JsonElement Form, int? DraftId = null, int? Version = null);

    private static void MapPlanningDrafts(RouteGroupBuilder api)
    {
        api.MapPost("/{id:int}/drafts", async (int id, PlanningDraftInput input, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (input.Form.ValueKind != JsonValueKind.Object || !input.Form.TryGetProperty("lines", out var lines) ||
                lines.ValueKind != JsonValueKind.Array || lines.GetArrayLength() > 100)
                return Error("Informe os dados do rascunho.");
            if (input.Form.TryGetProperty("students", out var students) &&
                (students.ValueKind != JsonValueKind.Number || !students.TryGetInt32(out var count) || count is < 1 or > 500))
                return Error("Informe de 1 a 500 alunos.");
            var json = input.Form.GetRawText();
            if (json.Length > 200000) return Error("O rascunho contém dados demais.");
            var actor = UserId(current);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            if (!await db.Assignments.AnyAsync(a => a.Id == input.AssignmentId && a.EndedAtUtc == null &&
                a.CurricularUnitId != null && (current.IsInRole("Admin") || a.TeacherId == actor) &&
                db.SemesterPlans.Any(p => p.Id == id && p.SemesterId == a.ClassGroup.SemesterId))) return Results.Forbid();
            PlanningDraft draft;
            if (input.DraftId is int draftId)
            {
                var existing = await db.PlanningDrafts.FirstOrDefaultAsync(d => d.Id == draftId && d.SemesterPlanId == id && d.OwnerId == actor);
                if (existing is null) return Results.NotFound();
                if (input.Version != existing.Version) return Results.Conflict(new ApiError("O rascunho mudou. Abra novamente antes de salvar."));
                draft = existing;
                draft.Version++;
            }
            else
            {
                draft = new PlanningDraft { SemesterPlanId = id, OwnerId = actor };
                db.PlanningDrafts.Add(draft);
            }
            draft.AssignmentId = input.AssignmentId;
            draft.FormJson = json;
            draft.UpdatedAtUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { draft.Id, draft.Version });
        });
        api.MapDelete("/{id:int}/drafts/{draftId:int}", async (int id, int draftId, int version, ClaimsPrincipal current, AppDbContext db) =>
        {
            var deleted = await db.PlanningDrafts.Where(d => d.Id == draftId && d.SemesterPlanId == id &&
                d.OwnerId == UserId(current) && d.Version == version).ExecuteDeleteAsync();
            return deleted == 0 ? Results.Conflict(new ApiError("O rascunho mudou ou já foi removido.")) : Results.NoContent();
        });
    }

    private static async Task<object[]> PersonalPlanningDrafts(AppDbContext db, int planId, string ownerId)
    {
        var drafts = await db.PlanningDrafts.AsNoTracking().Where(d => d.SemesterPlanId == planId && d.OwnerId == ownerId)
            .OrderByDescending(d => d.UpdatedAtUtc).Select(d => new { d.Id, d.Version, d.AssignmentId, d.FormJson, d.UpdatedAtUtc,
                d.Assignment.ClassGroupId, ClassName = d.Assignment.ClassGroup.Name, UnitName = d.Assignment.DisciplineName }).ToListAsync();
        return drafts.Select(d => (object)new { d.Id, d.Version, d.AssignmentId, d.ClassGroupId, d.ClassName, d.UnitName,
            d.UpdatedAtUtc, Form = JsonSerializer.Deserialize<JsonElement>(d.FormJson) }).ToArray();
    }
}
