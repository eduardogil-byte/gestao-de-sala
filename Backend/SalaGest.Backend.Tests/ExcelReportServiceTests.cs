using ClosedXML.Excel;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using SalaGest.Api.Data;
using SalaGest.Api.Models;
using SalaGest.Api.Services;
using Xunit;

namespace SalaGest.Backend.Tests;

public sealed class ExcelReportServiceTests
{
    [Fact]
    public async Task SemesterExportsIncludePlanningDetailsAndOfficialAvailability()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();
        var date = new DateOnly(2027, 3, 1);
        var semester = new Semester { Name = "2027.1", StartDate = date, EndDate = date.AddDays(1) };
        var secondSemester = new Semester { Name = "2027.2", StartDate = date.AddMonths(6), EndDate = date.AddMonths(6).AddDays(1) };
        var room = new Room { Code = "LAB1", NormalizedCode = "LAB1", Name = "Laboratório", Seats = 20, Desks = 20 };
        var shift = new SchoolShift { Name = "Manhã", StartsAt = new(8, 0), EndsAt = new(12, 0) };
        var course = new Course { Code = "TEC", NormalizedCode = "TEC", Name = "Tecnologia", NormalizedName = "TECNOLOGIA" };
        var module = new CourseModule { Course = course, Name = "Módulo 1", NormalizedName = "MODULO 1", Order = 1 };
        var unit = new CurricularUnit { CourseModule = module, Code = "BD", NormalizedCode = "BD",
            Name = "Banco de Dados", NormalizedName = "BANCO DE DADOS", PlannedHours = 40 };
        var capability = new CurricularCapability { CurricularUnit = unit, Description = "Montar consultas",
            NormalizedDescription = "MONTAR CONSULTAS", Contents = "SQL", RequiredHours = 6, Order = 1 };
        var assignment = new TeachingAssignment
        {
            Teacher = new AppUser { DisplayName = "Docente de teste" },
            ClassGroup = new ClassGroup { Name = "Turma A", Students = 18, Course = course, Semester = semester },
            CurricularUnit = unit
        };
        var proposal = new PlanProposal { SemesterPlan = new SemesterPlan { Semester = semester, Published = true },
            Assignment = assignment, CurricularCapability = capability, Room = room, Shift = shift,
            StartDate = date, EndDate = date, WorkloadHours = 3, WeekdaysMask = 2, Status = PlanProposalStatus.Publicada };
        db.PlanProposals.Add(proposal);
        db.RoomOperatingShifts.AddRange(
            new RoomOperatingShift { Semester = semester, Room = room, Shift = shift, WeekdaysMask = 6 },
            new RoomOperatingShift { Semester = secondSemester, Room = room, Shift = shift, WeekdaysMask = 127 });
        await db.SaveChangesAsync();
        db.Occupations.Add(new RoomOccupation { Room = room, PlanProposalId = proposal.Id,
            StartsAt = date.ToDateTime(shift.StartsAt), EndsAt = date.ToDateTime(shift.EndsAt) });
        await db.SaveChangesAsync();

        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());
        var filters = new ReportFilters(semester.Id, null, room.Id, null, null, null);
        async Task<XLWorkbook> Export(InstitutionalReport report, ReportFilters query)
        {
            var file = await service.GenerateAsync(report, query, default);
            return new XLWorkbook(new MemoryStream(file.Content));
        }

        using var planning = await Export(InstitutionalReport.Planejamento, filters);
        var planSheet = planning.Worksheet("Planejamento");
        Assert.Equal("Módulo 1", planSheet.Cell(5, 15).GetString());
        Assert.Equal(40, planSheet.Cell(5, 16).GetValue<int>());
        Assert.Equal(6, planSheet.Cell(5, 17).GetValue<int>());
        Assert.Equal(3, planSheet.Cell(5, 18).GetValue<int>());
        Assert.Equal("SQL", planSheet.Cell(5, 19).GetString());
        Assert.Equal(18, planSheet.Cell(5, 20).GetValue<int>());
        Assert.Equal("Segunda-feira", planSheet.Cell(5, 21).GetString());

        using var occupations = await Export(InstitutionalReport.Ocupacoes, filters);
        var occupationSheet = occupations.Worksheet("Ocupações");
        Assert.Equal("Docente de teste", occupationSheet.Cell(5, 8).GetString());
        Assert.Equal("Turma A", occupationSheet.Cell(5, 9).GetString());
        Assert.Equal("Banco de Dados", occupationSheet.Cell(5, 11).GetString());
        Assert.Equal("Montar consultas", occupationSheet.Cell(5, 12).GetString());
        Assert.Equal(2, occupationSheet.AutoFilter.Range!.RowCount());

        using var inventory = await Export(InstitutionalReport.Ambientes, filters);
        Assert.Equal(8, inventory.Worksheet("Ambientes").Cell(5, 7).GetValue<int>());

        using var indicators = await Export(InstitutionalReport.Indicadores, filters);
        Assert.Equal(1, indicators.Worksheet("Ambientes").Cell(5, 16).GetValue<int>());
        Assert.Equal(1, indicators.Worksheet("Turnos").Cell(5, 9).GetValue<int>());

        using var comparison = await Export(InstitutionalReport.Comparacao, filters with { SecondSemesterId = secondSemester.Id });
        Assert.Equal("2027.1", comparison.Worksheet("Comparação").Cell(5, 1).GetString());
        Assert.Equal("2027.2", comparison.Worksheet("Comparação").Cell(6, 1).GetString());
    }

    [Fact]
    public async Task EmptyInventoryIsReportedInsteadOfProducingAnEmptyWorkbook()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();
        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());

        await Assert.ThrowsAsync<ReportEmptyException>(() => service.GenerateAsync(
            InstitutionalReport.Ambientes, new ReportFilters(null, null, null, null, null, null), default));
    }

    [Fact]
    public async Task OccupationExportRejectsRangeAboveConfiguredLimit()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());

        await Assert.ThrowsAsync<ReportRequestException>(() => service.GenerateAsync(
            InstitutionalReport.Ocupacoes,
            new ReportFilters(null, null, null, new DateOnly(2026, 1, 1), new DateOnly(2027, 1, 10), null), default));
    }

    [Fact]
    public async Task OccupationExportCountsOnlyRowsInSelectedShift()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();
        var room = new Room { Name = "Laboratório", Seats = 20, Desks = 20 };
        var shift = new SchoolShift { Name = "Tarde", StartsAt = new TimeOnly(13, 0), EndsAt = new TimeOnly(17, 0) };
        var date = new DateTime(2027, 3, 1);
        db.Shifts.Add(shift);
        db.Occupations.AddRange(Enumerable.Range(0, 10_001).Select(_ => new RoomOccupation
        {
            Room = room, StartsAt = date.AddHours(8), EndsAt = date.AddHours(12)
        }));
        db.Occupations.AddRange(
            new RoomOccupation { Room = room, StartsAt = date.AddHours(13), EndsAt = date.AddHours(16) },
            new RoomOccupation { Room = room, StartsAt = date.AddHours(13), EndsAt = date.AddHours(17) });
        await db.SaveChangesAsync();

        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());
        var filters = new ReportFilters(null, null, null, DateOnly.FromDateTime(date), DateOnly.FromDateTime(date), null);
        await Assert.ThrowsAsync<ReportRequestException>(() =>
            service.GenerateAsync(InstitutionalReport.Ocupacoes, filters, default));
        var generated = await service.GenerateAsync(InstitutionalReport.Ocupacoes, filters with { ShiftId = shift.Id }, default);

        using var workbook = new XLWorkbook(new MemoryStream(generated.Content));
        var sheet = workbook.Worksheet("Ocupações");
        Assert.Equal("Tarde", sheet.Cell(5, 3).GetString());
        Assert.Equal(5, sheet.LastRowUsed()!.RowNumber());
    }

    [Fact]
    public async Task RoomReportWritesUserTextAsTextAndIncludesInventorySheets()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();
            db.Rooms.Add(new Room { Code = "LAB1", NormalizedCode = "LAB1", Name = "=1+1",
                Kind = RoomKind.Laboratorio, Seats = 20, Desks = 20 });
            await db.SaveChangesAsync();
        }
        await using var reportDb = new AppDbContext(options);
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var generated = await new ExcelReportService(reportDb, config)
            .GenerateAsync(InstitutionalReport.Ambientes, new ReportFilters(null, null, null, null, null, null), default);
        using var workbook = new XLWorkbook(new MemoryStream(generated.Content));
        Assert.Contains("Ambientes", workbook.Worksheets.Select(x => x.Name));
        Assert.Contains("Recursos", workbook.Worksheets.Select(x => x.Name));
        var name = workbook.Worksheet("Ambientes").Cell(5, 2);
        Assert.Equal("=1+1", name.GetString());
        Assert.Equal(XLDataType.Text, name.DataType);
        Assert.Null(name.FormulaA1?.Length > 0 ? name.FormulaA1 : null);
    }
}
