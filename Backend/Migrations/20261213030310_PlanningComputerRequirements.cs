using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class PlanningComputerRequirements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "MinRamGb",
                table: "PlanProposals",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "MinTier",
                table: "PlanProposals",
                type: "int",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<int>(
                name: "StudentsPerComputer",
                table: "PlanProposals",
                type: "int",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.CreateTable(
                name: "PlanProposalSoftware",
                columns: table => new
                {
                    PlanProposalId = table.Column<int>(type: "int", nullable: false),
                    SoftwareId = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanProposalSoftware", x => new { x.PlanProposalId, x.SoftwareId });
                    table.ForeignKey(
                        name: "FK_PlanProposalSoftware_PlanProposals_PlanProposalId",
                        column: x => x.PlanProposalId,
                        principalTable: "PlanProposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_PlanProposalSoftware_SoftwareCatalog_SoftwareId",
                        column: x => x.SoftwareId,
                        principalTable: "SoftwareCatalog",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlanProposalSoftware_SoftwareId",
                table: "PlanProposalSoftware",
                column: "SoftwareId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlanProposalSoftware");

            migrationBuilder.DropColumn(
                name: "MinRamGb",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "MinTier",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "StudentsPerComputer",
                table: "PlanProposals");
        }
    }
}
