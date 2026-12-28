using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
using System.Data.Common;
using System.Data;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    public static void MapSalaGestEndpoints(this IEndpointRouteBuilder app)
    {
        MapAccounts(app);
        MapPasswords(app);
        MapCatalog(app);
        MapEnvironmentInventory(app);
        MapResourceCatalog(app);
        MapEnvironmentCompatibility(app);
        MapPedagogicalCatalog(app);
        MapCurricularUnitResources(app);
        MapClassUnitOfferings(app);
        MapClassShiftChange(app);
        MapClassContinuation(app);
        MapCurricularWorkload(app);
        MapTeacherPedagogicalProfiles(app);
        MapAssignments(app);
        MapAcademicCalendar(app);
        MapSchedules(app);
        MapSemesterPlanning(app);
        MapBookings(app);
        MapPedagogicalBookingOptions(app);
        MapLoans(app);
        MapOccupationManagement(app);
        MapOccupancyIndicators(app);
        MapRoomOpportunities(app);
        MapInstitutionalImport(app);
        MapInstitutionalExports(app);
        MapInstitutionalAuthentication(app);
        MapAudit(app);
    }

    private static string UserId(ClaimsPrincipal user)
        => user.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    private static IResult Error(string message) => Results.BadRequest(new ApiError(message));

    private static IQueryable<AppUser> ActiveTeachers(AppDbContext db) =>
        db.Users.Where(user => !user.IsArchived && db.UserRoles.Any(link => link.UserId == user.Id &&
            db.Roles.Any(role => role.Id == link.RoleId && role.Name == "Professor")));

    private static bool IsSqlWriteConflict(Exception error)
    {
        for (Exception? cause = error; cause is not null; cause = cause.InnerException)
            if (cause is Microsoft.Data.SqlClient.SqlException { Number: 1205 or 3960 or 1222 or 2601 or 2627 })
                return true;
        return false;
    }

    private static async Task<bool> SoftwareExists(AppDbContext db, IEnumerable<int> ids)
    {
        var unique = ids.Distinct().ToArray();
        return unique.Length == 0 || await db.SoftwareCatalog.CountAsync(s => unique.Contains(s.Id)) == unique.Length;
    }

    private static RoomNeed Need(TeachingAssignment a) => new(a.ClassGroup.Students,
        a.NeedsProjector, a.NeedsTeacherComputer, a.NeedsStudentComputers,
        a.MinTier, a.Software.Select(s => s.SoftwareId).ToArray(), a.MinRamGb, a.NeedsDedicatedGpu);

    private static RoomNeed Need(BookingRequest b) => new(b.Students,
        b.NeedsProjector, b.NeedsTeacherComputer, b.NeedsStudentComputers,
        b.MinTier, b.Software.Select(s => s.SoftwareId).ToArray(), b.MinRamGb, b.NeedsDedicatedGpu, b.StudentsPerComputer);

    private static object RoomView(Room r) => new
    {
        r.Id,
        r.Code,
        r.Name,
        r.Location,
        r.Purpose,
        r.Kind,
        r.Seats,
        r.Desks,
        r.HasProjector,
        r.HasTeacherComputer,
        r.HasInternet,
        r.Active,
        ComputerGroups = r.ComputerGroups.Select(GroupView),
        Resources = r.Resources.Select(ResourceView)
    };

    private static async Task<List<Room>> AllRooms(AppDbContext db)
        => await db.Rooms.AsNoTracking().Include(r => r.Resources).Include(r => r.ComputerGroups)
            .ThenInclude(g => g.Software).ThenInclude(s => s.Software).ToListAsync();

    private static void MapAccounts(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/auth").WithTags("Autenticação");
        api.MapPost("/register", async (RegisterTeacher input, UserManager<AppUser> manager, AppDbContext db, HttpContext context) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 120 ||
                string.IsNullOrWhiteSpace(input.Email)) return Error("Nome e e-mail são obrigatórios");
            var email = input.Email.Trim();
            var registration = string.IsNullOrWhiteSpace(input.RegistrationNumber) ? null : input.RegistrationNumber.Trim();
            if (input.Role is not ("Professor" or "Admin")) return Error("Selecione Instrutor ou Administrador.");
            if (registration?.Length > 30) return Error("A matrícula deve ter até 30 caracteres.");
            if (registration is not null && await db.Users.AnyAsync(u => u.RegistrationNumber == registration))
                return Results.Conflict(new ApiError("Já existe uma conta com essa matrícula."));
            var user = new AppUser { UserName = email, Email = email, DisplayName = input.Name.Trim(),
                RegistrationNumber = registration };
            var temporaryPassword = input.Password is null ? PasswordResetPolicy.CreateTemporaryPassword() : null;
            try
            {
                await using var transaction = await db.Database.BeginTransactionAsync();
                var result = await manager.CreateAsync(user, temporaryPassword ?? input.Password!);
                if (!result.Succeeded)
                {
                    if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
                        return Results.Conflict(new ApiError("Já existe uma conta com esse e-mail."));
                    return Error(string.Join("; ", result.Errors.Select(e => e.Description)));
                }
                var roleResult = await manager.AddToRoleAsync(user, input.Role);
                if (!roleResult.Succeeded)
                    return Results.Problem("Não foi possível concluir o cadastro da conta.");
                if (temporaryPassword is not null)
                {
                    var marked = await manager.AddClaimAsync(user, new Claim(PasswordResetPolicy.RequiredClaim, "true"));
                    if (!marked.Succeeded) return Results.Problem("Não foi possível preparar a troca de senha inicial.");
                }
                await transaction.CommitAsync();
                if (temporaryPassword is not null) context.Response.Headers.CacheControl = "no-store";
                return Results.Created("/api/me", new { user.Id, user.DisplayName, user.Email, user.RegistrationNumber, input.Role, temporaryPassword });
            }
            catch (DbUpdateException exception) when (exception.InnerException is SqlException { Number: 2601 or 2627 })
            {
                return Results.Conflict(new ApiError("E-mail ou matrícula já cadastrados em outra conta."));
            }
            catch (Exception exception) when (exception is DbUpdateException or DbException)
            {
                return Results.Problem("Não foi possível concluir o cadastro. Tente novamente.", statusCode: 503);
            }
        }).RequireAuthorization("Admin");

        api.MapPost("/login", async (LoginRequest input, SignInManager<AppUser> signIn) =>
        {
            signIn.AuthenticationScheme = IdentityConstants.BearerScheme;
            var user = await signIn.UserManager.FindByNameAsync(input.Email);
            if (user is null) return Results.Json(new ApiError("E-mail ou senha incorretos."), statusCode: 401);
            var result = user.IsArchived
                ? await signIn.CheckPasswordSignInAsync(user, input.Password, lockoutOnFailure: true)
                : await signIn.PasswordSignInAsync(user, input.Password, isPersistent: false, lockoutOnFailure: true);
            if (result.Succeeded && user.IsArchived)
                return Results.Json(new ApiError("Sua conta foi arquivada. Procure a administração."), statusCode: 403);
            if (result.IsLockedOut)
                return Results.Json(new ApiError("Muitas tentativas incorretas. Aguarde até 1 minuto e tente novamente."), statusCode: 429);
            return result.Succeeded ? Results.Empty : Results.Json(new ApiError("E-mail ou senha incorretos."), statusCode: 401);
        }).AllowAnonymous();

        app.MapGet("/api/me", async (ClaimsPrincipal current, UserManager<AppUser> manager) =>
        {
            var user = await manager.FindByIdAsync(UserId(current));
            return user is null ? Results.Unauthorized() : Results.Ok(new
            {
                user.Id,
                user.Email,
                user.DisplayName,
                RequiresPasswordChange = PasswordResetPolicy.RequiresChange(current),
                Roles = await manager.GetRolesAsync(user)
            });
        }).RequireAuthorization().WithTags("Autenticação");
        app.MapGet("/api/accounts", async (AppDbContext db) =>
            Results.Ok(await db.Users.AsNoTracking()
                .Where(u => db.UserRoles.Any(ur => ur.UserId == u.Id &&
                    db.Roles.Any(r => r.Id == ur.RoleId && (r.Name == "Admin" || r.Name == "Professor"))))
                .OrderBy(u => u.DisplayName)
                .Select(u => new { u.Id, u.DisplayName, u.Email, u.RegistrationNumber, u.IsArchived,
                    WeeklyWorkloadLimitHours = u.WeeklyWorkloadLimitHours ?? AppUser.DefaultWeeklyWorkloadLimitHours,
                    SemesterWorkloadLimitHours = u.SemesterWorkloadLimitHours ?? AppUser.DefaultSemesterWorkloadLimitHours,
                    Role = db.UserRoles.Any(ur => ur.UserId == u.Id &&
                        db.Roles.Any(r => r.Id == ur.RoleId && r.Name == "Admin")) ? "Admin" : "Professor" })
                .ToListAsync())).RequireAuthorization("Admin").WithTags("Instrutores");
        app.MapPut("/api/accounts/{id}/archive", async (string id, AccountArchiveInput input,
            UserManager<AppUser> manager, AppDbContext db, ClaimsPrincipal current) =>
        {
            if (id == UserId(current)) return Results.Forbid();
            if (input.IsArchived is not bool archived) return Error("Informe a situação da conta.");
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var user = await manager.FindByIdAsync(id);
            if (user is null || !(await manager.IsInRoleAsync(user, "Professor") || await manager.IsInRoleAsync(user, "Admin")))
                return Results.NotFound();
            if (user.IsArchived == archived) return Results.NoContent();

            user.IsArchived = archived;
            if (!(await manager.UpdateSecurityStampAsync(user)).Succeeded)
                return Results.Conflict(new ApiError("Não foi possível atualizar a conta. Reabra e tente novamente."));
            AuditTrail.Add(db, "Account", id, archived ? "Conta arquivada" : "Conta reativada",
                UserId(current), new { IsArchived = !archived }, new { IsArchived = archived });
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin").WithTags("Contas");
        app.MapGet("/api/teachers", async (ClaimsPrincipal current, UserManager<AppUser> manager) =>
        {
            var teachers = await manager.GetUsersInRoleAsync("Professor");
            var isAdmin = current.IsInRole("Admin");
            return Results.Ok(teachers.Select(u => new
            {
                u.Id,
                u.DisplayName,
                IsArchived = isAdmin && u.IsArchived,
                Email = isAdmin ? u.Email : null,
                RegistrationNumber = isAdmin ? u.RegistrationNumber : null,
                WeeklyWorkloadLimitHours = isAdmin || u.Id == UserId(current) ? (u.WeeklyWorkloadLimitHours ?? AppUser.DefaultWeeklyWorkloadLimitHours) : (decimal?)null,
                SemesterWorkloadLimitHours = isAdmin || u.Id == UserId(current) ? (u.SemesterWorkloadLimitHours ?? AppUser.DefaultSemesterWorkloadLimitHours) : (decimal?)null
            }));
        }).RequireAuthorization().WithTags("Instrutores");
        app.MapPut("/api/teachers/{teacherId}", (string teacherId, UpdateTeacher input,
            UserManager<AppUser> manager, AppDbContext db, ClaimsPrincipal current) =>
            SaveAccount(teacherId, input.Name, input.Email, input.RegistrationNumber, null, manager, db, current))
            .RequireAuthorization("Admin").WithTags("Instrutores");
        app.MapPut("/api/accounts/{id}", (string id, UpdateAccount input,
            UserManager<AppUser> manager, AppDbContext db, ClaimsPrincipal current, IConfiguration config) =>
        {
            if (input.Role is not ("Professor" or "Admin"))
                return Task.FromResult(Error("Selecione um perfil de acesso válido."));
            return SaveAccount(id, input.Name, input.Email, input.RegistrationNumber, input.Role, manager, db, current,
                config["Seed:AdminEmail"]?.Trim(), input.WorkloadLimits);
        }).RequireAuthorization("Admin").WithTags("Contas");

        static async Task<IResult> SaveAccount(string id, string? name, string? email, string? registration,
            string? role, UserManager<AppUser> manager, AppDbContext db, ClaimsPrincipal current, string? seedEmail = null,
            TeacherWorkloadLimitsInput? workloadLimits = null)
        {
            name = name?.Trim() ?? "";
            email = email?.Trim() ?? "";
            registration = string.IsNullOrWhiteSpace(registration) ? null : registration.Trim();
            if (name.Length is 0 or > 120) return Error("Informe um nome com até 120 caracteres.");
            if (email.Length > 256 || !new EmailAddressAttribute().IsValid(email)) return Error("Informe um e-mail válido.");
            if (registration?.Length > 30) return Error("A matrícula deve ter até 30 caracteres.");
            static bool ValidLimit(decimal? hours) => hours is null || hours is > 0 and <= 999999.99m && decimal.Round(hours.Value, 2) == hours.Value;
            if (workloadLimits is not null && (role != "Professor" || !ValidLimit(workloadLimits.WeeklyHours) || !ValidLimit(workloadLimits.SemesterHours)))
                return Error("Informe limites de carga positivos, com até duas casas decimais, ou deixe os campos vazios.");
            try
            {
                await using var transaction = role is not null
                    ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable) : null;
                var user = await manager.FindByIdAsync(id);
                if (user is null) return Results.NotFound();
                if (user.IsArchived) return Results.Conflict(new ApiError("Reative a conta antes de editar os dados."));
                var isTeacher = await manager.IsInRoleAsync(user, "Professor");
                var isAdmin = await manager.IsInRoleAsync(user, "Admin");
                if (!isTeacher && (role is null || !isAdmin)) return Results.NotFound();
                if (role is null && isAdmin)
                    return Results.Conflict(new ApiError("Contas administrativas não podem ser alteradas por esta tela."));
                var previousRole = isAdmin ? "Admin" : "Professor";
                var roleChanged = role is not null && role != previousRole;
                var emailChanged = !string.Equals(user.Email, email, StringComparison.Ordinal);
                if (role is not null)
                {
                    var actor = await manager.FindByIdAsync(UserId(current));
                    if (actor is null || !await manager.IsInRoleAsync(actor, "Admin"))
                        return Results.StatusCode(StatusCodes.Status403Forbidden);
                    if (roleChanged && user.Id == actor.Id)
                        return Results.Conflict(new ApiError("Peça a outro administrador para alterar seu perfil de acesso."));
                    if (isAdmin && seedEmail is not null && string.Equals(user.Email, seedEmail, StringComparison.OrdinalIgnoreCase)
                        && (roleChanged || emailChanged))
                        return Results.Conflict(new ApiError("O perfil de acesso e o e-mail da conta de inicialização são definidos na configuração."));
                    // As telas acadêmicas usam o diretório de instrutores para identificar responsáveis, inclusive no histórico.
                    if (roleChanged && isTeacher && role == "Admin" &&
                        (await db.Assignments.AnyAsync(x => x.TeacherId == id) ||
                         await db.ClassUnitOfferings.AnyAsync(x => x.TeacherId == id) ||
                         await db.ScheduleUnitPlans.AnyAsync(x => x.TeacherId == id) ||
                         await db.Bookings.AnyAsync(x => x.TeacherId == id) ||
                         await db.Occupations.AnyAsync(x => x.TeacherId == id) ||
                         await db.Loans.AnyAsync(x => x.BorrowerId == id)))
                        return Results.Conflict(new ApiError("Este instrutor tem registros acadêmicos ou de ocupação vinculados. O perfil precisa permanecer como Instrutor para preservar esses registros nas consultas."));
                }
                if (emailChanged && await manager.FindByEmailAsync(email) is { } owner && owner.Id != user.Id)
                    return Results.Conflict(new ApiError("Já existe uma conta com esse e-mail."));
                if (registration is not null &&
                    await db.Users.AnyAsync(u => u.Id != user.Id && u.RegistrationNumber == registration))
                    return Results.Conflict(new ApiError("Já existe um docente com essa matrícula."));
                var before = new { user.DisplayName, user.Email, user.RegistrationNumber, user.WeeklyWorkloadLimitHours, user.SemesterWorkloadLimitHours, Role = previousRole };
                user.DisplayName = name;
                user.RegistrationNumber = registration;
                if (workloadLimits is not null)
                {
                    user.WeeklyWorkloadLimitHours = workloadLimits.WeeklyHours;
                    user.SemesterWorkloadLimitHours = workloadLimits.SemesterHours;
                }
                if (emailChanged)
                {
                    user.Email = email;
                    user.UserName = email;
                    user.EmailConfirmed = false;
                }
                AuditTrail.Add(db, role is null ? "Teacher" : "Account", user.Id,
                    roleChanged ? "Perfil de acesso alterado" : "Dados cadastrais alterados", UserId(current), before,
                    new { user.DisplayName, user.Email, user.RegistrationNumber, user.WeeklyWorkloadLimitHours, user.SemesterWorkloadLimitHours, Role = role ?? previousRole });
                IdentityResult result;
                if (roleChanged && role is not null)
                {
                    result = await manager.RemoveFromRoleAsync(user, previousRole);
                    if (result.Succeeded && !await manager.IsInRoleAsync(user, role))
                        result = await manager.AddToRoleAsync(user, role);
                }
                else
                    result = emailChanged ? await manager.UpdateSecurityStampAsync(user) : await manager.UpdateAsync(user);
                if (result.Succeeded)
                {
                    if (transaction is not null) await transaction.CommitAsync();
                    return Results.NoContent();
                }
                if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
                    return Results.Conflict(new ApiError("Já existe uma conta com esse e-mail."));
                if (result.Errors.Any(e => e.Code == "ConcurrencyFailure"))
                    return Results.Conflict(new ApiError("O cadastro foi alterado por outra operação. Reabra e tente novamente."));
                return Error(string.Join("; ", result.Errors.Select(e => e.Description)));
            }
            catch (DbUpdateException exception) when (exception.InnerException is SqlException { Number: 2601 or 2627 })
            {
                return Results.Conflict(new ApiError("E-mail ou matrícula já cadastrados em outra conta."));
            }
            catch (Exception exception) when (exception is DbUpdateException or DbException)
            {
                return Results.Problem("Não foi possível salvar o cadastro. Tente novamente.", statusCode: 503);
            }
        }
    }

    private static void MapCatalog(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Cadastros");
        api.MapGet("/shifts", async (AppDbContext db) =>
            Results.Ok(await db.Shifts.OrderBy(s => s.StartsAt).ToListAsync()));
        api.MapPost("/shifts", async (ShiftInput input, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 60 ||
                input.StartsAt >= input.EndsAt)
                return Error("Nome ou horários do turno inválidos");
            var item = new SchoolShift
            { Name = input.Name.Trim(), StartsAt = input.StartsAt, EndsAt = input.EndsAt };
            db.Shifts.Add(item); await db.SaveChangesAsync();
            return Results.Created($"/api/shifts/{item.Id}", item);
        }).RequireAuthorization("Admin");
        api.MapPut("/shifts/{id:int}", async (int id, ShiftInput input, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 60 ||
                input.StartsAt >= input.EndsAt)
                return Error("Nome ou horários do turno inválidos");
            var item = await db.Shifts.FindAsync(id);
            if (item is null) return Results.NotFound();
            if (await db.WeeklyClasses.AnyAsync(w => w.ShiftId == id &&
                w.Schedule.Status == ScheduleStatus.Publicada) ||
                await db.ScheduleUnitMeetings.AnyAsync(m => m.ShiftId == id &&
                    m.Plan.Schedule.Status == ScheduleStatus.Publicada))
                return Results.Conflict(new ApiError("Não altere turnos utilizados por uma grade publicada"));
            item.Name = input.Name.Trim(); item.StartsAt = input.StartsAt; item.EndsAt = input.EndsAt;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");
        api.MapPut("/shifts/{id:int}/pedagogical-hours", async (int id,
            ShiftPedagogicalHoursInput input, AppDbContext db, ClaimsPrincipal current) =>
        {
            if (!PedagogicalCatalogRules.ValidHoursPerShift(input.Hours))
                return Error("Carga pedagógica por turno deve ser positiva e ter até duas casas decimais");
            var shift = await db.Shifts.FindAsync(id);
            if (shift is null) return Results.NotFound();
            if (await db.ScheduleUnitMeetings.AnyAsync(x => x.ShiftId == id &&
                x.Plan.Schedule.Status == ScheduleStatus.Publicada))
                return CatalogConflict("Turno utilizado por uma grade publicada não pode mudar de carga pedagógica");
            var previous = shift.PedagogicalHours;
            shift.PedagogicalHours = input.Hours;
            AuditTrail.Add(db, "SchoolShift", id.ToString(), "Carga pedagógica alterada", UserId(current),
                new { PedagogicalHours = previous }, new { shift.PedagogicalHours });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");
        api.MapGet("/software", async (AppDbContext db) =>
            Results.Ok(await db.SoftwareCatalog.OrderBy(s => s.Name).ToListAsync()));
        api.MapPut("/software/{id:int}", async (int id, SoftwareCreate input, AppDbContext db, ClaimsPrincipal current) =>
        {
            var name = input.Name?.Trim();
            if (name is null || name.Length is < 2 or > 100) return Error("Nome do software inválido");
            var item = await db.SoftwareCatalog.FindAsync(id);
            if (item is null) return Results.NotFound();
            if (await db.SoftwareCatalog.AnyAsync(s => s.Id != id && s.Name.ToUpper() == name.ToUpper()))
                return Results.Conflict(new ApiError("Software já cadastrado."));
            var before = new { item.Name };
            item.Name = name;
            AuditTrail.Add(db, "Software", id.ToString(), "Alterado", UserId(current), before, new { item.Name });
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException) { return Results.Conflict(new ApiError("Não foi possível atualizar este software.")); }
            return Results.NoContent();
        }).RequireAuthorization("Admin");
        api.MapDelete("/software/{id:int}", async (int id, AppDbContext db, ClaimsPrincipal current) =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var item = await db.SoftwareCatalog.FindAsync(id);
            if (item is null) return Results.NotFound();
            if (await db.GroupSoftware.AnyAsync(s => s.SoftwareId == id) ||
                await db.AssignmentSoftware.AnyAsync(s => s.SoftwareId == id) ||
                await db.Set<PlanProposalSoftware>().AnyAsync(s => s.SoftwareId == id) ||
                await db.BookingSoftware.AnyAsync(s => s.SoftwareId == id) ||
                await db.Set<CapabilitySoftwareRequirement>().AnyAsync(s => s.SoftwareId == id))
                return Results.Conflict(new ApiError("Este software está em uso e não pode ser excluído do catálogo."));
            db.SoftwareCatalog.Remove(item);
            AuditTrail.Add(db, "Software", id.ToString(), "Excluído", UserId(current), new { item.Name }, null);
            try { await db.SaveChangesAsync(); await transaction.CommitAsync(); }
            catch (DbUpdateException) { return Results.Conflict(new ApiError("Este software possui vínculos e não pode ser excluído.")); }
            return Results.NoContent();
        }).RequireAuthorization("Admin");
        api.MapPost("/software", async (SoftwareCreate input, AppDbContext db) =>
        {
            var name = input.Name.Trim();
            if (name.Length is < 2 or > 100) return Error("Nome do software inválido");
            if (await db.SoftwareCatalog.AnyAsync(s => s.Name == name)) return Error("Software já cadastrado");
            var item = new Software { Name = name };
            db.SoftwareCatalog.Add(item);
            await db.SaveChangesAsync();
            return Results.Created($"/api/software/{item.Id}", item);
        }).RequireAuthorization("Admin");

        api.MapGet("/rooms", async (AppDbContext db) =>
            Results.Ok((await AllRooms(db)).Select(RoomView)));
        api.MapGet("/rooms/{id:int}", async (int id, AppDbContext db) =>
        {
            var room = (await AllRooms(db)).FirstOrDefault(r => r.Id == id);
            return room is null ? Results.NotFound() : Results.Ok(RoomView(room));
        });
        api.MapPost("/rooms", async (RoomInput input, AppDbContext db, ClaimsPrincipal current) =>
        {
            var validation = await ValidateRoom(db, input);
            if (validation is not null) return Error(validation);
            var normalizedCode = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim().ToUpperInvariant();
            if (!string.IsNullOrEmpty(normalizedCode) && await db.Rooms.AnyAsync(r => r.NormalizedCode == normalizedCode))
                return Results.Conflict(new ApiError("Já existe um ambiente com este código."));
            var room = CreateRoom(input);
            if (input.ComputerGroups.Any(g => g.Id.HasValue)) return Error("Grupos novos não devem informar IDs existentes.");
            if (input.Inventory is not null && await ValidateInventory(db, input.Inventory, room) is string inventoryError)
                return Error(inventoryError);
            await using var createTx = await db.Database.BeginTransactionAsync();
            db.Rooms.Add(room);
            if (input.Inventory is not null) ApplyInventory(db, room, input.Inventory, UserId(current));
            SyncLegacyResourceFlags(room);
            await db.SaveChangesAsync();
            if (input.OperatingShifts is { } operating)
                await OperatingShiftRules.Replace(db, operating.SemesterId, room.Id, operating.Shifts!, UserId(current));
            if (input.Inventory is not null) AuditNewInventory(db, room, UserId(current));
            AuditTrail.Add(db, "Room", room.Id.ToString(), "Criado", UserId(current), null,
                new { room.Code, room.Name, room.Location, room.Kind, room.Seats, room.Desks,
                    room.HasProjector, room.HasTeacherComputer, room.HasInternet, room.Active,
                    ComputerGroups = room.ComputerGroups.Select(g => new { g.Quantity, g.RamGb, g.Tier,
                        Software = g.Software.Select(s => new { s.SoftwareId, s.InstalledQuantity }).ToArray() }).ToArray() });
            await db.SaveChangesAsync();
            await createTx.CommitAsync();
            return Results.Created($"/api/rooms/{room.Id}", new { room.Id, room.Name });
        }).RequireAuthorization("Admin");
        api.MapPut("/rooms/{id:int}", async (int id, RoomInput input, AppDbContext db,
            ClaimsPrincipal current) =>
        {
            var validation = await ValidateRoom(db, input);
            if (validation is not null) return Error(validation);
            var existing = await db.Rooms.Include(r => r.Resources).Include(r => r.ComputerGroups)
                .ThenInclude(g => g.Software).FirstOrDefaultAsync(r => r.Id == id);
            if (existing is null) return Results.NotFound();
            if (input.Inventory is not null && await ValidateInventory(db, input.Inventory, existing) is string inventoryError)
                return Error(inventoryError);
            if (input.ComputerGroups.Any(g => g.Id.HasValue && !existing.ComputerGroups.Any(x => x.Id == g.Id)))
                return Error("O grupo de computadores não pertence ao ambiente.");
            if (input.ComputerGroups.Any(g => !g.Id.HasValue && existing.ComputerGroups.Any(x =>
                string.Equals(x.Description.Trim(), g.Description.Trim(), StringComparison.OrdinalIgnoreCase))))
                return Error("Para editar um grupo existente, informe seu ID ou utilize o inventário técnico.");
            if (input.ComputerGroups.Any(g => g.Id.HasValue && existing.ComputerGroups.Any(x => x.Id == g.Id &&
                (x.OperationalQuantity > g.Quantity || x.Software.Any(s => s.InstalledQuantity > g.Quantity)))))
                return Error("A quantidade do grupo não pode ficar abaixo dos computadores operacionais ou instalações preservadas.");
            await using var updateTx = await db.Database.BeginTransactionAsync();
            var normalizedCode = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim().ToUpperInvariant();
            if (!string.IsNullOrEmpty(normalizedCode) && await db.Rooms.AnyAsync(r => r.Id != id && r.NormalizedCode == normalizedCode))
                return Results.Conflict(new ApiError("Já existe um ambiente com este código."));
            var before = new { existing.Code, existing.Name, existing.Location, existing.Purpose, existing.Kind,
                existing.Seats, existing.Desks, existing.HasProjector, existing.HasTeacherComputer,
                existing.HasInternet, existing.Active,
                ComputerGroups = existing.ComputerGroups.Select(g => new { g.Quantity, g.RamGb, g.Tier,
                    Software = g.Software.Select(s => new { s.SoftwareId, s.InstalledQuantity }).ToArray() }).ToArray() };
            existing.Code = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim();
            existing.NormalizedCode = normalizedCode;
            existing.Name = input.Name.Trim(); existing.Location = input.Location.Trim();
            existing.Purpose = input.Purpose?.Trim() ?? "";
            existing.Kind = input.Kind; existing.Seats = input.Seats;
            if (input.Desks.HasValue) existing.Desks = input.Desks.Value;
            existing.HasProjector = input.HasProjector;
            existing.HasTeacherComputer = input.HasTeacherComputer;
            existing.HasInternet = input.HasInternet; existing.Active = input.Active;
            UpdateComputerGroups(existing.ComputerGroups, input.ComputerGroups);
            if (input.Inventory is not null) ApplyInventory(db, existing, input.Inventory, UserId(current));
            SyncLegacyResourceFlags(existing);
            if (input.OperatingShifts is { } operating)
                await OperatingShiftRules.Replace(db, operating.SemesterId, id, operating.Shifts!, UserId(current));
            var newGroups = existing.ComputerGroups.Where(g => g.Id == 0).ToList();
            var newResources = existing.Resources.Where(r => r.Id == 0).ToList();
            AuditTrail.Add(db, "Room", existing.Id.ToString(), "Alterado", UserId(current), before,
                new { existing.Code, existing.Name, existing.Location, existing.Purpose, existing.Kind,
                    existing.Seats, existing.Desks, existing.HasProjector, existing.HasTeacherComputer,
                    existing.HasInternet, existing.Active,
                    ComputerGroups = existing.ComputerGroups.Select(g => new { g.Quantity, g.RamGb, g.Tier,
                        Software = g.Software.Select(s => new { s.SoftwareId, s.InstalledQuantity }).ToArray() }).ToArray() });
            if (before.Active && !existing.Active)
            {
                var affected = await db.Occupations.AsNoTracking()
                    .Where(o => o.RoomId == id && o.CancelledAtUtc == null &&
                        o.StartsAt >= DateTime.Now && o.TeacherId != null)
                    .Select(o => o.TeacherId!).Distinct().ToListAsync();
                foreach (var teacherId in affected)
                    AuditTrail.Notify(db, teacherId, UserId(current), "Ambiente desativado",
                        $"O ambiente {existing.Name} foi desativado. Revise suas ocupações futuras; nenhuma reserva foi cancelada automaticamente.",
                        "Room", existing.Id);
            }
            await db.SaveChangesAsync();
            foreach (var group in newGroups)
                AuditTrail.Add(db, "ComputerGroup", group.Id.ToString(), "Criado", UserId(current), null, InventoryGroupAudit(group));
            foreach (var resource in newResources)
                AuditTrail.Add(db, "Resource", resource.Id.ToString(), "Criado", UserId(current), null, ResourceAudit(resource));
            if (newGroups.Count > 0 || newResources.Count > 0) await db.SaveChangesAsync();
            await updateTx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        api.MapGet("/semesters", async (AppDbContext db, ILoggerFactory loggerFactory) =>
        {
            var semesters = await db.Semesters.OrderByDescending(s => s.StartDate).ToListAsync();
            if (semesters.Count == 0)
                loggerFactory.CreateLogger("SalaGest.Academic").LogWarning(
                    "Nenhum semestre cadastrado para consultar. Acesse Turmas e disciplinas > Novo semestre para cadastrar.");
            return Results.Ok(semesters);
        });
        api.MapPost("/semesters", async (SemesterCreate input, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.StartDate > input.EndDate ||
                input.EndDate.DayNumber - input.StartDate.DayNumber > 370)
                return Error("Informe nome e datas válidas (até 370 dias)");
            var item = new Semester { Name = input.Name.Trim(), StartDate = input.StartDate, EndDate = input.EndDate };
            db.Semesters.Add(item); await db.SaveChangesAsync();
            return Results.Created($"/api/semesters/{item.Id}", item);
        }).RequireAuthorization("Admin");
        api.MapGet("/classes", async (int? semesterId, AppDbContext db) =>
            Results.Ok(await db.Classes.AsNoTracking()
                .Where(c => semesterId == null || c.SemesterId == semesterId).ToListAsync()));
        api.MapPost("/classes", async (ClassCreate input, AppDbContext db) =>
        {
            if (input.Students < 1 || input.Students > 500 || string.IsNullOrWhiteSpace(input.Name) ||
                input.Name.Trim().Length > 100 || (input.Code?.Trim().Length ?? 0) > 30)
                return Error("Turma deve ter nome e quantidade de alunos válida");
            if (!await db.Semesters.AnyAsync(s => s.Id == input.SemesterId)) return Error("Semestre não encontrado");
            if (input.ShiftId is not int shiftId || !await db.Shifts.AnyAsync(s => s.Id == shiftId))
                return Error("Selecione um turno cadastrado para a turma");
            if (input.CourseId is int courseId && !await db.Courses.AnyAsync(c => c.Id == courseId && !c.IsDeleted))
                return Error("Curso não encontrado");
            if (input.CourseModuleId is null && input.UnitOfferings is { Count: > 0 })
                return Error("Selecione um módulo para ofertar UCs na turma.");
            List<CurricularUnit> moduleUnits = [];
            if (input.CourseModuleId is int moduleId)
            {
                if (input.CourseId is not int selectedCourseId || !await db.CourseModules.AnyAsync(m =>
                    m.Id == moduleId && m.CourseId == selectedCourseId && !m.IsDeleted && !m.Course.IsDeleted))
                    return Error("O módulo deve pertencer ao curso selecionado.");
                moduleUnits = await db.CurricularUnits.Where(u => u.CourseModuleId == moduleId && !u.IsDeleted).ToListAsync();
            }
            var offered = input.UnitOfferings ?? moduleUnits.Select(u =>
                new ClassUnitOfferingInput(u.Id, UnitDeliveryMode.Presencial)).ToList();
            if (offered.Any(x => x is null) || offered.Count != moduleUnits.Count ||
                offered.Select(x => x.CurricularUnitId).Distinct().Count() != offered.Count ||
                offered.Any(x => !moduleUnits.Any(u => u.Id == x.CurricularUnitId) ||
                    !Enum.IsDefined(x.DeliveryMode) ||
                    x.DeliveryMode == UnitDeliveryMode.Presencial && x.EadScheduleMode is not null ||
                    x.DeliveryMode == UnitDeliveryMode.Ead && x.EadScheduleMode is not
                        (EadScheduleMode.SemHorarioFixo or EadScheduleMode.HorarioDefinido)))
                return Error("As UCs da turma devem corresponder ao módulo e ter modalidade válida.");
            var normalizedCode = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim().ToUpperInvariant();
            if (!string.IsNullOrEmpty(normalizedCode) && await db.Classes.AnyAsync(c => c.SemesterId == input.SemesterId && c.NormalizedCode == normalizedCode))
                return Results.Conflict(new ApiError("Já existe uma turma com este código no semestre."));
            var item = new ClassGroup
            {
                SemesterId = input.SemesterId,
                ShiftId = shiftId,
                CourseId = input.CourseId,
                CourseModuleId = input.CourseModuleId,
                UnitOfferings = offered.Select(x => new ClassUnitOffering
                { CurricularUnitId = x.CurricularUnitId, DeliveryMode = x.DeliveryMode,
                    EadScheduleMode = x.EadScheduleMode }).ToList(),
                Code = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim(),
                NormalizedCode = normalizedCode,
                Name = input.Name.Trim(),
                Students = input.Students
            };
            db.Classes.Add(item); await db.SaveChangesAsync();
            return Results.Created($"/api/classes/{item.Id}", new
            { item.Id, item.SemesterId, item.CourseId, item.CourseModuleId, item.ShiftId,
                item.Code, item.Name, item.Students });
        }).RequireAuthorization("Admin");
        api.MapPut("/classes/{id:int}", async (int id, ClassUpdate input, AppDbContext db,
            ClaimsPrincipal current) =>
        {
            await using var shiftTx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var item = await db.Classes.FindAsync(id);
            if (item is null) return Results.NotFound();
            if (input.Students is < 1 or > 500) return Error("Informe entre 1 e 500 alunos.");
            var oldShiftId = item.ShiftId;
            var oldCourseId = item.CourseId;
            var oldModuleId = item.CourseModuleId;
            ClassShiftChangePreview? shiftPreview = null;
            var curriculumChanged = (input.CourseId is not null && input.CourseId != item.CourseId) ||
                (input.CourseModuleId is not null && input.CourseModuleId != item.CourseModuleId);
            if (curriculumChanged)
            {
                if (!input.CurriculumChangeConfirmed)
                    return Error("Confirme a alteração de curso ou módulo. Os vínculos anteriores serão preservados.");
                if (input.CourseId is not int courseId || input.CourseModuleId is not int moduleId ||
                    !await db.CourseModules.AnyAsync(m => m.Id == moduleId && m.CourseId == courseId && !m.IsDeleted && !m.Course.IsDeleted))
                    return Error("Selecione um curso e um módulo pertencente a ele.");
                var unitIds = await db.CurricularUnits.Where(u => u.CourseModuleId == moduleId && !u.IsDeleted)
                    .Select(u => u.Id).ToListAsync();
                var offeredIds = await db.ClassUnitOfferings.Where(o => o.ClassGroupId == id)
                    .Select(o => o.CurricularUnitId).ToListAsync();
                // Ofertas anteriores permanecem para consulta e eventual retorno ao módulo.
                db.ClassUnitOfferings.AddRange(unitIds.Except(offeredIds).Select(unitId =>
                    new ClassUnitOffering { ClassGroupId = id, CurricularUnitId = unitId,
                        DeliveryMode = UnitDeliveryMode.Presencial }));
                item.CourseId = courseId;
                item.CourseModuleId = moduleId;
            }
            if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Trim().Length > 100 ||
                (input.Code?.Trim().Length ?? 0) > 30)
                return Error("Informe nome de até 100 caracteres e código de até 30 caracteres.");
            if (input.ShiftId is int newShiftId && newShiftId != item.ShiftId)
            {
                if (!await db.Shifts.AnyAsync(s => s.Id == newShiftId)) return Error("Turno não encontrado");
                if (curriculumChanged)
                {
                    if (!input.ShiftChangeConfirmed || string.IsNullOrWhiteSpace(input.ShiftPreviewToken))
                        return Error("Consulte os vínculos e confirme explicitamente a mudança de turno.");
                    shiftPreview = await PreviewClassShift(db, item, newShiftId);
                    if (shiftPreview.PreviewToken != input.ShiftPreviewToken)
                        return Results.Conflict(new ApiError("O turno ou os vínculos da turma mudaram. Cancele e consulte novamente antes de confirmar."));
                }
                else if (await db.Assignments.AnyAsync(a => a.ClassGroupId == id) ||
                    await db.Bookings.AnyAsync(b => b.ClassGroupId == id) ||
                    await db.Occupations.AnyAsync(o => o.ClassGroupId == id) ||
                    await db.ScheduleUnitPlans.AnyAsync(p => p.ClassGroupId == id &&
                        p.Schedule.Status == ScheduleStatus.Publicada) ||
                    await db.PlanProposals.AnyAsync(p => p.Assignment.ClassGroupId == id))
                    return Results.Conflict(new ApiError("A turma possui vínculos; regularize atribuições, reservas e planejamento antes de alterar o turno oficial."));
                item.ShiftId = newShiftId;
            }
            var normalizedCode = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim().ToUpperInvariant();
            if (!string.IsNullOrEmpty(normalizedCode) && await db.Classes.AnyAsync(c => c.Id != id &&
                c.SemesterId == item.SemesterId && c.NormalizedCode == normalizedCode))
                return Results.Conflict(new ApiError("Já existe uma turma com este código no semestre."));
            var before = new { item.Name, item.Code, ShiftId = oldShiftId,
                CourseId = oldCourseId, CourseModuleId = oldModuleId, item.Students };
            item.Name = input.Name.Trim();
            item.Code = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim();
            item.NormalizedCode = normalizedCode;
            if (input.Students is int students) item.Students = students;
            AuditTrail.Add(db, "ClassGroup", id.ToString(), "Alterada", UserId(current), before,
                new { item.Name, item.Code, item.ShiftId, item.CourseId, item.CourseModuleId, item.Students });
            if (shiftPreview is not null)
                AuditTrail.Add(db, "ClassGroup", id.ToString(), "TurnoOficialAlterado", UserId(current),
                    new { ShiftId = oldShiftId }, new { item.ShiftId, Confirmed = true, shiftPreview.Links });
            await db.SaveChangesAsync();
            await shiftTx.CommitAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");
        api.MapPut("/classes/{id:int}/course", async (int id, ClassCourseInput input, AppDbContext db) =>
        {
            var classGroup = await db.Classes.FindAsync(id);
            if (classGroup is null) return Results.NotFound();
            if (!await db.Courses.AnyAsync(c => c.Id == input.CourseId && !c.IsDeleted)) return Error("Curso não encontrado");
            if (classGroup.CourseId == input.CourseId) return Results.NoContent();
            if (classGroup.CourseId is not null ||
                await db.Assignments.AnyAsync(a => a.ClassGroupId == id && a.CurricularUnitId != null))
                return Results.Conflict(new ApiError("O curso da turma já está definido ou possui atribuições pedagógicas"));
            classGroup.CourseId = input.CourseId;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        api.MapGet("/teachers/{teacherId}/availability", async (string teacherId, AppDbContext db) =>
            Results.Ok(await db.Availabilities.Where(a => a.TeacherId == teacherId)
                .Select(a => new { a.Weekday, a.ShiftId }).ToListAsync()));
        api.MapPut("/teachers/{teacherId}/availability", async (string teacherId,
            List<AvailabilityInput> input, AppDbContext db, ClaimsPrincipal current) =>
        {
            if (UserId(current) != teacherId && !current.IsInRole("Admin")) return Results.Forbid();
            if (!await db.Users.AnyAsync(u => u.Id == teacherId)) return Results.NotFound();
            var shiftIds = input.Select(a => a.ShiftId).Distinct().ToArray();
            if (input.Any(a => a.Weekday < 1 || a.Weekday > 5) ||
                input.Select(a => (a.Weekday, a.ShiftId)).Distinct().Count() != input.Count ||
                (await db.Shifts.CountAsync(s => shiftIds.Contains(s.Id))) != shiftIds.Length)
                return Error("Dias/turnos inválidos ou repetidos. Dias: 1=segunda até 5=sexta");
            db.Availabilities.RemoveRange(await db.Availabilities
                .Where(a => a.TeacherId == teacherId).ToListAsync());
            db.Availabilities.AddRange(input.Select(a => new TeacherAvailability
            { TeacherId = teacherId, Weekday = a.Weekday, ShiftId = a.ShiftId }));
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization(policy => policy.RequireRole("Admin", "Professor"));

    }

    private static async Task<string?> ValidateRoom(AppDbContext db, RoomInput input)
    {
        if (input.OperatingShifts is { } operating)
        {
            if (!await db.Semesters.AnyAsync(s => s.Id == operating.SemesterId))
                return "Semestre dos turnos não encontrado";
            if (await OperatingShiftRules.Validate(db, operating.Shifts) is string shiftError) return shiftError;
        }
        if (input.Inventory is not null && input.ComputerGroups is { Count: > 0 })
            return "Envie os grupos pelo inventário técnico ou pelo cadastro básico, sem misturar os dois contratos.";
        if ((input.Code?.Trim().Length ?? 0) > 30) return "O código do ambiente deve ter até 30 caracteres.";
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 120 ||
            !Enum.IsDefined(input.Kind) || input.Seats < 1 || input.Desks < 0 ||
            input.Seats > 1000 || input.Desks > 1000 ||
            input.Location is null || input.ComputerGroups is null || (input.Purpose?.Length ?? 0) > 350) return "Informações da sala inválidas";
        if (input.ComputerGroups.Any(g => g is null || string.IsNullOrWhiteSpace(g.Description)) ||
            input.ComputerGroups.Select(g => g.Description.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != input.ComputerGroups.Count ||
            input.ComputerGroups.Where(g => g.Id.HasValue).Select(g => g.Id).Distinct().Count() != input.ComputerGroups.Count(g => g.Id.HasValue))
            return "Grupos devem ter descrições e IDs distintos.";
        foreach (var group in input.ComputerGroups)
        {
            if (group.Quantity < 1 || group.Quantity > 1000 || group.RamGb < 1 ||
                !Enum.IsDefined(group.Tier) || group.Software is null ||
                group.Software.Select(s => s.SoftwareId).Distinct().Count() != group.Software.Count ||
                group.Software.Any(s => s.InstalledQuantity < 1 || s.InstalledQuantity > group.Quantity))
                return "Configuração dos computadores inválida";
        }
        var softwareIds = input.ComputerGroups.SelectMany(g => g.Software).Select(s => s.SoftwareId);
        return await SoftwareExists(db, softwareIds) ? null : "Software não cadastrado";
    }

    private static Room CreateRoom(RoomInput input) => new()
    {
        Code = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim(),
        NormalizedCode = string.IsNullOrWhiteSpace(input.Code) ? null : input.Code.Trim().ToUpperInvariant(),
        Name = input.Name.Trim(),
        Location = input.Location.Trim(),
        Purpose = input.Purpose?.Trim() ?? "",
        Kind = input.Kind,
        Seats = input.Seats,
        Desks = input.Desks ?? 0,
        HasProjector = input.HasProjector,
        HasTeacherComputer = input.HasTeacherComputer,
        HasInternet = input.HasInternet,
        Active = input.Active,
        ComputerGroups = NewComputerGroups(input.ComputerGroups)
    };

    private static List<ComputerGroup> NewComputerGroups(IEnumerable<ComputerGroupInput> groups)
        => groups.Select(g => new ComputerGroup
        {
            Description = g.Description,
            Quantity = g.Quantity,
            RamGb = g.RamGb,
            Tier = g.Tier,
            DedicatedGpu = g.DedicatedGpu,
            Software = g.Software.Select(s => new GroupSoftware
            { SoftwareId = s.SoftwareId, InstalledQuantity = s.InstalledQuantity }).ToList()
        }).ToList();

    private static void UpdateComputerGroups(List<ComputerGroup> existing,
        IEnumerable<ComputerGroupInput> inputs)
    {
        foreach (var input in inputs)
        {
            var group = input.Id is int id ? existing.FirstOrDefault(g => g.Id == id) : null;
            if (group is null)
            {
                existing.Add(NewComputerGroups(new[] { input })[0]);
                continue;
            }

            group.Description = input.Description.Trim();
            group.Quantity = input.Quantity;
            group.RamGb = input.RamGb;
            group.Tier = input.Tier;
            group.DedicatedGpu = input.DedicatedGpu;
            foreach (var software in input.Software)
            {
                var link = group.Software.FirstOrDefault(s => s.SoftwareId == software.SoftwareId);
                if (link is null)
                    group.Software.Add(new GroupSoftware
                    { SoftwareId = software.SoftwareId, InstalledQuantity = software.InstalledQuantity });
                else
                    link.InstalledQuantity = software.InstalledQuantity;
            }
        }
    }
}
