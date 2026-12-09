using OpsVPN.Service;
using OpsVPN.Service.Infra;

// Runs as the "OpsVPN" Windows service (LocalSystem). The app talks to it over a
// named pipe; see PipeServer for who may connect and what they may ask.
var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(o => o.ServiceName = "OpsVPN");
builder.Logging.AddEventLog(o => o.SourceName = "OpsVPN");
builder.Services.AddSingleton<KillSwitch>();
builder.Services.AddSingleton<VpnController>();
builder.Services.AddHostedService<PipeServer>();
builder.Build().Run();
