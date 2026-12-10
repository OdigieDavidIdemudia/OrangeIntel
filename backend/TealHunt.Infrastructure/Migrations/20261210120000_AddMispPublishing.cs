using System;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using TealHunt.Infrastructure.Data;

#nullable disable

namespace TealHunt.Infrastructure.Migrations
{
    /// <inheritdoc />
    [DbContext(typeof(ApplicationDbContext))]
    [Migration("20261210120000_AddMispPublishing")]
    public partial class AddMispPublishing : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "MispEventId",
                table: "advisories",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "MispEventUuid",
                table: "advisories",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "MispPublishedAt",
                table: "advisories",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "MispEventId",
                table: "advisories");

            migrationBuilder.DropColumn(
                name: "MispEventUuid",
                table: "advisories");

            migrationBuilder.DropColumn(
                name: "MispPublishedAt",
                table: "advisories");
        }
    }
}
