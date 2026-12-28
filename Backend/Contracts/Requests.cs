using SalaGest.Api.Models;

namespace SalaGest.Api.Contracts;

public record RegisterTeacher(string Name, string Email, string? Password = null,
    string? RegistrationNumber = null, string Role = "Professor");
public record UpdateTeacher(string Name, string Email, string? RegistrationNumber);
public record TeacherWorkloadLimitsInput(decimal? WeeklyHours, decimal? SemesterHours);
public record UpdateAccount(string Name, string Email, string? RegistrationNumber, string Role,
    TeacherWorkloadLimitsInput? WorkloadLimits = null);
public record LoginRequest(string Email, string Password);
public record SoftwareCreate(string Name);
public record GroupSoftwareInput(int SoftwareId, int InstalledQuantity);
public record ComputerGroupInput(string Description, int Quantity, int RamGb, HardwareTier Tier,
    bool DedicatedGpu, List<GroupSoftwareInput> Software, int? Id = null);
public record RoomInput(string Name, string Location, RoomKind Kind, int Seats, int? Desks,
    bool HasProjector, bool HasTeacherComputer, bool HasInternet, bool Active,
    List<ComputerGroupInput> ComputerGroups, string? Purpose = null, string? Code = null,
    RoomInventoryInput? Inventory = null, RoomOperatingShiftSelection? OperatingShifts = null);
public record RoomOperatingShiftSelection(int SemesterId, List<OperatingShiftInput>? Shifts);
public record ShiftInput(string Name, TimeOnly StartsAt, TimeOnly EndsAt);
public record ShiftPedagogicalHoursInput(decimal Hours);
public record ScheduleMeetingAdjustmentInput(int? MeetingId, DateOnly Date, int ShiftId, int? RoomId);
public record SemesterCreate(string Name, DateOnly StartDate, DateOnly EndDate);
public record ClassCreate(int SemesterId, string Name, int Students, int? CourseId = null, string? Code = null,
    int? ShiftId = null, int? CourseModuleId = null, List<ClassUnitOfferingInput>? UnitOfferings = null);
public record ClassUnitOfferingInput(int CurricularUnitId, UnitDeliveryMode DeliveryMode,
    EadScheduleMode? EadScheduleMode = null);
public record ClassUnitTeacherInput(string TeacherId);
public record ClassUnitTeachersInput(string TeacherId, int[] UnitIds);
public record ClassUpdate(string Name, string? Code, int? ShiftId = null,
    int? CourseId = null, int? CourseModuleId = null, bool CurriculumChangeConfirmed = false,
    bool ShiftChangeConfirmed = false, string? ShiftPreviewToken = null, int? Students = null);
public record ClassCourseInput(int CourseId);
public record ClassContinuationTeacher(int CurricularUnitId, string TeacherId);
public record ClassContinuationCreate(int SemesterId, int CourseModuleId, int ShiftId,
    List<ClassContinuationTeacher>? Teachers = null);
public record AvailabilityInput(int Weekday, int ShiftId);
public record AssignmentCreate(int ClassGroupId, string TeacherId, string? DisciplineName = null,
    int MeetingsPerWeek = 1, int? PreferredShiftId = null, bool NeedsProjector = false,
    bool NeedsTeacherComputer = false, bool NeedsStudentComputers = false,
    HardwareTier MinTier = HardwareTier.Basico, List<int>? SoftwareIds = null,
    string? LessonPlanLink = null, int MinRamGb = 0, bool NeedsDedicatedGpu = false,
    int? CurricularUnitId = null, int? Weekday = null);
public record BookingCreate(int? ClassGroupId, DateTime StartsAt, DateTime EndsAt, int Students,
    bool NeedsProjector, bool NeedsTeacherComputer, bool NeedsStudentComputers,
    HardwareTier MinTier, List<int> SoftwareIds, string Reason, string? LessonPlanLink,
    BookingRecurrence Recurrence = BookingRecurrence.Nenhuma, DateOnly? RepeatUntil = null,
    int MinRamGb = 0, bool NeedsDedicatedGpu = false, int WeekdaysMask = 0,
    int StudentsPerComputer = 1, int? RecurringEadWeekday = null,
    int? CurricularUnitId = null, int? CurricularCapabilityId = null, string? TeacherId = null,
    bool TurnExceptionConfirmed = false, bool? NoSpecialRequirements = null,
    List<BookingResourceInput>? Resources = null, ActivityRequirements? RequirementOverrides = null);
public record BookingResourceInput(int ResourceCatalogItemId, int Quantity);
public record BookingUpdate(BookingCreate Booking, string Version);
public record BookingReplacement(int OccupationId, int RoomId);
public record ConfirmBooking(int RoomId, bool ConfirmPartial = false, bool ReplaceOwnClassBooking = false,
    List<DateOnly>? ExpectedAvailableDates = null, List<string>? AcceptedTechnicalReasons = null,
    List<BookingReplacement>? ExpectedReplacements = null);
public record DayStatusChange(ClassDayStatus Status);
public record MoveOccupation(int RoomId, bool NotifyTeachers = true, List<int>? ConsecutiveOccupationIds = null,
    List<string>? AcceptedTechnicalReasons = null);
public record LoanOffer(List<int> RoomOccupationIds, string BorrowerId, string Reason);
public record LoanFinish(OwnerClassDisposition Disposition, int? ReplacementRoomId = null);
public record ApproveBooking(int RoomId);
public record LoanCreate(int RoomOccupationId, int BookingRequestId, string Reason);
public record OwnerLoanDecision(bool ConfirmsNotUsing);
public record BlockRoom(int RoomId, DateTime StartsAt, DateTime EndsAt, string Description);
public record ApiError(string Error);
public record LoanAccept(int? ClassGroupId, int Students, int StudentsPerComputer,
    bool NeedsProjector, bool NeedsTeacherComputer, bool NeedsStudentComputers,
    HardwareTier MinTier, List<int> SoftwareIds, int MinRamGb = 0, bool NeedsDedicatedGpu = false);
public record ReleaseOccupation(bool Confirm);
public record AccountArchiveInput(bool? IsArchived);
public record ReleaseMultiple(List<int> OccupationIds, bool Confirm);
