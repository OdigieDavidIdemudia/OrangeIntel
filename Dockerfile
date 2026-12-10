# Build the ASP.NET Core API
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

# Copy solution and project files first so restore is cached independently of source changes
COPY backend/TealHunt.sln ./backend/
COPY backend/TealHunt.Api/TealHunt.Api.csproj backend/TealHunt.Api/
COPY backend/TealHunt.Application/TealHunt.Application.csproj backend/TealHunt.Application/
COPY backend/TealHunt.Domain/TealHunt.Domain.csproj backend/TealHunt.Domain/
COPY backend/TealHunt.Infrastructure/TealHunt.Infrastructure.csproj backend/TealHunt.Infrastructure/

WORKDIR /src/backend
RUN dotnet restore TealHunt.Api/TealHunt.Api.csproj

# Copy the remaining source and publish
WORKDIR /src
COPY backend/ backend/

WORKDIR /src/backend
RUN dotnet publish TealHunt.Api/TealHunt.Api.csproj -c Release -o /app/publish --no-restore

# Runtime image
FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS final
WORKDIR /app
COPY --from=build /app/publish .

ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "TealHunt.Api.dll"]
