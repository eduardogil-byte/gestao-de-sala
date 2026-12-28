using System.Data;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private sealed record ProposalInput(int AssignmentId, int? CurricularCapabilityId,
        int RoomId, int ShiftId, DateOnly StartDate, DateOnly EndDate);
    private sealed record ProposalDecision(string? Reason);
    private sealed record PublishPlanInput(bool Confirm, int ExpectedRevision, string ExpectedSignature,
        List<string>? AcceptedTechnicalReasons = null, int[]? ProposalIds = null);
    private sealed record PublicationSelection(int[] ProposalIds);
    private sealed record PlanCheck(int ProposalId, DateTime StartsAt, DateTime EndsAt,
        int? ExistingOccupationId, IReadOnlyList<string> Blocks, IReadOnlyList<string> Warnings,
        bool IsOnline = false, decimal? Hours = null);
    private sealed record PublicationWorkload(int ClassGroupId, string ClassName, int CurricularUnitId,
        string UnitName, decimal PublishedHours, decimal ExpectedHours);
    private sealed record PublicationTechnicalWarning(int ProposalId, IReadOnlyList<string> Reasons);
    private sealed record PublicationBlock(int ProposalId, string Kind, DateOnly? Date = null,
        int? OtherProposalId = null, string? TeacherId = null, int? ClassGroupId = null,
        string? UnitName = null, int? RoomId = null, string? Message = null);
    private sealed record PlanPreview(bool Allowed, int Revision, int ProposalCount, int Approved,
        int ToCreate, int Existing, IReadOnlyList<string> Blocks,
        IReadOnlyList<string> Warnings, IReadOnlyList<PlanCheck> Checks, string Signature, int OnlineMeetings,
        IReadOnlyList<string> TechnicalReasons, IReadOnlyList<PublicationWorkload> WorkloadWarnings,
        IReadOnlyList<PublicationTechnicalWarning> TechnicalWarnings, IReadOnlyList<PublicationBlock> BlockDetails);

    private static void MapSemesterPlanning(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/semester-plans")
            .RequireAuthorization(policy => policy.RequireRole("Admin", "Professor")).WithTags("Planejamento semestral");
        MapPlanningPreparation(api);
        api.MapGet("", async (int? semesterId, ClaimsPrincipal current, AppDbContext db) =>
        {
            var admin = current.IsInRole("Admin");
            var me = UserId(current);
            return Results.Ok(await db.SemesterPlans.AsNoTracking()
                .Where(p => semesterId == null || p.SemesterId == semesterId)
                .Where(p => admin || p.Proposals.Any(x => x.Assignment.TeacherId == me) ||
                    db.PlanningDrafts.Any(d => d.SemesterPlanId == p.Id && d.OwnerId == me) ||
                    db.Assignments.Any(a => a.TeacherId == me &&
                        a.ClassGroup.SemesterId == p.SemesterId && a.EndedAtUtc == null))
                .Select(p => new { p.Id, p.SemesterId, p.Published, p.Revision, p.CreatedAtUtc,
                    p.PublishedAtUtc, ProposalCount = admin ? p.Proposals.Count(x =>
                        x.Status != PlanProposalStatus.Rascunho || x.CreatedById == me || x.Assignment.TeacherId == me ||
                        x.CatalogRequestStatus != CapabilityCatalogRequestStatus.None) :
                        p.Proposals.Count(x => x.Assignment.TeacherId == me) }).ToListAsync());
        });
        api.MapPost("/{semesterId:int}", async (int semesterId, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (!await db.Semesters.AnyAsync(s => s.Id == semesterId)) return Results.NotFound();
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var offerings = await db.ClassUnitOfferings.Include(o => o.ClassGroup)
                .Where(o => o.ClassGroup.SemesterId == semesterId && o.TeacherId != null &&
                    db.Users.Any(u => u.Id == o.TeacherId && !u.IsArchived) &&
                    (current.IsInRole("Admin") || o.TeacherId == UserId(current)) &&
                    o.CurricularUnit.CourseModuleId == o.ClassGroup.CourseModuleId &&
                    !db.Assignments.Any(a => a.ClassGroupId == o.ClassGroupId && a.CurricularUnitId == o.CurricularUnitId && a.EndedAtUtc == null)).ToListAsync();
            foreach (var offering in offerings) await SetOfferingTeacher(db, offering, offering.TeacherId!);
            await db.SaveChangesAsync();
            if (!current.IsInRole("Admin") && !await db.Assignments.AnyAsync(a =>
                a.ClassGroup.SemesterId == semesterId && a.TeacherId == UserId(current) &&
                a.EndedAtUtc == null && a.CurricularUnitId != null)) return Results.Forbid();
            var existing = await db.SemesterPlans.FirstOrDefaultAsync(p => p.SemesterId == semesterId);
            if (existing is not null) { await tx.CommitAsync(); return Results.Ok(new { existing.Id, existing.SemesterId, existing.Published }); }
            var plan = new SemesterPlan { SemesterId = semesterId };
            db.SemesterPlans.Add(plan);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/semester-plans/{plan.Id}", new { plan.Id, plan.SemesterId, plan.Published });
        });
        api.MapGet("/{id:int}", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var plan = await PlanQuery(db).AsNoTracking().FirstOrDefaultAsync(p => p.Id == id);
            if (plan is null) return Results.NotFound();
            var admin = current.IsInRole("Admin");
            var me = UserId(current);
            if (!admin && !plan.Proposals.Any(p => p.Assignment.TeacherId == me) &&
                !await db.PlanningDrafts.AnyAsync(d => d.SemesterPlanId == id && d.OwnerId == me) &&
                !await db.Assignments.AnyAsync(a => a.TeacherId == me &&
                    a.ClassGroup.SemesterId == plan.SemesterId && a.EndedAtUtc == null)) return Results.Forbid();
            return Results.Ok(new { plan.Id, plan.SemesterId, plan.Published, plan.Revision, Drafts = await PersonalPlanningDrafts(db, id, me),
                plan.PublishedAtUtc, Proposals = plan.Proposals
                    .Where(p => p.Assignment.TeacherId == me ||
                        (admin && (p.Status != PlanProposalStatus.Rascunho || p.CreatedById == me ||
                            p.CatalogRequestStatus != CapabilityCatalogRequestStatus.None)))
                    .OrderBy(p => p.Id).Select(p => new { p.Id, p.AssignmentId,
                        p.Assignment.TeacherId, p.Assignment.ClassGroupId, p.Assignment.CurricularUnitId,
                        p.CurricularCapabilityId, CapabilityName = p.LocalCapabilityDescription ?? (p.CurricularCapability == null ? null : p.CurricularCapability.Description),
                        p.LocalCapabilityDescription, CatalogRequestStatus = p.CatalogRequestStatus.ToString(), p.RegisteredCapabilityId,
                        CatalogReviewOnly = admin && p.Status == PlanProposalStatus.Rascunho && p.CreatedById != me && p.Assignment.TeacherId != me,
                        p.RoomId, RoomName = p.Room == null ? "Sem sala (EAD)" : p.Room.Name,
                        p.ShiftId, ShiftName = p.Shift.Name, p.StartDate, p.EndDate,
                        p.Status, p.DecidedById, p.DecidedAtUtc, p.RejectionReason,
                        p.WorkloadHours, p.WeekdaysMask, p.IsEad, p.FlexibleEad, p.NeedsStudentComputers, p.UseResourceOverrides, p.RequirementOverrides,
                        Students = p.PlannedStudents ?? p.Assignment.ClassGroup.Students,
                        p.StudentsPerComputer, p.MinTier, p.MinRamGb, SoftwareIds = p.Software.Select(s => s.SoftwareId),
                        SelectedDates = p.WorkloadHours != null && p.Meetings.Count > 0 && !p.FlexibleEad
                            ? p.Meetings.Where(m => m.Date != null).OrderBy(m => m.Date).Select(m => m.Date).ToArray() : null,
                        Resources = p.Resources.Select(r => new { r.ResourceCatalogItemId, r.ResourceCatalogItem.Name, r.Quantity }) }) });
        });
        api.MapGet("/{id:int}/capabilities", async (int id, int assignmentId,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            var assignment = await db.Assignments.AsNoTracking().Include(a => a.ClassGroup)
                .FirstOrDefaultAsync(a => a.Id == assignmentId);
            if (assignment is null || !await db.SemesterPlans.AnyAsync(p => p.Id == id &&
                p.SemesterId == assignment.ClassGroup.SemesterId)) return Results.NotFound();
            if (!current.IsInRole("Admin") && assignment.TeacherId != UserId(current)) return Results.Forbid();
            return Results.Ok(await db.CurricularCapabilities.AsNoTracking()
                .Where(c => c.CurricularUnitId == assignment.CurricularUnitId)
                .OrderBy(c => c.Order).Select(c => new { c.Id, c.Description }).ToListAsync());
        });
        api.MapPost("/{id:int}/proposals", async (int id, ProposalInput input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var plan = await db.SemesterPlans.Include(p => p.Semester).FirstOrDefaultAsync(p => p.Id == id);
            if (plan is null) return Results.NotFound();
            if (!current.IsInRole("Admin") && !await db.Assignments.AnyAsync(a =>
                a.Id == input.AssignmentId && a.TeacherId == UserId(current))) return Results.Forbid();
            var error = await ProposalInputError(db, plan, input, current);
            if (error is not null) return Error(error);
            var proposal = new PlanProposal { SemesterPlanId = id, AssignmentId = input.AssignmentId,
                CurricularCapabilityId = input.CurricularCapabilityId, RoomId = input.RoomId,
                ShiftId = input.ShiftId, StartDate = input.StartDate, EndDate = input.EndDate,
                CreatedById = UserId(current) };
            db.PlanProposals.Add(proposal);
            plan.Revision++;
            await db.SaveChangesAsync();
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Criada", UserId(current),
                null, new { proposal.AssignmentId, proposal.CurricularCapabilityId, proposal.RoomId,
                    proposal.ShiftId, proposal.StartDate, proposal.EndDate, proposal.Status });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Created($"/api/semester-plans/{id}", new { proposal.Id });
        });
        api.MapPut("/{id:int}/proposals/{proposalId:int}", async (int id, int proposalId,
            ProposalInput input, ClaimsPrincipal current, AppDbContext db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var plan = await db.SemesterPlans.Include(p => p.Semester).FirstOrDefaultAsync(p => p.Id == id);
            var proposal = await db.PlanProposals.Include(p => p.Assignment)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (plan is null || proposal is null) return Results.NotFound();
            if (!current.IsInRole("Admin") && proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.Status != PlanProposalStatus.Rascunho || proposal.WorkloadHours != null)
                return Results.Conflict(new ApiError("Somente rascunhos podem ser alterados"));
            var error = await ProposalInputError(db, plan, input, current);
            if (error is not null) return Error(error);
            var before = new { proposal.AssignmentId, proposal.CurricularCapabilityId, proposal.RoomId,
                proposal.ShiftId, proposal.StartDate, proposal.EndDate };
            proposal.AssignmentId = input.AssignmentId; proposal.CurricularCapabilityId = input.CurricularCapabilityId;
            proposal.RoomId = input.RoomId; proposal.ShiftId = input.ShiftId;
            proposal.StartDate = input.StartDate; proposal.EndDate = input.EndDate;
            plan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Alterada", UserId(current),
                before, input);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        });
        api.MapPost("/{id:int}/proposals/{proposalId:int}/submit", async
            (int id, int proposalId, ClaimsPrincipal current, AppDbContext db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.SemesterPlan).ThenInclude(p => p.Semester)
                .Include(p => p.Assignment).FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (!current.IsInRole("Admin") && proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.Status != PlanProposalStatus.Rascunho)
                return Results.Conflict(new ApiError("Somente rascunhos podem ser enviados"));
            var error = await SavedProposalError(db, proposal.SemesterPlan, proposal, current);
            if (error is not null) return Error(error);
            proposal.Status = PlanProposalStatus.Enviada;
            proposal.RejectionReason = null;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Enviada", UserId(current),
                new { Status = PlanProposalStatus.Rascunho }, new { proposal.Status });
            await db.SaveChangesAsync();
            await UpdatePlanReviewNotifications(db, id, proposal.Assignment.TeacherId, UserId(current), true);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        });
        api.MapPost("/{id:int}/proposals/{proposalId:int}/cancel-submission", async
            (int id, int proposalId, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (current.IsInRole("Admin")) return Results.Forbid();
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.SemesterPlan).Include(p => p.Assignment)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.Status != PlanProposalStatus.Enviada)
                return Results.Conflict(new ApiError("Somente propostas em revisão podem ter o envio cancelado"));

            proposal.Status = PlanProposalStatus.Rascunho;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Envio cancelado", UserId(current),
                new { Status = PlanProposalStatus.Enviada }, new { proposal.Status });
            await db.SaveChangesAsync();
            await UpdatePlanReviewNotifications(db, id, proposal.Assignment.TeacherId, UserId(current), false);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        }).RequireAuthorization(policy => policy.RequireRole("Professor"));

        api.MapPost("/{id:int}/proposals/{proposalId:int}/revise", async
            (int id, int proposalId, ClaimsPrincipal current, AppDbContext db) =>
        {
            if (current.IsInRole("Admin")) return Results.Forbid();
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.SemesterPlan).ThenInclude(p => p.Semester)
                .Include(p => p.Assignment).FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.Status != PlanProposalStatus.Rejeitada)
                return Results.Conflict(new ApiError("Somente propostas rejeitadas podem voltar ao rascunho"));
            proposal.Status = PlanProposalStatus.Rascunho;
            proposal.DecidedById = null;
            proposal.DecidedAtUtc = null;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Reaberta", UserId(current),
                new { Status = PlanProposalStatus.Rejeitada }, new { proposal.Status });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        });
        api.MapPost("/{id:int}/proposals/{proposalId:int}/decision", async
            (int id, int proposalId, string decision, ProposalDecision input,
                ClaimsPrincipal current, AppDbContext db) =>
        {
            if (decision is not ("approve" or "reject")) return Results.NotFound();
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.SemesterPlan).ThenInclude(p => p.Semester)
                .Include(p => p.Assignment).FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (proposal.Status != PlanProposalStatus.Enviada && !(decision == "reject" && proposal.Status == PlanProposalStatus.Aprovada))
                return Results.Conflict(new ApiError("Somente propostas enviadas podem ser decididas"));
            if (decision == "approve")
            {
                var validation = await SavedProposalError(db, proposal.SemesterPlan, proposal, current);
                if (validation is not null) return Results.Conflict(new ApiError(validation));
            }
            if (decision == "reject" && string.IsNullOrWhiteSpace(input.Reason))
                return Error("Informe o motivo da rejeição");
            if (input.Reason?.Length > 500) return Error("Motivo deve ter até 500 caracteres");
            var previousStatus = proposal.Status;
            proposal.Status = decision == "approve" ? PlanProposalStatus.Aprovada : PlanProposalStatus.Rejeitada;
            proposal.DecidedById = UserId(current);
            proposal.DecidedAtUtc = DateTime.UtcNow;
            proposal.RejectionReason = decision == "reject" ? input.Reason!.Trim() : null;
            proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(),
                decision == "approve" ? "Aprovada" : "Rejeitada", UserId(current),
                new { Status = previousStatus }, new { proposal.Status, proposal.DecidedAtUtc },
                proposal.RejectionReason);
            AuditTrail.Notify(db, proposal.Assignment.TeacherId, UserId(current),
                decision == "approve" ? "Proposta aprovada" : "Proposta rejeitada",
                decision == "approve" ? "Sua proposta semestral foi aprovada para publicação." :
                    $"Sua proposta semestral foi rejeitada: {proposal.RejectionReason}",
                "PlanProposal", proposal.Id);
            await db.SaveChangesAsync();
            await UpdatePlanReviewNotifications(db, id, proposal.Assignment.TeacherId, UserId(current), false);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        }).RequireAuthorization("Admin");
        api.MapGet("/{id:int}/publish-preview", (int id, AppDbContext db) =>
            PreviewPublication(db, id, null)).RequireAuthorization("Admin");
        api.MapPost("/{id:int}/publish-preview", (int id, PublicationSelection input, AppDbContext db) =>
            input.ProposalIds is { Length: > 0 }
                ? PreviewPublication(db, id, input.ProposalIds)
                : Task.FromResult(Error("Selecione ao menos uma proposta aprovada"))).RequireAuthorization("Admin");
        api.MapPost("/{id:int}/publish", async (int id, PublishPlanInput input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            if (!input.Confirm) return Error("Confirme a publicação após consultar a prévia");
            try
            {
                await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
                var plan = await PlanQuery(db).FirstOrDefaultAsync(p => p.Id == id);
                if (plan is null) return Results.NotFound();
                if (plan.Revision != input.ExpectedRevision)
                    return Results.Conflict(new ApiError("O planejamento mudou desde a prévia"));
                var approved = ApprovedForPublication(plan, input.ProposalIds);
                if (approved is null) return Results.Conflict(new ApiError("A seleção deve conter apenas propostas aprovadas deste planejamento"));
                var preview = await AssessPlan(db, plan, approved);
                if (preview.Signature != input.ExpectedSignature)
                    return Results.Conflict(new ApiError("As ocupações mudaram desde a prévia"));
                if (!preview.Allowed) return Results.Conflict(new { Error = "Publicação bloqueada", preview.Blocks, preview.Checks });
                if (preview.TechnicalReasons.Count > 0 && (input.AcceptedTechnicalReasons is null ||
                    !preview.TechnicalReasons.SequenceEqual(input.AcceptedTechnicalReasons)))
                    return Results.Conflict(new { Error = "Confira novamente a prévia e aceite os avisos técnicos antes de publicar", preview.TechnicalReasons });
                foreach (var check in preview.Checks.Where(c => c.ExistingOccupationId is null && !c.IsOnline))
                {
                    var proposal = plan.Proposals.Single(p => p.Id == check.ProposalId);
                    db.Occupations.Add(new RoomOccupation { PlanProposalId = proposal.Id,
                        RoomId = proposal.RoomId!.Value, StartsAt = check.StartsAt, EndsAt = check.EndsAt,
                        TeacherId = proposal.Assignment.TeacherId,
                        ClassGroupId = proposal.Assignment.ClassGroupId, Kind = OccupationKind.Aula,
                        Description = proposal.Assignment.DisciplineName });
                }
                foreach (var check in preview.Checks.Where(c => c.ExistingOccupationId is not null))
                {
                    var existing = await db.Occupations.SingleAsync(o => o.Id == check.ExistingOccupationId);
                    existing.PlanProposalId = check.ProposalId;
                }
                foreach (var proposal in approved)
                {
                    if (proposal.WorkloadHours != null && proposal.Meetings.Count == 0)
                    {
                        if (proposal.FlexibleEad)
                            proposal.Meetings.Add(new PlanProposalMeeting { Hours = proposal.WorkloadHours.Value });
                        else foreach (var check in preview.Checks.Where(c => c.ProposalId == proposal.Id))
                            proposal.Meetings.Add(new PlanProposalMeeting { Date = DateOnly.FromDateTime(check.StartsAt), Hours = check.Hours ?? 0 });
                    }
                    proposal.Status = PlanProposalStatus.Publicada;
                }
                plan.Published = true; plan.PublishedAtUtc = DateTime.UtcNow;
                plan.PublishedById = UserId(current); plan.Revision++;
                AuditTrail.Add(db, "SemesterPlan", id.ToString(), "Publicada", UserId(current),
                    new { Published = false }, new { plan.Published, plan.PublishedAtUtc,
                        OccupationsCreated = preview.ToCreate, ExistingOccupations = preview.Existing,
                        AcceptedTechnicalReasons = preview.TechnicalReasons,
                        Distribution = approved.Select(p => new { p.Id, p.AssignmentId,
                            p.Assignment.TeacherId, p.Assignment.ClassGroupId,
                            p.Assignment.CurricularUnitId, p.CurricularCapabilityId,
                            p.RoomId, p.ShiftId, p.StartDate, p.EndDate }).ToArray() });
                foreach (var teacher in approved.Select(p => p.Assignment.TeacherId).Distinct())
                    AuditTrail.Notify(db, teacher, UserId(current), "Planejamento publicado",
                        $"O planejamento do semestre {plan.Semester.Name} foi publicado.", "SemesterPlan", id);
                await db.SaveChangesAsync();
                await tx.CommitAsync();
                return Results.Ok(new { plan.Id, plan.Published, preview.ToCreate, preview.Existing });
            }
            catch (Exception error) when (IsSqlWriteConflict(error))
            {
                return Results.Conflict(new ApiError("Conflito de concorrência. Consulte a prévia novamente"));
            }
        }).RequireAuthorization("Admin");
        api.MapGet("/{id:int}/history", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var plan = await db.SemesterPlans.Include(p => p.Proposals).ThenInclude(p => p.Assignment)
                .FirstOrDefaultAsync(p => p.Id == id);
            if (plan is null) return Results.NotFound();
            var admin = current.IsInRole("Admin");
            var me = UserId(current);
            if (!admin && !plan.Proposals.Any(p => p.Assignment.TeacherId == me) &&
                !await db.Assignments.AnyAsync(a => a.TeacherId == me && a.EndedAtUtc == null &&
                    a.ClassGroup.SemesterId == plan.SemesterId)) return Results.Forbid();
            var ids = plan.Proposals.Where(p => p.Assignment.TeacherId == me ||
                    (admin && (p.Status != PlanProposalStatus.Rascunho || p.CreatedById == me)))
                .Select(p => p.Id.ToString()).ToArray();
            var entries = await db.AuditEntries.AsNoTracking().Where(a =>
                (a.EntityType == "PlanProposal" && ids.Contains(a.EntityId)) ||
                (a.EntityType == "SemesterPlan" && a.EntityId == id.ToString()))
                .OrderBy(a => a.CreatedAtUtc).ThenBy(a => a.Id)
                .Select(a => new { a.Id, a.EntityType, a.EntityId, a.Action,
                    a.ActorId, a.CreatedAtUtc, a.Reason, a.AfterJson }).ToListAsync();
            var actorIds = entries.Select(e => e.ActorId).Distinct().ToArray();
            var names = await db.Users.AsNoTracking().Where(u => actorIds.Contains(u.Id))
                .Select(u => new { u.Id, u.DisplayName }).ToDictionaryAsync(u => u.Id, u => u.DisplayName);
            return Results.Ok(entries.Select(e => new { e.Id, e.EntityType, e.EntityId,
                e.Action, e.ActorId, ActorName = names.GetValueOrDefault(e.ActorId, "Usuário"),
                e.CreatedAtUtc, e.Reason,
                AfterJson = e.EntityType == "SemesterPlan" && !admin ? null : e.AfterJson }));
        });
    }

    private static IQueryable<SemesterPlan> PlanQuery(AppDbContext db) => db.SemesterPlans
        .Include(p => p.Semester).Include(p => p.Proposals).ThenInclude(p => p.Assignment)
            .ThenInclude(a => a.ClassGroup)
        .Include(p => p.Proposals).ThenInclude(p => p.Assignment).ThenInclude(a => a.Software)
        .Include(p => p.Proposals).ThenInclude(p => p.Room)
        .Include(p => p.Proposals).ThenInclude(p => p.Shift)
        .Include(p => p.Proposals).ThenInclude(p => p.CurricularCapability)
        .Include(p => p.Proposals).ThenInclude(p => p.Resources).ThenInclude(r => r.ResourceCatalogItem)
        .Include(p => p.Proposals).ThenInclude(p => p.Software)
        .Include(p => p.Proposals).ThenInclude(p => p.Meetings).AsSplitQuery();

    private static async Task<string?> ProposalInputError(AppDbContext db, SemesterPlan plan,
        ProposalInput input, ClaimsPrincipal current, List<PublicationBlock>? publicationBlocks = null, int proposalId = 0)
    {
        var assignment = await db.Assignments.AsNoTracking().Include(a => a.ClassGroup)
            .FirstOrDefaultAsync(a => a.Id == input.AssignmentId);
        if (assignment is null || assignment.EndedAtUtc is not null ||
            assignment.ClassGroup.SemesterId != plan.SemesterId || assignment.CurricularUnitId is null)
        {
            if (assignment?.EndedAtUtc != null) publicationBlocks?.Add(new(proposalId, "assignment"));
            return "Atribuição pedagógica ativa do semestre não encontrada";
        }
        if (!current.IsInRole("Admin") && assignment.TeacherId != UserId(current))
            return "A atribuição não pertence ao instrutor autenticado";
        if (input.StartDate < plan.Semester.StartDate || input.EndDate > plan.Semester.EndDate ||
            input.StartDate > input.EndDate || input.EndDate.DayNumber - input.StartDate.DayNumber > 370 ||
            !Enumerable.Range(0, input.EndDate.DayNumber - input.StartDate.DayNumber + 1)
                .Any(d => (int)input.StartDate.AddDays(d).DayOfWeek == (assignment.Weekday ?? (int)input.StartDate.DayOfWeek)))
            return "Intervalo fora do semestre ou sem encontros da atribuição";
        if ((assignment.Weekday ?? (int)input.StartDate.DayOfWeek) is < 1 or > 5)
            return "O dia não corresponde à atribuição pedagógica";
        if (PlanningShiftId(assignment) is int shiftId && shiftId != input.ShiftId)
        {
            if (publicationBlocks != null)
                publicationBlocks.Add(new(proposalId, "shift", Message: await db.Shifts.Where(s => s.Id == shiftId)
                    .Select(s => s.Name).FirstOrDefaultAsync()));
            return "O turno da proposta difere do turno atual da turma. Revise a proposta.";
        }
        var active = await db.Rooms.Where(r => r.Id == input.RoomId).Select(r => (bool?)r.Active).FirstOrDefaultAsync();
        if (active != true)
        {
            publicationBlocks?.Add(new(proposalId, active is null ? "missingRoom" : "inactiveRoom"));
            return "Ambiente não encontrado ou inativo";
        }
        if (input.CurricularCapabilityId is int capabilityId &&
            !await db.CurricularCapabilities.AnyAsync(c => c.Id == capabilityId &&
                c.CurricularUnitId == assignment.CurricularUnitId))
            return "Capacidade não pertence à UC da atribuição";
        if (await db.ClassUnitOfferings.AnyAsync(o => o.ClassGroupId == assignment.ClassGroupId &&
            o.CurricularUnitId == assignment.CurricularUnitId && o.DeliveryMode == UnitDeliveryMode.Ead))
        {
            publicationBlocks?.Add(new(proposalId, "toEad"));
            return "UC em EAD não necessita de reserva de ambiente físico.";
        }
        var events = await EventsFor(db, plan.SemesterId, input.StartDate, input.EndDate);
        var exceptions = await ExceptionsFor(db, assignment.ClassGroupId, input.StartDate, input.EndDate);
        var calendar = AcademicCalendarRules.Preview(plan.Semester, input.StartDate, input.EndDate,
            1 << (assignment.Weekday ?? (int)input.StartDate.DayOfWeek), assignment.ClassGroup, events, exceptions);
        if (!calendar.Dates.Any(d => d.CountsAsPresential))
        {
            if (publicationBlocks != null)
                foreach (var day in calendar.Dates) publicationBlocks.Add(new(proposalId, "calendar", day.Date));
            return "Não há dias presenciais neste período. Revise o calendário e as datas.";
        }
        return null;
    }

    private static async Task<IResult> PreviewPublication(AppDbContext db, int id, int[]? proposalIds)
    {
        var plan = await PlanQuery(db).AsNoTracking().FirstOrDefaultAsync(p => p.Id == id);
        if (plan is null) return Results.NotFound();
        var approved = ApprovedForPublication(plan, proposalIds);
        if (approved is null) return Results.Conflict(new ApiError("A seleção deve conter apenas propostas aprovadas deste planejamento"));
        return Results.Ok(await AssessPlan(db, plan, approved));
    }

    private static PlanProposal[]? ApprovedForPublication(SemesterPlan plan, int[]? proposalIds)
    {
        var ids = proposalIds?.ToHashSet();
        var approved = plan.Proposals.Where(p => p.Status == PlanProposalStatus.Aprovada &&
            (ids is null || ids.Contains(p.Id))).OrderBy(p => p.Id).ToArray();
        return proposalIds is null || (approved.Length > 0 && approved.Length == proposalIds.Length) ? approved : null;
    }

    private static async Task<PlanPreview> AssessPlan(AppDbContext db, SemesterPlan plan, PlanProposal[] approved)
    {
        var blocks = new List<string>();
        var blockDetails = new List<PublicationBlock>();
        var byId = approved.ToDictionary(p => p.Id);
        var workloadWarnings = new List<PublicationWorkload>();
        var checks = new List<PlanCheck>();
        var technicalReasons = new List<string>();
        var technicalWarnings = new List<PublicationTechnicalWarning>();
        if (approved.Length == 0)
        {
            blocks.Add("Planejamento sem novas propostas aprovadas");
            blockDetails.Add(new(0, "message", Message: "Selecione uma proposta aprovada para publicar."));
        }
        var unitIds = approved.Select(p => p.Assignment.CurricularUnitId)
            .Where(x => x is not null).Select(x => x!.Value).Distinct().ToArray();
        var units = await db.CurricularUnits.AsNoTracking().Where(u => unitIds.Contains(u.Id)).ToListAsync();
        foreach (var group in approved.Concat(plan.Proposals.Where(p => p.Status == PlanProposalStatus.Publicada))
            .Where(p => p.WorkloadHours != null)
            .GroupBy(p => new { p.Assignment.ClassGroupId, p.Assignment.CurricularUnitId })
            .Where(group => group.Any(p => p.Status == PlanProposalStatus.Aprovada)))
        {
            var unit = units.FirstOrDefault(u => u.Id == group.Key.CurricularUnitId);
            var total = group.Sum(p => p.WorkloadHours!.Value);
            if (unit?.PlannedHours is decimal expected && total != expected)
                workloadWarnings.Add(new PublicationWorkload(group.Key.ClassGroupId, group.First().Assignment.ClassGroup.Name,
                    unit.Id, unit.Name, total, expected));
        }
        foreach (var proposal in approved)
        {
            var proposalBlocks = new List<string>();
            var validation = new List<PublicationBlock>();
            var error = await SavedProposalError(db, plan, proposal,
                new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Admin")])), validation);
            if (error is not null)
            {
                blocks.Add($"Proposta {proposal.Id}: {error}");
                if (validation.Count > 0) blockDetails.AddRange(validation);
                else blockDetails.Add(new(proposal.Id, "message", Message: error));
                continue;
            }
            var assignment = proposal.Assignment;
            if (proposal.FlexibleEad) continue;
            var room = proposal.IsEad ? null : await RoomQuery(db).FirstOrDefaultAsync(r => r.Id == proposal.RoomId);
            if (!proposal.IsEad && (room is null || !room.Active))
            {
                proposalBlocks.Add("Ambiente indisponível");
                blockDetails.Add(new(proposal.Id, room is null ? "missingRoom" : "inactiveRoom"));
            }
            if (room is not null)
            {
                var requirement = proposal.CurricularCapabilityId is int capabilityId
                    ? await RequirementQuery(db).FirstOrDefaultAsync(r => r.CurricularCapabilityId == capabilityId) : null;
                var unitResources = await db.CurricularUnitResourceRequirements.Include(r => r.ResourceCatalogItem)
                    .Where(r => r.CurricularUnitId == assignment.CurricularUnitId).ToListAsync();
                var booking = await PlanningBooking(db, proposal);
                var need = Need(booking);
                var result = PlanningEnvironment(booking, requirement, room, proposal.EndDate, need, unitResources,
                    await BookingSoftwareNames(db, need), proposal.UseResourceOverrides);
                var acceptedReasons = BookingTechnicalException.Pedagogical(booking.RequirementOverrides is null ? requirement : null, room, result, need);
                if (result.Classification != "Compatible" && acceptedReasons is null)
                {
                    proposalBlocks.Add("Compatibilidade técnica insuficiente: " + string.Join("; ", result.Findings.Where(f => f.Status != "Met").Select(f => f.Detail)));
                    if (room.Active) blockDetails.Add(new(proposal.Id, "message", Message: proposalBlocks[^1]));
                }
                else
                {
                    var reasons = (acceptedReasons ?? []).Concat(result.Findings.Where(f => f.Status == "Warning")
                        .Select(f => f.Detail)).Distinct().ToArray();
                    if (reasons.Length > 0)
                    {
                        technicalWarnings.Add(new(proposal.Id, reasons));
                        technicalReasons.AddRange(reasons.Select(r => $"Proposta {proposal.Id} — {room.Name}: {r}"));
                    }
                }
            }
            var events = await EventsFor(db, plan.SemesterId, proposal.StartDate, proposal.EndDate);
            var exceptions = await ExceptionsFor(db, assignment.ClassGroupId,
                proposal.StartDate, proposal.EndDate);
            var calendar = AcademicCalendarRules.Preview(plan.Semester, proposal.StartDate,
                proposal.EndDate, proposal.WeekdaysMask ?? 1 << (assignment.Weekday ?? (int)proposal.StartDate.DayOfWeek),
                assignment.ClassGroup, events, exceptions).Dates.ToDictionary(d => d.Date);
            decimal remaining = proposal.WorkloadHours ?? decimal.MaxValue;
            for (var date = proposal.StartDate; date <= proposal.EndDate; date = date.AddDays(1))
            {
                if (proposal.WorkloadHours != null && proposal.Meetings.Count > 0 && !proposal.Meetings.Any(m => m.Date == date)) continue;
                if (!calendar.TryGetValue(date, out var day)) continue;
                var currentBlocks = new List<string>(proposalBlocks);
                if (proposal.IsEad ? day.Kind is not (AcademicDayKind.Presential or AcademicDayKind.Ead) : !day.CountsAsPresential) continue;
                if (remaining <= 0) break;
                var hours = proposal.WorkloadHours is null ? (decimal?)null : Math.Min(remaining, proposal.Shift.PedagogicalHours ?? 4m);
                if (hours is decimal allocated) remaining -= allocated;
                var start = date.ToDateTime(proposal.Shift.StartsAt);
                var end = date.ToDateTime(proposal.Shift.EndsAt);
                var occupied = await db.Occupations.AsNoTracking().Where(o => o.CancelledAtUtc == null &&
                    o.StartsAt < end && start < o.EndsAt &&
                    (o.RoomId == proposal.RoomId || o.TeacherId == assignment.TeacherId ||
                        o.ClassGroupId == assignment.ClassGroupId)).ToListAsync();
                int? equivalent = null;
                if (occupied.Count == 1 && proposal.LocalCapabilityDescription is null)
                {
                    var o = occupied[0];
                    var trustedBooking = o.BookingRequestId is int bookingId &&
                        await db.Bookings.AsNoTracking().AnyAsync(b => b.Id == bookingId &&
                            b.TeacherId == assignment.TeacherId && b.ClassGroupId == assignment.ClassGroupId &&
                            b.CurricularUnitId == assignment.CurricularUnitId &&
                            b.CurricularCapabilityId == proposal.CurricularCapabilityId);
                    var trustedWeekly = o.WeeklyClassId is int weeklyId &&
                        await db.WeeklyClasses.AsNoTracking().AnyAsync(w => w.Id == weeklyId &&
                            w.AssignmentId == proposal.AssignmentId);
                    var uniqueAssignment = await db.Assignments.CountAsync(a => a.EndedAtUtc == null &&
                        a.TeacherId == assignment.TeacherId && a.ClassGroupId == assignment.ClassGroupId &&
                        a.CurricularUnitId == assignment.CurricularUnitId && a.Weekday == assignment.Weekday &&
                        a.PreferredShiftId == proposal.ShiftId) == 1;
                    if (o.RoomId == proposal.RoomId && o.StartsAt == start && o.EndsAt == end &&
                        o.TeacherId == assignment.TeacherId && o.ClassGroupId == assignment.ClassGroupId &&
                        o.PlanProposalId is null && uniqueAssignment && (trustedBooking || trustedWeekly) &&
                        !await db.Loans.AnyAsync(l => l.RoomOccupationId == o.Id && l.Status != LoanStatus.Rejeitado))
                        equivalent = o.Id;
                }
                if (equivalent is null)
                {
                    var conflict = await ReservationRules.ConflictAsync(db, proposal.RoomId ?? 0,
                        start, end, assignment.TeacherId, assignment.ClassGroupId);
                    if (conflict is not null)
                    {
                        currentBlocks.Add(conflict);
                        var existing = occupied.FirstOrDefault(o => o.RoomId == proposal.RoomId);
                        if (existing is null)
                            blockDetails.Add(new(proposal.Id, "message", date, Message: conflict));
                        else
                        {
                            var loan = await db.Loans.AsNoTracking().Where(l => l.RoomOccupationId == existing.Id && l.Status == LoanStatus.Aprovado)
                                .Select(l => new { l.BorrowerId, l.BookingRequest.ClassGroupId }).FirstOrDefaultAsync();
                            var kind = existing.Kind == OccupationKind.Bloqueio ? "blockedRoom" :
                                existing.BookingRequestId != null || loan != null ? "booking" : "occupation";
                            blockDetails.Add(new(proposal.Id, kind, date, TeacherId: loan?.BorrowerId ?? existing.TeacherId,
                                ClassGroupId: loan is null ? existing.ClassGroupId : loan.ClassGroupId, RoomId: existing.RoomId));
                        }
                    }
                }
                var previous = checks.Where(c => c.StartsAt < end && start < c.EndsAt)
                    .Select(c => byId[c.ProposalId]);
                var hasConflict = false;
                foreach (var other in previous)
                {
                    var kind = other.Assignment.ClassGroupId == assignment.ClassGroupId ? "class" :
                        other.Assignment.TeacherId == assignment.TeacherId ? "teacher" :
                        proposal.RoomId != null && other.RoomId == proposal.RoomId ? "room" : null;
                    if (kind is null) continue;
                    hasConflict = true;
                    blockDetails.Add(new(proposal.Id, kind, date, other.Id));
                }
                if (hasConflict)
                    currentBlocks.Add("Conflito entre propostas do planejamento");
                checks.Add(new PlanCheck(proposal.Id, start, end, equivalent, currentBlocks, [], proposal.IsEad, hours));
                blocks.AddRange(currentBlocks.Select(x => $"Proposta {proposal.Id}, {date:dd/MM/yyyy}: {x}"));
            }
        }
        var signatureText = $"{string.Join(",", approved.Select(p => p.Id))}|" + string.Join("|", checks.Select(c =>
            $"{c.ProposalId}:{c.StartsAt.Ticks}:{c.EndsAt.Ticks}:{c.ExistingOccupationId}:{c.IsOnline}:{c.Hours}")) +
            string.Join("|", approved.Where(p => p.FlexibleEad).Select(p => $"EAD:{p.Id}:{p.WorkloadHours}"));
        var signature = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(signatureText)));
        var culture = System.Globalization.CultureInfo.GetCultureInfo("pt-BR");
        var warnings = workloadWarnings.Select(w => string.Create(culture,
            $"{w.ClassName} · {w.UnitName}: {w.PublishedHours:0.##} de {w.ExpectedHours:0.##} h após publicar.")).ToArray();
        return new PlanPreview(blocks.Count == 0, plan.Revision, plan.Proposals.Count,
            approved.Length,
            checks.Count(c => c.ExistingOccupationId is null && !c.IsOnline),
            checks.Count(c => c.ExistingOccupationId is not null), blocks, warnings, checks, signature,
            checks.Count(c => c.IsOnline) + approved.Count(p => p.FlexibleEad),
            technicalReasons.Distinct().OrderBy(r => r, StringComparer.Ordinal).ToArray(), workloadWarnings, technicalWarnings, blockDetails);
    }
}
