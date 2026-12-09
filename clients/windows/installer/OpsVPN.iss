; OpsVPN for Windows - Inno Setup script (build on Windows: iscc installer\OpsVPN.iss after build.sh/publish).
#define AppVersion "2.1.0"

[Setup]
AppId={{6E0E4B3A-6A1D-4E57-9C1E-0D3B5B0F9A21}
AppName=OpsVPN
AppVersion={#AppVersion}
AppPublisher=OpsVPN
AppPublisherURL=https://opsvpn.live
DefaultDirName={autopf}\OpsVPN
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist
OutputBaseFilename=OpsVPN-Setup-{#AppVersion}
SetupIconFile=..\src\OpsVPN.App\Assets\opsvpn.ico
UninstallDisplayIcon={app}\OpsVPN.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "uk"; MessagesFile: "compiler:Languages\Ukrainian.isl"

[Files]
Source: "..\dist\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\OpsVPN"; Filename: "{app}\OpsVPN.exe"
Name: "{autodesktop}\OpsVPN"; Filename: "{app}\OpsVPN.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Run]
Filename: "{sys}\sc.exe"; Parameters: "create OpsVPN binPath= ""{app}\OpsVPN.Service.exe"" start= auto obj= LocalSystem DisplayName= OpsVPN"; Flags: runhidden
Filename: "{sys}\sc.exe"; Parameters: "failure OpsVPN reset= 86400 actions= restart/3000/restart/5000/restart/30000"; Flags: runhidden
Filename: "{sys}\sc.exe"; Parameters: "sidtype OpsVPN unrestricted"; Flags: runhidden
Filename: "{sys}\sc.exe"; Parameters: "start OpsVPN"; Flags: runhidden
Filename: "{app}\OpsVPN.exe"; Description: "{cm:LaunchProgram,OpsVPN}"; Flags: nowait postinstall skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\sc.exe"; Parameters: "stop OpsVPN"; Flags: runhidden; RunOnceId: "StopSvc"
Filename: "{sys}\sc.exe"; Parameters: "delete OpsVPN"; Flags: runhidden; RunOnceId: "DelSvc"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=all group=OpsVPN"; Flags: runhidden; RunOnceId: "DelFw"

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
var Code: Integer;
begin
  if CurStep = ssInstall then
  begin
    Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM OpsVPN.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{sys}\sc.exe'), 'stop OpsVPN', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{sys}\sc.exe'), 'delete OpsVPN', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;
