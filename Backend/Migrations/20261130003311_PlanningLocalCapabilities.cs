using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class PlanningLocalCapabilities : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CatalogRequestStatus",
                table: "PlanProposals",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "LocalCapabilityDescription",
                table: "PlanProposals",
                type: "nvarchar(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RegisteredCapabilityId",
                table: "PlanProposals",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_PlanProposals_RegisteredCapabilityId",
                table: "PlanProposals",
                column: "RegisteredCapabilityId");

            migrationBuilder.AddForeignKey(
                name: "FK_PlanProposals_CurricularCapabilities_RegisteredCapabilityId",
                table: "PlanProposals",
                column: "RegisteredCapabilityId",
                principalTable: "CurricularCapabilities",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_PlanProposals_CurricularCapabilities_RegisteredCapabilityId",
                table: "PlanProposals");

            migrationBuilder.DropIndex(
                name: "IX_PlanProposals_RegisteredCapabilityId",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "CatalogRequestStatus",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "LocalCapabilityDescription",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "RegisteredCapabilityId",
                table: "PlanProposals");
        }
    }
}
