using System.Drawing;
using System.Windows.Forms;
using OpsVPN.App.Services;

namespace OpsVPN.App.Ui;

/// <summary>Notification-area icon: shows the state, opens the window, connects/disconnects, quits.</summary>
public sealed class Tray : IDisposable
{
    private readonly AppController _app;
    private readonly NotifyIcon _icon;
    private readonly Icon _on;
    private readonly Icon _off;
    private readonly ToolStripMenuItem _open = new();
    private readonly ToolStripMenuItem _toggle = new();
    private readonly ToolStripMenuItem _quit = new();

    public Tray(AppController app, Action open, Action quit)
    {
        _app = app;
        _on = Load("tray-on.ico");
        _off = Load("tray-off.ico");
        _open.Click += (_, _) => open();
        _toggle.Click += async (_, _) => await _app.ToggleAsync();
        _quit.Click += (_, _) => quit();
        var menu = new ContextMenuStrip();
        menu.Items.AddRange([_open, _toggle, new ToolStripSeparator(), _quit]);
        _icon = new NotifyIcon { Icon = _off, Visible = true, ContextMenuStrip = menu };
        _icon.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) open(); };
        _app.Changed += Refresh;
        Refresh();
    }

    private static Icon Load(string name)
    {
        using var s = typeof(Tray).Assembly.GetManifestResourceStream(name)!;
        return new Icon(s);
    }

    public void Refresh()
    {
        var connected = _app.Connected;
        _icon.Icon = connected ? _on : _off;
        var state = I18n.T(connected ? "status_protected" : _app.Connecting ? "status_connecting" : "status_unprotected");
        var text = $"OpsVPN — {state}";
        _icon.Text = text.Length > 63 ? text[..63] : text;
        _open.Text = I18n.T("tray_open");
        _toggle.Text = I18n.T(connected || _app.Connecting ? "disconnect" : "connect");
        _toggle.Enabled = _app.SignedIn;
        _quit.Text = I18n.T("tray_quit");
        _icon.ContextMenuStrip!.RightToLeft = I18n.Rtl ? RightToLeft.Yes : RightToLeft.No;
    }

    public void Balloon(string title, string body) => _icon.ShowBalloonTip(5000, title, body, ToolTipIcon.Warning);

    public void Dispose()
    {
        _icon.Visible = false;
        _icon.Dispose();
    }
}
