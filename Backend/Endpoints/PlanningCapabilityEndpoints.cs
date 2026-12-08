using System.Data;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private static void MapPlanningCapabilityRequests(RouteGroupBuilder api)
    {
        api.MapPost("/{id:int}/proposals/{proposalId:int}/catalog-request", async (
            int id, int proposalId, ClaimsPrincipal current, AppDbContext db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.Assignment).Include(p => p.SemesterPlan)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (!current.IsInRole("Admin") && proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.CurricularCapabilityId is not null || proposal.LocalCapabilityDescription is null || proposal.WorkloadHours is null ||
                proposal.Status == PlanProposalStatus.Retirada)
                return Error("Somente capacidades locais de planejamentos ativos podem ser solicitadas para a UC.");
            if (proposal.CatalogRequestStatus is CapabilityCatalogRequestStatus.Requested or CapabilityCatalogRequestStatus.Approved)
                return Results.Ok(new { proposal.Id });
            var before = proposal.CatalogRequestStatus;
            proposal.CatalogRequestStatus = CapabilityCatalogRequestStatus.Requested;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Cadastro na UC solicitado", UserId(current),
                new { CatalogRequestStatus = before }, new { proposal.CatalogRequestStatus,
                    proposal.LocalCapabilityDescription, proposal.WorkloadHours, proposal.Assignment.CurricularUnitId });
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { proposal.Id });
        });

        api.MapPost("/{id:int}/proposals/{proposalId:int}/catalog-decision", async (
            int id, int proposalId, string decision, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (decision is not ("approve" or "reject")) return Error("Decisão inválida.");
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.Assignment).Include(p => p.SemesterPlan)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (decision == "approve" && proposal.CatalogRequestStatus == CapabilityCatalogRequestStatus.Approved)
                return Results.Ok(new { proposal.RegisteredCapabilityId });
            if (proposal.CatalogRequestStatus != CapabilityCatalogRequestStatus.Requested ||
                proposal.Status == PlanProposalStatus.Retirada || proposal.CurricularCapabilityId is not null || proposal.LocalCapabilityDescription is null ||
                proposal.WorkloadHours is null || proposal.Assignment.CurricularUnitId is not int unitId)
                return Results.Conflict(new ApiError("Não há solicitação pendente válida para esta capacidade."));
            if (decision == "approve")
            {
                var description = proposal.LocalCapabilityDescription.Trim();
                var error = PedagogicalCatalogRules.ValidateCapability(description, null, proposal.WorkloadHours.Value, 1);
                if (error is not null) return Error(error);
                var key = PedagogicalCatalogRules.NormalizeKey(description);
                var capability = await db.CurricularCapabilities.FirstOrDefaultAsync(c => c.CurricularUnitId == unitId && c.NormalizedDescription == key);
                if (capability is not null && capability.RequiredHours != proposal.WorkloadHours.Value)
                    return Results.Conflict(new ApiError("Já existe uma capacidade com essa descrição e outra CH na UC. Confira o cadastro antes de aprovar."));
                if (capability is null)
                {
                    capability = new CurricularCapability { CurricularUnitId = unitId, Description = description,
                        NormalizedDescription = key, RequiredHours = proposal.WorkloadHours.Value,
                        Order = (await db.CurricularCapabilities.Where(c => c.CurricularUnitId == unitId).MaxAsync(c => (int?)c.Order) ?? 0) + 1 };
                    db.CurricularCapabilities.Add(capability);
                    // O índice único também protege contra cadastros simultâneos pelo catálogo.
                    try { await db.SaveChangesAsync(); }
                    catch (DbUpdateException ex) when (IsUniqueViolation(ex))
                    { return Results.Conflict(new ApiError("O catálogo mudou durante a aprovação. Atualize e tente novamente.")); }
                    AuditTrail.Add(db, "CurricularCapability", capability.Id.ToString(), "Criada pelo planejamento", UserId(current),
                        null, new { capability.CurricularUnitId, capability.Description, capability.RequiredHours, ProposalId = proposal.Id });
                }
                proposal.RegisteredCapabilityId = capability.Id;
            }
            proposal.CatalogRequestStatus = decision == "approve" ? CapabilityCatalogRequestStatus.Approved : CapabilityCatalogRequestStatus.Rejected;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Solicitação de cadastro decidida", UserId(current),
                new { CatalogRequestStatus = CapabilityCatalogRequestStatus.Requested }, new { proposal.CatalogRequestStatus, proposal.RegisteredCapabilityId });
            AuditTrail.Notify(db, proposal.Assignment.TeacherId, UserId(current), "Cadastro da capacidade na UC",
                decision == "approve" ? "A capacidade e sua CH foram incluídas no catálogo da UC." : "O Admin não aprovou a inclusão no catálogo. A capacidade permanece no planejamento.",
                "PlanProposal", proposal.Id);
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { proposal.RegisteredCapabilityId });
        }).RequireAuthorization("Admin");
    }
}
