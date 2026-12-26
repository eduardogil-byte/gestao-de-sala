namespace SalaGest.Api.Models;

public enum PlanProposalStatus { Rascunho = 1, Enviada = 2, Aprovada = 3, Rejeitada = 4, Publicada = 5, Retirada = 6 }
public enum CapabilityCatalogRequestStatus { None = 0, Requested = 1, Approved = 2, Rejected = 3 }

public sealed class SemesterPlan
{
    public int Id { get; set; }
    public int SemesterId { get; set; }
    public Semester Semester { get; set; } = null!;
    public bool Published { get; set; }
    public int Revision { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedAtUtc { get; set; }
    public string? PublishedById { get; set; }
    public List<PlanProposal> Proposals { get; set; } = new();
}

// O formulário pessoal pode ser interrompido antes de existir uma proposta válida.
public sealed class PlanningDraft
{
    public int Id { get; set; }
    public int SemesterPlanId { get; set; }
    public int AssignmentId { get; set; }
    public TeachingAssignment Assignment { get; set; } = null!;
    public string OwnerId { get; set; } = "";
    public string FormJson { get; set; } = "";
    public int Version { get; set; } = 1;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class PlanProposal
{
    public int Id { get; set; }
    public int SemesterPlanId { get; set; }
    public SemesterPlan SemesterPlan { get; set; } = null!;
    public int AssignmentId { get; set; }
    public TeachingAssignment Assignment { get; set; } = null!;
    public int? CurricularCapabilityId { get; set; }
    public CurricularCapability? CurricularCapability { get; set; }
    public string? LocalCapabilityDescription { get; set; }
    public CapabilityCatalogRequestStatus CatalogRequestStatus { get; set; }
    public int? RegisteredCapabilityId { get; set; }
    public int? RoomId { get; set; }
    public Room? Room { get; set; }
    public int ShiftId { get; set; }
    public SchoolShift Shift { get; set; } = null!;
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public PlanProposalStatus Status { get; set; } = PlanProposalStatus.Rascunho;
    public string CreatedById { get; set; } = "";
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public string? DecidedById { get; set; }
    public DateTime? DecidedAtUtc { get; set; }
    public string? RejectionReason { get; set; }
    public decimal? WorkloadHours { get; set; }
    public int? WeekdaysMask { get; set; }
    public bool IsEad { get; set; }
    public bool FlexibleEad { get; set; }
    public int? PlannedStudents { get; set; }
    public bool NeedsStudentComputers { get; set; }
    public int StudentsPerComputer { get; set; } = 1;
    public HardwareTier MinTier { get; set; } = HardwareTier.Basico;
    public int MinRamGb { get; set; }
    public List<PlanProposalSoftware> Software { get; set; } = new();
    public bool UseResourceOverrides { get; set; }
    public ActivityRequirements? RequirementOverrides { get; set; }
    public List<PlanProposalResource> Resources { get; set; } = new();
    public List<PlanProposalMeeting> Meetings { get; set; } = new();
}

public sealed class PlanProposalSoftware
{
    public int PlanProposalId { get; set; }
    public int SoftwareId { get; set; }
    public Software Software { get; set; } = null!;
}

public sealed class PlanProposalResource
{
    public int PlanProposalId { get; set; }
    public int ResourceCatalogItemId { get; set; }
    public ResourceCatalogItem ResourceCatalogItem { get; set; } = null!;
    public int Quantity { get; set; }
}

// Datas escolhidas pertencem à proposta; somente a publicação cria ocupações.
// Datas publicadas são preservadas mesmo quando o calendário muda posteriormente.
public sealed class PlanProposalMeeting
{
    public int Id { get; set; }
    public int PlanProposalId { get; set; }
    public PlanProposal Proposal { get; set; } = null!;
    public DateOnly? Date { get; set; }
    public decimal Hours { get; set; }
}
