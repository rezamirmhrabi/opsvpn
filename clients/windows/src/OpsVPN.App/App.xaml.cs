using System.Threading;
using System.Windows;
using OpsVPN.App.Services;
using OpsVPN.App.Ui;

namespace OpsVPN.App;

public partial class App : Application
{
    private const string InstanceName = "Local\\OpsVPN.App.v2";
    private Mutex? _single;
    private EventWaitHandle? _showSignal;

    public static AppController? Controller { get; private set; }
    public static MainWindow? Window { get; private set; }
    public static Tray? Tray { get; private set; }
    public static bool Quitting { get; set; }

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        // One instance per user: a second start just brings the window up.
        _single = new Mutex(true, InstanceName, out var first);
        _showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, InstanceName + ".show");
        if (!first)
        {
            _showSignal.Set();
            Shutdown();
            return;
        }
        new Thread(() =>
        {
            while (_showSignal.WaitOne()) Dispatcher.Invoke(ShowWindow);
        }) { IsBackground = true }.Start();

        DispatcherUnhandledException += (_, args) =>
        {
            args.Handled = true;
            if (Controller is not null) { Controller.Error = I18n.T("err_generic") + $" ({args.Exception.Message})"; Window?.Render(); }
        };

        var app = Controller = new AppController();
        I18n.Use(app.Settings.Language);
        Theme.Apply(app.Settings.Theme);
        Microsoft.Win32.SystemEvents.UserPreferenceChanged += (_, _) =>
        {
            if (app.Settings.Theme == "system") Dispatcher.Invoke(() => { Theme.Apply("system"); Window?.Render(); });
        };

        Window = new MainWindow(app);
        Window.Closing += (_, args) =>
        {
            if (Quitting) return;
            if (app.Settings.KeepInTray)
            {
                args.Cancel = true;
                Window.Hide();
            }
            else
            {
                args.Cancel = true;
                _ = QuitAsync();
            }
        };
        Tray = new Tray(app, ShowWindow, () => _ = QuitAsync());
        app.Alert += (title, body) => Tray.Balloon(title, body);

        var background = e.Args.Contains("--background");
        if (!background) Window.Show();
        await app.StartAsync();
    }

    public static void ShowWindow()
    {
        if (Window is null) return;
        Window.Show();
        if (Window.WindowState == WindowState.Minimized) Window.WindowState = WindowState.Normal;
        Window.Activate();
        Window.Topmost = true;
        Window.Topmost = false;
    }

    /// <summary>Quit: the VPN is turned off too (nothing keeps running without the app).</summary>
    public static async Task QuitAsync()
    {
        Quitting = true;
        try
        {
            if (Controller is { } c && (c.Connected || c.Connecting)) await c.DisconnectAsync();
        }
        finally
        {
            Tray?.Dispose();
            Current.Shutdown();
        }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        Tray?.Dispose();
        _single?.Dispose();
        base.OnExit(e);
    }
}
