# Rebuild the Gangnam-Yangjae OSM approximation.
# South stays Yangjae. North reaches Olympic-daero (88) at its northmost
# point in this corridor, 37.534. West covers Sinbanpo-ro. East covers
# Bongeunsa-ro and Hakdong-ro.
# OSM tags stay (tls.discard-simple off). T-GIS heads inside the box are snapped on after.
# If data/raw/signals/cits-inbox.csv exists, hour-17 C-ITS timings overwrite matched programs.
# That csv is built by filter-cits.py from the Seoul daily zip. It is not downloaded here.
$ErrorActionPreference = 'Stop'

$south = 37.458
$west = 126.982
$north = 37.537
$east = 127.072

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
& $python (Join-Path $here "load-tgis-signals.py") --apply
if ($LASTEXITCODE -ne 0) { throw "load-tgis-signals exit $LASTEXITCODE" }
$cits = Join-Path $here "..\data\raw\signals\cits-inbox.csv"
if (Test-Path $cits) {
    & $python (Join-Path $here "apply-cits-timing.py") --apply
    if ($LASTEXITCODE -ne 0) { throw "apply-cits-timing exit $LASTEXITCODE" }
}
& $python (Join-Path $here "apply-bus-lanes.py") --apply
if ($LASTEXITCODE -ne 0) { throw "apply-bus-lanes exit $LASTEXITCODE" }
Write-Host "wrote $net"
