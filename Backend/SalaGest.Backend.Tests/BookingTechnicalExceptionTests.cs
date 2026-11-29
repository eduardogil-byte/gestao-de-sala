using SalaGest.Api.Contracts;
using SalaGest.Api.Models;
using SalaGest.Api.Services;
using Xunit;

namespace SalaGest.Backend.Tests;

public class BookingTechnicalExceptionTests
{
    [Fact]
    public void TechnicalShortagesCanBeAcceptedButInactiveRoomsRemainBlocked()
    {
        var room = new Room { Active = true, Seats = 25,
            ComputerGroups = { new ComputerGroup { Tier = HardwareTier.Basico, Quantity = 25, OperationalQuantity = 25, RamGb = 8 } } };
        var need = new RoomNeed(25, false, false, true, HardwareTier.Basico, [], 16, false);
        var date = new DateOnly(2027, 3, 3);
        var reasons = BookingTechnicalException.Common(room, need, date);
        Assert.NotEmpty(reasons!);
        Assert.Contains(reasons!, r => r.Contains("16 GB") && r.Contains("8 GB"));
        Assert.NotNull(RoomCompatibility.Incompatibility(room, need, date));
        Assert.NotEmpty(BookingTechnicalException.Common(room, need with { SoftwareIds = [42] }, date)!);
        Assert.NotEmpty(BookingTechnicalException.Common(room, need with { Students = 26 }, date)!);
        room.ComputerGroups.First().OperationalQuantity = null;
        Assert.NotEmpty(BookingTechnicalException.Common(room, need, date)!);
        room.Active = false;
        Assert.Null(BookingTechnicalException.Common(room, need, date));
    }

    [Theory]
    [InlineData("seats")]
    [InlineData("computers")]
    [InlineData("resource:Equipamento:Kit")]
    [InlineData("software:1")]
    [InlineData("licenses:1")]
    [InlineData("booking-software:1")]
    [InlineData("roomKind")]
    [InlineData("projector")]
    [InlineData("teacherComputer")]
    public void PedagogicalShortagesRemainVisibleAndCanBeAcceptedWithoutCapability(string key)
    {
        var room = new Room { Active = true };
        foreach (var status in new[] { "UnmetCritical", "Partial", "Unknown" })
        {
            var evaluation = new EnvironmentCompatibilityResponse(1, "Sala", "Incompatible",
                [new RequirementFinding(key, status, "Quantidade insuficiente ou não informada")]);
            Assert.Equal(new[] { "Quantidade insuficiente ou não informada" },
                BookingTechnicalException.Pedagogical(null, room, evaluation));
            Assert.Equal(status, evaluation.Findings[0].Status);
        }
    }

    [Theory]
    [InlineData("requirements", "Unknown")]
    public void OtherTechnicalBlocksRemain(string key, string status)
    {
        var evaluation = new EnvironmentCompatibilityResponse(1, "Sala", "Incompatible",
            [new RequirementFinding(key, status, "Bloqueio")]);
        Assert.Null(BookingTechnicalException.Pedagogical(null, new Room { Active = true }, evaluation));
        Assert.Null(BookingTechnicalException.Pedagogical(null, new Room { Active = false },
            evaluation with { Findings = [new RequirementFinding("seats", "UnmetCritical", "Lugares insuficientes")] }));
    }
}
