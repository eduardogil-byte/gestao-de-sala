using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using SalaGest.Api.Contracts;
using SalaGest.Api.Data;
using SalaGest.Api.Models;

namespace SalaGest.Api.Services;

public enum InstitutionalReport { Ambientes, Docentes, Catalogo, Ocupacoes, Planejamento, Indicadores, Comparacao }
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
            InstitutionalReport.Docentes => await Teachers(workbook, cancellationToken),
            InstitutionalReport.Catalogo => await Catalog(workbook, cancellationToken),
            InstitutionalReport.Ocupacoes => await Occupations(workbook, filters, cancellationToken),
            InstitutionalReport.Planejamento => await Planning(workbook, filters, cancellationToken),
            InstitutionalReport.Indicadores => await Indicators(workbook, filters, semesters, cancellationToken),
            InstitutionalReport.Comparacao => await Comparison(workbook, filters, semesters),
            _ => throw new ReportRequestException("Relatório inválido.")
        };
        if (!created) throw new ReportEmptyException("Não há registros para os filtros selecionados.");
        foreach (var sheet in workbook.Worksheets)
        {
            if (sheet.AutoFilter.Range is { } headers)
                sheet.Range(4, 1, sheet.LastRowUsed()!.RowNumber(), headers.ColumnCount()).SetAutoFilter();
            sheet.Columns().AdjustToContents(8, 50);
        }
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        var stamp = filters.SemesterId is int sem ? $"_semestre-{sem}" : "";
        var safeName = $"SalaGest_{report.ToString().ToLowerInvariant()}{stamp}.xlsx";
        return new GeneratedReport(stream.ToArray(), safeName);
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
        var roomSheet = Sheet(book, "Ambientes", roomHeaders.ToArray());
        foreach (var room in rooms)
        {
            object?[] row = [room.Code, room.Name, room.Kind.ToString(), room.Location, room.Seats, room.Active];
            Row(roomSheet, filters.SemesterId is null ? row : [..row, capacityByRoom.GetValueOrDefault(room.Id)]);
        }
        var resourceSheet = Sheet(book, "Recursos", ["Código do ambiente", "Ambiente", "Recurso", "Categoria", "Quantidade", "Operacionais", "Descrição", "Conservação", "Especificações", "Voltagem", "Garantia até", "Licença até"]);
        foreach (var r in rooms.SelectMany(x => x.Resources.Select(y => (Room: x, Resource: y))))
            Row(resourceSheet, [r.Room.Code, r.Room.Name, r.Resource.Name, r.Resource.Type, r.Resource.Quantity,
                r.Resource.OperationalQuantity, r.Resource.Description, r.Resource.Condition, r.Resource.TechnicalDetails,
                r.Resource.Voltage, r.Resource.WarrantyExpiresOn, r.Resource.LicenseExpiresOn]);
        var computerSheet = Sheet(book, "Computadores", ["Código do ambiente", "Ambiente", "Grupo", "Quantidade", "RAM (GB)", "Categoria", "GPU dedicada", "Processador", "Armazenamento", "Placa de vídeo", "Sistema operacional"]);
        foreach (var r in rooms.SelectMany(x => x.ComputerGroups.Select(y => (Room: x, Group: y))))
            Row(computerSheet, [r.Room.Code, r.Room.Name, r.Group.Description, r.Group.Quantity, r.Group.RamGb,
                r.Group.Tier.ToString(), r.Group.DedicatedGpu, r.Group.Processor, r.Group.Storage, r.Group.GraphicsCard, r.Group.OperatingSystem]);
        var softwareSheet = Sheet(book, "Softwares", ["Código do ambiente", "Ambiente", "Grupo", "Software", "Instalações", "Licenças", "Versão", "Licença até"]);
        foreach (var r in rooms.SelectMany(x => x.ComputerGroups.SelectMany(g => g.Software.Select(s => (Room: x, Group: g, Link: s)))))
            Row(softwareSheet, [r.Room.Code, r.Room.Name, r.Group.Description, r.Link.Software.Name,
                r.Link.InstalledQuantity, r.Link.LicenseQuantity, r.Link.Version, r.Link.LicenseExpiresOn]);
        return rooms.Count > 0;
    }

    private async Task<bool> Teachers(XLWorkbook book, CancellationToken ct)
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
        return teachers.Count > 0;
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
        return courses.Count > 0 || modules.Count > 0 || units.Count > 0 || rows.Count > 0;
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
                x.Assignment.ClassGroup.Students, x.DecidedAtUtc, x.RejectionReason, x.SemesterPlan.Published })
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

    private async Task<bool> Comparison(XLWorkbook book, ReportFilters filters, IReadOnlyDictionary<int, string> semesters)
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
        FormatPercent(sheet, 8);
        FormatPercent(summary, 1, "0.00\" p.p.\"");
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
        sheet.Cell(1, 1).Value = "SalaGest · Relatório institucional";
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
