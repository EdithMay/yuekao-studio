# Copyright (c) 2026 EdithMay. All rights reserved.
param(
    [switch]$SkipDependencies,
    [switch]$SkipFrontend,
    [switch]$PortableOnly
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$buildPython = Join-Path $projectRoot '.venv-build\Scripts\python.exe'
$toolRoot = Join-Path $projectRoot '.build-tools'
$releaseRoot = Join-Path $projectRoot 'release'
$appRoot = Join-Path $releaseRoot 'YuekaoStudio'
$innoRoot = Join-Path $toolRoot 'InnoSetup'
$innoCompiler = Join-Path $innoRoot 'ISCC.exe'
New-Item -ItemType Directory -Force -Path $toolRoot, $releaseRoot | Out-Null
Push-Location $projectRoot
try {
    if (-not (Test-Path -LiteralPath $buildPython)) {
        & python -m venv .venv-build
        if ($LASTEXITCODE -ne 0) { throw '创建打包环境失败，请安装 Windows x64 Python 3.10 或以上版本。' }
    }
    & $buildPython -c "import struct,sys; sys.exit(0 if sys.version_info[:2] == (3,12) and struct.calcsize('P') == 8 else 1)"
    if ($LASTEXITCODE -ne 0) { throw '本构建配置使用 Python 3.12 x64，请用此版本创建 .venv-build。' }
    if (-not $SkipDependencies) {
        & $buildPython -m pip install -r requirements-build-lock.txt
        if ($LASTEXITCODE -ne 0) { throw '打包依赖安装失败。' }
    }
    if (-not $SkipFrontend) {
        Push-Location (Join-Path $projectRoot 'frontend')
        try {
            if (-not (Test-Path -LiteralPath 'node_modules')) {
                & npm.cmd ci
                if ($LASTEXITCODE -ne 0) { throw '前端依赖安装失败。' }
            }
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw '前端构建失败。' }
        } finally { Pop-Location }
    }
    & $buildPython scripts/prepare_desktop.py
    if ($LASTEXITCODE -ne 0) { throw '生成图标、版权和版本信息失败。' }
    & $buildPython -m PyInstaller --noconfirm --clean --distpath $releaseRoot --workpath (Join-Path $projectRoot '.build\windows') desktop/YuekaoStudio.spec
    if ($LASTEXITCODE -ne 0) { throw 'EXE 构建失败。' }

    Copy-Item -LiteralPath 'LICENSE', 'COPYRIGHT.md', 'desktop\使用说明.txt', 'desktop\generated\legal\THIRD_PARTY_NOTICES.md' -Destination $appRoot -Force
    $version = (Get-Content frontend/package.json -Raw | ConvertFrom-Json).version
    $portableFile = Join-Path $releaseRoot "YuekaoStudio-$version-windows-x64-portable.zip"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (Test-Path -LiteralPath $portableFile) { Remove-Item -LiteralPath $portableFile -Force }
    [IO.Compression.ZipFile]::CreateFromDirectory($appRoot, $portableFile, [IO.Compression.CompressionLevel]::Optimal, $true)

    if (-not $PortableOnly) {
        if (-not (Test-Path -LiteralPath $innoCompiler)) {
            $installer = Join-Path $toolRoot 'innosetup-6.7.4.exe'
            if (-not (Test-Path -LiteralPath $installer)) {
                Invoke-WebRequest 'https://github.com/jrsoftware/issrc/releases/download/is-6_7_4/innosetup-6.7.4.exe' -OutFile $installer
            }
            $signature = Get-AuthenticodeSignature -LiteralPath $installer
            $expectedHash = 'A549929319F9120716677C685535CA4671E4B937B5FDC87E2585F32D8EB30E8C'
            if ($signature.Status -ne 'Valid' -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne $expectedHash) {
                throw 'Inno Setup 安装程序的签名或 SHA256 不符合官方版本，已停止。'
            }
            $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', '/NOICONS', ('/DIR="' + $innoRoot + '"'))
            $process = Start-Process -FilePath $installer -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
            if ($process.ExitCode -ne 0) { throw "Inno Setup 安装失败：$($process.ExitCode)" }
        }
        $webviewBootstrap = Join-Path $toolRoot 'MicrosoftEdgeWebview2Setup.exe'
        if (-not (Test-Path -LiteralPath $webviewBootstrap)) {
            Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $webviewBootstrap
        }
        $signature = Get-AuthenticodeSignature -LiteralPath $webviewBootstrap
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
            throw 'Microsoft WebView2 安装程序的数字签名无效，已停止。'
        }
        & $innoCompiler "/DAppVersion=$version" desktop/installer.iss
        if ($LASTEXITCODE -ne 0) { throw 'Windows 安装包构建失败。' }
    }
    $hashes = Get-ChildItem -LiteralPath $releaseRoot -File | Where-Object { $_.Name -match "^YuekaoStudio-$([regex]::Escape($version))-windows-x64-(setup\.exe|portable\.zip)$" } | Get-FileHash -Algorithm SHA256
    $hashes | ForEach-Object { "$($_.Hash.ToLower())  $([IO.Path]::GetFileName($_.Path))" } | Set-Content (Join-Path $releaseRoot 'SHA256SUMS.txt') -Encoding UTF8
    Write-Host "已生成 Windows 发行文件：$releaseRoot"
} finally { Pop-Location }
