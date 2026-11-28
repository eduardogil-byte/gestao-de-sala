using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SalaGest.Api.Migrations
{
    /// <inheritdoc />
    public partial class BookingResourceRequirements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "BookingResourceRequirement",
                columns: table => new
                {
                    BookingRequestId = table.Column<int>(type: "int", nullable: false),
                    ResourceCatalogItemId = table.Column<int>(type: "int", nullable: false),
                    Quantity = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BookingResourceRequirement", x => new { x.BookingRequestId, x.ResourceCatalogItemId });
                    table.CheckConstraint("CK_BookingResourceRequirement_Quantity", "[Quantity] > 0 AND [Quantity] <= 100000");
                    table.ForeignKey(
                        name: "FK_BookingResourceRequirement_Bookings_BookingRequestId",
                        column: x => x.BookingRequestId,
                        principalTable: "Bookings",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_BookingResourceRequirement_ResourceCatalog_ResourceCatalogItemId",
                        column: x => x.ResourceCatalogItemId,
                        principalTable: "ResourceCatalog",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_BookingResourceRequirement_ResourceCatalogItemId",
                table: "BookingResourceRequirement",
                column: "ResourceCatalogItemId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "BookingResourceRequirement");
        }
    }
}
