param([switch]$NoBrowser,[switch]$Rebuild,[int]$Port=8765)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$pythonExe=Join-Path $projectRoot '.venv\Scripts\python.exe'
$dataDirectory=Join-Path $projectRoot 'data'
New-Item -ItemType Directory -Path $dataDirectory -Force | Out-Null
$baseUrl="http://127.0.0.1:$Port"
try {
    $health=Invoke-RestMethod "$baseUrl/api/health" -TimeoutSec 2
    if($health.status -eq 'ok' -and $health.version -eq '0.1.0') {
        Write-Host "Yuekao is already running: $baseUrl" -ForegroundColor Green
        if(-not $NoBrowser){Start-Process $baseUrl}
        exit 0
    }
} catch { }
if(-not (Test-Path -LiteralPath $pythonExe)) {
    Write-Host 'Creating a local Python virtual environment...'
    & python -m venv .venv
    if($LASTEXITCODE -ne 0){throw 'Python 3.10+ is required. Install Python and try again.'}
}
& $pythonExe -c 'import fastapi,uvicorn,fitz,multipart' 2>$null
if($LASTEXITCODE -ne 0) {
    & $pythonExe -m pip install -r requirements.txt
    if($LASTEXITCODE -ne 0){throw 'Python dependencies could not be installed.'}
}
if($Rebuild -or -not (Test-Path -LiteralPath (Join-Path $projectRoot 'frontend\dist\index.html'))) {
    Push-Location (Join-Path $projectRoot 'frontend')
    try {
        if(-not (Test-Path -LiteralPath 'node_modules')) {
            & npm.cmd ci --no-audit --no-fund
            if($LASTEXITCODE -ne 0){throw 'npm dependency installation failed.'}
        }
        & npm.cmd run build
        if($LASTEXITCODE -ne 0){throw 'Frontend build failed.'}
    } finally {Pop-Location}
}
Write-Host 'Checking the local question library (the first import may take a few minutes)...'
& $pythonExe -m backend.seed
if($LASTEXITCODE -ne 0){throw 'The question library could not be initialized. See the error above.'}
$process=Start-Process -FilePath $pythonExe -ArgumentList @('-m','uvicorn','backend.main:app','--host','127.0.0.1','--port',"$Port") -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $dataDirectory 'server.log') -RedirectStandardError (Join-Path $dataDirectory 'server-error.log')
Set-Content -LiteralPath (Join-Path $dataDirectory 'server.pid') -Value $process.Id -Encoding ASCII
$ready=$false
for($attemptNumber=0;$attemptNumber -lt 40;$attemptNumber++) {
    Start-Sleep -Milliseconds 250
    try {
        $health=Invoke-RestMethod "$baseUrl/api/health" -TimeoutSec 1
        if($health.status -eq 'ok'){$ready=$true;break}
    } catch { }
    if($process.HasExited){break}
}
if(-not $ready){throw 'Server startup failed. Read data/server-error.log for details.'}
Write-Host "Ready: $baseUrl" -ForegroundColor Green
Write-Host 'The server runs in the background. Use stop.ps1 to stop it.'
if(-not $NoBrowser){Start-Process $baseUrl}
