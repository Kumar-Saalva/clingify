# Keeps Windows from sleeping while the Clingify server window is open
# (the screen may still turn off). Started by start-clingify.cmd; exits when
# that window closes, or after -Hours as a safety limit. Power settings are
# not changed.
param([int]$ServerPid = 0, [double]$Hours = 12)

# By default, watch the window that started us (start-clingify.cmd).
if (-not $ServerPid) { $ServerPid = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId }

Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$end = (Get-Date).AddHours($Hours)
while ((Get-Date) -lt $end) {
  if ($ServerPid -and -not (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue)) { break }
  [Win32.Power]::SetThreadExecutionState([uint32]'0x80000001') | Out-Null # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  Start-Sleep -Seconds 30
}
[Win32.Power]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
