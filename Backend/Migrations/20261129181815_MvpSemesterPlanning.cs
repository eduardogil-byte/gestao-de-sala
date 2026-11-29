using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class MvpSemesterPlanning : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<int>(
                name: "RoomId",
                table: "PlanProposals",
                type: "int",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.AddColumn<bool>(
                name: "FlexibleEad",
                table: "PlanProposals",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsEad",
                table: "PlanProposals",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "NeedsStudentComputers",
                table: "PlanProposals",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "WeekdaysMask",
                table: "PlanProposals",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "WorkloadHours",
                table: "PlanProposals",
                type: "decimal(9,2)",
                precision: 9,
                scale: 2,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "PlanProposalMeeting",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    PlanProposalId = table.Column<int>(type: "int", nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: true),
                    Hours = table.Column<decimal>(type: "decimal(9,2)", precision: 9, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanProposalMeeting", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PlanProposalMeeting_PlanProposals_PlanProposalId",
                        column: x => x.PlanProposalId,
                        principalTable: "PlanProposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PlanProposalResource",
                columns: table => new
                {
                    PlanProposalId = table.Column<int>(type: "int", nullable: false),
                    ResourceCatalogItemId = table.Column<int>(type: "int", nullable: false),
                    Quantity = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanProposalResource", x => new { x.PlanProposalId, x.ResourceCatalogItemId });
                    table.ForeignKey(
                        name: "FK_PlanProposalResource_PlanProposals_PlanProposalId",
                        column: x => x.PlanProposalId,
                        principalTable: "PlanProposals",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_PlanProposalResource_ResourceCatalog_ResourceCatalogItemId",
                        column: x => x.ResourceCatalogItemId,
                        principalTable: "ResourceCatalog",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlanProposalMeeting_PlanProposalId_Date",
                table: "PlanProposalMeeting",
                columns: new[] { "PlanProposalId", "Date" },
                unique: true,
                filter: "[Date] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_PlanProposalResource_ResourceCatalogItemId",
                table: "PlanProposalResource",
                column: "ResourceCatalogItemId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlanProposalMeeting");

            migrationBuilder.DropTable(
                name: "PlanProposalResource");

            migrationBuilder.DropColumn(
                name: "FlexibleEad",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "IsEad",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "NeedsStudentComputers",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "WeekdaysMask",
                table: "PlanProposals");

            migrationBuilder.DropColumn(
                name: "WorkloadHours",
                table: "PlanProposals");

            migrationBuilder.AlterColumn<int>(
                name: "RoomId",
                table: "PlanProposals",
                type: "int",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "int",
                oldNullable: true);
        }
    }
}
