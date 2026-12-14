using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using SalaGest.Api.Data;
using SalaGest.Api.Migrations;
using SalaGest.Api.Models;
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class DefaultSchoolShiftsTests
{
    [Fact]
    public async Task EmptyDatabaseReceivesThreeDefaultsAndRepeatedExecutionDoesNotDuplicate()
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        await Apply(db);
        await Apply(db);
        var shifts = await db.Shifts.OrderBy(x => x.StartsAt).ToListAsync();
        Assert.Equal(3, shifts.Count);
        Assert.Equal(new[] { "Manhã", "Tarde", "Noite" }, shifts.Select(x => x.Name));
        Assert.Equal(new[] { new TimeOnly(8, 0), new TimeOnly(13, 30), new TimeOnly(18, 30) }, shifts.Select(x => x.StartsAt));
        Assert.Equal(new[] { new TimeOnly(12, 0), new TimeOnly(17, 30), new TimeOnly(22, 30) }, shifts.Select(x => x.EndsAt));
    }

    [Fact]
    public async Task PartialConfigurationPreservesCustomHoursIdsAndPedagogicalHours()
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var shift = new SchoolShift { Name = " manhã ", StartsAt = new(7, 0), EndsAt = new(11, 0), PedagogicalHours = 3 };
        db.Shifts.Add(shift);
        await db.SaveChangesAsync();
        var id = shift.Id;
        await Apply(db);
        db.ChangeTracker.Clear();
        var preserved = await db.Shifts.SingleAsync(x => x.Id == id);
        Assert.Equal(new TimeOnly(7, 0), preserved.StartsAt);
        Assert.Equal(new TimeOnly(11, 0), preserved.EndsAt);
        Assert.Equal(3m, preserved.PedagogicalHours);
        Assert.Equal(3, await db.Shifts.CountAsync());
    }

    private static async Task Apply(AppDbContext db)
    {
        foreach (var operation in new DefaultSchoolShifts().UpOperations.Cast<SqlOperation>())
            await db.Database.ExecuteSqlRawAsync(operation.Sql);
    }
}
