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
    private sealed record PlanningLine(int CapabilityId, decimal Hours, int? RoomId,
        bool NeedsStudentComputers, List<BookingResourceInput>? Resources, int? WeekdaysMask = null,
        bool UseResourceOverrides = false, string? LocalCapabilityDescription = null, List<DateOnly>? Dates = null,
        DateOnly? StartDate = null, int StudentsPerComputer = 1, HardwareTier MinTier = HardwareTier.Basico,
        int MinRamGb = 0, List<int>? SoftwareIds = null, ActivityRequirements? RequirementOverrides = null);
    private sealed record PlanningPreparation(int AssignmentId, DateOnly StartDate, int WeekdaysMask,
        List<PlanningLine>? Lines, int? ReplaceProposalId = null, bool Submit = false,
        List<string>? AcceptedTechnicalReasons = null, int? DraftId = null, int? DraftVersion = null,
        int? Students = null);
    private sealed record PlanningDate(DateOnly Date, decimal Hours);
    private sealed record PlanningRoom(int Id, string Name, string Classification, bool Available,
        IReadOnlyList<string> Reasons, bool TechnicalExceptionAvailable, IReadOnlyList<string> TechnicalReasons,
        string? Code = null, string? Location = null, int? Seats = null, int? Computers = null,
        IReadOnlyList<RequirementFinding>? TechnicalFindings = null);
    private sealed record PreparedLine(PlanningLine Input, string CapabilityName, DateOnly StartDate,
        DateOnly EndDate, bool IsEad, bool FlexibleEad, IReadOnlyList<PlanningDate> Dates,
        IReadOnlyList<PlanningRoom> Rooms);
    private sealed record PreparationResult(TeachingAssignment? Assignment, SchoolShift? Shift,
        IReadOnlyList<PreparedLine> Lines, IReadOnlyList<string> Blocks, IReadOnlyList<string> Warnings);

    private static void MapPlanningPreparation(RouteGroupBuilder api)
    {
        MapPlanningCapabilityRequests(api);
        api.MapGet("/{id:int}/proposals/{proposalId:int}/room-details", ProposalRoomDetails).RequireAuthorization("Admin");
        MapPlanningDrafts(api);
        api.MapGet("/options", async (int semesterId, ClaimsPrincipal current, AppDbContext db) =>
        {
            var teacherId = UserId(current);
            var assignments = await db.Assignments.AsNoTracking().Include(a => a.ClassGroup).Include(a => a.Software)
                .Include(a => a.CurricularUnit).ThenInclude(u => u!.Capabilities)
                .Where(a => a.EndedAtUtc == null && a.ClassGroup.SemesterId == semesterId &&
                    a.CurricularUnitId != null && (current.IsInRole("Admin") || a.TeacherId == teacherId) &&
                    (a.ClassGroup.CourseModuleId == null || a.ClassGroup.CourseModuleId == a.CurricularUnit!.CourseModuleId))
                .OrderBy(a => a.ClassGroup.Name).ThenBy(a => a.DisciplineName).ToListAsync();
            var offerings = await db.ClassUnitOfferings.AsNoTracking()
                .Where(o => o.ClassGroup.SemesterId == semesterId).ToListAsync();
            var shifts = await db.Shifts.AsNoTracking().ToDictionaryAsync(s => s.Id);
            var unitIds = assignments.Select(a => a.CurricularUnitId!.Value).Distinct().ToArray();
            var unitResources = await db.CurricularUnitResourceRequirements.AsNoTracking()
                .Where(r => unitIds.Contains(r.CurricularUnitId))
                .Select(r => new { r.CurricularUnitId, r.ResourceCatalogItemId, r.Quantity }).ToListAsync();
            var capabilityResources = await db.CapabilityResourceRequirements.AsNoTracking()
                .Where(r => unitIds.Contains(r.EnvironmentRequirement.CurricularCapability.CurricularUnitId) && r.ResourceCatalogItemId != null)
                .Select(r => new { r.CurricularCapabilityId, ResourceCatalogItemId = r.ResourceCatalogItemId!.Value, r.Quantity }).ToListAsync();
            var capabilityNeeds = await db.Set<CapabilityEnvironmentRequirement>().AsNoTracking()
                .Where(r => unitIds.Contains(r.CurricularCapability.CurricularUnitId))
                .Select(r => new { r.CurricularCapabilityId, r.RoomKind, r.RequiresProjector, r.RequiredComputers, r.StudentsPerComputer, r.MinRamGb,
                    Software = r.Software.Select(s => new { s.SoftwareId, s.RequiredLicenses }).ToArray(),
                    Resources = r.Resources.Where(item => item.ResourceCatalogItemId == null)
                        .Select(item => new { item.Name, Category = item.Type, item.Quantity }).ToArray() })
                .ToDictionaryAsync(r => r.CurricularCapabilityId);
            var planned = await db.PlanProposals.AsNoTracking().Where(p => p.SemesterPlan.SemesterId == semesterId &&
                p.Status != PlanProposalStatus.Retirada && p.Status != PlanProposalStatus.Rejeitada &&
                (current.IsInRole("Admin") || p.Assignment.TeacherId == teacherId))
                .Select(p => new { p.Assignment.ClassGroupId, p.Assignment.CurricularUnitId,
                    CurricularCapabilityId = p.CurricularCapabilityId ?? p.RegisteredCapabilityId, p.WorkloadHours, p.EndDate }).ToListAsync();
            return Results.Ok(assignments.Select(a => new {
                a.Id, a.ClassGroupId, ClassName = a.ClassGroup.Name, a.ClassGroup.Students, a.TeacherId,
                a.CurricularUnitId, UnitName = a.DisciplineName, a.CurricularUnit!.PlannedHours,
                AssignmentNeeds = new { a.NeedsProjector, a.NeedsTeacherComputer, a.NeedsStudentComputers, a.NeedsDedicatedGpu,
                    a.MinRamGb, a.MinTier, SoftwareIds = a.Software.Select(s => s.SoftwareId) },
                ShiftId = PlanningShiftId(a), a.Weekday,
                PedagogicalHours = shifts.GetValueOrDefault(PlanningShiftId(a) ?? 0)?.PedagogicalHours ?? 4m,
                ShiftWarning = PlanningShiftWarning(a, shifts.GetValueOrDefault(PlanningShiftId(a) ?? 0)),
                FlexibleEad = offerings.Any(o => o.ClassGroupId == a.ClassGroupId && o.CurricularUnitId == a.CurricularUnitId &&
                    o.DeliveryMode == UnitDeliveryMode.Ead && o.EadScheduleMode == EadScheduleMode.SemHorarioFixo),
                AlreadyPlannedHours = planned.Where(p => p.ClassGroupId == a.ClassGroupId && p.CurricularUnitId == a.CurricularUnitId).Sum(p => p.WorkloadHours ?? 0),
                NextStartDate = planned.Where(p => p.ClassGroupId == a.ClassGroupId && p.CurricularUnitId == a.CurricularUnitId)
                    .Select(p => (DateOnly?)p.EndDate.AddDays(1)).Max(),
                IsEad = offerings.Any(o => o.ClassGroupId == a.ClassGroupId && o.CurricularUnitId == a.CurricularUnitId && o.DeliveryMode == UnitDeliveryMode.Ead),
                Resources = unitResources.Where(r => r.CurricularUnitId == a.CurricularUnitId)
                    .Select(r => new { r.ResourceCatalogItemId, r.Quantity }),
                Capabilities = a.CurricularUnit.Capabilities.OrderBy(c => c.Order).Select(c => new { c.Id, c.Description, c.RequiredHours,
                    InheritedNeeds = capabilityNeeds.GetValueOrDefault(c.Id),
                    RemainingHours = Math.Max(0, c.RequiredHours - planned.Where(p => p.ClassGroupId == a.ClassGroupId &&
                        p.CurricularCapabilityId == c.Id).Sum(p => p.WorkloadHours ?? 0)),
                    Resources = unitResources.Where(r => r.CurricularUnitId == a.CurricularUnitId)
                        .Select(r => new { r.ResourceCatalogItemId, r.Quantity })
                        .Concat(capabilityResources.Where(r => r.CurricularCapabilityId == c.Id).Select(r => new { r.ResourceCatalogItemId, r.Quantity }))
                        .GroupBy(r => r.ResourceCatalogItemId).Select(g => new { ResourceCatalogItemId = g.Key, Quantity = g.Max(r => r.Quantity) }) })
            }));
        });
        api.MapPost("/{id:int}/prepare", async (int id, PlanningPreparation input, bool? includeRooms, ClaimsPrincipal current, AppDbContext db) =>
        {
            var plan = await db.SemesterPlans.Include(p => p.Semester).FirstOrDefaultAsync(p => p.Id == id);
            if (plan is null) return Results.NotFound();
            if (!await MayPrepare(db, input.AssignmentId, current)) return Results.Forbid();
            var result = await PreparePlanning(db, plan, input, includeRooms ?? true);
            return Results.Ok(new { Allowed = result.Blocks.Count == 0, result.Blocks, result.Warnings,
                Lines = result.Lines.Select(l => new { l.Input.CapabilityId, l.CapabilityName, l.Input.Hours,
                    l.StartDate, l.EndDate, l.IsEad, l.FlexibleEad, Meetings = l.Dates.Count, l.Dates, l.Rooms }) });
        });
        api.MapPost("/{id:int}/prepared", async (int id, PlanningPreparation input, ClaimsPrincipal current, AppDbContext db) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var plan = await db.SemesterPlans.Include(p => p.Semester).FirstOrDefaultAsync(p => p.Id == id);
            if (plan is null) return Results.NotFound();
            if (!await MayPrepare(db, input.AssignmentId, current)) return Results.Forbid();
            PlanningDraft? personalDraft = null;
            if (input.DraftId is int draftId)
            {
                personalDraft = await db.PlanningDrafts.FirstOrDefaultAsync(d => d.Id == draftId && d.SemesterPlanId == id && d.OwnerId == UserId(current));
                if (personalDraft is null) return Results.NotFound();
                if (!input.Submit || input.DraftVersion != personalDraft.Version)
                    return Results.Conflict(new ApiError("O rascunho mudou. Abra novamente antes de enviar."));
            }
            PlanProposal? replacing = null;
            if (input.ReplaceProposalId is int oldId)
            {
                replacing = await db.PlanProposals.Include(p => p.Assignment).FirstOrDefaultAsync(p => p.Id == oldId && p.SemesterPlanId == id);
                if (replacing is null) return Results.NotFound();
                if (!current.IsInRole("Admin") && replacing.Assignment.TeacherId != UserId(current)) return Results.Forbid();
                if (replacing.Status != PlanProposalStatus.Rascunho) return Results.Conflict(new ApiError("Somente rascunhos podem ser substituídos"));
            }
            var result = await PreparePlanning(db, plan, input, true);
            var blocks = result.Blocks.ToList();
            var technicalReasons = new List<string>();
            foreach (var line in result.Lines.Where(l => !l.IsEad))
            {
                var room = line.Rooms.FirstOrDefault(r => r.Id == line.Input.RoomId && r.Available &&
                    (r.Classification == "Compatible" || r.TechnicalExceptionAvailable));
                if (room is null) blocks.Add($"{line.CapabilityName}: selecione um ambiente disponível.");
                else technicalReasons.AddRange(room.TechnicalReasons.Select(r => $"{line.CapabilityName} — {room.Name}: {r}"));
            }
            if (blocks.Count > 0)
            {
                var distinctBlocks = blocks.Distinct().ToArray();
                return Results.BadRequest(new { Error = string.Join(" ", distinctBlocks), Blocks = distinctBlocks });
            }
            var currentReasons = technicalReasons.Distinct().OrderBy(r => r, StringComparer.Ordinal).ToArray();
            if (currentReasons.Length > 0 && (input.AcceptedTechnicalReasons is null ||
                !currentReasons.SequenceEqual(input.AcceptedTechnicalReasons)))
                return Results.Conflict(new { Error = "Confira e aceite os avisos dos ambientes selecionados", TechnicalReasons = currentReasons });
            string? previousRejectionReason = null;
            if (replacing is not null)
            {
                if (!input.Submit && replacing.AssignmentId == input.AssignmentId)
                {
                    var replacedId = replacing.Id.ToString();
                    previousRejectionReason = replacing.RejectionReason ?? await db.AuditEntries.AsNoTracking()
                        .Where(entry => entry.EntityType == "PlanProposal" && entry.EntityId == replacedId && entry.Action == "Rejeitada")
                        .OrderByDescending(entry => entry.CreatedAtUtc).ThenByDescending(entry => entry.Id)
                        .Select(entry => entry.Reason).FirstOrDefaultAsync();
                }
                replacing.Status = PlanProposalStatus.Retirada;
                AuditTrail.Add(db, "PlanProposal", replacing.Id.ToString(), "Substituída", UserId(current),
                    new { Status = PlanProposalStatus.Rascunho }, new { replacing.Status });
            }
            var created = new List<PlanProposal>();
            foreach (var line in result.Lines)
            {
                var proposal = new PlanProposal { SemesterPlanId = id, AssignmentId = input.AssignmentId,
                    PlannedStudents = input.Students,
                    CurricularCapabilityId = line.Input.CapabilityId > 0 ? line.Input.CapabilityId : null, WorkloadHours = line.Input.Hours,
                    LocalCapabilityDescription = line.Input.LocalCapabilityDescription is not null || line.Input.CapabilityId < 0 ? line.CapabilityName : null,
                    WeekdaysMask = line.Input.WeekdaysMask ?? input.WeekdaysMask, ShiftId = result.Shift!.Id,
                    RoomId = line.IsEad ? null : line.Input.RoomId, IsEad = line.IsEad, FlexibleEad = line.FlexibleEad,
                    NeedsStudentComputers = line.Input.NeedsStudentComputers || line.Input.SoftwareIds is { Count: > 0 },
                    StudentsPerComputer = line.Input.StudentsPerComputer, MinTier = line.Input.MinTier, MinRamGb = line.Input.MinRamGb,
                    Software = (line.Input.SoftwareIds ?? []).Distinct().Select(softwareId => new PlanProposalSoftware { SoftwareId = softwareId }).ToList(),
                    UseResourceOverrides = line.Input.UseResourceOverrides,
                    RequirementOverrides = line.Input.RequirementOverrides,
                    StartDate = line.StartDate, EndDate = line.EndDate, CreatedById = UserId(current),
                    Status = input.Submit ? PlanProposalStatus.Enviada : PlanProposalStatus.Rascunho,
                    RejectionReason = replacing is not null && line.Input.CapabilityId == (replacing.CurricularCapabilityId ?? -replacing.Id)
                        ? previousRejectionReason : null,
                    Resources = (line.Input.Resources ?? []).Select(r => new PlanProposalResource {
                        ResourceCatalogItemId = r.ResourceCatalogItemId, Quantity = r.Quantity }).ToList() };
                // Datas escolhidas ficam na proposta; ocupações continuam exclusivas da publicação.
                if (!line.FlexibleEad)
                    proposal.Meetings = line.Dates.Select(d => new PlanProposalMeeting { Date = d.Date, Hours = d.Hours }).ToList();
                db.PlanProposals.Add(proposal); created.Add(proposal);
            }
            plan.Revision++;
            if (personalDraft is not null) db.PlanningDrafts.Remove(personalDraft);
            await db.SaveChangesAsync();
            if (input.Submit) await UpdatePlanReviewNotifications(db, id, result.Assignment!.TeacherId, UserId(current), true);
            foreach (var proposal in created)
                AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Criada", UserId(current), null,
                    new { proposal.AssignmentId, proposal.CurricularCapabilityId, proposal.WorkloadHours, proposal.PlannedStudents,
                        proposal.WeekdaysMask, proposal.StartDate, proposal.EndDate, proposal.RoomId, proposal.IsEad,
                        proposal.UseResourceOverrides, proposal.RequirementOverrides, proposal.LocalCapabilityDescription,
                        proposal.NeedsStudentComputers, proposal.StudentsPerComputer, proposal.MinTier, proposal.MinRamGb,
                        SoftwareIds = proposal.Software.Select(s => s.SoftwareId),
                        Resources = proposal.Resources.Select(r => new { r.ResourceCatalogItemId, r.Quantity }),
                        Dates = proposal.Meetings.Select(m => m.Date),
                        AcceptedTechnicalReasons = currentReasons });
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { Ids = created.Select(p => p.Id) });
        });
        api.MapPost("/{id:int}/proposals/{proposalId:int}/withdraw", async (int id, int proposalId, ProposalDecision? input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            var reason = input?.Reason?.Trim();
            if (reason?.Length > 500) return Error("Motivo deve ter até 500 caracteres.");
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var proposal = await db.PlanProposals.Include(p => p.SemesterPlan).Include(p => p.Assignment)
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.SemesterPlanId == id);
            if (proposal is null) return Results.NotFound();
            if (!current.IsInRole("Admin") && proposal.Assignment.TeacherId != UserId(current)) return Results.Forbid();
            if (proposal.Status is not (PlanProposalStatus.Rejeitada or PlanProposalStatus.Rascunho))
                return Results.Conflict(new ApiError("Somente rascunhos ou propostas rejeitadas podem ser retirados"));
            var before = proposal.Status;
            proposal.Status = PlanProposalStatus.Retirada; proposal.SemesterPlan.Revision++;
            AuditTrail.Add(db, "PlanProposal", proposal.Id.ToString(), "Retirada", UserId(current),
                new { Status = before }, new { proposal.Status }, string.IsNullOrEmpty(reason) ? null : reason);
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { proposal.Id, proposal.Status });
        });
        api.MapGet("/online", async (int semesterId, ClaimsPrincipal current, AppDbContext db) =>
        {
            var proposals = await db.PlanProposals.AsNoTracking().Include(p => p.Meetings).Include(p => p.Shift)
                .Include(p => p.Assignment).ThenInclude(a => a.ClassGroup)
                .Where(p => p.SemesterPlan.SemesterId == semesterId && p.Status == PlanProposalStatus.Publicada &&
                    p.IsEad && (current.IsInRole("Admin") || p.Assignment.TeacherId == UserId(current))).ToListAsync();
            var generated = await db.ScheduleUnitMeetings.AsNoTracking().Include(m => m.Shift)
                .Include(m => m.Plan).ThenInclude(p => p.Offering).ThenInclude(o => o.CurricularUnit)
                .Include(m => m.Plan).ThenInclude(p => p.Offering).ThenInclude(o => o.ClassGroup)
                .Where(m => m.RoomId == null && m.Plan.Schedule.SemesterId == semesterId &&
                    m.Plan.Schedule.Status == ScheduleStatus.Publicada &&
                    (current.IsInRole("Admin") || m.Plan.TeacherId == UserId(current))).ToListAsync();
            var rows = proposals.SelectMany(p => p.Meetings.Select(m => new {
                Key = $"p{p.Id}-{m.Id}", ProposalId = (int?)p.Id, Date = m.Date, Hours = m.Hours,
                p.Assignment.TeacherId, ClassId = p.Assignment.ClassGroupId, ClassName = p.Assignment.ClassGroup.Name,
                Unit = p.Assignment.DisciplineName, Start = m.Date == null ? (TimeOnly?)null : p.Shift.StartsAt,
                End = m.Date == null ? (TimeOnly?)null : p.Shift.EndsAt }));
            return Results.Ok(rows.Concat(generated.Select(m => new {
                Key = $"g{m.Id}", ProposalId = (int?)null, Date = m.Date, Hours = m.PlannedHours,
                TeacherId = m.Plan.TeacherId!, ClassId = m.Plan.ClassGroupId, ClassName = m.Plan.Offering.ClassGroup.Name,
                Unit = m.Plan.Offering.CurricularUnit.Name, Start = m.Shift?.StartsAt, End = m.Shift?.EndsAt })));
        });
    }

    private static Task<bool> MayPrepare(AppDbContext db, int assignmentId, ClaimsPrincipal current) =>
        db.Assignments.AnyAsync(a => a.Id == assignmentId && (current.IsInRole("Admin") || a.TeacherId == UserId(current)));

    private static int? PlanningShiftId(TeachingAssignment? assignment) =>
        assignment?.ClassGroup.ShiftId ?? assignment?.PreferredShiftId;

    private static string? PlanningShiftWarning(TeachingAssignment assignment, SchoolShift? shift) =>
        shift is not null && assignment.ClassGroup.ShiftId is int officialShiftId &&
        assignment.PreferredShiftId is int assignedShiftId && assignedShiftId != officialShiftId
            ? $"A UC está vinculada a outro turno. O planejamento usará o turno da turma ({shift.Name})."
            : null;

    private static async Task<PreparationResult> PreparePlanning(AppDbContext db, SemesterPlan plan,
        PlanningPreparation input, bool rooms, PlanProposal? reviewing = null, List<PublicationBlock>? publicationBlocks = null)
    {
        var blocks = new List<string>(); var warnings = new List<string>(); var lines = new List<PreparedLine>();
        var assignment = await db.Assignments.AsNoTracking().Include(a => a.ClassGroup).Include(a => a.Software)
            .Include(a => a.CurricularUnit).FirstOrDefaultAsync(a => a.Id == input.AssignmentId);
        var shiftId = PlanningShiftId(assignment);
        var shift = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == shiftId);
        if (shift is not null) shift.PedagogicalHours ??= 4m;
        PreparationResult Result() => new(assignment, shift, lines, blocks, warnings);
        if (assignment is null || assignment.EndedAtUtc != null || assignment.CurricularUnitId == null ||
            assignment.ClassGroup.SemesterId != plan.SemesterId ||
            assignment.ClassGroup.CourseModuleId != null && assignment.CurricularUnit!.CourseModuleId != assignment.ClassGroup.CourseModuleId)
        { blocks.Add("Selecione uma UC atribuída e ativa do módulo atual da turma."); return Result(); }
        if (shift is null || shift.EndsAt <= shift.StartsAt || shift.PedagogicalHours is not > 0)
        { blocks.Add("Configure as horas pedagógicas do turno da turma."); return Result(); }
        if (PlanningShiftWarning(assignment, shift) is string shiftWarning) warnings.Add(shiftWarning);
        if (input.StartDate < plan.Semester.StartDate || input.StartDate > plan.Semester.EndDate ||
            plan.Semester.EndDate.DayNumber - input.StartDate.DayNumber > 370 ||
            input.WeekdaysMask <= 0 || (input.WeekdaysMask & ~62) != 0 ||
            input.Lines is not { Count: > 0 and <= 100 })
        { blocks.Add("Informe início dentro do semestre, dias úteis e ao menos uma capacidade."); return Result(); }
        if (input.Students is < 1 or > 500)
        { blocks.Add("Informe de 1 a 500 alunos."); return Result(); }
        var offer = await db.ClassUnitOfferings.AsNoTracking().FirstOrDefaultAsync(o =>
            o.ClassGroupId == assignment.ClassGroupId && o.CurricularUnitId == assignment.CurricularUnitId);
        var ead = offer?.DeliveryMode == UnitDeliveryMode.Ead;
        var flexible = ead && offer?.EadScheduleMode == EadScheduleMode.SemHorarioFixo;
        if (reviewing != null && (reviewing.IsEad != ead || reviewing.FlexibleEad != flexible))
            publicationBlocks?.Add(new(reviewing.Id, ead && !reviewing.IsEad ? "toEad" : "modality"));
        var capabilities = await db.CurricularCapabilities.AsNoTracking().Where(c => c.CurricularUnitId == assignment.CurricularUnitId).ToListAsync();
        if (input.Lines.Any(l => l is null) || input.Lines.Select(l => l.CapabilityId).Distinct().Count() != input.Lines.Count || input.Lines.Any(l =>
            l.CapabilityId == 0 || (l.CapabilityId > 0
                ? !capabilities.Any(c => c.Id == l.CapabilityId) || l.LocalCapabilityDescription is not null &&
                    PedagogicalCatalogRules.ValidateCapability(l.LocalCapabilityDescription, null, l.Hours, 1) is not null
                : PedagogicalCatalogRules.ValidateCapability(l.LocalCapabilityDescription ?? "", null, l.Hours, 1) is not null) ||
            l.Hours <= 0 || l.Hours > 10000 || decimal.Round(l.Hours, 2) != l.Hours))
        { blocks.Add("Informe capacidades distintas da UC e CH positiva com até duas casas decimais."); return Result(); }
        var descriptions = input.Lines.Select(l => PedagogicalCatalogRules.NormalizeKey(l.LocalCapabilityDescription ??
            capabilities.Single(c => c.Id == l.CapabilityId).Description)).ToList();
        if (descriptions.Distinct().Count() != descriptions.Count)
        { blocks.Add("Não repita a mesma capacidade no planejamento."); return Result(); }
        foreach (var line in input.Lines)
        {
            var mask = line.WeekdaysMask ?? input.WeekdaysMask;
            if (mask <= 0 || (mask & ~62) != 0 || assignment.Weekday is int weekday && mask != (1 << weekday))
                blocks.Add("Selecione dias úteis em cada capacidade, respeitando o dia definido na atribuição.");
            if (line.Dates is { Count: > 370 } || line.Dates is not null &&
                (line.Dates.Count != line.Dates.Distinct().Count() || flexible))
                blocks.Add("Informe datas distintas; EAD sem horário não utiliza datas de encontro.");
            if (line.StartDate is DateOnly first && (first < input.StartDate || first > plan.Semester.EndDate))
                blocks.Add("Informe o início de cada capacidade dentro do período do planejamento.");
            if (InvalidOverrides(line.RequirementOverrides, line.SoftwareIds)) blocks.Add("Requisitos inválidos.");
            if (await BookingResourcesError(db, line.Resources) is string error) blocks.Add(error);
            if (line.StudentsPerComputer is < 1 or > 20 || !Enum.IsDefined(line.MinTier) || line.MinRamGb is < 0 or > 512)
                blocks.Add("Informe de 1 a 20 alunos por computador, uma potência válida e RAM de 0 a 512 GB.");
        }
        if (blocks.Count == 0 && !await SoftwareExists(db, input.Lines.SelectMany(line => line.SoftwareIds ?? [])))
            blocks.Add("Software não cadastrado.");
        if (blocks.Count > 0) return Result();
        if (!await db.TeacherUnitQualifications.AnyAsync(q => q.TeacherId == assignment.TeacherId && q.CurricularUnitId == assignment.CurricularUnitId))
            warnings.Add("A UC não consta nas habilitações do instrutor; confira com a coordenação.");
        var previousHours = (await db.PlanProposals.AsNoTracking().Where(p => p.SemesterPlanId == plan.Id &&
            p.Assignment.ClassGroupId == assignment.ClassGroupId && p.Assignment.CurricularUnitId == assignment.CurricularUnitId &&
            p.Id != input.ReplaceProposalId && p.Status != PlanProposalStatus.Retirada && p.Status != PlanProposalStatus.Rejeitada)
            .Select(p => p.WorkloadHours ?? 0).ToListAsync()).Sum();
        var total = previousHours + input.Lines.Sum(l => l.Hours);
        if (assignment.CurricularUnit!.PlannedHours is decimal expected && total != expected)
            warnings.Add($"Distribuição da UC: {total:0.##} de {expected:0.##} h; confira a diferença antes de publicar.");
        var events = await EventsFor(db, plan.SemesterId, input.StartDate, plan.Semester.EndDate);
        var exceptions = await ExceptionsFor(db, assignment.ClassGroupId, input.StartDate, plan.Semester.EndDate);
        var calendar = AcademicCalendarRules.Preview(plan.Semester, input.StartDate, plan.Semester.EndDate,
            62, assignment.ClassGroup, events, exceptions).Dates;
        var dates = calendar.Where(d => ead ? d.Kind is AcademicDayKind.Ead or AcademicDayKind.Presential : d.CountsAsPresential).Select(d => d.Date).ToList();
        var conflicts = flexible ? new Dictionary<DateOnly, ReservationRules.AssignmentConflict>() : await ReservationRules.AssignmentConflictDetailsAsync(db,
            assignment.TeacherId, assignment.ClassGroupId, input.StartDate, plan.Semester.EndDate, shift.StartsAt, shift.EndsAt);
        var manuallySelectedDates = input.Lines.SelectMany(line => line.Dates ?? [])
            .GroupBy(date => date).ToDictionary(group => group.Key, group => group.Count());
        var cursor = input.StartDate;
        foreach (var line in input.Lines)
        {
            var first = line.StartDate ?? input.StartDate;
            var description = (line.LocalCapabilityDescription ?? capabilities.Single(c => c.Id == line.CapabilityId).Description).Trim();
            var needed = flexible ? 0 : (int)decimal.Ceiling(line.Hours / shift.PedagogicalHours.Value);
            var mask = line.WeekdaysMask ?? input.WeekdaysMask;
            var selected = line.Dates?.Order().ToList();
            if (reviewing != null && selected != null && selected.Count != needed)
                publicationBlocks?.Add(new(reviewing.Id, "duration"));
            if (selected is not null && selected.Any(conflicts.ContainsKey))
            {
                foreach (var date in selected.Where(conflicts.ContainsKey))
                {
                    var conflict = conflicts[date];
                    blocks.Add($"{date:dd/MM}: {conflict.Message}");
                    if (reviewing != null) publicationBlocks?.Add(new(reviewing.Id, conflict.Kind, date,
                        TeacherId: conflict.TeacherId, ClassGroupId: conflict.ClassId, UnitName: conflict.UnitName, RoomId: conflict.RoomId));
                }
                continue;
            }
            if (selected is not null && selected.Count != needed)
            {
                blocks.Add($"{description}: {selected.Count} de {needed} encontros selecionados. Ajuste os dias.");
                continue;
            }
            if (selected is not null && selected.Any(date => date < first ||
                !dates.Contains(date) || (mask & (1 << (int)date.DayOfWeek)) == 0))
            {
                if (reviewing != null && publicationBlocks != null)
                    foreach (var date in selected.Where(date => !dates.Contains(date)))
                        publicationBlocks.Add(new(reviewing.Id, "calendar", date));
                blocks.Add($"{description}: escolha datas letivas a partir de {first:dd/MM}, nos dias permitidos.");
                continue;
            }
            if (selected is not null && selected.Any(date => manuallySelectedDates[date] > 1))
            {
                blocks.Add($"{description}: uma das datas já foi escolhida para outra capacidade.");
                continue;
            }
            var chosen = (selected ?? dates.Where(date => date >= first && date >= cursor &&
                !conflicts.ContainsKey(date) && !manuallySelectedDates.ContainsKey(date) &&
                (mask & (1 << (int)date.DayOfWeek)) != 0).Take(needed).ToList()).Select((date, index) => new PlanningDate(date,
                Math.Min(shift.PedagogicalHours.Value, line.Hours - index * shift.PedagogicalHours.Value))).ToList();
            if (chosen.Count < needed)
            {
                var available = chosen.Count switch
                {
                    0 => "não há datas disponíveis",
                    1 => "há 1 data disponível",
                    _ => $"há {chosen.Count} datas disponíveis"
                };
                var meetings = needed == 1 ? "1 encontro" : $"{needed} encontros";
                var guidance = assignment.Weekday is null
                    ? "Antecipe o início ou escolha outros dias."
                    : "Antecipe o início ou revise o dia da atribuição com a coordenação.";
                blocks.Add($"{description}: {available} para {meetings} até {plan.Semester.EndDate:dd/MM}. {guidance}");
            }
            if (chosen.Count > 0 && chosen[^1].Date >= cursor) cursor = chosen[^1].Date.AddDays(1);
            var start = chosen.FirstOrDefault()?.Date ?? input.StartDate;
            var end = chosen.LastOrDefault()?.Date ?? input.StartDate;
            var suggestions = new List<PlanningRoom>();
            if (ead && !flexible && rooms)
                foreach (var date in chosen)
                    if (await ReservationRules.ConflictAsync(db, 0, date.Date.ToDateTime(shift.StartsAt),
                        date.Date.ToDateTime(shift.EndsAt), assignment.TeacherId, assignment.ClassGroupId) is string conflict)
                        blocks.Add($"{date.Date:dd/MM}: {conflict}");
            if (!ead && rooms && chosen.Count == needed)
            {
                var candidates = await RoomQuery(db).AsNoTracking().Where(r => r.Active).ToListAsync();
                var requirement = await RequirementQuery(db).AsNoTracking().FirstOrDefaultAsync(r => r.CurricularCapabilityId == line.CapabilityId);
                var unitResources = await db.CurricularUnitResourceRequirements.AsNoTracking().Include(r => r.ResourceCatalogItem)
                    .Where(r => r.CurricularUnitId == assignment.CurricularUnitId).ToListAsync();
                var booking = await PlanningBooking(db, assignment, line, input.Students);
                var need = Need(booking); var software = await BookingSoftwareNames(db, need);
                foreach (var room in candidates)
                    suggestions.Add(await AssessPlanningRoom(db, room, booking, requirement, need, unitResources,
                        software, line.UseResourceOverrides, shift, chosen.Select(item => item.Date)));
            }
            lines.Add(new(line, description, start, end, ead, flexible, chosen,
                suggestions.OrderByDescending(r => r.Classification == "Compatible" && r.Available)
                    .ThenByDescending(r => r.Classification == "Compatible").ThenBy(r => r.Name).ToList()));
        }
        return Result();
    }

    private static async Task<IResult> ProposalRoomDetails(int id, int proposalId, AppDbContext db)
    {
        var proposal = await db.PlanProposals.AsNoTracking().AsSplitQuery()
            .Include(p => p.Assignment).ThenInclude(a => a.ClassGroup)
            .Include(p => p.Shift).Include(p => p.Resources).Include(p => p.Software).Include(p => p.Meetings)
            .FirstOrDefaultAsync(p => p.SemesterPlanId == id && p.Id == proposalId && !p.IsEad && p.RoomId != null &&
                (p.Status == PlanProposalStatus.Enviada || p.Status == PlanProposalStatus.Aprovada));
        if (proposal is null) return Results.NotFound();
        var room = await RoomQuery(db).FirstOrDefaultAsync(r => r.Id == proposal.RoomId);
        if (room is null) return Results.NotFound();

        var dates = proposal.Meetings.Where(m => m.Date.HasValue).Select(m => m.Date!.Value).Order().ToList();
        if (dates.Count == 0)
        {
            // Propostas anteriores ao registro de encontros usam o dia da atribuição.
            var weekday = proposal.Assignment.Weekday ?? (int)proposal.StartDate.DayOfWeek;
            for (var date = proposal.StartDate; date <= proposal.EndDate; date = date.AddDays(1))
                if ((int)date.DayOfWeek == weekday) dates.Add(date);
        }
        var booking = await PlanningBooking(db, proposal);
        var need = Need(booking);
        var requirement = proposal.CurricularCapabilityId is int capabilityId
            ? await RequirementQuery(db).FirstOrDefaultAsync(r => r.CurricularCapabilityId == capabilityId) : null;
        var resources = await UnitResourcesQuery(db, proposal.Assignment.CurricularUnitId ?? 0).ToListAsync();
        var assessment = await AssessPlanningRoom(db, room, booking, requirement, need, resources,
            await BookingSoftwareNames(db, need), proposal.UseResourceOverrides, proposal.Shift, dates);
        return Results.Ok(new { Room = assessment, Dates = dates, Inventory = new {
            room.Kind, room.Active, room.Purpose, room.HasProjector, room.HasTeacherComputer,
            Resources = room.Resources.Select(r => new { r.Name, r.Type, r.Quantity, r.OperationalQuantity }),
            ComputerGroups = room.ComputerGroups.Select(g => new { g.Quantity, g.OperationalQuantity, g.RamGb, g.Tier,
                Software = g.Software.Select(s => new { s.Software.Name, s.InstalledQuantity }) })
        } });
    }

    private static async Task<PlanningRoom> AssessPlanningRoom(AppDbContext db, Room room, BookingRequest booking,
        CapabilityEnvironmentRequirement? requirement, RoomNeed need, IReadOnlyList<CurricularUnitResourceRequirement> unitResources,
        IReadOnlyDictionary<int, string> software, bool useResourceOverrides, SchoolShift shift, IEnumerable<DateOnly> dates)
    {
        var reasons = new List<string>(); var technicalReasons = new List<string>();
        var findings = new HashSet<RequirementFinding>();
        var classification = "Compatible"; var available = room.Active; var technicalExceptionAvailable = true;
        if (!room.Active) reasons.Add("Sala inativa");
        foreach (var date in dates)
        {
            var technical = PlanningEnvironment(booking, requirement, room, date, need, unitResources, software, useResourceOverrides);
            findings.UnionWith(technical.Findings);
            if (technical.Classification == "Incompatible" || classification == "Compatible") classification = technical.Classification;
            reasons.AddRange(technical.Findings.Where(f => f.Status != "Met").Select(f => f.Detail));
            var acceptedReasons = BookingTechnicalException.Pedagogical(booking.RequirementOverrides is null ? requirement : null, room, technical, need);
            if (acceptedReasons is null) technicalExceptionAvailable = false;
            else technicalReasons.AddRange(acceptedReasons);
            technicalReasons.AddRange(technical.Findings.Where(f => f.Status == "Warning").Select(f => f.Detail));
            var conflict = await ReservationRules.ConflictAsync(db, room.Id, date.ToDateTime(shift.StartsAt),
                date.ToDateTime(shift.EndsAt), booking.TeacherId, booking.ClassGroupId);
            if (conflict is not null) { available = false; reasons.Add($"{date:dd/MM}: {conflict}"); }
        }
        return new(room.Id, room.Name, classification, available, reasons.Distinct().ToArray(),
            technicalExceptionAvailable, technicalReasons.Distinct().ToArray(), room.Code, room.Location, room.Seats,
            room.ComputerGroups.Count > 0 && room.ComputerGroups.All(g => g.OperationalQuantity.HasValue) ? room.ComputerGroups.Sum(g => g.OperationalQuantity!.Value) : null,
            findings.ToArray());
    }

    private static Task<BookingRequest> PlanningBooking(AppDbContext db, PlanProposal proposal) =>
        PlanningBooking(db, proposal.Assignment, new PlanningLine(proposal.CurricularCapabilityId ?? 0,
            proposal.WorkloadHours ?? 0, proposal.RoomId, proposal.NeedsStudentComputers,
            proposal.Resources.Select(r => new BookingResourceInput(r.ResourceCatalogItemId, r.Quantity)).ToList(),
            StudentsPerComputer: proposal.StudentsPerComputer, MinTier: proposal.MinTier, MinRamGb: proposal.MinRamGb,
            SoftwareIds: proposal.Software.Select(s => s.SoftwareId).ToList(), RequirementOverrides: proposal.RequirementOverrides),
            proposal.PlannedStudents);

    private static async Task<BookingRequest> PlanningBooking(AppDbContext db, TeachingAssignment assignment, PlanningLine line, int? students)
    {
        var ids = (line.Resources ?? []).Select(r => r.ResourceCatalogItemId).ToArray();
        var catalog = await db.ResourceCatalog.AsNoTracking().Where(r => ids.Contains(r.Id)).ToDictionaryAsync(r => r.Id);
        var booking = new BookingRequest { TeacherId = assignment.TeacherId, ClassGroupId = assignment.ClassGroupId,
            CurricularUnitId = assignment.CurricularUnitId, CurricularCapabilityId = line.CapabilityId > 0 ? line.CapabilityId : null,
            RequirementOverrides = line.RequirementOverrides,
            NeedsProjector = line.RequirementOverrides?.NeedsProjector == true,
            NeedsTeacherComputer = line.RequirementOverrides?.NeedsTeacherComputer == true,
            NeedsDedicatedGpu = line.RequirementOverrides?.NeedsDedicatedGpu == true,
            Students = students ?? assignment.ClassGroup.Students, NeedsStudentComputers = line.NeedsStudentComputers || line.SoftwareIds is { Count: > 0 },
            StudentsPerComputer = line.StudentsPerComputer, MinTier = line.MinTier, MinRamGb = line.MinRamGb,
            Software = (line.SoftwareIds ?? []).Distinct().Select(id => new BookingSoftware { SoftwareId = id }).ToList(),
            Resources = (line.Resources ?? []).Select(r => new BookingResourceRequirement {
                ResourceCatalogItemId = r.ResourceCatalogItemId, ResourceCatalogItem = catalog[r.ResourceCatalogItemId], Quantity = r.Quantity }).ToList() };
        await ApplyAssignmentNeeds(db, booking);
        return booking;
    }

    // Somente propostas novas com edição explícita usam esta lista. Reservas e propostas antigas mantêm suas regras.
    private static EnvironmentCompatibilityResponse PlanningEnvironment(BookingRequest booking,
        CapabilityEnvironmentRequirement? requirement, Room room, DateOnly date, RoomNeed need,
        IReadOnlyList<CurricularUnitResourceRequirement> unitResources, IReadOnlyDictionary<int, string> software,
        bool useResourceOverrides)
    {
        if (!useResourceOverrides || booking.RequirementOverrides is not null) return BookingEnvironment(booking, requirement, room, date, need, unitResources, software);
        var effective = requirement is null ? null : new CapabilityEnvironmentRequirement {
            RoomKind = requirement.RoomKind, RequiresProjector = requirement.RequiresProjector,
            RequiredComputers = requirement.RequiredComputers, StudentsPerComputer = requirement.StudentsPerComputer, MinRamGb = requirement.MinRamGb,
            ComputersCritical = requirement.ComputersCritical, Software = requirement.Software,
            Resources = requirement.Resources.Where(r => r.ResourceCatalogItemId == null).ToList() };
        var requested = booking.Resources.Select(r => new CurricularUnitResourceRequirement {
            CurricularUnitId = booking.CurricularUnitId ?? 0, ResourceCatalogItemId = r.ResourceCatalogItemId,
            ResourceCatalogItem = r.ResourceCatalogItem, Quantity = r.Quantity }).ToList();
        return EnvironmentCompatibility.Evaluate(effective, room, booking.Students, date,
            unitResources: requested, additional: need, additionalSoftwareNames: software, requireConfiguredCriteria: false);
    }

    private static async Task<string?> SavedProposalError(AppDbContext db, SemesterPlan plan, PlanProposal proposal,
        ClaimsPrincipal current, List<PublicationBlock>? publicationBlocks = null)
    {
        if (proposal.WorkloadHours is null) return await ProposalInputError(db, plan, new ProposalInput(proposal.AssignmentId,
            proposal.CurricularCapabilityId, proposal.RoomId ?? 0, proposal.ShiftId, proposal.StartDate, proposal.EndDate), current, publicationBlocks, proposal.Id);
        var resources = await db.Set<PlanProposalResource>().AsNoTracking().Where(r => r.PlanProposalId == proposal.Id).ToListAsync();
        var softwareIds = await db.Set<PlanProposalSoftware>().AsNoTracking().Where(s => s.PlanProposalId == proposal.Id)
            .Select(s => s.SoftwareId).ToListAsync();
        var meetings = await db.Set<PlanProposalMeeting>().AsNoTracking().Where(m => m.PlanProposalId == proposal.Id).OrderBy(m => m.Date).ToListAsync();
        var prepared = await PreparePlanning(db, plan, new PlanningPreparation(proposal.AssignmentId, proposal.StartDate,
            proposal.WeekdaysMask ?? 0, [new PlanningLine(proposal.CurricularCapabilityId ?? -proposal.Id, proposal.WorkloadHours.Value,
                proposal.RoomId, proposal.NeedsStudentComputers, resources.Select(r => new BookingResourceInput(r.ResourceCatalogItemId, r.Quantity)).ToList(),
                UseResourceOverrides: proposal.UseResourceOverrides, LocalCapabilityDescription: proposal.LocalCapabilityDescription,
                Dates: meetings.Count > 0 && !proposal.FlexibleEad ? meetings.Where(m => m.Date != null).Select(m => m.Date!.Value).ToList() : null,
                StudentsPerComputer: proposal.StudentsPerComputer, MinTier: proposal.MinTier, MinRamGb: proposal.MinRamGb,
                SoftwareIds: softwareIds, RequirementOverrides: proposal.RequirementOverrides)], proposal.Id, Students: proposal.PlannedStudents),
            false, proposal, publicationBlocks);
        if (prepared.Shift is not null && prepared.Shift.Id != proposal.ShiftId)
        {
            publicationBlocks?.Clear();
            publicationBlocks?.Add(new(proposal.Id, "shift", Message: prepared.Shift.Name));
            return "O turno da proposta difere do turno atual da turma. Refaça a proposta no turno da turma.";
        }
        if (prepared.Assignment?.EndedAtUtc != null)
            publicationBlocks?.Add(new(proposal.Id, "assignment"));
        if (prepared.Blocks.Count > 0) return string.Join("\n", prepared.Blocks.Distinct());
        var line = prepared.Lines.Single();
        if (meetings.Count > 0 && !proposal.FlexibleEad && !line.Dates.Select(d => (Date: (DateOnly?)d.Date, d.Hours))
            .SequenceEqual(meetings.Select(m => (m.Date, m.Hours))))
        {
            publicationBlocks?.Add(new(proposal.Id, "duration"));
            return "As horas por encontro mudaram. Refaça a proposta antes de enviar.";
        }
        if (line.IsEad != proposal.IsEad || line.FlexibleEad != proposal.FlexibleEad)
        {
            return "A modalidade mudou. Refaça a proposta antes de enviar.";
        }
        if (line.EndDate != proposal.EndDate)
        {
            publicationBlocks?.Add(new(proposal.Id, "calendar"));
            return "O calendário mudou e alterou o término. Refaça a proposta.";
        }
        return null;
    }
}
