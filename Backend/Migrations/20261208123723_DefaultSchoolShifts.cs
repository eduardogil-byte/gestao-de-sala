using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class DefaultSchoolShifts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Preserve horários personalizados e inclua somente os períodos ausentes.
            migrationBuilder.Sql("""
                INSERT INTO Shifts (Name, StartsAt, EndsAt)
                SELECT 'Manhã', '08:00:00', '12:00:00'
                WHERE NOT EXISTS (SELECT 1 FROM Shifts WHERE UPPER(LTRIM(RTRIM(Name))) IN ('MANHÃ', 'MANHã'));
                INSERT INTO Shifts (Name, StartsAt, EndsAt)
                SELECT 'Tarde', '13:30:00', '17:30:00'
                WHERE NOT EXISTS (SELECT 1 FROM Shifts WHERE UPPER(LTRIM(RTRIM(Name))) = 'TARDE');
                INSERT INTO Shifts (Name, StartsAt, EndsAt)
                SELECT 'Noite', '18:30:00', '22:30:00'
                WHERE NOT EXISTS (SELECT 1 FROM Shifts WHERE UPPER(LTRIM(RTRIM(Name))) = 'NOITE');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Turnos podem ter vínculos e edições; o rollback preserva os dados.
        }
    }
}
