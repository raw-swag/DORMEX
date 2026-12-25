<#
.SYNOPSIS
  DORMEX Staging Preflight Verification Script (Offline URL & Config Audit)
.DESCRIPTION
  Reads .env.staging.local locally without printing secret values, passwords,
  or full connection strings. Validates role separation, SSL, pooled vs direct
  endpoints, normalized Neon compute endpoint match, and production isolation.

  NOTE: Static URL validation alone does NOT prove live database identity,
  Neon project/branch ownership, or network connectivity.
#>

$ErrorActionPreference = 'Stop'

$EnvFile = Join-Path (Get-Location) '.env.staging.local'
if (-not (Test-Path $EnvFile)) {
  Write-Error "BLOCKER: .env.staging.local not found at $EnvFile"
  exit 1
}

$envMap = @{}
foreach ($line in Get-Content $EnvFile) {
  $trimmed = $line.Trim()
  if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
  $eqIdx = $trimmed.IndexOf('=')
  if ($eqIdx -lt 1) { continue }
  $k = $trimmed.Substring(0, $eqIdx).Trim()
  $v = $trimmed.Substring($eqIdx + 1).Trim()
  $envMap[$k] = $v
}

$requiredKeys = @(
  'DORMEX_APP_ENV',
  'NODE_ENV',
  'EXPECTED_DATABASE_NAME',
  'EXPECTED_DATABASE_HOST',
  'STAGING_RUNTIME_DATABASE_URL',
  'STAGING_MIGRATION_DATABASE_URL',
  'JWT_SECRET',
  'COOKIE_SECRET'
)

$failures = @()
foreach ($key in $requiredKeys) {
  if (-not $envMap.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($envMap[$key])) {
    $failures += "Missing required key: $key"
  }
}

if ($envMap['EXPECTED_DATABASE_NAME'] -ne 'dormex_staging') {
  $failures += "EXPECTED_DATABASE_NAME must be exact 'dormex_staging'"
}

$knownProdHosts = @('dpg-dbnjeqrl550s73fcr1lg-a', 'dpg-dbnjeqrl550s73fcr1lg-a.oregon-postgres.render.com')

function Inspect-DbUri {
  param([string]$RawUrl, [string]$Label)
  $uri = [System.Uri]$RawUrl
  $userInfo = $uri.UserInfo.Split(':')[0]
  $hostName = $uri.Host.ToLowerInvariant()
  $dbName = $uri.AbsolutePath.TrimStart('/')
  $query = [System.Web.HttpUtility]::ParseQueryString($uri.Query)
  $sslMode = $query['sslmode']

  return [PSCustomObject]@{
    Label      = $Label
    User       = $userInfo
    Host       = $hostName
    Normalized = ($hostName -replace '-pooler\.', '.')
    IsPooled   = ($hostName -match '-pooler\.')
    DbName     = $dbName
    SslMode    = $sslMode
  }
}

Add-Type -AssemblyName System.Web

$runtime = $null
$migration = $null

if ($failures.Count -eq 0) {
  $runtime = Inspect-DbUri -RawUrl $envMap['STAGING_RUNTIME_DATABASE_URL'] -Label 'runtime'
  $migration = Inspect-DbUri -RawUrl $envMap['STAGING_MIGRATION_DATABASE_URL'] -Label 'migration'

  if ($runtime.User -ne 'dormex_staging_runtime') { $failures += "Runtime user must be 'dormex_staging_runtime' (got '$($runtime.User)')" }
  if ($migration.User -ne 'neondb_owner') { $failures += "Migration user must be 'neondb_owner' (got '$($migration.User)')" }

  if ($runtime.DbName -ne 'dormex_staging') { $failures += "Runtime DB must be 'dormex_staging' (got '$($runtime.DbName)')" }
  if ($migration.DbName -ne 'dormex_staging') { $failures += "Migration DB must be 'dormex_staging' (got '$($migration.DbName)')" }

  $validSsl = @('require', 'verify-ca', 'verify-full')
  if ($validSsl -notcontains $runtime.SslMode) { $failures += "Runtime URL must require SSL (sslmode=require|verify-ca|verify-full)" }
  if ($validSsl -notcontains $migration.SslMode) { $failures += "Migration URL must require SSL (sslmode=require|verify-ca|verify-full)" }

  if (-not $runtime.IsPooled) { $failures += "Runtime URL must use pooled Neon endpoint (-pooler.)" }
  if ($migration.IsPooled) { $failures += "Migration URL must use direct Neon endpoint (no -pooler.)" }

  if ($runtime.Normalized -ne $migration.Normalized) {
    $failures += "Normalized compute endpoints do not match: runtime=$($runtime.Normalized) vs migration=$($migration.Normalized)"
  }

  $expectedHost = $envMap['EXPECTED_DATABASE_HOST'].ToLowerInvariant()
  if ($migration.Host -ne $expectedHost -and $runtime.Normalized -ne $expectedHost) {
    $failures += "Normalized endpoint '$($runtime.Normalized)' does not match EXPECTED_DATABASE_HOST '$expectedHost'"
  }

  foreach ($prodHost in $knownProdHosts) {
    if ($runtime.Host -eq $prodHost -or $migration.Host -eq $prodHost) {
      $failures += "CRITICAL: Connection targets known production host '$prodHost'"
    }
  }
}

Write-Host "=== DORMEX Staging Preflight (Offline URL Audit) ==="
if ($runtime -and $migration) {
  Write-Host ("Runtime   -> user={0} db={1} pooled={2} sslmode={3} endpoint={4}" -f $runtime.User, $runtime.DbName, $runtime.IsPooled, $runtime.SslMode, $runtime.Normalized)
  Write-Host ("Migration -> user={0} db={1} pooled={2} sslmode={3} endpoint={4}" -f $migration.User, $migration.DbName, $migration.IsPooled, $migration.SslMode, $migration.Normalized)
}
Write-Host "NOTE: URL validation alone does NOT prove live database identity or connectivity."

if ($failures.Count -gt 0) {
  Write-Host "`nPREFLIGHT FAILED:" -ForegroundColor Red
  $failures | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}

Write-Host "`nPREFLIGHT PASSED: Offline staging URL & config checks succeeded." -ForegroundColor Green
exit 0
