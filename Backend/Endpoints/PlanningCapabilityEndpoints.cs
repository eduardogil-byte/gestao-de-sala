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
            var proposal = await db.PlanProposals.Include(p => p.Assignment).ThenInclude(a => a.CurricularUnit).Include(p => p.SemesterPlan)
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
            var administrators = await db.UserRoles.Where(link => db.Roles.Any(role => role.Id == link.RoleId && role.NormalizedName == "ADMIN"))
                .Select(link => link.UserId).Distinct().ToListAsync();
            foreach (var administrator in administrators)
                AuditTrail.Notify(db, administrator, UserId(current), "Solicitação de cadastro na UC",
                    $"{proposal.LocalCapabilityDescription} · {proposal.WorkloadHours:0.##} h · {proposal.Assignment.CurricularUnit?.Name ?? "UC"}.",
                    "PlanProposal", proposal.Id);
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { proposal.Id });
        });

        api.MapPost("/{id:int}/proposals/{proposalId:int}/catalog-decision", async (
            int id, int proposalId, string decision, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (decision is not ("approve" or "reject" or "register")) return Error("Decisão inválida.");
            var directRegistration = decision == "register";
            var addToCatalog = decision != "reject";
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.Assignment).Include(p => p.SemesterPlan)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            var before = proposal.CatalogRequestStatus;
            if (addToCatalog && before == CapabilityCatalogRequestStatus.Approved)
                return Results.Ok(new { proposal.RegisteredCapabilityId });
            if (proposal.Status == PlanProposalStatus.Retirada || proposal.CurricularCapabilityId is not null || proposal.LocalCapabilityDescription is null ||
                proposal.WorkloadHours is null || proposal.Assignment.CurricularUnitId is not int unitId)
                return Results.Conflict(new ApiError("Somente capacidades locais de planejamentos ativos podem ser cadastradas na UC."));
            if (directRegistration && before == CapabilityCatalogRequestStatus.Requested)
                return Results.Conflict(new ApiError("Já há uma solicitação pendente. Aprove ou recuse o pedido."));
            if (!directRegistration && before != CapabilityCatalogRequestStatus.Requested)
                return Results.Conflict(new ApiError("Não há solicitação pendente válida para esta capacidade."));
            if (addToCatalog)
            {
                var description = proposal.LocalCapabilityDescription.Trim();
                var error = PedagogicalCatalogRules.ValidateCapability(description, null, proposal.WorkloadHours.Value, 1);
                if (error is not null) return Error(error);
                var key = PedagogicalCatalogRules.NormalizeKey(description);
                var capability = await db.CurricularCapabilities.FirstOrDefaultAsync(c => c.CurricularUnitId == unitId && c.NormalizedDescription == key);
                if (capability is not null && capability.RequiredHours != proposal.WorkloadHours.Value)
                    return Results.Conflict(new ApiError("Já existe uma capacidade com essa descrição e outra carga horária na UC."));
                if (capability is null)
                {
                    capability = new CurricularCapability { CurricularUnitId = unitId, Description = description,
                        NormalizedDescription = key, RequiredHours = proposal.WorkloadHours.Value,
                        Order = (await db.CurricularCapabilities.Where(c => c.CurricularUnitId == unitId).MaxAsync(c => (int?)c.Order) ?? 0) + 1 };
                    db.CurricularCapabilities.Add(capability);
                    // O índice único também protege contra cadastros simultâneos pelo catálogo.
                    try { await db.SaveChangesAsync(); }
                    catch (DbUpdateException ex) when (IsUniqueViolation(ex))
                    { return Results.Conflict(new ApiError("O catálogo mudou durante o cadastro. Atualize e tente novamente.")); }
                    AuditTrail.Add(db, "CurricularCapability", capability.Id.ToString(), "Criada pelo planejamento", UserId(current),
                        null, new { capability.CurricularUnitId, capability.Description, capability.RequiredHours, ProposalId = proposal.Id });
                }
                proposal.RegisteredCapabilityId = capability.Id;
            }
            proposal.CatalogRequestStatus = addToCatalog ? CapabilityCatalogRequestStatus.Approved : CapabilityCatalogRequestStatus.Rejected;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(),
                directRegistration ? "Capacidade adicionada diretamente à UC" : "Solicitação de cadastro decidida", UserId(current),
                new { CatalogRequestStatus = before }, new { proposal.CatalogRequestStatus, proposal.RegisteredCapabilityId });
            if (!directRegistration)
                AuditTrail.Notify(db, proposal.Assignment.TeacherId, UserId(current), "Cadastro da capacidade na UC",
                    addToCatalog ? "A capacidade e sua CH foram incluídas no catálogo da UC." : "O Admin não aprovou a inclusão no catálogo. A capacidade permanece no planejamento.",
                    "PlanProposal", proposal.Id);
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { proposal.RegisteredCapabilityId });
        }).RequireAuthorization("Admin");
    }
}
