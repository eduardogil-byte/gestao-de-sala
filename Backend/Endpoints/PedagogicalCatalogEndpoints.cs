using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private static void MapPedagogicalCatalog(IEndpointRouteBuilder app)
    {
        var courses = app.MapGroup("/api/courses").RequireAuthorization().WithTags("Catálogo pedagógico");

        courses.MapDelete("/{courseId:int}/archived", (int courseId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
            DeleteArchivedEntry(db, db.Courses.Where(x => x.Id == courseId && x.IsDeleted),
                courseId, current, CourseView)).RequireAuthorization("Admin");

        courses.MapDelete("/{courseId:int}/modules/{moduleId:int}/archived", (int courseId, int moduleId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
            DeleteArchivedEntry(db, db.CourseModules.Where(x => x.Id == moduleId && x.CourseId == courseId && x.IsDeleted),
                moduleId, current, ModuleView)).RequireAuthorization("Admin");

        courses.MapDelete("/{courseId:int}/modules/{moduleId:int}/curricular-units/{unitId:int}/archived",
            (int courseId, int moduleId, int unitId, System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
            DeleteArchivedEntry(db, db.CurricularUnits.Where(x => x.Id == unitId && x.CourseModuleId == moduleId &&
                x.CourseModule.CourseId == courseId && x.IsDeleted), unitId, current, UnitView)).RequireAuthorization("Admin");

        courses.MapPost("/{courseId:int}/restore", async (int courseId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.Courses.FindAsync(courseId);
            if (item is null) return Results.NotFound();
            if (!item.IsDeleted) return Results.NoContent();
            var before = CourseView(item);
            item.IsDeleted = false;
            AuditTrail.Add(db, "Course", item.Id.ToString(), "Restaurada", UserId(current), before, CourseView(item));
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapPost("/{courseId:int}/modules/{moduleId:int}/restore", async (int courseId, int moduleId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.CourseModules.Include(x => x.Course)
                .FirstOrDefaultAsync(x => x.Id == moduleId && x.CourseId == courseId);
            if (item is null) return Results.NotFound();
            if (item.Course.IsDeleted) return CatalogConflict("Restaure o curso antes de restaurar este módulo.");
            if (!item.IsDeleted) return Results.NoContent();
            var before = ModuleView(item);
            item.IsDeleted = false;
            AuditTrail.Add(db, "CourseModule", item.Id.ToString(), "Restaurada", UserId(current), before, ModuleView(item));
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapPost("/{courseId:int}/modules/{moduleId:int}/curricular-units/{unitId:int}/restore",
            async (int courseId, int moduleId, int unitId, System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.CurricularUnits.Include(x => x.CourseModule).ThenInclude(x => x.Course)
                .FirstOrDefaultAsync(x => x.Id == unitId && x.CourseModuleId == moduleId && x.CourseModule.CourseId == courseId);
            if (item is null) return Results.NotFound();
            if (item.CourseModule.Course.IsDeleted) return CatalogConflict("Restaure o curso antes de restaurar esta UC.");
            if (item.CourseModule.IsDeleted) return CatalogConflict("Restaure o módulo antes de restaurar esta UC.");
            if (!item.IsDeleted) return Results.NoContent();
            var before = UnitView(item);
            item.IsDeleted = false;
            AuditTrail.Add(db, "CurricularUnit", item.Id.ToString(), "Restaurada", UserId(current), before, UnitView(item));
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapDelete("/{courseId:int}", async (int courseId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.Courses.FindAsync(courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            item.IsDeleted = true;
            AuditTrail.Add(db, "Course", item.Id.ToString(), "Excluída", UserId(current), CourseView(item), null);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapDelete("/{courseId:int}/modules/{moduleId:int}", async (int courseId, int moduleId,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.CourseModules.FirstOrDefaultAsync(x => x.Id == moduleId && x.CourseId == courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            item.IsDeleted = true;
            AuditTrail.Add(db, "CourseModule", item.Id.ToString(), "Excluída", UserId(current), ModuleView(item), null);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapDelete("/{courseId:int}/modules/{moduleId:int}/curricular-units/{unitId:int}",
            async (int courseId, int moduleId, int unitId, System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            var item = await db.CurricularUnits.FirstOrDefaultAsync(x => x.Id == unitId &&
                x.CourseModuleId == moduleId && x.CourseModule.CourseId == courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            item.IsDeleted = true;
            AuditTrail.Add(db, "CurricularUnit", item.Id.ToString(), "Excluída", UserId(current), UnitView(item), null);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapGet("", async (bool? includeArchived, System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            if (includeArchived == true && !current.IsInRole("Admin")) return Results.Forbid();
            return Results.Ok(await db.Courses.AsNoTracking().Where(x => includeArchived == true || !x.IsDeleted)
                .OrderBy(x => x.Name)
                .Select(x => new CourseResponse(x.Id, x.Code, x.Name, x.Active, x.IsDeleted)).ToListAsync());
        });

        courses.MapGet("/{courseId:int}", async (int courseId, AppDbContext db) =>
        {
            var item = await db.Courses.AsNoTracking().Where(x => x.Id == courseId)
                .Select(x => new CourseResponse(x.Id, x.Code, x.Name, x.Active, x.IsDeleted)).FirstOrDefaultAsync();
            return item is null ? Results.NotFound() : Results.Ok(item);
        });

        courses.MapPost("", async (CourseInput input, AppDbContext db) =>
        {
            var error = PedagogicalCatalogRules.ValidateCourse(input.Code, input.Name, input.Active);
            if (error is not null) return Error(error);
            var code = input.Code.Trim();
            var name = input.Name.Trim();
            var codeKey = PedagogicalCatalogRules.NormalizeKey(code);
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.Courses.AnyAsync(x => x.NormalizedCode == codeKey || x.NormalizedName == nameKey))
                return CatalogConflict("Curso com código ou nome já cadastrado");
            var item = new Course
            {
                Code = code, NormalizedCode = codeKey, Name = name, NormalizedName = nameKey,
                Active = input.Active!.Value
            };
            db.Courses.Add(item);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Curso com código ou nome já cadastrado"); }
            return Results.Created($"/api/courses/{item.Id}", CourseView(item));
        }).RequireAuthorization("Admin");

        courses.MapPut("/{courseId:int}", async (int courseId, CourseInput input, AppDbContext db) =>
        {
            var item = await db.Courses.FindAsync(courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            var error = PedagogicalCatalogRules.ValidateCourse(input.Code, input.Name, input.Active);
            if (error is not null) return Error(error);
            var code = input.Code.Trim();
            var name = input.Name.Trim();
            var codeKey = PedagogicalCatalogRules.NormalizeKey(code);
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.Courses.AnyAsync(x => x.Id != courseId &&
                (x.NormalizedCode == codeKey || x.NormalizedName == nameKey)))
                return CatalogConflict("Curso com código ou nome já cadastrado");
            item.Code = code; item.NormalizedCode = codeKey;
            item.Name = name; item.NormalizedName = nameKey; item.Active = input.Active!.Value;
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Curso com código ou nome já cadastrado"); }
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapGet("/{courseId:int}/modules", async (int courseId, bool? includeArchived,
            System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            if (includeArchived == true && !current.IsInRole("Admin")) return Results.Forbid();
            if (!await db.Courses.AnyAsync(x => x.Id == courseId)) return Results.NotFound();
            return Results.Ok(await db.CourseModules.AsNoTracking().Where(x => x.CourseId == courseId && (includeArchived == true || !x.IsDeleted))
                .OrderBy(x => x.Order).ThenBy(x => x.Id)
                .Select(x => new CourseModuleResponse(x.Id, x.CourseId, x.Name, x.Order, x.IsDeleted)).ToListAsync());
        });

        courses.MapGet("/{courseId:int}/modules/{moduleId:int}",
            async (int courseId, int moduleId, AppDbContext db) =>
        {
            var item = await db.CourseModules.AsNoTracking()
                .Where(x => x.Id == moduleId && x.CourseId == courseId)
                .Select(x => new CourseModuleResponse(x.Id, x.CourseId, x.Name, x.Order, x.IsDeleted))
                .FirstOrDefaultAsync();
            return item is null ? Results.NotFound() : Results.Ok(item);
        });

        courses.MapPost("/{courseId:int}/modules", async (int courseId,
            CourseModuleInput input, AppDbContext db) =>
        {
            if (!await db.Courses.AnyAsync(x => x.Id == courseId && !x.IsDeleted)) return Results.NotFound();
            var order = input.Order ?? ((await db.CourseModules.Where(x => x.CourseId == courseId).MaxAsync(x => (int?)x.Order) ?? 0) + 1);
            var error = PedagogicalCatalogRules.ValidateModule(input.Name, order);
            if (error is not null) return Error(error);
            var name = input.Name.Trim();
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.CourseModules.AnyAsync(x => x.CourseId == courseId &&
                (x.NormalizedName == nameKey || x.Order == order)))
                return CatalogConflict("Módulo com nome ou ordem já cadastrado neste curso");
            var item = new CourseModule
            {
                CourseId = courseId, Name = name, NormalizedName = nameKey, Order = order
            };
            db.CourseModules.Add(item);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Módulo com nome ou ordem já cadastrado neste curso"); }
            return Results.Created($"/api/courses/{courseId}/modules/{item.Id}", ModuleView(item));
        }).RequireAuthorization("Admin");

        courses.MapPut("/{courseId:int}/modules/{moduleId:int}", async (int courseId,
            int moduleId, CourseModuleInput input, AppDbContext db) =>
        {
            var item = await db.CourseModules.FirstOrDefaultAsync(x => x.Id == moduleId && x.CourseId == courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            var order = input.Order ?? item.Order;
            var error = PedagogicalCatalogRules.ValidateModule(input.Name, order);
            if (error is not null) return Error(error);
            var name = input.Name.Trim();
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.CourseModules.AnyAsync(x => x.CourseId == courseId && x.Id != moduleId &&
                (x.NormalizedName == nameKey || x.Order == order)))
                return CatalogConflict("Módulo com nome ou ordem já cadastrado neste curso");
            item.Name = name; item.NormalizedName = nameKey; item.Order = order;
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Módulo com nome ou ordem já cadastrado neste curso"); }
            return Results.NoContent();
        }).RequireAuthorization("Admin");

        courses.MapGet("/{courseId:int}/modules/{moduleId:int}/curricular-units",
            async (int courseId, int moduleId, bool? includeArchived,
                System.Security.Claims.ClaimsPrincipal current, AppDbContext db) =>
        {
            if (includeArchived == true && !current.IsInRole("Admin")) return Results.Forbid();
            if (!await db.CourseModules.AnyAsync(x => x.Id == moduleId && x.CourseId == courseId))
                return Results.NotFound();
            return Results.Ok(await db.CurricularUnits.AsNoTracking()
                .Where(x => x.CourseModuleId == moduleId && (includeArchived == true || !x.IsDeleted)).OrderBy(x => x.Code)
                .Select(x => new CurricularUnitResponse(x.Id, x.CourseModuleId, x.Code, x.Name, x.PlannedHours, x.IsDeleted))
                .ToListAsync());
        });

        courses.MapGet("/{courseId:int}/modules/{moduleId:int}/curricular-units/{unitId:int}",
            async (int courseId, int moduleId, int unitId, AppDbContext db) =>
        {
            var item = await db.CurricularUnits.AsNoTracking()
                .Where(x => x.Id == unitId && x.CourseModuleId == moduleId && x.CourseModule.CourseId == courseId)
                .Select(x => new CurricularUnitResponse(x.Id, x.CourseModuleId, x.Code, x.Name, x.PlannedHours, x.IsDeleted))
                .FirstOrDefaultAsync();
            return item is null ? Results.NotFound() : Results.Ok(item);
        });

        courses.MapPost("/{courseId:int}/modules/{moduleId:int}/curricular-units",
            async (int courseId, int moduleId, CurricularUnitInput input, AppDbContext db) =>
        {
            if (!await db.CourseModules.AnyAsync(x => x.Id == moduleId && x.CourseId == courseId && !x.IsDeleted && !x.Course.IsDeleted))
                return Results.NotFound();
            var error = PedagogicalCatalogRules.ValidateCurricularUnit(input.Code, input.Name);
            error ??= PedagogicalCatalogRules.ValidateHours(input.PlannedHours, allowUndefined: true);
            if (error is not null) return Error(error);
            var code = input.Code.Trim();
            var name = input.Name.Trim();
            var codeKey = PedagogicalCatalogRules.NormalizeKey(code);
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.CurricularUnits.AnyAsync(x => x.CourseModuleId == moduleId &&
                (x.NormalizedCode == codeKey || x.NormalizedName == nameKey)))
                return CatalogConflict("Unidade curricular com código ou nome já cadastrado neste módulo");
            var item = new CurricularUnit
            {
                CourseModuleId = moduleId, Code = code, NormalizedCode = codeKey,
                Name = name, NormalizedName = nameKey, PlannedHours = input.PlannedHours
            };
            db.CurricularUnits.Add(item);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Unidade curricular com código ou nome já cadastrado neste módulo"); }
            return Results.Created($"/api/courses/{courseId}/modules/{moduleId}/curricular-units/{item.Id}", UnitView(item));
        }).RequireAuthorization("Admin");

        courses.MapPut("/{courseId:int}/modules/{moduleId:int}/curricular-units/{unitId:int}",
            async (int courseId, int moduleId, int unitId, CurricularUnitInput input, AppDbContext db) =>
        {
            var item = await db.CurricularUnits.FirstOrDefaultAsync(x => x.Id == unitId &&
                x.CourseModuleId == moduleId && x.CourseModule.CourseId == courseId);
            if (item is null || item.IsDeleted) return Results.NotFound();
            var error = PedagogicalCatalogRules.ValidateCurricularUnit(input.Code, input.Name);
            if (error is not null) return Error(error);
            var code = input.Code.Trim();
            var name = input.Name.Trim();
            var codeKey = PedagogicalCatalogRules.NormalizeKey(code);
            var nameKey = PedagogicalCatalogRules.NormalizeKey(name);
            if (await db.CurricularUnits.AnyAsync(x => x.CourseModuleId == moduleId && x.Id != unitId &&
                (x.NormalizedCode == codeKey || x.NormalizedName == nameKey)))
                return CatalogConflict("Unidade curricular com código ou nome já cadastrado neste módulo");
            item.Code = code; item.NormalizedCode = codeKey;
            item.Name = name; item.NormalizedName = nameKey;
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (IsUniqueViolation(ex))
            { return CatalogConflict("Unidade curricular com código ou nome já cadastrado neste módulo"); }
            return Results.NoContent();
        }).RequireAuthorization("Admin");
    }

    private static CourseResponse CourseView(Course item) =>
        new(item.Id, item.Code, item.Name, item.Active, item.IsDeleted);
    private static CourseModuleResponse ModuleView(CourseModule item) =>
        new(item.Id, item.CourseId, item.Name, item.Order, item.IsDeleted);
    private static CurricularUnitResponse UnitView(CurricularUnit item) =>
        new(item.Id, item.CourseModuleId, item.Code, item.Name, item.PlannedHours, item.IsDeleted);
    private static IResult CatalogConflict(string message) => Results.Conflict(new ApiError(message));
    private static bool IsUniqueViolation(DbUpdateException ex) =>
        ex.InnerException is SqlException { Number: 2601 or 2627 };

    private static async Task<IResult> DeleteArchivedEntry<T>(AppDbContext db, IQueryable<T> query, int id,
        System.Security.Claims.ClaimsPrincipal current, Func<T, object> view) where T : class
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
        var item = await query.SingleOrDefaultAsync();
        if (item is null) return Results.NotFound();

        db.Remove(item);
        AuditTrail.Add(db, typeof(T).Name, id.ToString(), "Excluída definitivamente", UserId(current), view(item), null);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 547 })
        { return CatalogConflict("Este item possui vínculos e deve permanecer arquivado."); }

        await tx.CommitAsync();
        return Results.NoContent();
    }
}
