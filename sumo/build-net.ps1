# Rebuild the Gangnam-Yangjae OSM approximation.
# Design box (docs/superpowers/specs/2026-11-24-ptr-design.md section 2.1):
# north Gangnam Station 37.4979, south Yangjae IC 37.4637,
# west Banpo-daero, east Eonju-ro. NS ~4.9 km, EW ~4.1 km.
# Signal locations come from OSM traffic_signals. Cycle is SUMO's fixed 90s, not Seoul plans.
# tls.discard-simple is off so tagged signals stay in the net.
$ErrorActionPreference = 'Stop'

$south = 37.458
$west = 126.998
$north = 37.502
$east = 127.045

$here = $PSScriptRoot
$osm = Join-Path $here 'gangnam-yangjae.osm'
$net = Join-Path $here 'gangnam-yangjae.net.xml'
$sumoHome = 'C:\Program Files\SUMO'
$netconvert = Join-Path $sumoHome 'bin\netconvert.exe'
if (-not (Test-Path $netconvert)) {
    throw "netconvert missing: $netconvert"
}
$env:SUMO_HOME = $sumoHome

$query = @"
[out:xml][timeout:240];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?`$"]($south,$west,$north,$east);
);
(._;>;);
out body;
"@

Write-Host "overpass $south,$west,$north,$east"
$queryFile = Join-Path $here 'overpass-query.txt'
Set-Content -Path $queryFile -Value $query -Encoding ascii
$endpoints = @(
    'https://overpass.openstreetmap.fr/api/interpreter',
    'https://overpass.osm.ch/api/interpreter',
    'https://overpass-api.de/api/interpreter'
)
$downloaded = $false
foreach ($endpoint in $endpoints) {
    Write-Host "try $endpoint"
    & curl.exe --fail --silent --show-error --max-time 240 -A 'ptr-sumo-net/1.0' --data-urlencode "data@$queryFile" -o $osm $endpoint
    if ($LASTEXITCODE -eq 0 -and (Test-Path $osm) -and ((Get-Item $osm).Length -gt 1000)) {
        $downloaded = $true
        break
    }
    Write-Host "failed $endpoint exit $LASTEXITCODE"
}
if (-not $downloaded) { throw 'OSM download failed on all endpoints' }
$head = (Get-Content -Path $osm -TotalCount 5 -Encoding UTF8) -join "`n"
if ($head -notmatch '<osm[\s>]') {
    throw "OSM download is not an osm file. Head: $($head -join ' | ')"
}

& $netconvert `
    --osm-files $osm `
    -o $net `
    --geometry.remove `
    --ramps.guess `
    --junctions.join `
    --roundabouts.guess `
    --tls.guess-signals `
    --tls.join `
    --tls.cycle.time 90 `
    --remove-edges.isolated `
    --output.street-names
if ($LASTEXITCODE -ne 0) { throw "netconvert exit $LASTEXITCODE" }
Remove-Item $queryFile -ErrorAction SilentlyContinue
$python = Join-Path $env:LOCALAPPDATA "Programs\Python\Python312\python.exe"
& $python (Join-Path $here "add-signals.py")
if ($LASTEXITCODE -ne 0) { throw "add-signals exit $LASTEXITCODE" }
Write-Host "wrote $net"
