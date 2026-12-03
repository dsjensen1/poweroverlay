; Installationsprogram til PowerOverlay (Inno Setup 6)
; Installerer uden administrator-rettigheder i brugerens programmappe,
; laver genvej i Start-menuen (og evt. på skrivebordet) og en afinstallation.
; Bygges af GitHub Actions:  iscc /DMyAppVersion=x.y.z installer.iss

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#define MyAppName "PowerOverlay"
#define MyAppExe "PowerOverlay.exe"

[Setup]
AppId={{6E0B1C55-4C1B-4C4C-9E7E-5A9D0F3A2B71}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher=Munk & Dani
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=PowerOverlay-Setup
SetupIconFile=web\img\app.ico
UninstallDisplayIcon={app}\{#MyAppExe}
UninstallDisplayName={#MyAppName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no
ShowLanguageDialog=no

[Languages]
Name: "danish"; MessagesFile: "compiler:Languages\Danish.isl"

[Tasks]
Name: "desktopicon"; Description: "Opret genvej på skrivebordet"; GroupDescription: "Genveje:"

[Files]
Source: "dist\{#MyAppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"
Name: "{group}\Afinstallér {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"; Tasks: desktopicon

[Run]
; kører også ved stille opdatering (ingen skipifsilent), så appen starter igen af sig selv
Filename: "{app}\{#MyAppExe}"; Description: "Start {#MyAppName} nu"; Flags: nowait postinstall

[UninstallDelete]
; indstillinger, billeder og rundown i %LOCALAPPDATA%\PowerOverlay bevares med vilje ved afinstallation
Type: filesandordirs; Name: "{app}\data"
