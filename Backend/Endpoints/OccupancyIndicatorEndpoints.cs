using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;

namespace SalaGest.Api.Endpoints;

public static partial class ApiEndpoints
{
    private static void MapOccupancyIndicators(IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/occupancy-indicators").RequireAuthorization("Admin")
            .WithTags("Indicadores de ocupação");
        api.MapGet("/semesters/{semesterId:int}", async (int semesterId, int? roomId,
            DateOnly? from, DateOnly? to, int? shiftId,
            IConfiguration configuration, AppDbContext db) =>
        {
            if ((from is null) != (to is null) || from > to || to == DateOnly.MaxValue ||
                (from is not null && to is not null && to.Value.DayNumber - from.Value.DayNumber > 370))
                return Error("Informe início e fim válidos para um período de até 371 dias");
            if (shiftId is not null && !await db.Shifts.AnyAsync(s => s.Id == shiftId))
                return Error("Turno não encontrado");
            var thresholds = OccupancyIndicators.Thresholds(configuration);
            if (thresholds is null) return Error("Limites de classificação inválidos na configuração");
            try
            {
                var result = await OccupancyIndicators.ForSemester(db, semesterId, roomId, thresholds,
                    OccupancyIndicators.InstitutionDate(configuration), from, to, shiftId);
                return result is null ? Results.NotFound() : Results.Ok(result);
            }
            catch (InvalidOperationException error) when (error.Message.Contains("100000 ocupações"))
            {
                return Error(error.Message);
            }
            catch (ArgumentException error)
            {
                return Error(error.Message);
            }
        });
        api.MapGet("/compare", async (int firstSemesterId, int secondSemesterId, int? roomId,
            IConfiguration configuration, AppDbContext db) =>
        {
            if (firstSemesterId == secondSemesterId) return Error("Selecione semestres distintos");
            var thresholds = OccupancyIndicators.Thresholds(configuration);
            if (thresholds is null) return Error("Limites de classificação inválidos na configuração");
            try
            {
                var today = OccupancyIndicators.InstitutionDate(configuration);
                var first = await OccupancyIndicators.ForSemester(db, firstSemesterId, roomId, thresholds, today);
                var second = await OccupancyIndicators.ForSemester(db, secondSemesterId, roomId, thresholds, today);
                return first is null || second is null ? Results.NotFound() : Results.Ok(new { First = first, Second = second });
            }
            catch (InvalidOperationException error) when (error.Message.Contains("100000 ocupações"))
            {
                return Error(error.Message);
            }
        });

        var rooms = app.MapGroup("/api/semesters/{semesterId:int}/rooms/{roomId:int}/operating-shifts")
            .RequireAuthorization("Admin").WithTags("Indicadores de ocupação");
        rooms.MapGet("", async (int semesterId, int roomId, AppDbContext db) =>
        {
            if (!await db.Rooms.AnyAsync(r => r.Id == roomId) ||
                !await db.Semesters.AnyAsync(s => s.Id == semesterId)) return Results.NotFound();
            return Results.Ok((await OperatingShiftRules.ForRoom(db, semesterId, roomId))
                .OrderBy(x => x.ShiftId).Select(x => new { x.ShiftId, x.WeekdaysMask }));
        });
        rooms.MapPut("", async (int semesterId, int roomId, List<OperatingShiftInput> input,
            ClaimsPrincipal currentUser, AppDbContext db) =>
        {
            if (!await db.Rooms.AnyAsync(r => r.Id == roomId) ||
                !await db.Semesters.AnyAsync(s => s.Id == semesterId)) return Results.NotFound();
            var validation = await OperatingShiftRules.Validate(db, input);
            if (validation is not null) return Error(validation);
            await using var tx = await db.Database.BeginTransactionAsync();
            await OperatingShiftRules.Replace(db, semesterId, roomId, input, UserId(currentUser));
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });
    }

    private static IndicatorThresholds? Thresholds(IConfiguration configuration) =>
        OccupancyIndicators.Thresholds(configuration);
}
