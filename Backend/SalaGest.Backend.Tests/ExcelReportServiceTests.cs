using ClosedXML.Excel;
using Microsoft.AspNetCore.Identity;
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
        var roomComparison = comparison.Worksheet("Comparação por ambiente");
        Assert.Equal("LAB1", roomComparison.Cell(5, 1).GetString());
        Assert.Equal(50m, roomComparison.Cell(5, 6).GetValue<decimal>());
        Assert.Equal(0m, roomComparison.Cell(5, 11).GetValue<decimal>());
        Assert.Equal(-50m, roomComparison.Cell(5, 13).GetValue<decimal>());
        Assert.Equal("Segunda-feira, Terça-feira", inventory.Worksheet("Turnos oferecidos").Cell(5, 6).GetString());
    }

    [Fact]
    public async Task InventoryAndSoftwareReportsIncludeTechnicalDetailsAndPreserveUnknownLicenses()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();
        var software = new Software { Name = "CAD" };
        var unusedSoftware = new Software { Name = "Sem instalação" };
        var room = new Room { Code = "A", NormalizedCode = "A", Name = "Laboratório A", Seats = 30, Purpose = "Desenho técnico" };
        var other = new Room { Code = "B", NormalizedCode = "B", Name = "Laboratório B", Seats = 20 };
        var group = new ComputerGroup { Room = room, Description = "Grupo A", Quantity = 10, OperationalQuantity = 8,
            RamGb = 16, Virtualization = true, DockerWsl = false, InternetAvailable = true, NetworkDetails = "Rede cabeada" };
        var otherGroup = new ComputerGroup { Room = other, Description = "Grupo B", Quantity = 5, RamGb = 8 };
        db.GroupSoftware.AddRange(new GroupSoftware { ComputerGroup = group, Software = software, InstalledQuantity = 10,
            LicenseQuantity = 8, Version = "2027", LicenseExpiresOn = new DateOnly(2000, 1, 1) },
            new GroupSoftware { ComputerGroup = otherGroup, Software = software, InstalledQuantity = 5 });
        db.SoftwareCatalog.Add(unusedSoftware);
        await db.SaveChangesAsync();
        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());
        var filters = new ReportFilters(null, null, null, null, null, null);

        using var inventory = new XLWorkbook(new MemoryStream((await service.GenerateAsync(InstitutionalReport.Ambientes, filters, default)).Content));
        Assert.Equal("Desenho técnico", inventory.Worksheet("Ambientes").Cell(5, 7).GetString());
        Assert.DoesNotContain("Carteiras", inventory.Worksheet("Ambientes").Row(4).CellsUsed().Select(x => x.GetString()));
        Assert.Equal(8, inventory.Worksheet("Computadores").Cell(5, 12).GetValue<int>());
        Assert.True(inventory.Worksheet("Computadores").Cell(5, 13).GetBoolean());
        Assert.Equal("Rede cabeada", inventory.Worksheet("Computadores").Cell(5, 17).GetString());
        Assert.True(inventory.Worksheet("Computadores").Cell(6, 12).IsEmpty());

        using var workbook = new XLWorkbook(new MemoryStream((await service.GenerateAsync(InstitutionalReport.Softwares, filters, default)).Content));
        var summary = workbook.Worksheet("Resumo de softwares");
        Assert.Equal("CAD", summary.Cell(5, 2).GetString());
        Assert.Equal(2, summary.Cell(5, 3).GetValue<int>());
        Assert.Equal(15, summary.Cell(5, 5).GetValue<int>());
        Assert.Equal(8, summary.Cell(5, 6).GetValue<int>());
        Assert.Equal(1, summary.Cell(5, 7).GetValue<int>());
        Assert.Equal(1, summary.Cell(5, 8).GetValue<int>());
        Assert.Equal(1, summary.Cell(5, 9).GetValue<int>());
        Assert.Equal("Sem instalação", summary.Cell(6, 2).GetString());
        Assert.True(summary.Cell(6, 6).IsEmpty());
        Assert.Equal("Vencida", workbook.Worksheet("Softwares").Cell(5, 9).GetString());
        Assert.Equal("Não informada", workbook.Worksheet("Softwares").Cell(6, 9).GetString());
        using var filtered = new XLWorkbook(new MemoryStream((await service.GenerateAsync(InstitutionalReport.Softwares, filters with { RoomId = other.Id }, default)).Content));
        Assert.Equal(5, filtered.Worksheet("Resumo de softwares").Cell(5, 5).GetValue<int>());
        Assert.True(filtered.Worksheet("Resumo de softwares").Cell(5, 6).IsEmpty());
        Assert.Equal(5, filtered.Worksheet("Softwares").LastRowUsed()!.RowNumber());
    }

    [Fact]
    public async Task AcademicReportsIncludeOfferingsRequirementsAndSeparateTeacherHours()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();
        var date = new DateOnly(2027, 3, 1);
        var semester = new Semester { Name = "2027.1", StartDate = date, EndDate = date.AddDays(10) };
        var shift = new SchoolShift { Name = "Manhã", StartsAt = new(8, 0), EndsAt = new(12, 0), PedagogicalHours = 4 };
        var course = new Course { Code = "TEC", NormalizedCode = "TEC", Name = "Tecnologia", NormalizedName = "TECNOLOGIA" };
        var module = new CourseModule { Course = course, Name = "Módulo 1", NormalizedName = "MODULO 1", Order = 1 };
        var unit = new CurricularUnit { CourseModule = module, Code = "BD", NormalizedCode = "BD", Name = "Banco de Dados", NormalizedName = "BANCO DE DADOS", PlannedHours = 20 };
        var capability = new CurricularCapability { CurricularUnit = unit, Description = "Consultas", NormalizedDescription = "CONSULTAS", RequiredHours = 6, Order = 1 };
        var teacher = new AppUser { DisplayName = "Docente de teste", Email = "privado@example.test", RegistrationNumber = "123" };
        var professor = new IdentityRole { Name = "Professor", NormalizedName = "PROFESSOR" };
        db.Users.Add(teacher);
        db.Roles.Add(professor);
        db.UserRoles.Add(new IdentityUserRole<string> { UserId = teacher.Id, RoleId = professor.Id });
        var group = new ClassGroup { Code = "T01", NormalizedCode = "T01", Name = "Turma A", Students = 18, Semester = semester, Course = course, CourseModule = module, Shift = shift };
        var assignment = new TeachingAssignment { Teacher = teacher, ClassGroup = group, CurricularUnit = unit, DisciplineName = unit.Name, PreferredShift = shift };
        db.ClassUnitOfferings.Add(new ClassUnitOffering { ClassGroup = group, CurricularUnit = unit, Teacher = teacher, DeliveryMode = UnitDeliveryMode.Presencial });
        var room = new Room { Name = "Laboratório", Seats = 20 };
        var secondRoom = new Room { Name = "Outra sala", Seats = 20 };
        var plan = new SemesterPlan { Semester = semester, Published = true };
        var proposal = new PlanProposal { SemesterPlan = plan, Assignment = assignment, CurricularCapability = capability, Room = room,
            Shift = shift, StartDate = date, EndDate = date, WorkloadHours = 3, Status = PlanProposalStatus.Publicada,
            Meetings = [new PlanProposalMeeting { Date = date, Hours = 3 }] };
        var online = new PlanProposal { SemesterPlan = plan, Assignment = assignment, Shift = shift, StartDate = date, EndDate = date,
            WorkloadHours = 2, IsEad = true, FlexibleEad = true, Status = PlanProposalStatus.Publicada,
            Meetings = [new PlanProposalMeeting { Hours = 2 }] };
        db.PlanProposals.AddRange(proposal, online, new PlanProposal { SemesterPlan = plan, Assignment = assignment, Room = room, Shift = shift,
            StartDate = date, EndDate = date, WorkloadHours = 5, Status = PlanProposalStatus.Rejeitada });
        var resource = new ResourceCatalogItem { Name = "Projetor", NormalizedName = "PROJETOR", Category = "Equipamentos" };
        var software = new Software { Name = "Editor SQL" };
        db.CurricularUnitResourceRequirements.Add(new CurricularUnitResourceRequirement { CurricularUnit = unit, ResourceCatalogItem = resource, Quantity = 1 });
        var requirement = new CapabilityEnvironmentRequirement { CurricularCapability = capability, RoomKind = RoomKind.Laboratorio, RequiredComputers = 18,
            MinRamGb = 8, ComputersCritical = true,
            Resources = [new CapabilityResourceRequirement { ResourceCatalogItem = resource, Name = "Projetor", Type = "Equipamentos", Quantity = 1, Critical = true }],
            Software = [new CapabilitySoftwareRequirement { Software = software, RequiredLicenses = 18, Critical = true }] };
        db.CapabilityEnvironmentRequirements.Add(requirement);
        await db.SaveChangesAsync();
        db.Occupations.AddRange(new RoomOccupation { Room = room, TeacherId = teacher.Id, PlanProposalId = proposal.Id,
            StartsAt = date.ToDateTime(shift.StartsAt), EndsAt = date.ToDateTime(shift.EndsAt), Kind = OccupationKind.Aula },
            new RoomOccupation { Room = secondRoom, TeacherId = teacher.Id, StartsAt = date.ToDateTime(shift.StartsAt), EndsAt = date.ToDateTime(shift.EndsAt), Kind = OccupationKind.Aula },
            new RoomOccupation { Room = room, TeacherId = teacher.Id, StartsAt = date.AddDays(1).ToDateTime(shift.StartsAt), EndsAt = date.AddDays(1).ToDateTime(shift.EndsAt), Kind = OccupationKind.Aula, DayStatus = ClassDayStatus.Ead },
            new RoomOccupation { Room = room, TeacherId = teacher.Id, StartsAt = date.AddDays(2).ToDateTime(shift.StartsAt), EndsAt = date.AddDays(2).ToDateTime(shift.EndsAt), Kind = OccupationKind.Aula, CancelledAtUtc = DateTime.UtcNow });
        await db.SaveChangesAsync();
        var service = new ExcelReportService(db, new ConfigurationBuilder().AddInMemoryCollection().Build());
        var filters = new ReportFilters(semester.Id, null, null, null, null, null);
        async Task<XLWorkbook> Export(InstitutionalReport report) => new(new MemoryStream((await service.GenerateAsync(report, filters, default)).Content));

        using var teachers = await Export(InstitutionalReport.Docentes);
        var load = teachers.Worksheet("Carga docente");
        Assert.Equal(3m, load.Cell(5, 4).GetValue<decimal>());
        Assert.Equal(2m, load.Cell(5, 5).GetValue<decimal>());
        Assert.Equal(3m, load.Cell(5, 6).GetValue<decimal>());
        Assert.Equal(2m, load.Cell(5, 7).GetValue<decimal>());
        Assert.Equal(4m, load.Cell(5, 8).GetValue<decimal>()); // mesmo horário em duas salas não duplica a carga
        Assert.Equal(4m, load.Cell(5, 9).GetValue<decimal>());
        Assert.DoesNotContain("privado@example.test", teachers.Worksheets.SelectMany(x => x.CellsUsed()).Select(x => x.GetString()));

        using var classes = await Export(InstitutionalReport.Turmas);
        Assert.Equal(18, classes.Worksheet("Semestres").Cell(5, 5).GetValue<int>());
        Assert.Equal("T01", classes.Worksheet("Turmas").Cell(5, 1).GetString());
        Assert.Equal("Docente de teste", classes.Worksheet("UCs ofertadas").Cell(5, 9).GetString());
        Assert.Equal("Atual", classes.Worksheet("UCs ofertadas").Cell(5, 10).GetString());

        using var catalog = await Export(InstitutionalReport.Catalogo);
        Assert.Equal("Projetor", catalog.Worksheet("Recursos das UCs").Cell(5, 5).GetString());
        Assert.Equal(18, catalog.Worksheet("Requisitos técnicos").Cell(5, 9).GetValue<int>());
        Assert.Equal("Editor SQL", catalog.Worksheet("Softwares exigidos").Cell(5, 8).GetString());
        Assert.Equal(18, catalog.Worksheet("Softwares exigidos").Cell(5, 9).GetValue<int>());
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
        var location = "Bloco de desenvolvimento de sistemas e manutenção industrial";
        var purpose = "Aulas práticas de desenvolvimento de software, administração de redes e manutenção de computadores.";
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();
            db.Rooms.Add(new Room { Code = "LAB1", NormalizedCode = "LAB1", Name = "=1+1",
                Kind = RoomKind.Laboratorio, Seats = 20, Desks = 20, Location = location, Purpose = purpose });
            await db.SaveChangesAsync();
        }
        await using var reportDb = new AppDbContext(options);
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var generated = await new ExcelReportService(reportDb, config)
            .GenerateAsync(InstitutionalReport.Ambientes, new ReportFilters(null, null, null, null, null, null), default);
        using var workbook = new XLWorkbook(new MemoryStream(generated.Content));
        Assert.Contains("Ambientes", workbook.Worksheets.Select(x => x.Name));
        Assert.Contains("Recursos", workbook.Worksheets.Select(x => x.Name));
        var sheet = workbook.Worksheet("Ambientes");
        var name = sheet.Cell(5, 2);
        Assert.Equal("=1+1", name.GetString());
        Assert.Equal(XLDataType.Text, name.DataType);
        Assert.Null(name.FormulaA1?.Length > 0 ? name.FormulaA1 : null);

        Assert.Equal(location, sheet.Cell(5, 4).GetString());
        Assert.True(sheet.Column(4).Width > 50);
        Assert.False(sheet.Cell(5, 4).Style.Alignment.WrapText);
        foreach (var column in new[] { sheet.Column(4), sheet.Column(5) })
        {
            var exportedWidth = column.Width;
            Assert.True(exportedWidth >= column.AdjustToContents().Width + 2);
        }
        Assert.Equal(purpose, sheet.Cell(5, 7).GetString());
        Assert.True(sheet.Cell(5, 7).Style.Alignment.WrapText);
        Assert.InRange(sheet.Column(7).Width, 71.9, 72.1);
    }
}
