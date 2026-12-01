# Run as the Windows account that owns the already-installed WSL distro.
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('Install','Status','Remove')][string]$Mode = 'Status',
    [ValidatePattern('^[A-Za-z0-9._-]{1,64}$')][string]$Distribution = 'Ubuntu-24.04',
    [ValidatePattern('^[a-z_][a-z0-9_-]{0,31}$')][string]$LinuxUser
)
$ErrorActionPreference = 'Stop'
$taskName = 'NeoPep Private Validator WSL'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($task -and $task.Description -ne 'NeoPep private validator maintenance v1') {
    throw 'A task with this name already exists and belongs to another installer.'
}
if ($Mode -eq 'Status') {
    if ($task) { Get-ScheduledTaskInfo -TaskName $taskName | Select-Object LastRunTime,LastTaskResult,NextRunTime }
    else { Write-Output 'Startup task is not installed.' }
    return
}
if ($Mode -eq 'Remove') {
    if ($task -and $PSCmdlet.ShouldProcess($taskName, 'Remove startup task')) {
        if ($task.State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    return
}
if (-not $LinuxUser) { throw 'Specify the existing non-root Ubuntu user with -LinuxUser.' }
if ($LinuxUser -eq 'root') { throw 'Use the owner of the rootless Docker instance.' }
$wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'
$script = 'neopep-connect-ai-validator/integrations/campaign-mcp/validator-candidate/maintenance.py'
& $wsl --distribution $Distribution --user $LinuxUser --cd '~' --exec /usr/bin/test -r $script
if ($LASTEXITCODE -ne 0) { throw 'Configured WSL user or maintenance.py could not be located.' }
if ($PSCmdlet.ShouldProcess($taskName, 'Register existing validator startup')) {
    $launcher = Join-Path $env:SystemRoot 'System32\wscript.exe'
    if (-not (Test-Path -LiteralPath $launcher)) { throw 'Windows Script Host is unavailable.' }
    $dir = Join-Path $env:LOCALAPPDATA 'NeoPepValidatorStartup'
    $file = Join-Path $dir 'start.vbs'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    @"
Set shell = CreateObject("WScript.Shell")
code = shell.Run("""$wsl"" --distribution $Distribution --user $LinuxUser --cd ~ --exec /usr/bin/python3 $script hold", 0, True)
WScript.Quit code
"@ | Set-Content -Path $file -Encoding Unicode
    $action = New-ScheduledTaskAction -Execute $launcher -Argument ('//B //Nologo "' + $file + '"')
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
    $principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'NeoPep private validator maintenance v1' -Force | Out-Null
}
