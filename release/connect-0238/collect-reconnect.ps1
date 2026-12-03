param(
 [Parameter(Mandatory=$true)][string]$ProfileFolder,
 [Parameter(Mandatory=$true)][string]$Output,
 [ValidateSet('rede','suspensao','bridge')][string]$Scenario,
 [ValidateRange(15,900)][int]$Seconds=180
)
$ErrorActionPreference='Stop'
$log=Join-Path $ProfileFolder 'whatsapp-diagnostico.log'
$started=[DateTime]::UtcNow
Write-Host "Execute agora o cenário $Scenario no Windows isolado. Janela WhatsApp fechada."
$entries=@{}
$bridgeSamples=@()
while([DateTime]::UtcNow -lt $started.AddSeconds($Seconds)){
 if(Test-Path -LiteralPath $log){
  foreach($line in Get-Content -LiteralPath $log -Tail 300){
   if($line -cmatch '^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}Z) (WA-[A-Z0-9-]{1,100})$'){
    $at=[DateTime]::ParseExact($Matches[1],'u',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AdjustToUniversal)
    if($at -ge $started.AddSeconds(-1)){$entries[$line]=[ordered]@{at=$at.ToString('o');code=$Matches[2]}}
   }
  }
 }
 $processes=@(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object CommandLine -Match '(^|\s)windows-bridge\.mjs(\s|$)')
 $bridgeSamples+=@([ordered]@{at=[DateTime]::UtcNow.ToString('o');count=$processes.Count})
 Start-Sleep -Seconds 5
}
[ordered]@{scenario=$Scenario;started=$started.ToString('o');diagnostics=@($entries.Values | Sort-Object at);bridgeSamples=$bridgeSamples;physicalOutcome='manual-review-required'} |
 ConvertTo-Json -Depth 6 | Out-File -LiteralPath $Output -NoClobber -Encoding utf8
