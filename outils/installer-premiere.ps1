# Installe la plus ancienne version publiée sur GitHub. Seulement sur la machine Windows jetable de GitHub.
$ErrorActionPreference = 'Stop'
$versions = gh api "repos/$env:GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | select(.draft or .prerelease | not) | .tag_name'
if ($LASTEXITCODE -or -not $versions) { throw 'Les versions publiées sont introuvables' }
$premiere = $versions | Sort-Object { [version]$_.TrimStart('v') } | Select-Object -First 1
Write-Host "Version installée : $premiere"
gh release download $premiere --repo $env:GITHUB_REPOSITORY --pattern '*.exe' --dir premiere --clobber
if ($LASTEXITCODE) { throw "L'installateur de $premiere est introuvable" }
Start-Process (Get-ChildItem premiere/*.exe | Select-Object -First 1).FullName -ArgumentList '/S' -Wait
if (-not (Test-Path "$env:ProgramFiles\Soft Gestion\Soft Gestion.exe")) { throw "L'installation a échoué" }
