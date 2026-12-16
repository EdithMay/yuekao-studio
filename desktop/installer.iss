; Copyright (c) 2026 EdithMay. All rights reserved.
#ifndef AppVersion
  #define AppVersion "0.1.3"
#endif
#define RepoRoot SourcePath + ".."

[Setup]
AppId={{3A07C914-90B0-42FA-A71C-CCDBD65E4A27}
AppName=粤考 Studio
AppVersion={#AppVersion}
AppPublisher=EdithMay
AppPublisherURL=https://github.com/EdithMay
AppCopyright=Copyright (c) 2026 EdithMay. All rights reserved.
VersionInfoVersion={#AppVersion}
VersionInfoCompany=EdithMay
VersionInfoDescription=粤考 Studio Windows 安装程序
DefaultDirName={localappdata}\Programs\YuekaoStudio
DefaultGroupName=粤考 Studio
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#RepoRoot}\release
OutputBaseFilename=YuekaoStudio-{#AppVersion}-windows-x64-setup
SetupIconFile={#RepoRoot}\desktop\generated\app.ico
UninstallDisplayIcon={app}\YuekaoStudio.exe
LicenseFile={#RepoRoot}\LICENSE
InfoBeforeFile={#RepoRoot}\desktop\使用说明.txt
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=YuekaoStudio.exe
RestartApplications=no
AppMutex=Local\EdithMay.YuekaoStudio
Uninstallable=yes

[Languages]
Name: "chinesesimplified"; MessagesFile: "{#RepoRoot}\desktop\locale\ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式："

[Files]
Source: "{#RepoRoot}\release\YuekaoStudio\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#RepoRoot}\.build-tools\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy

[Icons]
Name: "{group}\粤考 Studio"; Filename: "{app}\YuekaoStudio.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\粤考 Studio"; Filename: "{app}\YuekaoStudio.exe"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{group}\卸载粤考 Studio"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\YuekaoStudio.exe"; Description: "启动粤考 Studio"; Flags: nowait postinstall skipifsilent

[Code]
function WebView2Installed: Boolean;
var
  Version: String;
  Key: String;
begin
  Key := 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := (RegQueryStringValue(HKCU, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0')) or
            (RegQueryStringValue(HKLM32, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0')) or
            (RegQueryStringValue(HKLM64, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0'));
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExitCode: Integer;
begin
  Result := '';
  if not WebView2Installed then
  begin
    WizardForm.StatusLabel.Caption := '正在安装 Microsoft Edge WebView2，请保持网络连接…';
    ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
    if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
      Result := '无法启动 Microsoft WebView2 安装程序，请检查系统权限并重试。'
    else if not WebView2Installed then
      Result := 'WebView2 尚未安装完成。请连接网络后重新运行安装程序，或先安装 Microsoft Edge WebView2 Runtime。';
  end;
end;

// User data intentionally lives outside {app}; never add a data deletion rule.
