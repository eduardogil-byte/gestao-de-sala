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
    private static Task<ScheduleUnitMeeting?> LoadScheduleUnitMeeting(AppDbContext db, int meetingId)
        => db.ScheduleUnitMeetings
            .Include(m => m.Plan).ThenInclude(p => p.Schedule)
            .Include(m => m.Plan).ThenInclude(p => p.Offering)
                .ThenInclude(o => o.ClassGroup)
            .Include(m => m.Plan).ThenInclude(p => p.Offering)
                .ThenInclude(o => o.CurricularUnit).ThenInclude(u => u.ResourceRequirements)
                .ThenInclude(r => r.ResourceCatalogItem)
            .FirstOrDefaultAsync(m => m.Id == meetingId);
    private static void MapOccupationManagement(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/occupations").RequireAuthorization(policy => policy.RequireRole("Admin", "Professor")).WithTags("Gerenciar alocações");
        MapOccupationMoves(api);
        MapOccupationReversals(api);

        api.MapGet("/{id:int}/history", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var occ = await db.Occupations.FindAsync(id);
            if (occ is null) return Results.NotFound();
            if (occ.CancelledAtUtc is not null && occ.TeacherId != UserId(current) && !current.IsInRole("Admin"))
                return Results.Forbid();
            var changes = await db.OccupationChanges.AsNoTracking()
                .Where(c => c.RoomOccupationId == id).OrderByDescending(c => c.Id).ToListAsync();
            var latest = changes.FirstOrDefault();
            var reference = latest?.ReferenceChangeId is int referenceId
                ? changes.FirstOrDefault(c => c.Id == referenceId) : latest;
            var actorIds = changes.Select(c => c.ChangedById).Distinct().ToArray();
            var names = await db.Users.AsNoTracking().Where(u => actorIds.Contains(u.Id))
                .Select(u => new { u.Id, u.DisplayName }).ToDictionaryAsync(u => u.Id, u => u.DisplayName);
            return Results.Ok(changes.Select(c => new { c.Id, c.RoomOccupationId, c.ChangedById,
                ActorName = names.GetValueOrDefault(c.ChangedById, "Usuário"), c.Action, c.Details,
                c.FromRoomId, c.FromStartsAt, c.FromEndsAt, c.ToRoomId, c.ToStartsAt, c.ToEndsAt,
                CanUndo = current.IsInRole("Admin") && occ.CancelledAtUtc is null &&
                    c.Id == reference?.Id && c.FromRoomId is not null &&
                    (latest?.Action is "Remanejada" or "Refeita") &&
                    occ.RoomId == c.ToRoomId && occ.StartsAt == c.ToStartsAt && occ.EndsAt == c.ToEndsAt,
                CanRedo = current.IsInRole("Admin") && occ.CancelledAtUtc is null &&
                    c.Id == reference?.Id && c.FromRoomId is not null && latest?.Action == "Desfeita" &&
                    occ.RoomId == c.FromRoomId && occ.StartsAt == c.FromStartsAt && occ.EndsAt == c.FromEndsAt,
                ChangedAtUtc = DateTime.SpecifyKind(c.ChangedAtUtc, DateTimeKind.Utc) }));
        });

        // Editar letivo/EAD/não letivo NÃO libera a sala: a liberação é uma ação explícita.
        api.MapPut("/{id:int}/day-status", async (int id, DayStatusChange input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            var occ = await db.Occupations.FindAsync(id);
            if (occ is null || occ.CancelledAtUtc != null) return Results.NotFound();
            if (occ.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            if (occ.Kind == OccupationKind.Bloqueio || !Enum.IsDefined(input.Status))
                return Error("Situação letiva inválida");
            if (await db.Loans.AnyAsync(l => l.RoomOccupationId == id &&
                l.Status == LoanStatus.Aprovado))
                return Results.Conflict(new ApiError("A ocorrência emprestada precisa preservar a situação da turma titular no empréstimo"));
            if (occ.DayStatus == input.Status)
                return Results.Ok(new { occ.Id, occ.DayStatus, RoomRemainsReserved = true });
            var old = occ.DayStatus;
            occ.DayStatus = input.Status;
            occ.ChangedById = UserId(current);
            db.OccupationChanges.Add(new OccupationChange
            {
                RoomOccupationId = id,
                ChangedById = UserId(current),
                Action = "DiaLetivo",
                Details = $"{old} -> {input.Status}"
            });
            if (occ.TeacherId is string teacherId)
                AuditTrail.Notify(db, teacherId, UserId(current), "Situação da aula alterada",
                    $"A situação da sua aula em {occ.StartsAt:dd/MM/yyyy HH:mm} foi alterada de {old} para {input.Status}.",
                    "Occupation", occ.Id);
            await db.SaveChangesAsync();
            return Results.Ok(new { occ.Id, occ.DayStatus, RoomRemainsReserved = true });
        });

        api.MapPost("/release-many", async (ReleaseMultiple input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            if (!input.Confirm || input.OccupationIds is null || input.OccupationIds.Count == 0 ||
                input.OccupationIds.Count > 150 || input.OccupationIds.Distinct().Count() != input.OccupationIds.Count)
                return Error("Selecione até 150 datas distintas e confirme a liberação");
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var items = await db.Occupations.Where(o => input.OccupationIds.Contains(o.Id)).ToListAsync();
            if (items.Count != input.OccupationIds.Count) return Results.NotFound();
            if (items.Any(o => o.TeacherId != UserId(current) && !current.IsInRole("Admin")))
                return Results.Forbid();
            if (items.Any(o => o.CancelledAtUtc != null || o.Kind == OccupationKind.Bloqueio))
                return Error("A seleção contém uma ocorrência liberada ou bloqueada");
            var ids = items.Select(o => o.Id).ToArray();
            if (await db.Loans.AnyAsync(l => ids.Contains(l.RoomOccupationId) &&
                l.Status != LoanStatus.Rejeitado))
                return Results.Conflict(new ApiError("A seleção contém empréstimos ativos ou pendentes"));
            foreach (var occ in items)
            {
                occ.CancelledAtUtc = DateTime.UtcNow;
                occ.ChangedById = UserId(current);
                db.OccupationChanges.Add(new OccupationChange
                {
                    RoomOccupationId = occ.Id,
                    ChangedById = UserId(current),
                    Action = "Liberada",
                    Details = $"Sala {occ.RoomId}, {occ.StartsAt:dd/MM/yyyy HH:mm}"
                });
                if (occ.TeacherId is string teacherId)
                    AuditTrail.Notify(db, teacherId, UserId(current), "Aula liberada",
                        $"Sua ocupação de {occ.StartsAt:dd/MM/yyyy HH:mm} foi liberada pela coordenação.",
                        "Occupation", occ.Id);
            }
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { ReleasedCount = items.Count, OccupationIds = ids });
        });

        api.MapPost("/{id:int}/release", async (int id, ReleaseOccupation input,
            ClaimsPrincipal current, AppDbContext db) =>
        {
            if (!input.Confirm) return Error("Confirme explicitamente a liberação da data");
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var occ = await db.Occupations.FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
            if (occ is null) return Results.NotFound();
            if (occ.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            if (occ.Kind == OccupationKind.Bloqueio) return Error("Bloqueios só podem ser retirados pela coordenação");
            if (await db.Loans.AnyAsync(l => l.RoomOccupationId == id && l.Status != LoanStatus.Rejeitado))
                return Results.Conflict(new ApiError("Resolva os empréstimos desta ocorrência antes de liberá-la"));
            occ.CancelledAtUtc = DateTime.UtcNow;
            occ.ChangedById = UserId(current);
            db.OccupationChanges.Add(new OccupationChange
            {
                RoomOccupationId = id,
                ChangedById = UserId(current),
                Action = "Liberada",
                Details = $"Sala {occ.RoomId}, {occ.StartsAt:dd/MM/yyyy HH:mm}"
            });
            if (occ.TeacherId is string teacherId)
                AuditTrail.Notify(db, teacherId, UserId(current), "Aula liberada",
                    $"Sua ocupação de {occ.StartsAt:dd/MM/yyyy HH:mm} foi liberada pela coordenação.",
                    "Occupation", occ.Id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { occ.Id, Released = true });
        });

        // Recomenda outras salas, inclusive ocupadas, mostrando as diferenças técnicas.
        api.MapGet("/{id:int}/room-options", (int id, ClaimsPrincipal current, AppDbContext db) =>
            GetTransferRoomOptions(id, current, db));
        MapConsecutiveRoomTransfers(api);

        // Transferir a própria ocorrência não requer aprovação e preserva histórico.
        api.MapPut("/{id:int}/room", (int id, MoveOccupation input, ClaimsPrincipal current, AppDbContext db) =>
            input.ConsecutiveOccupationIds is null ? TransferOccupationRoom(id, input, current, db)
                : TransferConsecutiveRooms(id, input, current, db));

        var notifications = app.MapGroup("/api/notifications").RequireAuthorization().WithTags("Notificações");
        notifications.MapGet("", async (ClaimsPrincipal current, AppDbContext db) =>
        {
            var items = await db.Notifications.AsNoTracking()
                .Where(n => n.UserId == UserId(current))
                .OrderByDescending(n => n.CreatedAtUtc).Take(100).ToListAsync();
            var actorIds = items.Select(n => n.ActorId).Distinct().ToArray();
            var names = await db.Users.AsNoTracking().Where(u => actorIds.Contains(u.Id))
                .Select(u => new { u.Id, u.DisplayName }).ToDictionaryAsync(u => u.Id, u => u.DisplayName);
            var proposalIds = items.Where(n => n.RelatedType == "PlanProposal" && n.RelatedId != null).Select(n => n.RelatedId!.Value).Distinct().ToArray();
            var proposalSemesters = await db.PlanProposals.AsNoTracking().Where(p => proposalIds.Contains(p.Id))
                .Select(p => new { p.Id, p.SemesterPlan.SemesterId }).ToDictionaryAsync(p => p.Id, p => p.SemesterId);
            var planIds = items.Where(n => n.RelatedType == "PlanReview" && n.RelatedId != null).Select(n => n.RelatedId!.Value).Distinct().ToArray();
            var planSemesters = await db.SemesterPlans.AsNoTracking().Where(p => planIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.SemesterId);
            return Results.Ok(items.Select(n => new
            {
                n.Id,
                n.UserId,
                n.ActorId,
                ActorName = names.GetValueOrDefault(n.ActorId, "Usuário"),
                n.Message,
                n.Subject,
                n.RelatedType,
                n.RelatedId,
                RelatedSemesterId = n.RelatedType == "PlanProposal" && n.RelatedId is int proposalId &&
                    proposalSemesters.TryGetValue(proposalId, out var semesterId) ? (int?)semesterId :
                    n.RelatedType == "PlanReview" && n.RelatedId is int planId && planSemesters.TryGetValue(planId, out var reviewSemester) ? reviewSemester : null,
                CreatedAtUtc = DateTime.SpecifyKind(n.CreatedAtUtc, DateTimeKind.Utc),
                ReadAtUtc = n.ReadAtUtc is DateTime read
                    ? DateTime.SpecifyKind(read, DateTimeKind.Utc) : (DateTime?)null
            }));
        });
        notifications.MapGet("/unread-count", async (ClaimsPrincipal current, AppDbContext db) =>
            Results.Ok(new { count = await db.Notifications.CountAsync(n => n.UserId == UserId(current) && n.ReadAtUtc == null) }));
        notifications.MapPost("/read-all", async (ClaimsPrincipal current, AppDbContext db) =>
        {
            await db.Notifications.Where(n => n.UserId == UserId(current) && n.ReadAtUtc == null)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAtUtc, (DateTime?)DateTime.UtcNow));
            return Results.NoContent();
        });
        notifications.MapPost("/{id:int}/read", async (int id, ClaimsPrincipal current, AppDbContext db) =>
        {
            var n = await db.Notifications.FirstOrDefaultAsync(x => x.Id == id && x.UserId == UserId(current));
            if (n is null) return Results.NotFound();
            n.ReadAtUtc ??= DateTime.UtcNow;
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        app.MapGet("/api/dashboard/usage", async (DateOnly from, DateOnly to, int? shiftId,
            int? classGroupId, AppDbContext db) =>
        {
            if (to < from || to.DayNumber - from.DayNumber > 366)
                return Error("Informe período válido de até 366 dias");
            var start = from.ToDateTime(TimeOnly.MinValue);
            var end = to.AddDays(1).ToDateTime(TimeOnly.MinValue);
            var shifts = await db.Shifts.AsNoTracking().ToListAsync();
            if (shiftId.HasValue && shifts.All(s => s.Id != shiftId)) return Results.NotFound();
            var occ = await db.Occupations.AsNoTracking()
                .Where(o => o.CancelledAtUtc == null && o.StartsAt < end && o.EndsAt > start &&
                    (o.BookingRequestId == null || db.Bookings.Any(b => b.Id == o.BookingRequestId &&
                        b.Status == BookingStatus.Aprovada)) &&
                    (o.WeeklyClassId == null || db.WeeklyClasses.Any(w => w.Id == o.WeeklyClassId &&
                        w.Schedule.Status == ScheduleStatus.Publicada)) &&
                    (o.PlanProposalId == null || db.PlanProposals.Any(p => p.Id == o.PlanProposalId &&
                        p.Status == PlanProposalStatus.Publicada)))
                .ToListAsync();
            var ids = occ.Select(o => o.Id).ToArray();
            var loans = await db.Loans.AsNoTracking().Include(l => l.BookingRequest)
                .Where(l => l.Status == LoanStatus.Aprovado && ids.Contains(l.RoomOccupationId))
                .ToListAsync();
            var visible = occ.Where(o =>
            {
                var loan = loans.FirstOrDefault(l => l.RoomOccupationId == o.Id);
                var actualClass = loan is null ? o.ClassGroupId : loan.BookingRequest.ClassGroupId;
                return (shiftId is null || shifts.Any(s => s.Id == shiftId &&
                        s.StartsAt == TimeOnly.FromDateTime(o.StartsAt) && s.EndsAt == TimeOnly.FromDateTime(o.EndsAt))) &&
                    (classGroupId == null || actualClass == classGroupId);
            }).ToList();
            var dailyCounts = visible.GroupBy(o => DateOnly.FromDateTime(o.StartsAt))
                .ToDictionary(g => g.Key, g => g.Select(o => o.RoomId).Distinct().Count());
            var days = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1)
                .Select(n =>
                {
                    var day = from.AddDays(n);
                    return new { Date = day, OccupiedRooms = dailyCounts.GetValueOrDefault(day) };
                })
                .ToList();
            var roomIds = await db.Rooms.AsNoTracking().Select(r => r.Id).ToListAsync();
            var byRoom = roomIds.Select(roomId =>
            {
                var uses = visible.Where(o => o.RoomId == roomId).ToList();
                return new
                {
                    RoomId = roomId,
                    Occurrences = uses.Select(o => (o.StartsAt, o.EndsAt)).Distinct().Count(),
                    Hours = OccupancyIndicators.UnionHours(uses.Where(o => shifts.Count(s =>
                        s.StartsAt == TimeOnly.FromDateTime(o.StartsAt) &&
                        s.EndsAt == TimeOnly.FromDateTime(o.EndsAt)) == 1))
                };
            }).OrderByDescending(r => r.Hours).ToList();
            return Results.Ok(new
            {
                From = from,
                To = to,
                ShiftId = shiftId,
                ClassGroupId = classGroupId,
                Days = days,
                Rooms = byRoom
            });
        }).RequireAuthorization();
    }
    private static async Task<List<TransferRoomOption>> PedagogicalTransferOptions(AppDbContext db,
        RoomOccupation occupation, List<Room> rooms)
    {
        var assessed = await AssessMoves(db, occupation, DateOnly.FromDateTime(occupation.StartsAt), 0,
            rooms.Select(room => (room.Id, (Room?)room)).ToList(), includeOccupantDetails: false, roomOnly: true);
        return assessed.Select((item, index) =>
        {
            var room = rooms[index];
            var preview = item.Preview;
            var compatible = preview.Allowed && preview.TechnicalReasons.Count == 0;
            return new TransferRoomOption
            {
                Id = room.Id, Name = room.Name, Location = room.Location, Purpose = room.Purpose,
                Kind = room.Kind, Seats = room.Seats, Computers = room.ComputerGroups.Sum(g => g.Quantity),
                Available = item.Available, Compatible = compatible, Score = compatible ? 1 : 0,
                TechnicalExceptionAvailable = preview.Allowed && !compatible,
                TechnicalReasons = preview.TechnicalReasons.ToArray(), Blocks = preview.Blocks.ToArray(),
                TechnicalClassification = preview.TechnicalClassification, TechnicalFindings = preview.TechnicalFindings,
                Incompatibility = preview.Blocks.FirstOrDefault() ?? preview.TechnicalReasons.FirstOrDefault()
            };
        }).OrderByDescending(x => x.Compatible).ThenByDescending(x => x.Available).ToList();
    }

    private static async Task<IResult> GetTransferRoomOptions(int id, ClaimsPrincipal current, AppDbContext db)
    {
            var occ = await db.Occupations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
            if (occ is null) return Results.NotFound();
            if (occ.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            if (occ.PlanProposalId is not null || occ.BookingRequestId is not null && occ.ClassGroupId is not null)
                return Results.Ok(await PedagogicalTransferOptions(db, occ, await AllRooms(db)));
            RoomNeed need;
            if (occ.BookingRequestId is int bookingId)
            {
                var booking = await db.Bookings.Include(b => b.Software).FirstOrDefaultAsync(b => b.Id == bookingId);
                if (booking is null) return Error("Reserva original não encontrada");
                need = Need(booking);
            }
            else if (occ.WeeklyClassId is int weeklyId)
            {
                var weekly = await db.WeeklyClasses.Include(w => w.Assignment)
                    .ThenInclude(a => a.ClassGroup).Include(w => w.Assignment)
                    .ThenInclude(a => a.Software).FirstOrDefaultAsync(w => w.Id == weeklyId);
                if (weekly is null) return Error("Atribuição original não encontrada");
                need = Need(weekly.Assignment);
            }
            else if (occ.ScheduleUnitMeetingId is int meetingId)
            {
                var meeting = await LoadScheduleUnitMeeting(db, meetingId);
                if (meeting is null) return Error("Aula da grade publicada não encontrada");
                var candidateRooms = await AllRooms(db);
                var currentOverlaps = await db.Occupations.AsNoTracking().Where(o =>
                    o.Id != id && o.CancelledAtUtc == null &&
                    o.StartsAt < occ.EndsAt && occ.StartsAt < o.EndsAt).ToListAsync();
                return Results.Ok(candidateRooms.Select(candidate =>
                {
                    var evaluation = EnvironmentCompatibility.Evaluate(null, candidate,
                        meeting.Plan.Offering.ClassGroup.Students, DateOnly.FromDateTime(occ.StartsAt), false,
                        meeting.Plan.Offering.CurricularUnit.ResourceRequirements);
                    var compatible = candidate.Active &&
                        candidate.Seats >= meeting.Plan.Offering.ClassGroup.Students &&
                        (meeting.Plan.Offering.CurricularUnit.ResourceRequirements.Count == 0 ||
                         evaluation.Classification == "Compatible");
                    var occupiedBy = currentOverlaps.Where(o => o.RoomId == candidate.Id)
                        .Select(o => new TransferRoomOccupant(o.Id, o.TeacherId, o.ClassGroupId)).ToList();
                    return new TransferRoomOption
                    {
                        Id = candidate.Id, Name = candidate.Name, Location = candidate.Location, Purpose = candidate.Purpose,
                        Kind = candidate.Kind, Seats = candidate.Seats,
                        Computers = candidate.ComputerGroups.Sum(g => g.Quantity),
                        Compatible = compatible, TechnicalClassification = evaluation.Classification,
                        TechnicalFindings = evaluation.Findings,
                        TechnicalExceptionAvailable = !compatible && BookingTechnicalException.Pedagogical(null, candidate, evaluation) is not null,
                        TechnicalReasons = compatible ? [] : BookingTechnicalException.Pedagogical(null, candidate, evaluation) ?? [],
                        Incompatibility = compatible ? null :
                            string.Join("; ", evaluation.Findings.Where(f => f.Status != "Met").Select(f => f.Detail)),
                        Available = occupiedBy.Count == 0, OccupiedBy = occupiedBy,
                        Score = compatible ? 1 : 0
                    };
                }).OrderByDescending(x => x.Compatible).ThenByDescending(x => x.Available).ToList());
            }
            else
            {
                var count = occ.ClassGroupId is int classId
                    ? await db.Classes.Where(c => c.Id == classId).Select(c => c.Students).FirstOrDefaultAsync() : 1;
                need = new RoomNeed(Math.Max(1, count), false, false, false,
                    HardwareTier.Basico, Array.Empty<int>(), 0, false);
            }
            var rooms = await AllRooms(db);
            var overlapping = await db.Occupations.AsNoTracking().Where(o =>
                o.Id != id && o.CancelledAtUtc == null &&
                o.StartsAt < occ.EndsAt && occ.StartsAt < o.EndsAt).ToListAsync();
            return Results.Ok(rooms.Select(room =>
            {
                var date = DateOnly.FromDateTime(occ.StartsAt);
                var mismatch = RoomCompatibility.Incompatibility(room, need, date);
                var occupiedBy = overlapping.Where(o => o.RoomId == room.Id)
                    .Select(o => new TransferRoomOccupant(o.Id, o.TeacherId, o.ClassGroupId)).ToList();
                return new TransferRoomOption
                {
                    Id = room.Id, Name = room.Name, Location = room.Location,
                    Purpose = room.Purpose, Kind = room.Kind, Seats = room.Seats,
                    Computers = room.ComputerGroups.Sum(g => g.Quantity),
                    Compatible = mismatch is null,
                    TechnicalExceptionAvailable = mismatch is not null && BookingTechnicalException.Common(room, need, date) is not null,
                    TechnicalReasons = mismatch is null ? [] : BookingTechnicalException.Common(room, need, date) ?? [],
                    Incompatibility = mismatch,
                    Available = occupiedBy.Count == 0,
                    OccupiedBy = occupiedBy,
                    Score = RoomCompatibility.Score(room, need)
                };
            }).OrderByDescending(x => x.Compatible)
              .ThenByDescending(x => x.Score)
              .ThenByDescending(x => x.Available).ToList());
    }

    private static async Task<IResult> TransferOccupationRoom(int id, MoveOccupation input,
        ClaimsPrincipal current, AppDbContext db, bool ownTransaction = true)
    {
            await using var tx = ownTransaction ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable) : null;
            var occ = await db.Occupations.FirstOrDefaultAsync(o => o.Id == id && o.CancelledAtUtc == null);
            if (occ is null) return Results.NotFound();
            if (occ.TeacherId != UserId(current) && !current.IsInRole("Admin")) return Results.Forbid();
            if (occ.Kind == OccupationKind.Bloqueio) return Error("Bloqueios não podem ser transferidos");
            if (occ.RoomId == input.RoomId) return Error("A ocorrência já está nessa sala");
            if (await db.Loans.AnyAsync(l => l.RoomOccupationId == id && l.Status != LoanStatus.Rejeitado))
                return Results.Conflict(new ApiError("Não transfira uma sala com empréstimo ativo ou pendente"));
            var room = (await AllRooms(db)).FirstOrDefault(r => r.Id == input.RoomId);
            if (room is null) return Results.NotFound();
            if (!room.Active) return Error("Sala inativa");
            string[]? technicalReasons;
            if (occ.PlanProposalId is not null || occ.BookingRequestId is not null && occ.ClassGroupId is not null)
            {
                var option = (await PedagogicalTransferOptions(db, occ, [room]))[0];
                if (!option.Compatible && !option.TechnicalExceptionAvailable)
                    return Results.Conflict(new ApiError(option.Incompatibility ?? "Sala indisponível"));
                technicalReasons = option.TechnicalReasons;
            }
            else if (occ.BookingRequestId is int bookingId)
            {
                var booking = await db.Bookings.Include(b => b.Software).FirstOrDefaultAsync(b => b.Id == bookingId);
                if (booking is null) return Error("Reserva de origem não encontrada");
                technicalReasons = BookingTechnicalException.Common(room, Need(booking), DateOnly.FromDateTime(occ.StartsAt));
            }
            else if (occ.WeeklyClassId is int weeklyId)
            {
                var weekly = await db.WeeklyClasses.Include(w => w.Assignment)
                    .ThenInclude(a => a.ClassGroup).Include(w => w.Assignment)
                    .ThenInclude(a => a.Software).FirstOrDefaultAsync(w => w.Id == weeklyId);
                if (weekly is null) return Error("Atribuição original não encontrada");
                technicalReasons = BookingTechnicalException.Common(room, Need(weekly.Assignment), DateOnly.FromDateTime(occ.StartsAt));
            }
            else if (occ.ScheduleUnitMeetingId is int meetingId)
            {
                var meeting = await LoadScheduleUnitMeeting(db, meetingId);
                if (meeting is null || meeting.Plan.Schedule.Status != ScheduleStatus.Publicada)
                    return Error("Aula da grade publicada não encontrada");
                var evaluation = EnvironmentCompatibility.Evaluate(null, room,
                    meeting.Plan.Offering.ClassGroup.Students, DateOnly.FromDateTime(occ.StartsAt), false,
                    meeting.Plan.Offering.CurricularUnit.ResourceRequirements);
                var reasons = BookingTechnicalException.Pedagogical(null, room, evaluation);
                if (reasons is null)
                    return Error("Compatibilidade técnica do ambiente de destino não comprovada");
                if (!TransferWarningsAccepted(input, reasons))
                    return Results.Conflict(new { Error = "Confira e aceite os avisos técnicos atuais.", TechnicalReasons = reasons });
                var scheduleConflict = await ReservationRules.ConflictAsync(db, room.Id,
                    occ.StartsAt, occ.EndsAt, occ.TeacherId, occ.ClassGroupId, exceptOccupationId: occ.Id);
                if (scheduleConflict is not null) return Results.Conflict(new ApiError(scheduleConflict));
                var previousRoomId = occ.RoomId;
                occ.RoomId = room.Id;
                meeting.RoomId = room.Id;
                occ.ChangedById = UserId(current);
                db.OccupationChanges.Add(new OccupationChange
                {
                    RoomOccupationId = id, ChangedById = UserId(current), Action = "Transferida",
                    Details = $"Sala {previousRoomId} -> sala {room.Id}" + (reasons.Length > 0 ? $"; Avisos aceitos: {string.Join("; ", reasons)}" : ""),
                    FromRoomId = previousRoomId, ToRoomId = room.Id,
                    FromStartsAt = occ.StartsAt, ToStartsAt = occ.StartsAt,
                    FromEndsAt = occ.EndsAt, ToEndsAt = occ.EndsAt
                });
                if (occ.TeacherId is string scheduleTeacherId)
                    AuditTrail.Notify(db, scheduleTeacherId, UserId(current), "Ambiente alterado",
                        $"Sua aula em {occ.StartsAt:dd/MM/yyyy HH:mm} foi transferida da sala {previousRoomId} para {room.Name}.",
                        "Occupation", occ.Id);
                await db.SaveChangesAsync();
                if (tx is not null) await tx.CommitAsync();
                return Results.Ok(new { occ.Id, OldRoomId = previousRoomId, occ.RoomId });
            }
            else
            {
                var count = occ.ClassGroupId is int classId
                    ? await db.Classes.Where(c => c.Id == classId).Select(c => c.Students).FirstOrDefaultAsync() : 1;
                var need = new RoomNeed(Math.Max(1, count), false, false, false,
                    HardwareTier.Basico, Array.Empty<int>(), 0, false);
                technicalReasons = BookingTechnicalException.Common(room, need, DateOnly.FromDateTime(occ.StartsAt));
            }
            if (technicalReasons is null) return Error("Sala substituta inadequada");
            if (!TransferWarningsAccepted(input, technicalReasons))
                return Results.Conflict(new { Error = "Confira e aceite os avisos técnicos atuais.", TechnicalReasons = technicalReasons });
            var conflict = await ReservationRules.ConflictAsync(db, room.Id,
                occ.StartsAt, occ.EndsAt, occ.TeacherId, occ.ClassGroupId, exceptOccupationId: occ.Id);
            if (conflict is not null) return Results.Conflict(new ApiError(conflict));
            var oldRoomId = occ.RoomId;
            occ.RoomId = input.RoomId;
            occ.ChangedById = UserId(current);
            db.OccupationChanges.Add(new OccupationChange
            {
                RoomOccupationId = id,
                ChangedById = UserId(current),
                Action = "Transferida",
                Details = $"Sala {oldRoomId} -> sala {room.Id}" + (technicalReasons.Length > 0 ? $"; Avisos aceitos: {string.Join("; ", technicalReasons)}" : ""),
                FromRoomId = oldRoomId, ToRoomId = room.Id,
                FromStartsAt = occ.StartsAt, ToStartsAt = occ.StartsAt,
                FromEndsAt = occ.EndsAt, ToEndsAt = occ.EndsAt
            });
            if (occ.TeacherId is string teacherId)
                AuditTrail.Notify(db, teacherId, UserId(current), "Ambiente alterado",
                    $"Sua aula em {occ.StartsAt:dd/MM/yyyy HH:mm} foi transferida da sala {oldRoomId} para {room.Name}.",
                    "Occupation", occ.Id);
            await db.SaveChangesAsync();
            if (tx is not null) await tx.CommitAsync();
            return Results.Ok(new { occ.Id, OldRoomId = oldRoomId, occ.RoomId });
    }

    private static bool TransferWarningsAccepted(MoveOccupation input, string[] reasons) => reasons.Length == 0 ||
        input.AcceptedTechnicalReasons is not null && reasons.OrderBy(reason => reason, StringComparer.Ordinal)
            .SequenceEqual(input.AcceptedTechnicalReasons.OrderBy(reason => reason, StringComparer.Ordinal));
}
