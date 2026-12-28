using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public enum InstitutionalReport { Ambientes, Docentes, Catalogo, Ocupacoes, Planejamento, Indicadores, Comparacao, Softwares, Turmas }
public sealed record ReportFilters(int? SemesterId, int? SecondSemesterId, int? RoomId,
    DateOnly? From, DateOnly? To, string? Status, int? ShiftId = null);
public sealed record GeneratedReport(byte[] Content, string FileName);

public sealed class ExcelReportService(AppDbContext db, IConfiguration configuration)
{
    private const int MaxRows = 10000;

    public async Task<GeneratedReport> GenerateAsync(InstitutionalReport report, ReportFilters filters,
        CancellationToken cancellationToken)
    {
        using var workbook = new XLWorkbook();
        var semesterIds = new[] { filters.SemesterId, filters.SecondSemesterId }.OfType<int>().Distinct().ToArray();
        var semesters = semesterIds.Length == 0 ? new Dictionary<int, string>() :
            await db.Semesters.AsNoTracking().Where(x => semesterIds.Contains(x.Id))
                .ToDictionaryAsync(x => x.Id, x => x.Name, cancellationToken);
        Information(workbook, report, filters, semesters);
        var created = report switch
        {
            InstitutionalReport.Ambientes => await Rooms(workbook, filters, cancellationToken),
            InstitutionalReport.Docentes => await Teachers(workbook, filters, cancellationToken),
            InstitutionalReport.Catalogo => await Catalog(workbook, cancellationToken),
            InstitutionalReport.Ocupacoes => await Occupations(workbook, filters, cancellationToken),
            InstitutionalReport.Planejamento => await Planning(workbook, filters, cancellationToken),
            InstitutionalReport.Indicadores => await Indicators(workbook, filters, semesters, cancellationToken),
            InstitutionalReport.Comparacao => await Comparison(workbook, filters, semesters, cancellationToken),
            InstitutionalReport.Softwares => await SoftwareReport(workbook, filters, cancellationToken),
            InstitutionalReport.Turmas => await Classes(workbook, filters, cancellationToken),
            _ => throw new ReportRequestException("Relatório inválido.")
        };
        if (!created) throw new ReportEmptyException("Não há registros para os filtros selecionados.");
        foreach (var sheet in workbook.Worksheets)
        {
            if (sheet.AutoFilter.Range is { } headers)
                sheet.Range(4, 1, sheet.LastRowUsed()!.RowNumber(), headers.ColumnCount()).SetAutoFilter();
            AdjustColumnWidths(sheet);
        }
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        var stamp = filters.SemesterId is int sem ? $"_semestre-{sem}" : "";
        var safeName = $"ConectaSENAI_{report.ToString().ToLowerInvariant()}{stamp}.xlsx";
        return new GeneratedReport(stream.ToArray(), safeName);
    }

    private static void AdjustColumnWidths(IXLWorksheet sheet)
    {
        const double maxWidth = 72;
        foreach (var column in sheet.ColumnsUsed())
        {
            var widthWithPadding = column.AdjustToContents().Width + 3;
            column.Width = Math.Clamp(widthWithPadding, 12, maxWidth);

            foreach (var cell in column.CellsUsed())
            {
                if (cell.DataType == XLDataType.Text &&
                    (widthWithPadding > maxWidth || cell.GetString().Contains('\n')))
                    cell.Style.Alignment.WrapText = true;
            }
        }
    }

    private async Task<bool> Rooms(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        var query = db.Rooms.AsNoTracking().AsSplitQuery().AsQueryable();
        if (filters.RoomId is int roomId) query = query.Where(x => x.Id == roomId);
        var rooms = await query.Include(x => x.Resources).Include(x => x.ComputerGroups)
            .ThenInclude(x => x.Software).ThenInclude(x => x.Software).OrderBy(x => x.Name).Take(MaxRows + 1).ToListAsync(ct);
        Limit(rooms.Count);
        Limit(rooms.Sum(x => x.Resources.Count + x.ComputerGroups.Count + x.ComputerGroups.Sum(g => g.Software.Count)));
        var capacityByRoom = new Dictionary<int, decimal?>();
        if (filters.SemesterId is int semesterId && rooms.Count > 0)
        {
            var indicators = await OccupancyIndicators.ForSemester(db, semesterId, filters.RoomId, Thresholds())
                ?? throw new ReportRequestException("Semestre não encontrado.");
            capacityByRoom = indicators.Rooms.ToDictionary(x => x.RoomId, x => x.CapacityHours);
        }
        var roomHeaders = new List<string> { "Código", "Nome", "Tipo", "Localização", "Capacidade de alunos", "Ativo" };
        if (filters.SemesterId is not null) roomHeaders.Add("Capacidade no semestre (h)");
        roomHeaders.Add("Finalidade");
        var roomSheet = Sheet(book, "Ambientes", roomHeaders.ToArray());
        foreach (var room in rooms)
        {
            object?[] row = [room.Code, room.Name, room.Kind.ToString(), room.Location, room.Seats, room.Active];
            Row(roomSheet, filters.SemesterId is null ? [..row, room.Purpose] : [..row, capacityByRoom.GetValueOrDefault(room.Id), room.Purpose]);
        }
        var resourceSheet = Sheet(book, "Recursos", ["Código do ambiente", "Ambiente", "Recurso", "Categoria", "Quantidade", "Operacionais", "Descrição", "Conservação", "Especificações", "Voltagem", "Garantia até", "Licença até"]);
        foreach (var r in rooms.SelectMany(x => x.Resources.Select(y => (Room: x, Resource: y))))
            Row(resourceSheet, [r.Room.Code, r.Room.Name, r.Resource.Name, r.Resource.Type, r.Resource.Quantity,
                r.Resource.OperationalQuantity, r.Resource.Description, r.Resource.Condition, r.Resource.TechnicalDetails,
                r.Resource.Voltage, r.Resource.WarrantyExpiresOn, r.Resource.LicenseExpiresOn]);
        var computerSheet = Sheet(book, "Computadores", ["Código do ambiente", "Ambiente", "Grupo", "Quantidade", "RAM (GB)", "Categoria", "GPU dedicada", "Processador", "Armazenamento", "Placa de vídeo", "Sistema operacional",
            "Operacionais", "Virtualização", "Docker / WSL", "Compatível com CAD", "Compatível com simuladores", "Rede e restrições", "Internet do grupo"]);
        foreach (var r in rooms.SelectMany(x => x.ComputerGroups.Select(y => (Room: x, Group: y))))
            Row(computerSheet, [r.Room.Code, r.Room.Name, r.Group.Description, r.Group.Quantity, r.Group.RamGb,
                r.Group.Tier.ToString(), r.Group.DedicatedGpu, r.Group.Processor, r.Group.Storage, r.Group.GraphicsCard, r.Group.OperatingSystem,
                r.Group.OperationalQuantity, r.Group.Virtualization, r.Group.DockerWsl, r.Group.CadCompatible,
                r.Group.SimulatorCompatible, r.Group.NetworkDetails, r.Group.InternetAvailable]);
        WriteSoftwareInstallations(book, rooms.SelectMany(x => x.ComputerGroups.SelectMany(g =>
            g.Software.Select(s => (Room: x, Group: g, Link: s)))), OccupancyIndicators.InstitutionDate(configuration));
        if (filters.SemesterId is int offeredSemester && rooms.Count > 0)
        {
            var roomIds = rooms.Select(r => r.Id).ToArray();
            var configured = await db.RoomOperatingShifts.AsNoTracking()
                .Where(x => x.SemesterId == offeredSemester && roomIds.Contains(x.RoomId)).ToListAsync(ct);
            var shifts = await db.Shifts.AsNoTracking().OrderBy(x => x.StartsAt).ToListAsync(ct);
            var offerings = rooms.SelectMany(room => OperatingShiftRules.Resolve(offeredSemester, room.Id, configured, shifts)
                .Select(offer => (Room: room, Offer: offer))).ToList();
            Limit(offerings.Count);
            var shiftSheet = Sheet(book, "Turnos oferecidos", ["Código do ambiente", "Ambiente", "Turno", "Início", "Término", "Dias da semana", "Origem da oferta"]);
            foreach (var item in offerings)
            {
                var shift = shifts.FirstOrDefault(x => x.Id == item.Offer.ShiftId);
                Row(shiftSheet, [item.Room.Code, item.Room.Name, shift?.Name, shift?.StartsAt, shift?.EndsAt,
                    Weekdays(item.Offer.WeekdaysMask), configured.Any(x => x.RoomId == item.Room.Id) ? "Configuração do ambiente" : "Padrão institucional"]);
            }
        }
        return rooms.Count > 0;
    }

    private static void WriteSoftwareInstallations(XLWorkbook book, IEnumerable<(Room Room, ComputerGroup Group, GroupSoftware Link)> installations, DateOnly today)
    {
        var sheet = Sheet(book, "Softwares", ["Código do ambiente", "Ambiente", "Grupo", "Software", "Instalações", "Licenças", "Versão", "Licença até", "Situação da validade", "Dias até vencimento", "ID software"]);
        foreach (var r in installations)
        {
            var expiry = r.Link.LicenseExpiresOn;
            Row(sheet, [r.Room.Code, r.Room.Name, r.Group.Description, r.Link.Software.Name, r.Link.InstalledQuantity,
                r.Link.LicenseQuantity, r.Link.Version, expiry, expiry is null ? "Não informada" : expiry < today ? "Vencida" : "Vigente",
                expiry?.DayNumber - today.DayNumber, r.Link.SoftwareId]);
        }
    }

    private async Task<bool> SoftwareReport(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        var query = db.GroupSoftware.AsNoTracking().AsQueryable();
        if (filters.RoomId is int roomId) query = query.Where(x => x.ComputerGroup.RoomId == roomId);
        var links = await query.Include(x => x.Software).Include(x => x.ComputerGroup).ThenInclude(x => x.Room)
            .OrderBy(x => x.Software.Name).ThenBy(x => x.ComputerGroup.Room.Name).ThenBy(x => x.ComputerGroupId)
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(links.Count);
        var softwareQuery = db.SoftwareCatalog.AsNoTracking().AsQueryable();
        if (filters.RoomId is not null)
        {
            var linkedIds = links.Select(x => x.SoftwareId).Distinct().ToArray();
            softwareQuery = softwareQuery.Where(x => linkedIds.Contains(x.Id));
        }
        var catalog = await softwareQuery.OrderBy(x => x.Name).Take(MaxRows + 1).ToListAsync(ct);
        Limit(catalog.Count);
        var today = OccupancyIndicators.InstitutionDate(configuration);
        var summary = Sheet(book, "Resumo de softwares", ["ID software", "Software", "Ambientes", "Grupos de computadores", "Instalações", "Licenças registradas nos grupos", "Grupos sem quantidade de licenças", "Grupos com validade vencida", "Grupos sem validade informada"]);
        var bySoftware = links.ToLookup(x => x.SoftwareId);
        foreach (var software in catalog)
        {
            var installed = bySoftware[software.Id].ToArray();
            Row(summary, [software.Id, software.Name, installed.Select(x => x.ComputerGroup.RoomId).Distinct().Count(), installed.Length,
                installed.Sum(x => x.InstalledQuantity), installed.Any(x => x.LicenseQuantity.HasValue) ? installed.Sum(x => x.LicenseQuantity ?? 0) : null,
                installed.Count(x => x.LicenseQuantity is null), installed.Count(x => x.LicenseExpiresOn < today), installed.Count(x => x.LicenseExpiresOn is null)]);
        }
        WriteSoftwareInstallations(book, links.Select(x => (x.ComputerGroup.Room, x.ComputerGroup, x)), today);
        Row(book.Worksheet("Informações"), ["Licenças registradas", "Soma das quantidades informadas por grupo; licenças compartilhadas não são identificadas pelo cadastro."]);
        return catalog.Count > 0;
    }

    private async Task<bool> Teachers(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        var teachers = await db.Users.AsNoTracking().Where(u => db.UserRoles.Any(ur => ur.UserId == u.Id &&
                db.Roles.Any(role => role.Id == ur.RoleId && role.NormalizedName == "PROFESSOR")))
            .OrderBy(x => x.DisplayName).Take(MaxRows + 1).ToListAsync(ct);
        Limit(teachers.Count);
        var ids = teachers.Select(x => x.Id).ToArray();
        var courses = await db.TeacherCourseQualifications.AsNoTracking().Where(x => ids.Contains(x.TeacherId))
            .Select(x => new { x.TeacherId, x.Course.Code, x.Course.Name }).ToListAsync(ct);
        var units = await db.TeacherUnitQualifications.AsNoTracking().Where(x => ids.Contains(x.TeacherId))
            .Select(x => new { x.TeacherId, x.CurricularUnit.Code, Unit = x.CurricularUnit.Name,
                Course = x.CurricularUnit.CourseModule.Course.Code }).ToListAsync(ct);
        var caps = await db.TeacherCapabilityQualifications.AsNoTracking().Where(x => ids.Contains(x.TeacherId))
            .Select(x => new { x.TeacherId, x.CurricularCapability.Description, UC = x.CurricularCapability.CurricularUnit.Code,
                Course = x.CurricularCapability.CurricularUnit.CourseModule.Course.Code }).ToListAsync(ct);
        var sheet = Sheet(book, "Docentes", ["ID interno", "Nome", "Formação", "Habilidades", "Conhecimentos", "Cursos", "UCs", "Capacidades"]);
        foreach (var t in teachers)
            Row(sheet, [t.Id, t.DisplayName, t.Education, t.TechnicalSkills, t.ProfessionalKnowledge,
                string.Join(" | ", courses.Where(x => x.TeacherId == t.Id).Select(x => $"{x.Code} — {x.Name}")),
                string.Join(" | ", units.Where(x => x.TeacherId == t.Id).Select(x => $"{x.Course}/{x.Code} — {x.Unit}")),
                string.Join(" | ", caps.Where(x => x.TeacherId == t.Id).Select(x => $"{x.Course}/{x.UC}: {x.Description}"))]);
        if (filters.SemesterId is int semesterId)
            await WriteTeacherWorkload(book, teachers, semesterId, ct);
        return teachers.Count > 0;
    }

    private async Task WriteTeacherWorkload(XLWorkbook book, IReadOnlyList<AppUser> teachers, int semesterId, CancellationToken ct)
    {
        var semester = await db.Semesters.AsNoTracking().SingleOrDefaultAsync(x => x.Id == semesterId, ct)
            ?? throw new ReportRequestException("Semestre não encontrado.");
        var teacherIds = teachers.Select(x => x.Id).ToArray();
        var start = semester.StartDate.ToDateTime(TimeOnly.MinValue);
        var end = semester.EndDate.AddDays(1).ToDateTime(TimeOnly.MinValue);
        var proposals = await db.PlanProposals.AsNoTracking()
            .Where(x => x.SemesterPlan.SemesterId == semesterId && teacherIds.Contains(x.Assignment.TeacherId) &&
                x.Status != PlanProposalStatus.Rejeitada && x.Status != PlanProposalStatus.Retirada)
            .Select(x => new { x.Assignment.TeacherId, x.IsEad,
                Hours = x.WorkloadHours ?? (x.CurricularCapability == null ? null : (decimal?)x.CurricularCapability.RequiredHours) })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(proposals.Count);
        var published = await db.Set<PlanProposalMeeting>().AsNoTracking()
            .Where(x => x.Proposal.SemesterPlan.SemesterId == semesterId && x.Proposal.Status == PlanProposalStatus.Publicada &&
                teacherIds.Contains(x.Proposal.Assignment.TeacherId))
            .Select(x => new { x.Proposal.Assignment.TeacherId, x.Proposal.IsEad, x.Hours })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(published.Count);
        var legacyPublished = await db.ScheduleUnitMeetings.AsNoTracking()
            .Where(x => x.Plan.Schedule.SemesterId == semesterId && x.Plan.Schedule.Status == ScheduleStatus.Publicada &&
                x.Plan.TeacherId != null && teacherIds.Contains(x.Plan.TeacherId))
            .Select(x => new { TeacherId = x.Plan.TeacherId!, IsEad = x.RoomId == null, Hours = x.PlannedHours })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(legacyPublished.Count);
        var activities = await OccupancyIndicators.EffectiveOccupations(db)
            .Where(x => x.StartsAt >= start && x.StartsAt < end && x.Kind != OccupationKind.Bloqueio && x.EndsAt > x.StartsAt &&
                (x.ScheduleUnitMeetingId == null || db.ScheduleUnitMeetings.Any(m => m.Id == x.ScheduleUnitMeetingId && m.Plan.Schedule.Status == ScheduleStatus.Publicada)))
            .Select(x => new { x.Id, x.StartsAt, x.EndsAt, x.DayStatus,
                TeacherId = db.Loans.Where(l => l.RoomOccupationId == x.Id && l.Status == LoanStatus.Aprovado)
                    .OrderByDescending(l => l.Id).Select(l => l.BorrowerId).FirstOrDefault() ?? x.TeacherId ??
                    db.Bookings.Where(b => b.Id == x.BookingRequestId).Select(b => b.TeacherId).FirstOrDefault() ??
                    db.WeeklyClasses.Where(w => w.Id == x.WeeklyClassId).Select(w => w.Assignment.TeacherId).FirstOrDefault() ??
                    db.ScheduleUnitMeetings.Where(m => m.Id == x.ScheduleUnitMeetingId).Select(m => m.Plan.TeacherId).FirstOrDefault() ??
                    db.PlanProposals.Where(p => p.Id == x.PlanProposalId).Select(p => p.Assignment.TeacherId).FirstOrDefault() })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(activities.Count);
        var shifts = await db.Shifts.AsNoTracking().ToListAsync(ct);
        var knownShifts = shifts.Where(x => x.EndsAt > x.StartsAt).Select(x => (x.StartsAt, x.EndsAt)).ToHashSet();
        var plansByTeacher = proposals.ToLookup(x => x.TeacherId);
        var publishedByTeacher = published.Concat(legacyPublished).ToLookup(x => x.TeacherId);
        var activitiesByTeacher = activities.ToLookup(x => x.TeacherId);
        var sheet = Sheet(book, "Carga docente", ["Semestre", "ID interno", "Instrutor", "CH planejada presencial (h pedagógicas)", "CH planejada EAD (h pedagógicas)",
            "CH presencial publicada (h pedagógicas)", "CH EAD publicada (h pedagógicas)", "Horas presenciais confirmadas (h físicas)",
            "Horas de ambiente mantido em EAD (h físicas)", "Ocupações sem turno identificado", "Propostas sem CH registrada"]);
        foreach (var teacher in teachers)
        {
            var planned = plansByTeacher[teacher.Id].ToArray();
            var confirmed = publishedByTeacher[teacher.Id];
            var rows = activitiesByTeacher[teacher.Id].Where(x => x.DayStatus != ClassDayStatus.NaoLetivo).ToArray();
            var known = rows.Where(x => x.StartsAt.Date == x.EndsAt.Date && knownShifts.Contains((TimeOnly.FromDateTime(x.StartsAt), TimeOnly.FromDateTime(x.EndsAt)))).ToArray();
            decimal? PhysicalHours(ClassDayStatus status)
            {
                var matching = known.Where(x => x.DayStatus == status).ToArray();
                return matching.Length == 0 && rows.Any(x => x.DayStatus == status) ? null :
                    OccupancyIndicators.UnionHours(matching.Select(x => new RoomOccupation { StartsAt = x.StartsAt, EndsAt = x.EndsAt }));
            }
            decimal? PlannedHours(bool ead)
            {
                var matching = planned.Where(x => x.IsEad == ead).ToArray();
                return matching.Any(x => x.Hours is null) ? null : matching.Sum(x => x.Hours ?? 0);
            }
            Row(sheet, [semester.Name, teacher.Id, teacher.DisplayName, PlannedHours(false), PlannedHours(true),
                confirmed.Where(x => !x.IsEad).Sum(x => x.Hours), confirmed.Where(x => x.IsEad).Sum(x => x.Hours),
                PhysicalHours(ClassDayStatus.Letivo), PhysicalHours(ClassDayStatus.Ead), rows.Length - known.Length,
                planned.Count(x => x.Hours is null)]);
        }
        Row(book.Worksheet("Informações"), ["Carga docente", "CH planejada considera propostas não rejeitadas nem retiradas. CH publicada usa encontros pedagógicos registrados, inclusive EAD sem sala. Horas físicas confirmadas unem os horários conhecidos por instrutor efetivo, excluindo cancelamentos, bloqueios e dias não letivos; não representam comprovante de frequência."]);
    }

    private async Task<bool> Classes(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        if (filters.SemesterId is not int semesterId) throw new ReportRequestException("Selecione um semestre.");
        var semester = await db.Semesters.AsNoTracking().SingleOrDefaultAsync(x => x.Id == semesterId, ct)
            ?? throw new ReportRequestException("Semestre não encontrado.");
        var classes = await db.Classes.AsNoTracking().Where(x => x.SemesterId == semesterId)
            .Include(x => x.Course).Include(x => x.CourseModule).Include(x => x.Shift)
            .OrderBy(x => x.Name).Take(MaxRows + 1).ToListAsync(ct);
        Limit(classes.Count);
        var semesterSheet = Sheet(book, "Semestres", ["Semestre", "Início", "Fim", "Turmas", "Alunos cadastrados"]);
        Row(semesterSheet, [semester.Name, semester.StartDate, semester.EndDate, classes.Count, classes.Sum(x => x.Students)]);
        var classSheet = Sheet(book, "Turmas", ["Código da turma", "Turma", "Semestre", "Código curso", "Curso", "Ordem módulo", "Módulo", "Turno", "Alunos"]);
        foreach (var group in classes)
            Row(classSheet, [group.Code, group.Name, semester.Name, group.Course?.Code, group.Course?.Name,
                group.CourseModule?.Order, group.CourseModule?.Name, group.Shift?.Name, group.Students]);
        var offerings = await db.ClassUnitOfferings.AsNoTracking().Where(x => x.ClassGroup.SemesterId == semesterId)
            .OrderBy(x => x.ClassGroup.Name).ThenBy(x => x.CurricularUnit.Code)
            .Select(x => new { x.ClassGroupId, x.CurricularUnit.Code, x.CurricularUnit.Name, x.CurricularUnit.PlannedHours,
                x.CurricularUnit.CourseModuleId, Module = x.CurricularUnit.CourseModule.Name, x.DeliveryMode, x.EadScheduleMode,
                TeacherId = db.Assignments.Where(a => a.ClassGroupId == x.ClassGroupId && a.CurricularUnitId == x.CurricularUnitId && a.EndedAtUtc == null)
                    .OrderBy(a => a.Id).Select(a => a.TeacherId).FirstOrDefault() ?? x.TeacherId })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(offerings.Count);
        var teacherIds = offerings.Select(x => x.TeacherId).OfType<string>().Distinct().ToArray();
        var teachers = await db.Users.AsNoTracking().Where(x => teacherIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName, ct);
        var classById = classes.ToDictionary(x => x.Id);
        var unitSheet = Sheet(book, "UCs ofertadas", ["Código da turma", "Turma", "Módulo da UC", "Código UC", "UC", "Modalidade", "Horário EAD", "CH prevista (h)", "Instrutor responsável", "Vínculo curricular"]);
        foreach (var item in offerings)
        {
            var group = classById[item.ClassGroupId];
            Row(unitSheet, [group.Code, group.Name, item.Module, item.Code, item.Name, item.DeliveryMode.ToString(),
                item.EadScheduleMode?.ToString(), item.PlannedHours, item.TeacherId is null ? null : teachers.GetValueOrDefault(item.TeacherId),
                group.CourseModuleId is null ? "Turma sem módulo vinculado" : group.CourseModuleId == item.CourseModuleId ? "Atual" : "Anterior"]);
        }
        var assignments = await db.Assignments.AsNoTracking().Where(x => x.ClassGroup.SemesterId == semesterId && x.EndedAtUtc == null)
            .OrderBy(x => x.ClassGroup.Name).ThenBy(x => x.DisciplineName)
            .Select(x => new { x.ClassGroup.Code, Class = x.ClassGroup.Name, x.DisciplineName, UC = x.CurricularUnit == null ? null : x.CurricularUnit.Name,
                Teacher = x.Teacher.DisplayName, Shift = x.PreferredShift == null ? null : x.PreferredShift.Name, x.Weekday })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(assignments.Count);
        var assignmentSheet = Sheet(book, "Atribuições ativas", ["Código da turma", "Turma", "UC ou atividade", "Instrutor", "Turno preferencial", "Dia da semana"]);
        foreach (var item in assignments)
            Row(assignmentSheet, [item.Code, item.Class, item.UC ?? item.DisciplineName, item.Teacher, item.Shift,
                item.Weekday is int day ? DayName((DayOfWeek)day) : null]);
        return true;
    }

    private async Task<bool> Catalog(XLWorkbook book, CancellationToken ct)
    {
        var courses = await db.Courses.AsNoTracking().OrderBy(x => x.Code).Take(MaxRows + 1)
            .Select(x => new { x.Code, x.Name, x.Active }).ToListAsync(ct);
        Limit(courses.Count);
        var courseSheet = Sheet(book, "Cursos", ["Código", "Curso", "Ativo"]);
        foreach (var x in courses) Row(courseSheet, [x.Code, x.Name, x.Active]);
        var modules = await db.CourseModules.AsNoTracking().OrderBy(x => x.Course.Code).ThenBy(x => x.Order)
            .Take(MaxRows + 1).Select(x => new { Course = x.Course.Code, x.Order, x.Name }).ToListAsync(ct);
        Limit(modules.Count);
        var moduleSheet = Sheet(book, "Módulos", ["Código curso", "Ordem", "Módulo"]);
        foreach (var x in modules) Row(moduleSheet, [x.Course, x.Order, x.Name]);
        var units = await db.CurricularUnits.AsNoTracking().OrderBy(x => x.CourseModule.Course.Code)
            .ThenBy(x => x.CourseModule.Order).ThenBy(x => x.Code).Take(MaxRows + 1)
            .Select(x => new { Course = x.CourseModule.Course.Code, ModuleOrder = x.CourseModule.Order,
                Module = x.CourseModule.Name, x.Code, x.Name, x.PlannedHours }).ToListAsync(ct);
        Limit(units.Count);
        var unitSheet = Sheet(book, "UCs", ["Código curso", "Ordem módulo", "Módulo", "Código UC", "UC", "CH prevista"]);
        foreach (var x in units) Row(unitSheet, [x.Course, x.ModuleOrder, x.Module, x.Code, x.Name, x.PlannedHours]);
        var rows = await db.CurricularCapabilities.AsNoTracking()
            .OrderBy(x => x.CurricularUnit.CourseModule.Course.Code)
            .ThenBy(x => x.CurricularUnit.CourseModule.Order).ThenBy(x => x.CurricularUnit.Code).ThenBy(x => x.Order)
            .Select(x => new { Course = x.CurricularUnit.CourseModule.Course.Code,
                CourseName = x.CurricularUnit.CourseModule.Course.Name, Module = x.CurricularUnit.CourseModule.Name,
                ModuleOrder = x.CurricularUnit.CourseModule.Order, UnitCode = x.CurricularUnit.Code,
                Unit = x.CurricularUnit.Name, UnitHours = x.CurricularUnit.PlannedHours,
                Capability = x.Description, x.Contents, x.RequiredHours, CapabilityOrder = x.Order })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(rows.Count);
        var sheet = Sheet(book, "Capacidades", ["Código curso", "Curso", "Ordem módulo", "Módulo", "Código UC", "UC", "CH prevista UC", "Ordem capacidade", "Capacidade", "Conteúdos", "CH capacidade"]);
        foreach (var x in rows) Row(sheet, [x.Course, x.CourseName, x.ModuleOrder, x.Module, x.UnitCode, x.Unit,
            x.UnitHours, x.CapabilityOrder, x.Capability, x.Contents, x.RequiredHours]);
        await WriteCatalogRequirements(book, ct);
        return courses.Count > 0 || modules.Count > 0 || units.Count > 0 || rows.Count > 0;
    }

    private async Task WriteCatalogRequirements(XLWorkbook book, CancellationToken ct)
    {
        var unitResources = await db.CurricularUnitResourceRequirements.AsNoTracking()
            .OrderBy(x => x.CurricularUnit.CourseModule.Course.Code).ThenBy(x => x.CurricularUnit.CourseModule.Order).ThenBy(x => x.CurricularUnit.Code)
            .Select(x => new { Course = x.CurricularUnit.CourseModule.Course.Code, Module = x.CurricularUnit.CourseModule.Order,
                UnitCode = x.CurricularUnit.Code, Unit = x.CurricularUnit.Name, Resource = x.ResourceCatalogItem.Name,
                x.ResourceCatalogItem.Category, x.Quantity }).Take(MaxRows + 1).ToListAsync(ct);
        Limit(unitResources.Count);
        var unitSheet = Sheet(book, "Recursos das UCs", ["Código curso", "Ordem módulo", "Código UC", "UC", "Recurso", "Categoria", "Quantidade necessária"]);
        foreach (var x in unitResources) Row(unitSheet, [x.Course, x.Module, x.UnitCode, x.Unit, x.Resource, x.Category, x.Quantity]);

        var requirements = await db.CapabilityEnvironmentRequirements.AsNoTracking()
            .OrderBy(x => x.CurricularCapability.CurricularUnit.CourseModule.Course.Code).ThenBy(x => x.CurricularCapability.Order)
            .Select(x => new { Course = x.CurricularCapability.CurricularUnit.CourseModule.Course.Code,
                Module = x.CurricularCapability.CurricularUnit.CourseModule.Order, UnitCode = x.CurricularCapability.CurricularUnit.Code,
                Unit = x.CurricularCapability.CurricularUnit.Name, x.CurricularCapabilityId, Capability = x.CurricularCapability.Description,
                x.RoomKind, x.RequiresProjector, x.RequiredComputers, x.MinRamGb, x.ComputersCritical, x.StudentsPerComputer })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(requirements.Count);
        var technical = Sheet(book, "Requisitos técnicos", ["Código curso", "Ordem módulo", "Código UC", "UC", "ID capacidade", "Capacidade", "Tipo de ambiente", "Projetor exigido", "Computadores necessários", "RAM mínima (GB)", "Computadores críticos", "Alunos por computador"]);
        foreach (var x in requirements) Row(technical, [x.Course, x.Module, x.UnitCode, x.Unit, x.CurricularCapabilityId, x.Capability,
            x.RoomKind?.ToString(), x.RequiresProjector, x.RequiredComputers, x.MinRamGb, x.ComputersCritical, x.StudentsPerComputer]);

        var resources = await db.CapabilityResourceRequirements.AsNoTracking()
            .OrderBy(x => x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Course.Code)
            .ThenBy(x => x.CurricularCapabilityId).ThenBy(x => x.Name)
            .Select(x => new { Course = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Course.Code,
                Module = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Order,
                UnitCode = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.Code, Unit = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.Name,
                x.CurricularCapabilityId, Capability = x.EnvironmentRequirement.CurricularCapability.Description,
                Resource = x.ResourceCatalogItem == null ? x.Name : x.ResourceCatalogItem.Name,
                Category = x.ResourceCatalogItem == null ? x.Type : x.ResourceCatalogItem.Category, x.Quantity, x.Critical })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(resources.Count);
        var resourceSheet = Sheet(book, "Recursos das capacidades", ["Código curso", "Ordem módulo", "Código UC", "UC", "ID capacidade", "Capacidade", "Recurso", "Categoria", "Quantidade necessária", "Crítico"]);
        foreach (var x in resources) Row(resourceSheet, [x.Course, x.Module, x.UnitCode, x.Unit, x.CurricularCapabilityId, x.Capability,
            x.Resource, x.Category, x.Quantity, x.Critical]);

        var software = await db.CapabilitySoftwareRequirements.AsNoTracking()
            .OrderBy(x => x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Course.Code)
            .ThenBy(x => x.CurricularCapabilityId).ThenBy(x => x.Software.Name)
            .Select(x => new { Course = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Course.Code,
                Module = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.CourseModule.Order,
                UnitCode = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.Code, Unit = x.EnvironmentRequirement.CurricularCapability.CurricularUnit.Name,
                x.CurricularCapabilityId, Capability = x.EnvironmentRequirement.CurricularCapability.Description,
                x.SoftwareId, Software = x.Software.Name, x.RequiredLicenses, x.Critical })
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(software.Count);
        var softwareSheet = Sheet(book, "Softwares exigidos", ["Código curso", "Ordem módulo", "Código UC", "UC", "ID capacidade", "Capacidade", "ID software", "Software", "Licenças necessárias", "Crítico"]);
        foreach (var x in software) Row(softwareSheet, [x.Course, x.Module, x.UnitCode, x.Unit, x.CurricularCapabilityId, x.Capability,
            x.SoftwareId, x.Software, x.RequiredLicenses, x.Critical]);
    }

    private async Task<bool> Occupations(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        if (filters.SemesterId is int semesterId)
        {
            var semester = await db.Semesters.AsNoTracking().FirstOrDefaultAsync(x => x.Id == semesterId, ct);
            if (semester is null) throw new ReportRequestException("Semestre não encontrado.");
            filters = filters with { From = semester.StartDate, To = semester.EndDate, SemesterId = null };
        }
        var (from, to) = DateRange(filters);
        var query = OccupancyIndicators.EffectiveOccupations(db).Where(x => x.StartsAt >= from && x.StartsAt < to);
        if (filters.RoomId is int roomId) query = query.Where(x => x.RoomId == roomId);
        var shifts = await db.Shifts.AsNoTracking().ToDictionaryAsync(x => x.Id, ct);
        if (filters.ShiftId is int shiftId)
        {
            if (!shifts.TryGetValue(shiftId, out var selectedShift))
                throw new ReportRequestException("Turno não encontrado.");
            var startsAt = selectedShift.StartsAt.ToTimeSpan();
            var endsAt = selectedShift.EndsAt.ToTimeSpan();
            query = query.Where(x => x.StartsAt.TimeOfDay == startsAt && x.EndsAt.TimeOfDay == endsAt);
        }
        var items = await query.Include(x => x.Room).OrderBy(x => x.StartsAt)
            .Take(MaxRows + 1).ToListAsync(ct);
        Limit(items.Count);
        var occupationIds = items.Select(x => x.Id).ToArray();
        var loanRows = await db.Loans.AsNoTracking()
            .Where(x => occupationIds.Contains(x.RoomOccupationId) && x.Status == LoanStatus.Aprovado)
            .OrderByDescending(x => x.ApprovedAtUtc).ThenByDescending(x => x.Id)
            .Select(x => new { x.RoomOccupationId, x.BookingRequestId, x.Borrower.DisplayName }).ToListAsync(ct);
        var loans = loanRows.GroupBy(x => x.RoomOccupationId).ToDictionary(x => x.Key, x => x.First());
        var teacherIds = items.Where(x => x.TeacherId != null).Select(x => x.TeacherId!).Distinct().ToArray();
        var bookingIds = items.Select(x => x.BookingRequestId).OfType<int>()
            .Concat(loans.Values.Select(x => x.BookingRequestId)).Distinct().ToArray();
        var weeklyIds = items.Where(x => x.WeeklyClassId != null).Select(x => x.WeeklyClassId!.Value).Distinct().ToArray();
        var meetingIds = items.Select(x => x.ScheduleUnitMeetingId).OfType<int>().Distinct().ToArray();
        var proposalIds = items.Select(x => x.PlanProposalId).OfType<int>().Distinct().ToArray();
        var bookings = await db.Bookings.AsNoTracking().Where(x => bookingIds.Contains(x.Id))
            .Select(x => new { x.Id, x.TeacherId, x.ClassGroupId,
                Unit = x.CurricularUnit == null ? null : x.CurricularUnit.Name,
                Capability = x.CurricularCapability == null ? null : x.CurricularCapability.Description })
            .ToDictionaryAsync(x => x.Id, ct);
        var weekly = await db.WeeklyClasses.AsNoTracking().Where(x => weeklyIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Assignment.TeacherId, x.Assignment.ClassGroupId,
                Unit = x.Assignment.CurricularUnit == null ? null : x.Assignment.CurricularUnit.Name })
            .ToDictionaryAsync(x => x.Id, ct);
        var meetings = await db.ScheduleUnitMeetings.AsNoTracking().Where(x => meetingIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Plan.TeacherId, x.Plan.ClassGroupId, Unit = x.Plan.Offering.CurricularUnit.Name })
            .ToDictionaryAsync(x => x.Id, ct);
        var proposals = await db.PlanProposals.AsNoTracking().Where(x => proposalIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Assignment.TeacherId, x.Assignment.ClassGroupId,
                Unit = x.Assignment.CurricularUnit == null ? null : x.Assignment.CurricularUnit.Name,
                Capability = x.LocalCapabilityDescription ?? (x.CurricularCapability == null ? null : x.CurricularCapability.Description) })
            .ToDictionaryAsync(x => x.Id, ct);
        var resolvedTeacherIds = teacherIds.Concat(bookings.Values.Select(x => x.TeacherId))
            .Concat(weekly.Values.Select(x => x.TeacherId))
            .Concat(meetings.Values.Select(x => x.TeacherId).OfType<string>())
            .Concat(proposals.Values.Select(x => x.TeacherId)).Distinct().ToArray();
        var teachers = await db.Users.AsNoTracking().Where(x => resolvedTeacherIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, x => x.DisplayName, ct);
        var classIds = items.Where(x => x.ClassGroupId != null).Select(x => x.ClassGroupId!.Value)
            .Concat(bookings.Values.Where(x => x.ClassGroupId != null).Select(x => x.ClassGroupId!.Value))
            .Concat(weekly.Values.Select(x => x.ClassGroupId))
            .Concat(meetings.Values.Select(x => x.ClassGroupId))
            .Concat(proposals.Values.Select(x => x.ClassGroupId)).Distinct().ToArray();
        var classes = await db.Classes.AsNoTracking().Where(x => classIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Name, Course = x.Course == null ? null : x.Course.Name })
            .ToDictionaryAsync(x => x.Id, ct);
        var sheet = Sheet(book, "Ocupações", ["Data", "Dia", "Turno", "Início", "Fim", "Código ambiente", "Ambiente", "Instrutor", "Turma", "Curso", "UC", "Capacidade", "Tipo", "Situação"]);
        foreach (var x in items)
        {
            var date = DateOnly.FromDateTime(x.StartsAt);
            var matchingShifts = shifts.Values.Where(s => s.StartsAt <= TimeOnly.FromDateTime(x.StartsAt) && s.EndsAt >= TimeOnly.FromDateTime(x.EndsAt)).ToArray();
            var shift = matchingShifts.Length == 1 ? matchingShifts[0].Name : "Turno não identificado";
            var loan = loans.GetValueOrDefault(x.Id);
            var booking = bookings.GetValueOrDefault(loan?.BookingRequestId ?? x.BookingRequestId ?? -1);
            var weeklyClass = loan is null ? weekly.GetValueOrDefault(x.WeeklyClassId ?? -1) : null;
            var meeting = loan is null ? meetings.GetValueOrDefault(x.ScheduleUnitMeetingId ?? -1) : null;
            var proposal = loan is null ? proposals.GetValueOrDefault(x.PlanProposalId ?? -1) : null;
            var teacherId = booking?.TeacherId ?? weeklyClass?.TeacherId ?? meeting?.TeacherId ?? proposal?.TeacherId ?? x.TeacherId;
            var classId = loan is not null ? booking?.ClassGroupId :
                booking?.ClassGroupId ?? weeklyClass?.ClassGroupId ?? meeting?.ClassGroupId ?? proposal?.ClassGroupId ?? x.ClassGroupId;
            var classGroup = classId is int id ? classes.GetValueOrDefault(id) : null;
            Row(sheet, [date, DayName(date.DayOfWeek), shift,
                TimeOnly.FromDateTime(x.StartsAt), TimeOnly.FromDateTime(x.EndsAt), x.Room.Code, x.Room.Name,
                loan?.DisplayName ?? (teacherId is not null ? teachers.GetValueOrDefault(teacherId) : null),
                classGroup?.Name, classGroup?.Course, booking?.Unit ?? weeklyClass?.Unit ?? meeting?.Unit ?? proposal?.Unit,
                booking?.Capability ?? proposal?.Capability,
                x.Kind.ToString(), x.DayStatus.ToString()]);
        }
        return items.Count > 0;
    }

    private async Task<bool> Planning(XLWorkbook book, ReportFilters filters, CancellationToken ct)
    {
        if (filters.SemesterId is not int semesterId) throw new ReportRequestException("Selecione um semestre.");
        var query = db.PlanProposals.AsNoTracking().Where(x => x.SemesterPlan.SemesterId == semesterId);
        if (filters.RoomId is int roomId) query = query.Where(x => x.RoomId == roomId);
        if (!string.IsNullOrWhiteSpace(filters.Status) && Enum.TryParse<PlanProposalStatus>(filters.Status, true, out var status))
            query = query.Where(x => x.Status == status);
        var rows = await query.OrderBy(x => x.StartDate).ThenBy(x => x.Id).Take(MaxRows + 1)
            .Select(x => new { Semester = x.SemesterPlan.Semester.Name,
                Teacher = x.Assignment.Teacher.DisplayName, Class = x.Assignment.ClassGroup.Name,
                Course = x.Assignment.ClassGroup.Course!.Name, UC = x.Assignment.CurricularUnit!.Name,
                Module = x.Assignment.CurricularUnit == null ? null : x.Assignment.CurricularUnit.CourseModule.Name,
                UnitHours = x.Assignment.CurricularUnit == null ? null : x.Assignment.CurricularUnit.PlannedHours,
                Capability = x.LocalCapabilityDescription ?? (x.CurricularCapability == null ? null : x.CurricularCapability.Description),
                CapabilityHours = x.CurricularCapability == null ? (decimal?)null : x.CurricularCapability.RequiredHours,
                Contents = x.CurricularCapability == null ? null : x.CurricularCapability.Contents,
                Room = x.Room == null ? (x.IsEad ? "EAD" : "Sem ambiente") : x.Room.Name,
                Shift = x.Shift.Name, x.StartDate, x.EndDate, x.Status, x.WorkloadHours, x.WeekdaysMask,
                Students = x.PlannedStudents ?? x.Assignment.ClassGroup.Students, x.DecidedAtUtc, x.RejectionReason, x.SemesterPlan.Published })
            .ToListAsync(ct);
        Limit(rows.Count);
        var sheet = Sheet(book, "Planejamento", ["Semestre", "Instrutor", "Turma", "Curso", "UC", "Capacidade",
            "Ambiente proposto", "Turno", "Início", "Fim", "Estado da proposta", "Decidida em (UTC)", "Motivo rejeição",
            "Plano publicado", "Módulo", "CH da UC (h)", "CH da capacidade (h)", "CH planejada (h)", "Conteúdos",
            "Alunos", "Dias da semana"]);
        foreach (var x in rows) Row(sheet, [x.Semester, x.Teacher, x.Class, x.Course, x.UC, x.Capability,
            x.Room, x.Shift, x.StartDate, x.EndDate, x.Status.ToString(), x.DecidedAtUtc, x.RejectionReason, x.Published,
            x.Module, x.UnitHours, x.CapabilityHours, x.WorkloadHours ?? x.CapabilityHours, x.Contents, x.Students,
            x.WeekdaysMask is int days ? Weekdays(days) : null]);
        return rows.Count > 0;
    }

    private async Task<bool> Indicators(XLWorkbook book, ReportFilters filters, IReadOnlyDictionary<int, string> semesters, CancellationToken ct)
    {
        if (filters.SemesterId is not int semesterId) throw new ReportRequestException("Selecione um semestre.");
        var result = await OccupancyIndicators.ForSemester(db, semesterId, filters.RoomId, Thresholds());
        if (result is null) throw new ReportRequestException("Semestre não encontrado.");
        Limit(result.Rooms.Count);
        Limit(result.Rooms.Sum(x => x.Shifts.Count));
        var sheet = Sheet(book, "Resumo", ["Semestre", "De", "Até", "Ambientes analisados", "Capacidade (h)", "Ocupadas físicas (h)",
            "Ocupadas na oferta (h)", "Disponíveis (h)", "Utilização (%)", "Ambientes sem capacidade comprovada", "Conflitos",
            "Classificação", "Avisos", "Dias-ambiente ocupados na oferta", "Dias-ambiente livres", "Turnos livres"]);
        Row(sheet, [semesters.GetValueOrDefault(semesterId), result.From, result.To, result.Rooms.Count, result.CapacityHours,
            result.PhysicalOccupiedHours, result.OccupiedWithinCapacityHours, result.AvailableHours,
            result.OccupancyPercent, result.RoomsWithUnknownCapacity, result.ConflictPairs, ClassificationLabel(result.Classification),
            string.Join("; ", result.Warnings), result.OccupiedEligibleRoomDays, result.UnoccupiedRoomDays, result.UnoccupiedSlots]);
        var rooms = Sheet(book, "Ambientes", ["Código", "Ambiente", "Tipo", "Capacidade (h)", "Ocupadas físicas (h)",
            "Ocupadas na oferta (h)", "Disponíveis (h)", "Utilização (%)", "Dias com ocupação", "Turnos ocupados",
            "Classificação", "Conflitos", "Fora da oferta (h)", "Avisos", "Dias ocupados na oferta", "Dias livres na oferta", "Turnos livres"]);
        var shifts = Sheet(book, "Turnos", ["Código", "Ambiente", "Turno", "Capacidade (h)", "Ocupadas físicas (h)",
            "Disponíveis (h)", "Utilização (%)", "Turnos ocupados", "Turnos livres", "Classificação", "Avisos"]);
        var roomIds = result.Rooms.Select(x => x.RoomId).ToArray();
        var codes = await db.Rooms.AsNoTracking().Where(x => roomIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, x => x.Code, ct);
        foreach (var x in result.Rooms.OrderByDescending(x => x.OccupancyPercent).ThenBy(x => x.RoomName))
        {
            var code = codes.GetValueOrDefault(x.RoomId);
            Row(rooms, [code, x.RoomName, x.Kind.ToString(), x.CapacityHours, x.PhysicalOccupiedHours,
                x.OccupiedWithinCapacityHours, x.AvailableHours, x.OccupancyPercent, x.DaysWithOccupations, x.OccupiedSlots,
                ClassificationLabel(x.Classification), x.ConflictPairs, x.OutsideCapacityHours, string.Join("; ", x.Warnings),
                x.OccupiedEligibleDays, x.UnoccupiedDays, x.UnoccupiedSlots]);
            foreach (var shift in x.Shifts)
                Row(shifts, [code, x.RoomName, shift.ShiftName, shift.CapacityHours, shift.OccupiedHours,
                    shift.AvailableHours, shift.OccupancyPercent, shift.OccupiedSlots, shift.UnoccupiedSlots,
                    ClassificationLabel(shift.Classification), string.Join("; ", shift.Warnings)]);
        }
        FormatPercent(sheet, 9);
        FormatPercent(rooms, 8);
        FormatPercent(shifts, 7);
        return result.Rooms.Count > 0;
    }

    private async Task<bool> Comparison(XLWorkbook book, ReportFilters filters, IReadOnlyDictionary<int, string> semesters, CancellationToken ct)
    {
        if (filters.SemesterId is not int firstId || filters.SecondSemesterId is not int secondId || firstId == secondId)
            throw new ReportRequestException("Selecione dois semestres distintos.");
        var first = await OccupancyIndicators.ForSemester(db, firstId, filters.RoomId, Thresholds());
        var second = await OccupancyIndicators.ForSemester(db, secondId, filters.RoomId, Thresholds());
        if (first is null || second is null) throw new ReportRequestException("Semestre não encontrado.");
        var sheet = Sheet(book, "Comparação", ["Semestre", "De", "Até", "Ambientes", "Capacidade (h)", "Ocupadas físicas (h)",
            "Disponíveis (h)", "Utilização (%)", "Classificação", "Ambientes sem capacidade comprovada", "Ocupadas na oferta (h)"]);
        foreach (var x in new[] { first, second }) Row(sheet, [semesters.GetValueOrDefault(x.SemesterId), x.From, x.To, x.Rooms.Count,
            x.CapacityHours, x.PhysicalOccupiedHours, x.AvailableHours, x.OccupancyPercent,
            ClassificationLabel(x.Classification), x.RoomsWithUnknownCapacity, x.OccupiedWithinCapacityHours]);
        var diff = first.OccupancyPercent is decimal a && second.OccupancyPercent is decimal b ? b - a : (decimal?)null;
        var summary = Sheet(book, "Variação", ["Variação em pontos percentuais", "Calculável"]);
        Row(summary, [diff, diff.HasValue ? "Sim" : "Não: denominador desconhecido"]);
        var firstRooms = first.Rooms.ToDictionary(x => x.RoomId);
        var secondRooms = second.Rooms.ToDictionary(x => x.RoomId);
        var roomIds = firstRooms.Keys.Union(secondRooms.Keys).ToArray();
        Limit(roomIds.Length);
        var codes = await db.Rooms.AsNoTracking().Where(x => roomIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Code, ct);
        var firstName = semesters.GetValueOrDefault(firstId) ?? "Primeiro semestre";
        var secondName = semesters.GetValueOrDefault(secondId) ?? "Segundo semestre";
        var details = Sheet(book, "Comparação por ambiente", ["Código ambiente", "Ambiente", $"Capacidade {firstName} (h)",
            $"Ocupadas físicas {firstName} (h)", $"Disponíveis {firstName} (h)", $"Utilização {firstName} (%)", $"Classificação {firstName}",
            $"Capacidade {secondName} (h)", $"Ocupadas físicas {secondName} (h)", $"Disponíveis {secondName} (h)",
            $"Utilização {secondName} (%)", $"Classificação {secondName}", "Variação em pontos percentuais"]);
        foreach (var id in roomIds.OrderBy(id => firstRooms.GetValueOrDefault(id)?.RoomName ?? secondRooms[id].RoomName))
        {
            var aRoom = firstRooms.GetValueOrDefault(id);
            var bRoom = secondRooms.GetValueOrDefault(id);
            var roomDiff = aRoom?.OccupancyPercent is decimal aRate && bRoom?.OccupancyPercent is decimal bRate ? bRate - aRate : (decimal?)null;
            Row(details, [codes.GetValueOrDefault(id), aRoom?.RoomName ?? bRoom?.RoomName, aRoom?.CapacityHours, aRoom?.PhysicalOccupiedHours, aRoom?.AvailableHours,
                aRoom?.OccupancyPercent, aRoom is null ? null : ClassificationLabel(aRoom.Classification), bRoom?.CapacityHours, bRoom?.PhysicalOccupiedHours,
                bRoom?.AvailableHours, bRoom?.OccupancyPercent, bRoom is null ? null : ClassificationLabel(bRoom.Classification), roomDiff]);
        }
        FormatPercent(sheet, 8);
        FormatPercent(summary, 1, "0.00\" p.p.\"");
        FormatPercent(details, 6);
        FormatPercent(details, 11);
        FormatPercent(details, 13, "0.00\" p.p.\"");
        return first.Rooms.Count > 0 || second.Rooms.Count > 0;
    }

    private IndicatorThresholds Thresholds() => OccupancyIndicators.Thresholds(configuration)
        ?? throw new ReportRequestException("Limites de classificação inválidos na configuração");

    private static (DateTime From, DateTime To) DateRange(ReportFilters filters)
    {
        DateOnly from;
        DateOnly to;
        if (filters.From is not DateOnly start || filters.To is not DateOnly end || end < start || end.DayNumber - start.DayNumber > 370)
            throw new ReportRequestException("Informe um intervalo válido de até 370 dias.");
        from = start; to = end;
        return (from.ToDateTime(TimeOnly.MinValue), to.AddDays(1).ToDateTime(TimeOnly.MinValue));
    }

    private static IXLWorksheet Sheet(XLWorkbook workbook, string name, string[] headers)
    {
        var sheet = workbook.Worksheets.Add(name);
        sheet.Cell(1, 1).Value = "ConectaSENAI · Relatório institucional";
        sheet.Cell(2, 1).Value = $"Gerado em {DateTimeOffset.UtcNow:yyyy-MM-dd HH:mm} UTC";
        for (var i = 0; i < headers.Length; i++) Text(sheet.Cell(4, i + 1), headers[i]);
        sheet.Range(4, 1, 4, headers.Length).Style.Font.Bold = true;
        sheet.Range(4, 1, 4, headers.Length).Style.Fill.BackgroundColor = XLColor.LightSteelBlue;
        sheet.SheetView.FreezeRows(4);
        sheet.Range(4, 1, 4, headers.Length).SetAutoFilter();
        return sheet;
    }

    private static void Information(XLWorkbook workbook, InstitutionalReport report, ReportFilters filters,
        IReadOnlyDictionary<int, string> semesters)
    {
        var sheet = workbook.Worksheets.Add("Informações");
        Row(sheet, ["Relatório", report.ToString()]);
        Row(sheet, ["Gerado em UTC", DateTime.UtcNow]);
        if (filters.SemesterId is int semesterId) Row(sheet, ["Semestre", semesters.GetValueOrDefault(semesterId)]);
        if (filters.SecondSemesterId is int secondId) Row(sheet, ["Segundo semestre", semesters.GetValueOrDefault(secondId)]);
        Row(sheet, ["Ambiente ID", filters.RoomId]);
        Row(sheet, ["Turno ID", filters.ShiftId]);
        Row(sheet, ["Data inicial", filters.From]);
        Row(sheet, ["Data final", filters.To]);
        Row(sheet, ["Situação", filters.Status]);
        Row(sheet, ["Observação", "Células vazias indicam dados desconhecidos ou que não se aplicam."]);
    }

    private static void Row(IXLWorksheet sheet, object?[] values)
    {
        var row = (sheet.LastRowUsed()?.RowNumber() ?? 0) + 1;
        for (var i = 0; i < values.Length; i++)
        {
            var cell = sheet.Cell(row, i + 1);
            switch (values[i])
            {
                case null: cell.Clear(); break;
                case decimal d: cell.Value = (double)d; break;
                case int n: cell.Value = n; break;
                case bool b: cell.Value = b; break;
                case DateOnly date: cell.Value = date.ToDateTime(TimeOnly.MinValue); cell.Style.DateFormat.Format = "dd/mm/yyyy"; break;
                case DateTime dateTime: cell.Value = dateTime; cell.Style.DateFormat.Format = "dd/mm/yyyy hh:mm"; break;
                case TimeOnly time: Text(cell, time.ToString("HH:mm")); break;
                default: Text(cell, Convert.ToString(values[i], System.Globalization.CultureInfo.InvariantCulture) ?? ""); break;
            }
        }
    }

    private static void Text(IXLCell cell, string value)
    {
        cell.Value = value;
    }

    private static void FormatPercent(IXLWorksheet sheet, int column, string format = "0.00\"%\"")
    {
        var last = sheet.LastRowUsed()?.RowNumber() ?? 4;
        if (last >= 5) sheet.Range(5, column, last, column).Style.NumberFormat.Format = format;
    }

    private static void Limit(int count)
    {
        if (count > MaxRows) throw new ReportRequestException("Relatório acima do limite de 10.000 linhas; refine os filtros.");
    }

    private static string Weekdays(int mask) => string.Join(", ", Enumerable.Range(1, 7)
        .Select(day => (DayOfWeek)(day % 7)).Where(day => (mask & (1 << (int)day)) != 0).Select(DayName));

    private static string ClassificationLabel(string classification) => classification switch
    {
        "Bottleneck" => "Gargalo",
        "Opportunity" => "Oportunidade",
        "Intermediate" => "Adequado",
        _ => "Indeterminado"
    };

    private static string DayName(DayOfWeek day) => day switch
    { DayOfWeek.Monday => "Segunda-feira", DayOfWeek.Tuesday => "Terça-feira", DayOfWeek.Wednesday => "Quarta-feira",
      DayOfWeek.Thursday => "Quinta-feira", DayOfWeek.Friday => "Sexta-feira", DayOfWeek.Saturday => "Sábado", _ => "Domingo" };
}

public sealed class ReportRequestException(string message) : Exception(message);
public sealed class ReportEmptyException(string message) : Exception(message);
