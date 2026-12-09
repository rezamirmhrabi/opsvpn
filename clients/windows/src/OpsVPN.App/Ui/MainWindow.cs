using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using OpsVPN.App.Services;
using OpsVPN.Core;
using OpsVPN.Core.Models;
using OpsVPN.Core.Vpn;
using static OpsVPN.App.Ui.Kit;

namespace OpsVPN.App.Ui;

/// <summary>The app window. Screens are rebuilt from <see cref="AppController"/> state on every change.</summary>
public sealed class MainWindow : Window
{
    private const string Website = "https://opsvpn.live";
    private const string HelpUrl = "https://opsvpn.live/#faq";
    private const string PrivacyUrl = "https://opsvpn.live/#privacy";
    private const string SupportMail = "support@opsvpn.live";

    private readonly AppController _app;
    private readonly Grid _root = new();
    private readonly ContentControl _content = new();
    private readonly Grid _tabs = new();
    private readonly Grid _overlay = new() { Visibility = Visibility.Collapsed };

    /// <summary>welcome, signin, signup, home, locations, settings, protocol, language.</summary>
    private string _screen = "home";
    private bool _busy;
    private string _search = "";
    private bool _searchFocused;
    private string _formUser = "", _formPass = "", _formRepeat = "";
    private bool _favoritesOnly;

    // Updated every second without rebuilding the screen
    private TextBlock? _timer, _rx, _tx;

    public MainWindow(AppController app)
    {
        _app = app;
        Title = "OpsVPN";
        Width = 420;
        Height = 760;
        MinWidth = 360;
        MinHeight = 600;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Icon = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/Assets/logo.png"));
        SetResourceReference(BackgroundProperty, "Canvas");
        SetResourceReference(FontFamilyProperty, "UiFont");
        SetResourceReference(ForegroundProperty, "Ink");
        UseLayoutRounding = true;
        TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);

        _root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        _root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        var scroll = new ScrollViewer { Content = _content, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Padding = new Thickness(16, 14, 16, 16), Focusable = false };
        _root.Children.Add(scroll);
        Grid.SetRow(_tabs, 1);
        _root.Children.Add(_tabs);
        Grid.SetRowSpan(_overlay, 2);
        _root.Children.Add(_overlay);
        Content = _root;

        SourceInitialized += (_, _) => Theme.TitleBar(this);
        _app.Changed += () => Dispatcher.Invoke(Render);
        _app.StatusChanged += () => Dispatcher.Invoke(UpdateLive);
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape && _overlay.Visibility == Visibility.Visible) CloseDialog();
            else if (e.Key == Key.Escape && _screen is "protocol" or "language" or "devices") Go("settings");
        };
        Render();
    }

    private void Go(string screen)
    {
        _screen = screen;
        Render();
        if (_content.Parent is ScrollViewer sv) sv.ScrollToTop();
    }

    // ================================================================== render

    public void Render()
    {
        FlowDirection = I18n.Flow;
        Language = System.Windows.Markup.XmlLanguage.GetLanguage(I18n.Culture.IetfLanguageTag);
        if (!_app.SignedIn && _screen is not ("welcome" or "signin" or "signup")) _screen = "welcome";
        if (_app.SignedIn && _screen is "welcome" or "signin" or "signup")
        {
            _screen = "home";
            _formPass = _formRepeat = "";
        }

        _timer = _rx = _tx = null;
        _content.Content = _screen switch
        {
            "welcome" => Welcome(),
            "signin" or "signup" => AuthForm(_screen == "signup"),
            "locations" => Locations(),
            "settings" => SettingsScreen(),
            "protocol" => ProtocolPage(),
            "language" => LanguagePage(),
            "devices" => DevicesPage(),
            _ => Home(),
        };
        RenderTabs();
        UpdateLive();
    }

    private UIElement? ErrorBox() => _app.Error is { } e ? Note(e, "Red", "RedSoft") : null;

    private UIElement? ServiceNote() => _app.ServiceMissing ? Note(I18n.T("err_service"), "AmberText", "AmberSoft") : null;

    private async void Do(Func<Task> action)
    {
        if (_busy) return;
        _busy = true;
        Render();
        try { await action(); }
        finally { _busy = false; Render(); }
    }

    private static void Open(string url)
    {
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { /* no browser */ }
    }

    // ================================================================== welcome / auth

    private UIElement Welcome()
    {
        var cfg = _app.Config;
        var hero = Stack(8,
            Center(Logo(72)),
            Center(Text(I18n.T("auth_headline"), 24, FontWeights.Bold)),
            Center(Muted(I18n.T("auth_tagline"), 13.5)));
        hero.Margin = new Thickness(0, 26, 0, 10);
        foreach (var t in hero.Children.OfType<FrameworkElement>()) if (t is TextBlock tb) tb.TextAlignment = TextAlignment.Center;

        UIElement? trial = cfg is { TrialDays: > 0 } ? Note(I18n.Plural("trial_offer", cfg.TrialDays), "Accent", "Soft") : null;
        var google = Btn(I18n.T("continue_google"), "outline", () => Do(() => _app.SocialAsync("google")), "");
        var apple = Btn(I18n.T("continue_apple"), "dark", () => Do(() => _app.SocialAsync("apple")), "");
        google.IsEnabled = apple.IsEnabled = !_busy;
        var signup = Btn(I18n.T("signup_username"), "primary", () => { _app.Error = null; Go("signup"); });
        var have = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
        have.Children.Add(Muted(I18n.T("have_account"), 13.5));
        have.Children.Add(Link(I18n.T("sign_in"), () => { _app.Error = null; Go("signin"); }));
        var terms = Muted(I18n.T("terms_notice"), 11.5);
        terms.TextAlignment = TextAlignment.Center;

        return Stack(11, hero, trial, ErrorBox(), _busy ? Note(I18n.T("finish_in_browser"), "Accent", "Soft") : null,
            google, apple, signup, have, terms, ServiceNote());
    }

    private static FrameworkElement Center(FrameworkElement e)
    {
        e.HorizontalAlignment = HorizontalAlignment.Center;
        return e;
    }

    private UIElement AuthForm(bool signup)
    {
        var user = Input(I18n.T("username"), _formUser);
        var pass = Password(I18n.T("password"));
        var repeat = Password(I18n.T("repeat_password"));
        pass.Password = _formPass;
        repeat.Password = _formRepeat;
        user.TextChanged += (_, _) => _formUser = user.Text;
        pass.PasswordChanged += (_, _) => _formPass = pass.Password;
        repeat.PasswordChanged += (_, _) => _formRepeat = repeat.Password;
        var local = Muted("");
        local.SetResourceReference(TextBlock.ForegroundProperty, "Red");
        local.Visibility = Visibility.Collapsed;

        void Submit()
        {
            local.Visibility = Visibility.Collapsed;
            string? problem = null;
            if (signup && !OpsVPN.Core.Validation.Validate.IsUsername(user.Text.Trim())) problem = I18n.T("username_hint");
            else if (signup && pass.Password.Length < 8) problem = I18n.T("password_min");
            else if (signup && pass.Password != repeat.Password) problem = I18n.T("passwords_mismatch");
            else if (user.Text.Trim().Length == 0 || pass.Password.Length == 0) problem = I18n.T("err_wrong_credentials");
            if (problem is not null) { local.Text = problem; local.Visibility = Visibility.Visible; return; }
            var (u, p) = (user.Text.Trim(), pass.Password);
            Do(() => signup ? _app.SignUpAsync(u, p) : _app.SignInAsync(u, p));
        }
        foreach (var c in new Control[] { user, pass, repeat }) c.KeyDown += (_, e) => { if (e.Key == Key.Enter) Submit(); };

        var submit = Btn(_busy ? I18n.T("loading") : I18n.T(signup ? "create_account" : "sign_in"), "primary", Submit);
        submit.IsEnabled = !_busy;
        var other = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
        other.Children.Add(Muted(I18n.T(signup ? "have_account" : "new_to_opsvpn"), 13.5));
        other.Children.Add(Link(I18n.T(signup ? "sign_in" : "create_account"), () => { _app.Error = null; Go(signup ? "signin" : "signup"); }));

        var top = Row(IconButton(BackArrow, I18n.T("back"), () => { _app.Error = null; Go("welcome"); }), new Border());
        var form = Stack(11,
            top,
            Text(I18n.T(signup ? "create_account_title" : "welcome_back"), 24, FontWeights.Bold),
            Muted(I18n.T(signup ? "signup_desc" : "signin_desc"), 13.5),
            signup && _app.Config is { SignupEnabled: false } ? Note(I18n.T("signup_closed"), "AmberText", "AmberSoft") : null,
            ErrorBox(),
            Field(I18n.T("username"), user, signup ? I18n.T("username_hint") : null),
            Field(I18n.T("password"), pass, signup ? I18n.T("password_min") : null),
            signup ? Field(I18n.T("repeat_password"), repeat, null) : null,
            local,
            submit,
            other);
        Dispatcher.BeginInvoke(() =>
        {
            var target = user.Text.Length == 0 ? (Control)user : pass.Password.Length == 0 ? pass : signup && repeat.Password.Length == 0 ? repeat : null;
            target?.Focus();
        }, System.Windows.Threading.DispatcherPriority.Input);
        return form;
    }

    private static UIElement Field(string label, Control input, string? hint) =>
        Stack(5, Text(label, 12.5, FontWeights.SemiBold), input, hint is null ? null : Muted(hint, 11.5));

    // ================================================================== home

    private UIElement Home()
    {
        var st = _app.Status;
        var connected = _app.Connected;
        var connecting = _app.Connecting;
        var failed = !connected && !connecting && st.Status == ConnectionStatus.Error;

        var brand = new StackPanel { Orientation = Orientation.Horizontal };
        brand.Children.Add(Logo(28));
        var name = Text("OpsVPN", 18, FontWeights.ExtraBold, wrap: false);
        name.Margin = new Thickness(8, 0, 0, 0);
        name.VerticalAlignment = VerticalAlignment.Center;
        brand.Children.Add(name);
        var pill = connected ? Pill("● " + I18n.T("status_protected"), "Green", "GreenSoft")
            : connecting ? Pill("● " + I18n.T("status_connecting"), "AmberText", "AmberSoft")
            : Pill("● " + I18n.T("status_unprotected"), "Red", "RedSoft");
        var top = Row(null, brand, pill);

        // Big power button
        var ringColor = connected ? "Green" : connecting ? "Amber" : "Plum";
        var circle = new Ellipse { Width = 156, Height = 156, StrokeThickness = 10 };
        circle.SetResourceReference(Shape.StrokeProperty, connected ? "GreenSoft" : connecting ? "AmberSoft" : "Soft");
        var inner = new Ellipse { Width = 124, Height = 124 };
        inner.SetResourceReference(Shape.FillProperty, ringColor);
        var glyph = Icon(Icons.Power, 44, "OnInverse");
        glyph.Foreground = Brushes.White;
        glyph.HorizontalAlignment = HorizontalAlignment.Center;
        var power = new Grid { Width = 160, Height = 160, Cursor = Cursors.Hand, Background = Brushes.Transparent, Focusable = true };
        power.Children.Add(circle);
        power.Children.Add(inner);
        power.Children.Add(glyph);
        void Toggle()
        {
            if (_app.Connected || _app.Connecting) _ = _app.DisconnectAsync();
            else Do(_app.ConnectAsync);
        }
        power.MouseLeftButtonUp += (_, _) => Toggle();
        power.KeyDown += (_, e) => { if (e.Key is Key.Enter or Key.Space) Toggle(); };
        System.Windows.Automation.AutomationProperties.SetName(power, I18n.T(connected ? "disconnect" : "connect"));
        if (connecting)
        {
            var pulse = new DoubleAnimation(1, 0.45, TimeSpan.FromSeconds(0.9)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever };
            circle.BeginAnimation(OpacityProperty, pulse);
        }

        var headline = Text(I18n.T(connected ? "headline_protected" : connecting ? "headline_connecting" : failed ? "headline_failed" : "headline_unprotected"), 22, FontWeights.Bold);
        headline.TextAlignment = TextAlignment.Center;
        var protoName = ProtocolName(st.Protocol ?? _app.Settings.Protocol);
        var sub = Muted(connected ? I18n.T("notif_text", protoName) : connecting ? I18n.T("tap_cancel") : I18n.T("ip_visible"), 13.5);
        sub.TextAlignment = TextAlignment.Center;
        var hint = Muted(I18n.T(connected ? "tap_disconnect" : connecting ? "tap_cancel" : "tap_connect"), 12);
        hint.TextAlignment = TextAlignment.Center;

        _timer = Text("", 26, FontWeights.SemiBold);
        _timer.TextAlignment = TextAlignment.Center;
        _timer.FlowDirection = FlowDirection.LeftToRight;
        var timerBlock = connected ? Stack(0, Center(Muted(I18n.T("connected_time"), 12)), Center(_timer)) : null;

        _rx = Text("—", 15, FontWeights.SemiBold);
        _tx = Text("—", 15, FontWeights.SemiBold);
        var stats = new Grid();
        stats.ColumnDefinitions.Add(new ColumnDefinition());
        stats.ColumnDefinitions.Add(new ColumnDefinition());
        var down = Card(Row(IconBox(Icons.Down, "Green", "GreenSoft"), Stack(0, Muted(I18n.T("download")), _rx)), new Thickness(12));
        var up = Card(Row(IconBox(Icons.Up, "Accent", "Soft"), Stack(0, Muted(I18n.T("upload")), _tx)), new Thickness(12));
        down.Margin = new Thickness(0, 0, 5, 0);
        up.Margin = new Thickness(5, 0, 0, 0);
        Grid.SetColumn(up, 1);
        stats.Children.Add(down);
        stats.Children.Add(up);

        var server = connected || connecting ? _app.Settings.Servers.FirstOrDefault(s => s.Id == st.ServerId) ?? _app.Selected() : _app.Selected();
        var auto = _app.Settings.SelectedId == "auto";
        var location = Card(ListRow(Flag(server?.CountryCode, 34),
            server is null ? I18n.T("choose_location") : ServerTitle(server),
            auto ? I18n.T("optimal_location") : server?.City is { Length: > 0 } c ? c : I18n.T("tap_see_servers"),
            () => Go("locations"), Muted(I18n.T("change"), 13), Icon(Chevron, 12, "Muted")), new Thickness(2));

        var protocol = Card(ListRow(IconBox(Icons.Shield), I18n.T("protocol"), protoName, () => Go("protocol"),
            Muted(I18n.T("change"), 13), Icon(Chevron, 12, "Muted")), new Thickness(2));

        var kill = Card(SwitchRow(Icons.Lock, I18n.T("kill_switch"), I18n.T("kill_switch_home_desc"), _app.Settings.KillSwitch,
            on => Do(() => _app.ChangeVpnSettingAsync(s => s with { KillSwitch = on }))), new Thickness(2));

        UIElement? details = null;
        if (connected)
        {
            var ping = server is not null && _app.Pings.TryGetValue(server.Id, out var p) && p is int ms ? $"{ms} ms" : "—";
            details = Card(Stack(8,
                Detail(I18n.T("vpn_ip"), st.TunnelIp ?? "—"),
                Detail(I18n.T("server_ip"), server?.PublicIp ?? server?.Domain ?? "—"),
                Detail(I18n.T("ping"), ping)));
        }
        UIElement? blocked = !connected && !connecting && st.KillSwitchActive
            ? Stack(8, Note(I18n.T("kill_switch_win_desc"), "AmberText", "AmberSoft"), Btn(I18n.T("disconnect"), "outline", () => _ = _app.DisconnectAsync()))
            : null;

        var powerWrap = Center(power);
        powerWrap.Margin = new Thickness(0, 14, 0, 4);
        return Stack(12, top, powerWrap, hint, headline, sub, timerBlock, ErrorBox(), blocked, ServiceNote(),
            connected ? stats : null, location, protocol, kill, details);
    }

    private static Grid Detail(string label, string value)
    {
        var v = Text(value, 13.5, FontWeights.SemiBold, wrap: false);
        v.FlowDirection = FlowDirection.LeftToRight;
        return Row(null, Muted(label, 13.5), v);
    }

    private void UpdateLive()
    {
        var st = _app.Status;
        if (_timer is not null && st.ConnectedAt is { } at)
        {
            var d = DateTimeOffset.UtcNow - at;
            _timer.Text = d.TotalHours >= 1 ? $"{(int)d.TotalHours:00}:{d.Minutes:00}:{d.Seconds:00}" : $"{d.Minutes:00}:{d.Seconds:00}";
        }
        if (_rx is not null) _rx.Text = I18n.Bytes(st.RxBytes);
        if (_tx is not null) _tx.Text = I18n.Bytes(st.TxBytes);
    }

    private static string ServerTitle(ServerNode s) => string.IsNullOrEmpty(s.Name) ? s.Domain : s.Name;

    public static string ProtocolName(VpnProtocolKind p) => p switch
    {
        VpnProtocolKind.WireGuard => "WireGuard",
        VpnProtocolKind.Ikev2 => "IKEv2",
        VpnProtocolKind.OpenVpnUdp => "OpenVPN (UDP)",
        VpnProtocolKind.OpenVpnTcp => "OpenVPN (TCP)",
        _ => "Cisco AnyConnect",
    };

    // ================================================================== locations

    private UIElement Locations()
    {
        var servers = _app.Settings.Servers;
        var refresh = IconButton(Icons.Refresh, I18n.T("refresh"), () => Do(async () => { await _app.RefreshAsync(); await _app.PingAllAsync(); }));
        var top = Row(null, Stack(0, Text(I18n.T("locations"), 20, FontWeights.Bold), Muted(I18n.Plural("locations_count", servers.Count))), refresh);

        var search = Input(I18n.T("search_hint"), _search);
        search.GotKeyboardFocus += (_, _) => _searchFocused = true;
        search.LostKeyboardFocus += (_, _) => _searchFocused = false;
        if (_searchFocused) Dispatcher.BeginInvoke(() => { search.Focus(); search.CaretIndex = search.Text.Length; }, System.Windows.Threading.DispatcherPriority.Input);
        search.TextChanged += (_, _) =>
        {
            _search = search.Text;
            if (_listHost is not null) _listHost.Child = LocationList();
        };
        var seg = Segmented([("all", I18n.T("all_locations")), ("fav", I18n.T("favorites"))], _favoritesOnly ? "fav" : "all",
            v => { _favoritesOnly = v == "fav"; Render(); });
        var sort = Btn(I18n.T(_app.Settings.SortByName ? "sort_name" : "sort_latency"), "ghost",
            () => _app.ChangeSetting(s => s with { SortByName = !s.SortByName }), Icons.Sort);
        sort.Height = 36;
        sort.FontSize = 13;
        sort.HorizontalAlignment = HorizontalAlignment.Left;
        sort.Padding = new Thickness(12, 0, 12, 0);

        _listHost = new Border { Child = LocationList() };
        return Stack(11, top, search, seg, sort, ErrorBox(), _listHost);
    }

    private Border? _listHost;

    private UIElement LocationList()
    {
        var s = _app.Settings;
        var servers = s.Servers;
        if (servers.Count == 0) return Note(I18n.T("loading_servers"), "Muted", "Soft");
        var q = _search.Trim();
        IEnumerable<ServerNode> list = servers;
        if (_favoritesOnly) list = list.Where(x => s.Favorites.Contains(x.Id));
        if (q.Length > 0) list = list.Where(x => $"{x.Name} {x.City} {x.CountryCode}".Contains(q, StringComparison.CurrentCultureIgnoreCase));
        int Ping(ServerNode x) => _app.Pings.TryGetValue(x.Id, out var p) && p is int ms ? ms : int.MaxValue;
        list = s.SortByName ? list.OrderBy(x => x.Name, StringComparer.Create(I18n.Culture, true)) : list.OrderBy(Ping).ThenBy(x => x.Name);
        var items = list.ToList();

        var panel = new StackPanel();
        if (!_favoritesOnly && q.Length == 0)
        {
            var fastest = _app.Fastest();
            var autoRow = ListRow(IconBox(Icons.Vpn), I18n.T("optimal_location"),
                fastest is null ? null : I18n.T("fastest_for_you", ServerTitle(fastest)),
                () => Do(() => _app.SelectAsync("auto")),
                s.SelectedId == "auto" ? Icon(Icons.Check, 16, "Accent") : null);
            panel.Children.Add(Card(autoRow, new Thickness(2)));
            panel.Children.Add(new Border { Height = 10 });
        }
        if (items.Count == 0)
        {
            panel.Children.Add(Note(_favoritesOnly && q.Length == 0 ? I18n.T("favorites_empty") : I18n.T("no_match", q), "Muted", "Soft"));
            return panel;
        }
        var rows = new StackPanel();
        foreach (var server in items)
        {
            var id = server.Id;
            var ms = Ping(server);
            var pingText = Text(ms == int.MaxValue ? (_app.Pinging ? "…" : "—") : $"{ms} ms", 12.5, FontWeights.SemiBold,
                ms < 120 ? "Green" : ms < 250 ? "AmberText" : ms == int.MaxValue ? "Muted" : "Red", wrap: false);
            pingText.FlowDirection = FlowDirection.LeftToRight;
            var fav = s.Favorites.Contains(id);
            var star = IconButton(fav ? Icons.StarFill : Icons.Star, I18n.T("favorite"), () => _app.ToggleFavorite(id));
            star.Tag = "flat";
            star.Width = star.Height = 32;
            if (fav) star.SetResourceReference(ForegroundProperty, "Accent");
            var supported = _app.Supports(server);
            var row = ListRow(Flag(server.CountryCode, 32), ServerTitle(server),
                supported ? server.City : I18n.T("err_protocol_unavailable", ProtocolName(s.Protocol)),
                supported ? () => Do(async () => { await _app.SelectAsync(id); Go("home"); }) : null,
                pingText, star, s.SelectedId == id ? Icon(Icons.Check, 16, "Accent") : null);
            if (!supported) row.Opacity = 0.55;
            rows.Children.Add(row);
        }
        panel.Children.Add(Card(rows, new Thickness(2)));
        return panel;
    }

    // ================================================================== settings

    private UIElement SettingsScreen()
    {
        var s = _app.Settings;
        var acc = _app.Account;
        var provider = acc.Provider switch { "google" => I18n.T("provider_google"), "apple" => I18n.T("provider_apple"), _ => I18n.T("provider_password") };

        var avatar = new Border { Width = 46, Height = 46, CornerRadius = new CornerRadius(23) };
        avatar.SetResourceReference(Border.BackgroundProperty, "Plum");
        var initial = Text((acc.Username ?? "?")[..1].ToUpperInvariant(), 20, FontWeights.Bold);
        initial.Foreground = Brushes.White;
        initial.HorizontalAlignment = HorizontalAlignment.Center;
        initial.VerticalAlignment = VerticalAlignment.Center;
        avatar.Child = initial;

        string plan;
        string planBrush = "Green";
        if (s.AccountExpiresAt is null) plan = s.MaxDevices is null ? I18n.T("loading") : I18n.T("active_no_expiry");
        else if (DateTimeOffset.TryParse(s.AccountExpiresAt, out var exp) && exp < DateTimeOffset.UtcNow) { plan = I18n.T("expired_on", I18n.Date(s.AccountExpiresAt)); planBrush = "Red"; }
        else plan = I18n.T("active_till", I18n.Date(s.AccountExpiresAt));

        var account = Card(Stack(10,
            Row(avatar, Stack(0, Text(acc.Username ?? "", 16, FontWeights.Bold, wrap: false), Muted(I18n.T("signed_in_with", provider)))),
            Row(null, Muted(I18n.T("plan"), 13.5), Text(plan, 13.5, FontWeights.SemiBold, planBrush)),
            s.MaxDevices is int n ? Row(null, Muted(I18n.T("devices"), 13.5), Text(I18n.Plural("devices_count", n), 13.5, FontWeights.SemiBold)) : null,
            s.AccountCreatedAt is not null ? Row(null, Muted(I18n.T("member_since"), 13.5), Text(I18n.Date(s.AccountCreatedAt), 13.5, FontWeights.SemiBold)) : null));

        var accountActions = Card(Stack(0,
            ListRow(IconBox(Icons.Devices), I18n.T("devices"), I18n.T("devices_manage_desc"), OpenDevices, Icon(Chevron, 12, "Muted")),
            ListRow(IconBox(Icons.Link), I18n.T("manage_account"), I18n.T("manage_account_desc"), () => Open(Website), Icon(Chevron, 12, "Muted")),
            ListRow(IconBox(Icons.SignOut), I18n.T("log_out"), null, () => Confirm(I18n.T("log_out_q"), I18n.T("log_out_desc"), I18n.T("log_out"), false,
                () => Do(_app.SignOutAsync))),
            ListRow(IconBox(Icons.Delete, "Red", "RedSoft"), I18n.T("delete_account"), I18n.T("delete_account_desc"),
                () => Confirm(I18n.T("delete_q"), I18n.T("delete_desc"), I18n.T("delete"), true, () => Do(_app.DeleteAccountAsync)))), new Thickness(2));

        var connection = Card(Stack(0,
            ListRow(IconBox(Icons.Shield), I18n.T("vpn_protocol"), ProtocolName(s.Protocol), () => Go("protocol"), Icon(Chevron, 12, "Muted")),
            SwitchRow(Icons.Lock, I18n.T("kill_switch"), I18n.T("kill_switch_win_desc"), s.KillSwitch,
                on => Do(() => _app.ChangeVpnSettingAsync(x => x with { KillSwitch = on }))),
            SwitchRow(Icons.Network, I18n.T("bypass_lan"), I18n.T("bypass_lan_desc"), s.BypassLan,
                on => Do(() => _app.ChangeVpnSettingAsync(x => x with { BypassLan = on })))), new Thickness(2));

        var automation = Card(Stack(0,
            SwitchRow(null, I18n.T("connect_on_launch"), I18n.T("connect_on_launch_desc"), s.ConnectOnLaunch, on => _app.ChangeSetting(x => x with { ConnectOnLaunch = on })),
            SwitchRow(null, I18n.T("launch_at_login"), I18n.T("launch_at_login_desc"), s.LaunchAtLogin, on =>
            {
                try { StartupRegistration.Set(on); } catch { /* policy may forbid */ }
                _app.ChangeSetting(x => x with { LaunchAtLogin = on });
            }),
            SwitchRow(null, I18n.T("keep_in_tray"), I18n.T("keep_in_tray_desc"), s.KeepInTray, on => _app.ChangeSetting(x => x with { KeepInTray = on })),
            SwitchRow(null, I18n.T("disconnect_alert"), I18n.T("disconnect_alert_desc"), s.DisconnectAlert, on => _app.ChangeSetting(x => x with { DisconnectAlert = on }))), new Thickness(2));

        var theme = Segmented([("light", I18n.T("theme_light")), ("dark", I18n.T("theme_dark")), ("system", I18n.T("theme_system"))], s.Theme, v =>
        {
            _app.ChangeSetting(x => x with { Theme = v });
            Theme.Apply(v);
        });
        var langName = s.Language == "" ? I18n.T("lang_system") : I18n.Languages.FirstOrDefault(l => l.Code == s.Language).Name ?? s.Language;
        var appearance = Card(Stack(8, theme,
            ListRow(IconBox(Icons.Language), I18n.T("language"), langName, () => Go("language"), Icon(Chevron, 12, "Muted"))), new Thickness(6));

        var support = Card(Stack(0,
            ListRow(IconBox(Icons.Help), I18n.T("help_center"), null, () => Open(HelpUrl), Icon(Chevron, 12, "Muted")),
            ListRow(IconBox(Icons.Mail), I18n.T("contact_support"), SupportMail, () => Open($"mailto:{SupportMail}"), Icon(Chevron, 12, "Muted")),
            ListRow(IconBox(Icons.Info), I18n.T("privacy_policy"), null, () => Open(PrivacyUrl), Icon(Chevron, 12, "Muted"))), new Thickness(2));

        var reset = Btn(I18n.T("reset_vpn"), "outline", () => Confirm(I18n.T("reset_vpn_q"), I18n.T("reset_vpn_desc"), I18n.T("reset"), false,
            () => Do(() => _app.ChangeVpnSettingAsync(x => x.ResetVpn()))));
        var version = Muted(I18n.T("version_line_windows", OpsVPN.Core.Network.AppInfo.Version), 12);
        version.TextAlignment = TextAlignment.Center;

        return Stack(10, Text(I18n.T("settings"), 20, FontWeights.Bold), ErrorBox(),
            Section(I18n.T("account")), account, accountActions,
            Section(I18n.T("connection")), connection,
            Section(I18n.T("automation")), automation,
            Section(I18n.T("appearance")), appearance,
            Section(I18n.T("support")), support,
            reset, version);
    }

    private UIElement ProtocolPage()
    {
        var current = _app.Settings.Protocol;
        var rows = new StackPanel();
        (VpnProtocolKind Kind, string Desc, string Tag)[] list =
        [
            (VpnProtocolKind.WireGuard, "proto_wg_desc", "proto_wg_tag"),
            (VpnProtocolKind.Ikev2, "proto_ikev2_win_desc", "proto_ikev2_win_tag"),
            (VpnProtocolKind.OpenVpnUdp, "proto_ovpn_udp_desc", "proto_ovpn_udp_tag"),
            (VpnProtocolKind.OpenVpnTcp, "proto_ovpn_tcp_desc", "proto_ovpn_tcp_tag"),
            (VpnProtocolKind.OpenConnect, "proto_oc_desc", "proto_oc_tag"),
        ];
        foreach (var (kind, desc, tag) in list)
        {
            var title = new StackPanel { Orientation = Orientation.Horizontal };
            title.Children.Add(Text(ProtocolName(kind), 14.5, FontWeights.SemiBold, wrap: false));
            var pill = Pill(I18n.T(kind == VpnProtocolKind.WireGuard ? "recommended" : tag), "Accent", "Soft");
            pill.Margin = new Thickness(8, 0, 0, 0);
            title.Children.Add(pill);
            var radio = new Border { Width = 20, Height = 20, CornerRadius = new CornerRadius(10), BorderThickness = new Thickness(kind == current ? 6 : 2) };
            radio.SetResourceReference(Border.BorderBrushProperty, kind == current ? "Plum" : "Line");
            var middle = Stack(3, title, Muted(I18n.T(desc), 12.5));
            var row = new Button { Content = Row(radio, middle), Tag = "flat", Padding = new Thickness(12, 12, 12, 12) };
            row.SetResourceReference(StyleProperty, "Btn");
            var k = kind;
            row.Click += (_, _) => Do(async () => { await _app.ChangeVpnSettingAsync(x => x with { Protocol = k }); Go("settings"); });
            rows.Children.Add(row);
        }
        return Stack(12, Header(I18n.T("vpn_protocol")), Note(I18n.T("protocol_switch_note"), "Accent", "Soft"), ErrorBox(), Card(rows, new Thickness(2)));
    }

    private UIElement LanguagePage()
    {
        var rows = new StackPanel();
        foreach (var (code, name) in new[] { ("", I18n.T("lang_system")) }.Concat(I18n.Languages))
        {
            var c = code;
            var row = ListRow(null, name, null, () =>
            {
                _app.ChangeSetting(x => x with { Language = c });
                I18n.Use(c);
                App.Tray?.Refresh();
                Go("settings");
            }, _app.Settings.Language == code ? Icon(Icons.Check, 16, "Accent") : null);
            rows.Children.Add(row);
        }
        return Stack(12, Header(I18n.T("language")), Card(rows, new Thickness(2)));
    }

    // ================================================================== devices

    private List<AccountDevice>? _devices;
    private string? _devicesError;

    private void OpenDevices()
    {
        _devices = null;
        _devicesError = null;
        Go("devices");
        _ = LoadDevicesAsync();
    }

    private async Task LoadDevicesAsync()
    {
        try
        {
            _devices = await _app.Api.DevicesAsync();
            _devicesError = null;
        }
        catch (OpsError e) when (e.Key is "err_device_removed" or "err_proxy_auth")
        {
            await _app.SignedOutRemotelyAsync(e);
            return;
        }
        catch (OpsError e) { _devicesError = I18n.Error(e.Key, e.Args); }
        catch (Exception) { _devicesError = I18n.T("err_generic"); }
        if (_screen == "devices") Render();
    }

    private async Task RemoveDeviceAsync(AccountDevice d)
    {
        try
        {
            await _app.Api.RemoveDeviceAsync(d.DeviceId);
            _devices = _devices?.Where(x => x.DeviceId != d.DeviceId).ToList();
            _devicesError = null;
        }
        catch (OpsError e) when (e.Key is "err_device_removed" or "err_proxy_auth")
        {
            await _app.SignedOutRemotelyAsync(e);
        }
        catch (OpsError e) { _devicesError = I18n.Error(e.Key, e.Args, e.Detail); }
        catch (Exception) { _devicesError = I18n.T("err_generic"); }
    }

    private static (string Label, string Glyph) PlatformInfo(string? p) => p switch
    {
        "android" => ("Android", Icons.Phone),
        "ios" => ("iOS", Icons.Phone),
        "windows" => ("Windows", Icons.Laptop),
        "macos" => ("macOS", Icons.Laptop),
        "linux" => ("Linux", Icons.Laptop),
        "chrome" => ("Chrome", Icons.Globe),
        "firefox" => ("Firefox", Icons.Globe),
        "edge" => ("Edge", Icons.Globe),
        _ => ("", Icons.Devices),
    };

    private UIElement DevicesPage()
    {
        var parts = new List<UIElement?> { Header(I18n.T("devices")), Muted(I18n.T("devices_manage_desc"), 13) };
        if (_devicesError is { } err) parts.Add(Note(err, "Red", "RedSoft"));
        if (_devices is null)
        {
            if (_devicesError is null) parts.Add(Center(Muted(I18n.T("loading"), 13)));
            else parts.Add(Btn(I18n.T("refresh"), "outline", () => { _devicesError = null; Render(); _ = LoadDevicesAsync(); }));
            return Stack(12, parts.ToArray());
        }
        var rows = new StackPanel();
        foreach (var d in _devices)
        {
            var (platform, glyph) = PlatformInfo(d.Platform);
            var name = string.IsNullOrWhiteSpace(d.Name) ? I18n.T("device_unknown") : d.Name!;
            var when = DateTimeOffset.TryParse(d.LastSeen, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var seen)
                ? I18n.T("last_active", seen.ToLocalTime().ToString("g", I18n.Culture)) : "";
            var sub = string.Join(" · ", new[] { platform, when }.Where(x => x.Length > 0));
            UIElement end;
            if (d.Current) end = Pill(I18n.T("this_device"), "Green", "GreenSoft");
            else
            {
                var dev = d;
                end = Btn(I18n.T("remove_device"), "outline", () => Confirm(I18n.T("remove_device_q"), I18n.T("remove_device_desc", name), I18n.T("remove_device"), true,
                    () => Do(() => RemoveDeviceAsync(dev))));
            }
            rows.Children.Add(ListRow(IconBox(glyph), name, sub.Length > 0 ? sub : null, null, end));
        }
        parts.Add(Card(rows, new Thickness(2)));
        if (!_devices.Any(x => !x.Current)) parts.Add(Center(Muted(I18n.T("no_other_devices"), 13)));
        return Stack(12, parts.ToArray());
    }

    private UIElement Header(string title) =>
        Row(IconButton(BackArrow, I18n.T("back"), () => Go("settings")), Text(title, 19, FontWeights.Bold));

    // ================================================================== tabs

    private void RenderTabs()
    {
        _tabs.Children.Clear();
        _tabs.ColumnDefinitions.Clear();
        if (!_app.SignedIn) { _tabs.Visibility = Visibility.Collapsed; return; }
        _tabs.Visibility = Visibility.Visible;
        var bar = new Border { BorderThickness = new Thickness(0, 1, 0, 0), Padding = new Thickness(8, 6, 8, 8) };
        bar.SetResourceReference(Border.BackgroundProperty, "Card");
        bar.SetResourceReference(Border.BorderBrushProperty, "Line");
        var grid = new System.Windows.Controls.Primitives.UniformGrid { Rows = 1 };
        var active = _screen is "protocol" or "language" or "devices" ? "settings" : _screen;
        foreach (var (screen, glyph, label) in new[] { ("home", Icons.Power, "tab_vpn"), ("locations", Icons.Location, "locations"), ("settings", Icons.Settings, "settings") })
        {
            var on = active == screen;
            var color = on ? "Accent" : "Muted";
            var icon = Icon(glyph, 18, color);
            icon.HorizontalAlignment = HorizontalAlignment.Center;
            var text = Text(I18n.T(label), 11.5, on ? FontWeights.Bold : FontWeights.SemiBold, color, wrap: false);
            text.HorizontalAlignment = HorizontalAlignment.Center;
            var b = new Button { Content = Stack(3, icon, text), Tag = "flat", Height = 52, HorizontalContentAlignment = HorizontalAlignment.Center };
            b.SetResourceReference(StyleProperty, "Btn");
            System.Windows.Automation.AutomationProperties.SetName(b, I18n.T(label));
            var target = screen;
            b.Click += (_, _) => { _app.Error = null; Go(target); };
            grid.Children.Add(b);
        }
        bar.Child = grid;
        _tabs.Children.Add(bar);
    }

    // ================================================================== dialog

    private void Confirm(string title, string body, string action, bool danger, Action onConfirm)
    {
        _overlay.Children.Clear();
        _overlay.Background = new SolidColorBrush(Color.FromArgb(0x88, 0, 0, 0));
        var cancel = Btn(I18n.T("cancel"), "outline", CloseDialog);
        var ok = Btn(action, danger ? "danger" : "primary", () => { CloseDialog(); onConfirm(); });
        var buttons = new Grid();
        buttons.ColumnDefinitions.Add(new ColumnDefinition());
        buttons.ColumnDefinitions.Add(new ColumnDefinition());
        cancel.Margin = new Thickness(0, 0, 5, 0);
        ok.Margin = new Thickness(5, 0, 0, 0);
        Grid.SetColumn(ok, 1);
        buttons.Children.Add(cancel);
        buttons.Children.Add(ok);
        var card = Card(Stack(10, Text(title, 18, FontWeights.Bold), Muted(body, 13.5), buttons), new Thickness(18));
        card.Margin = new Thickness(24);
        card.VerticalAlignment = VerticalAlignment.Center;
        card.MaxWidth = 380;
        _overlay.Children.Add(card);
        _overlay.MouseLeftButtonDown += OverlayClick;
        _overlay.Visibility = Visibility.Visible;
        cancel.Focus();
    }

    private void OverlayClick(object sender, MouseButtonEventArgs e)
    {
        if (e.OriginalSource == _overlay) CloseDialog();
    }

    private void CloseDialog()
    {
        _overlay.MouseLeftButtonDown -= OverlayClick;
        _overlay.Visibility = Visibility.Collapsed;
        _overlay.Children.Clear();
    }
}
