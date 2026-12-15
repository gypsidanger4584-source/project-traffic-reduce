# Drive a few cars along Gangnam-daero to prove the net is connected.
# Not a demand run. No TraCI. Outputs are gitignored.
$ErrorActionPreference = 'Stop'

$here = $PSScriptRoot
$net = Join-Path $here 'gangnam-yangjae.net.xml'
$rou = Join-Path $here 'smoke.rou.xml'
$tripinfo = Join-Path $here 'smoke.tripinfo.xml'
$sumo = 'C:\Program Files\SUMO\bin\sumo.exe'
if (-not (Test-Path $net)) { throw "net missing: $net. Run build-net.ps1 first." }
if (-not (Test-Path $sumo)) { throw "sumo missing: $sumo" }

$xml = New-Object System.Xml.XmlDocument
$xml.Load($net)
$edges = @($xml.DocumentElement.SelectNodes('edge[@name="강남대로" and @type="highway.primary"]'))
if ($edges.Count -lt 2) { throw "Gangnam-daero primary edges: $($edges.Count)" }

function Get-MeanY([System.Xml.XmlElement]$edge) {
    $lane = $edge.SelectSingleNode('lane')
    $ys = [regex]::Matches($lane.shape, '[\d.]+,([\d.]+)') | ForEach-Object { [double]$_.Groups[1].Value }
    return ($ys | Measure-Object -Average).Average
}

$ranked = @($edges | ForEach-Object {
    [pscustomobject]@{ Id = $_.id; Y = (Get-MeanY $_) }
} | Sort-Object Y -Descending)
$byId = @{}
foreach ($e in $ranked) { $byId[$e.Id] = $e }

$adj = @{}
foreach ($c in $xml.DocumentElement.SelectNodes('connection')) {
    $fromId = $c.GetAttribute('from')
    $toId = $c.GetAttribute('to')
    if (-not $adj.ContainsKey($fromId)) { $adj[$fromId] = New-Object System.Collections.Generic.HashSet[string] }
    [void]$adj[$fromId].Add($toId)
}

$best = $null
foreach ($start in $ranked) {
    if (-not $adj.ContainsKey($start.Id)) { continue }
    $seen = @{}
    $q = New-Object System.Collections.Generic.Queue[string]
    $q.Enqueue($start.Id)
    $seen[$start.Id] = $true
    while ($q.Count -gt 0) {
        $cur = $q.Dequeue()
        if (-not $adj.ContainsKey($cur)) { continue }
        foreach ($next in $adj[$cur]) {
            if ($seen.ContainsKey($next)) { continue }
            $seen[$next] = $true
            $q.Enqueue($next)
        }
    }
    foreach ($cand in $ranked) {
        if ($cand.Id -eq $start.Id -or -not $seen.ContainsKey($cand.Id)) { continue }
        $dy = [math]::Abs($start.Y - $cand.Y)
        if ($null -eq $best -or $dy -gt $best.Dy) {
            $best = [pscustomobject]@{ From = $start.Id; To = $cand.Id; Dy = $dy; FromY = $start.Y; ToY = $cand.Y }
        }
    }
    if ($null -ne $best -and $best.Dy -gt 1500) { break }
}
if ($null -eq $best) { throw 'no drivable Gangnam-daero pair' }
$from = $best.From
$to = $best.To
Write-Host "from $from y=$([math]::Round($best.FromY,1)) to $to y=$([math]::Round($best.ToY,1)) dy=$([math]::Round($best.Dy,1)) edges=$($ranked.Count)"

$trips = 10
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('<routes>')
[void]$sb.AppendLine('    <vType id="car" accel="2.6" decel="4.5" sigma="0.5" length="5" minGap="2.5" maxSpeed="13.89"/>')
for ($i = 0; $i -lt $trips; $i++) {
    $depart = $i * 5
    [void]$sb.AppendLine("    <trip id=`"s$i`" type=`"car`" depart=`"$depart`" from=`"$from`" to=`"$to`"/>")
}
[void]$sb.AppendLine('</routes>')
Set-Content -Path $rou -Value $sb.ToString() -Encoding ascii

& $sumo -n $net -r $rou --begin 0 --end 900 --no-step-log --duration-log.statistics --tripinfo-output $tripinfo --time-to-teleport -1
if ($LASTEXITCODE -ne 0) { throw "sumo exit $LASTEXITCODE" }
Write-Host "tripinfo $tripinfo"
