using OpsVPN.Service;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "OpsVPN Service";
});
builder.Services.AddHostedService<VpnServiceWorker>();

var host = builder.Build();
host.Run();
