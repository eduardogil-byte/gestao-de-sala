using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class AcademicCalendarEventGroups : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "GroupId",
                table: "AcademicCalendarEvents",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AcademicCalendarEvents_SemesterId_GroupId",
                table: "AcademicCalendarEvents",
                columns: new[] { "SemesterId", "GroupId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_AcademicCalendarEvents_SemesterId_GroupId",
                table: "AcademicCalendarEvents");

            migrationBuilder.DropColumn(
                name: "GroupId",
                table: "AcademicCalendarEvents");
        }
    }
}
