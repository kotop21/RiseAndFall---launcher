#define MyAppName "Rise and Fall Launcher"
#define MyAppExeName "raf-launcher.exe"

#ifndef MyAppVersion
#define MyAppVersion "2.2.0"
#endif

[Setup]
AppId={{E4C6C67E-FC4F-4F20-A209-B6525FE09656}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher=Rise and Fall Community
AppPublisherURL=https://raf-game.com
AppSupportURL=https://github.com/kotop21/RiseAndFall---launcher/issues
AppUpdatesURL=https://github.com/kotop21/RiseAndFall---launcher/releases
DefaultDirName={autopf}\RiseAndFall-Launcher
DefaultGroupName={#MyAppName}
UsePreviousAppDir=yes
DirExistsWarning=auto
AllowNoIcons=yes
OutputDir=dist
OutputBaseFilename=RiseAndFall-Launcher_Setup_v{#MyAppVersion}
SetupIconFile=assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
WizardStyle=modern dynamic
WizardImageBackColorDynamicDark=#161616
WizardSmallImageBackColorDynamicDark=#0F0F0F
Compression=lzma2/ultra64
SolidCompression=yes
MinVersion=10.0.18362
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequiredOverridesAllowed=dialog commandline
CloseApplications=yes
CloseApplicationsFilter=*.exe,*.dll,*.node
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "ukrainian"; MessagesFile: "compiler:Languages\Ukrainian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
Type: files; Name: "{app}\gpuix-native.win32-x64-msvc.node"
Type: files; Name: "{app}\bin\raf-settings.exe"
Type: files; Name: "{app}\raf-launcher.exe.old"
Type: dirifempty; Name: "{app}\bin"
Type: filesandordirs; Name: "{app}\_internal"
Type: filesandordirs; Name: "{app}\app_old"
Type: filesandordirs; Name: "{app}\app_new"

[Files]
Source: "dist\raf-launcher.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\updater-state.bin"
Type: files; Name: "{app}\updater-state.bin.tmp"
Type: files; Name: "{app}\raf-launcher.exe.old"
Type: filesandordirs; Name: "{app}\app_old"
Type: filesandordirs; Name: "{app}\app_new"
Type: filesandordirs; Name: "{app}\app"
