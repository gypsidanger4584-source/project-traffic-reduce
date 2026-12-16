# Map roads for Seoul south of the Han. District polygons, not a rectangle,
# so the north bank and Gyeonggi stay out. Does not replace gangnam-yangjae.net.xml
# and does not reapply T-GIS or C-ITS. Those stay on the smaller sim net.
# Relation ids are the OSM admin boundaries fetched 2026-12-16.
$ErrorActionPreference = 'Stop'

$here = $PSScriptRoot
$osm = Join-Path $here 'seoul-south.osm'
$net = Join-Path $here 'seoul-south.net.xml'
$sumoHome = 'C:\Program Files\SUMO'
$netconvert = Join-Path $sumoHome 'bin\netconvert.exe'
if (-not (Test-Path $netconvert)) { throw "netconvert missing: $netconvert" }
$env:SUMO_HOME = $sumoHome

$query = @'
[out:xml][timeout:300];
(
  rel(2410520);
  rel(2414779);
  rel(2419954);
  rel(2419944);
  rel(2414774);
  rel(2414778);
  rel(2414776);
  rel(2414777);
  rel(2414781);
  rel(2414780);
  rel(2414775);
);
map_to_area -> .south;
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$"](area.south);
);
(._;>;);
out body;
'@

$queryFile = Join-Path $here 'overpass-south.txt'
Set-Content -Path $queryFile -Value $query -Encoding ascii
$endpoints = @(
    'https://overpass-api.de/api/interpreter',
    'https://overpass.osm.ch/api/interpreter',
    'https://overpass.openstreetmap.fr/api/interpreter'
)
$downloaded = $false
foreach ($endpoint in $endpoints) {
    Write-Host "try $endpoint"
    & curl.exe --fail --silent --show-error --max-time 300 -A 'ptr-sumo-net/1.0' --data-urlencode "data@$queryFile" -o $osm $endpoint
    if ($LASTEXITCODE -eq 0 -and (Test-Path $osm) -and ((Get-Item $osm).Length -gt 1000)) {
        $downloaded = $true
        break
    }
    Write-Host "failed $endpoint exit $LASTEXITCODE"
}
if (-not $downloaded) { throw 'OSM download failed on all endpoints' }
$head = (Get-Content -Path $osm -TotalCount 8 -Encoding UTF8) -join "`n"
if ($head -notmatch '<osm[\s>]') { throw "OSM download is not an osm file. Head: $head" }
Write-Host "osm bytes $((Get-Item $osm).Length)"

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
Write-Host "net bytes $((Get-Item $net).Length)"

$python = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
$env:PTR_NET = $net
& $python (Join-Path $here 'export-geojson.py')
if ($LASTEXITCODE -ne 0) { throw "export exit $LASTEXITCODE" }
Remove-Item $queryFile -ErrorAction SilentlyContinue
Write-Host 'south map ready'
