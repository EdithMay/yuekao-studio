param([int]$Port=0)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
$pidPath=Join-Path $projectRoot 'data\server.pid'
if(-not (Test-Path -LiteralPath $pidPath)){
    if($Port){throw "Port $Port is in use by a server not managed by this launcher. Close it and retry."}
    Write-Host 'No managed server PID was found.'
    exit 0
}
$serverProcessId=[int](Get-Content -LiteralPath $pidPath -Raw)
$process=Get-CimInstance Win32_Process -Filter "ProcessId=$serverProcessId" -ErrorAction SilentlyContinue
if($process) {
    $expectedExe=Join-Path $projectRoot '.venv\Scripts\python.exe'
    if($process.ExecutablePath -ne $expectedExe -or $process.CommandLine -notmatch 'uvicorn backend\.main:app') {
        throw 'The saved PID is not this project server. No process was stopped.'
    }
    if($Port -and $process.CommandLine -notmatch "(?:^|\s)--port\s+$Port(?:\s|$)") {
        throw "The saved server is not running on port $Port. Close the server on that port and retry."
    }
    $children=Get-CimInstance Win32_Process -Filter "ParentProcessId=$serverProcessId" -ErrorAction SilentlyContinue
    foreach($child in $children){if($child.CommandLine -match 'uvicorn backend\.main:app'){Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue}}
    Stop-Process -Id $serverProcessId -ErrorAction SilentlyContinue
}
Remove-Item -LiteralPath $pidPath -ErrorAction SilentlyContinue
Write-Host 'Yuekao server stopped. Your local data has been preserved.'
