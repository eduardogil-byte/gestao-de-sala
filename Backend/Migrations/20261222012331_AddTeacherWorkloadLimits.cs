using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddTeacherWorkloadLimits : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "SemesterWorkloadLimitHours",
                table: "AspNetUsers",
                type: "decimal(8,2)",
                precision: 8,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "WeeklyWorkloadLimitHours",
                table: "AspNetUsers",
                type: "decimal(8,2)",
                precision: 8,
                scale: 2,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SemesterWorkloadLimitHours",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "WeeklyWorkloadLimitHours",
                table: "AspNetUsers");
        }
    }
}
