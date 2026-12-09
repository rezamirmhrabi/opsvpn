using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using OpsVPN.App.Services;

namespace OpsVPN.App.Ui;

/// <summary>Small helpers that build the UI in code (themed through DynamicResource keys).</summary>
public static class Kit
{
    public const string IconFont = "Segoe Fluent Icons, Segoe MDL2 Assets";

    public static class Icons
    {
        public const string Back = "", Forward = "", Settings = "", Globe = "", Shield = "",
            Location = "", Star = "", StarFill = "", Refresh = "", Search = "", Power = "",
            ChevronRight = "", ChevronLeft = "", Lock = "", Down = "", Up = "", Help = "",
            Mail = "", Info = "", Person = "", Delete = "", SignOut = "", Check = "",
            Sort = "", Network = "", Palette = "", Language = "", Link = "", Vpn = "",
            Devices = "", Phone = "", Laptop = "";
    }

    public static T Res<T>(this T el, DependencyProperty prop, string key) where T : FrameworkElement
    {
        el.SetResourceReference(prop, key);
        return el;
    }

    public static TextBlock Text(string text, double size = 14, FontWeight? weight = null, string brush = "Ink", bool wrap = true)
    {
        var t = new TextBlock
        {
            Text = text,
            FontSize = size,
            FontWeight = weight ?? FontWeights.Normal,
            TextWrapping = wrap ? TextWrapping.Wrap : TextWrapping.NoWrap,
            TextTrimming = wrap ? TextTrimming.None : TextTrimming.CharacterEllipsis,
        };
        t.SetResourceReference(TextBlock.FontFamilyProperty, "UiFont");
        return t.Res(TextBlock.ForegroundProperty, brush);
    }

    public static TextBlock Muted(string text, double size = 12.5) => Text(text, size, brush: "Muted");

    public static TextBlock Icon(string glyph, double size = 16, string brush = "Ink")
    {
        var t = Text(glyph, size, brush: brush, wrap: false);
        t.FontFamily = new FontFamily(IconFont);
        t.VerticalAlignment = VerticalAlignment.Center;
        t.FlowDirection = FlowDirection.LeftToRight;
        return t;
    }

    /// <summary>Back/forward arrows and chevrons that point the right way in RTL languages.</summary>
    public static string Chevron => I18n.Rtl ? Icons.ChevronLeft : Icons.ChevronRight;
    public static string BackArrow => I18n.Rtl ? Icons.Forward : Icons.Back;

    public static Button Btn(string text, string variant, Action onClick, string? icon = null)
    {
        var content = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
        if (icon is not null) content.Children.Add(new TextBlock { Text = icon, FontFamily = new FontFamily(IconFont), FontSize = 15, Margin = new Thickness(0, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center, Foreground = null });
        content.Children.Add(new TextBlock { Text = text, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis, Foreground = null });
        var b = new Button { Content = content, Tag = variant };
        b.SetResourceReference(FrameworkElement.StyleProperty, "Btn");
        foreach (var tb in content.Children.OfType<TextBlock>()) tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = b });
        b.Click += (_, _) => onClick();
        return b;
    }

    public static Button IconButton(string glyph, string tooltip, Action onClick)
    {
        var b = new Button { Content = glyph, ToolTip = tooltip };
        b.SetResourceReference(FrameworkElement.StyleProperty, "IconBtn");
        System.Windows.Automation.AutomationProperties.SetName(b, tooltip);
        b.Click += (_, _) => onClick();
        return b;
    }

    public static Button Link(string text, Action onClick)
    {
        var b = new Button { Content = text, Tag = "link" };
        b.SetResourceReference(FrameworkElement.StyleProperty, "Btn");
        b.Click += (_, _) => onClick();
        return b;
    }

    public static Border Card(UIElement child, Thickness? padding = null)
    {
        var b = new Border
        {
            Child = child,
            CornerRadius = new CornerRadius(18),
            BorderThickness = new Thickness(1),
            Padding = padding ?? new Thickness(14),
        };
        b.Res(Border.BackgroundProperty, "Card").Res(Border.BorderBrushProperty, "Line");
        return b;
    }

    public static StackPanel Stack(double gap, params UIElement?[] children)
    {
        var s = new StackPanel();
        var first = true;
        foreach (var c in children)
        {
            if (c is null) continue;
            if (!first && c is FrameworkElement fe) fe.Margin = new Thickness(fe.Margin.Left, fe.Margin.Top + gap, fe.Margin.Right, fe.Margin.Bottom);
            s.Children.Add(c);
            first = false;
        }
        return s;
    }

    /// <summary>A horizontal row: leading element, expanding middle, trailing elements.</summary>
    public static Grid Row(UIElement? leading, UIElement middle, params UIElement?[] trailing)
    {
        var g = new Grid();
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        var col = 0;
        if (leading is FrameworkElement l)
        {
            l.Margin = new Thickness(0, 0, 12, 0);
            l.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(l, 0);
            g.Children.Add(l);
        }
        if (middle is FrameworkElement m) m.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(middle, 1);
        g.Children.Add(middle);
        col = 2;
        foreach (var t in trailing)
        {
            if (t is not FrameworkElement f) continue;
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            f.Margin = new Thickness(8, 0, 0, 0);
            f.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(f, col++);
            g.Children.Add(f);
        }
        return g;
    }

    /// <summary>A clickable list row (title + optional subtitle).</summary>
    public static Button ListRow(UIElement? leading, string title, string? subtitle, Action? onClick, params UIElement?[] trailing)
    {
        var middle = Stack(1, Text(title, 14.5, FontWeights.SemiBold, wrap: false), subtitle is null ? null : Muted(subtitle));
        var row = Row(leading, middle, trailing);
        var b = new Button { Content = row, Tag = "flat", Padding = new Thickness(12, 10, 12, 10) };
        b.SetResourceReference(FrameworkElement.StyleProperty, "Btn");
        if (onClick is null) b.Cursor = Cursors.Arrow;
        else b.Click += (_, _) => onClick();
        b.MouseEnter += (_, _) => b.SetResourceReference(Control.BackgroundProperty, "Hover");
        b.MouseLeave += (_, _) => b.Background = Brushes.Transparent;
        return b;
    }

    public static CheckBox Switch(bool on, Action<bool> changed, string name)
    {
        var c = new CheckBox { IsChecked = on, VerticalAlignment = VerticalAlignment.Center };
        c.SetResourceReference(FrameworkElement.StyleProperty, "Switch");
        System.Windows.Automation.AutomationProperties.SetName(c, name);
        c.Click += (_, _) => changed(c.IsChecked == true);
        return c;
    }

    /// <summary>A settings row with a switch; clicking anywhere on the row toggles it.</summary>
    public static UIElement SwitchRow(string? glyph, string title, string? desc, bool on, Action<bool> changed)
    {
        var sw = Switch(on, changed, title);
        var row = ListRow(glyph is null ? null : IconBox(glyph), title, desc, () => { sw.IsChecked = !(sw.IsChecked == true); changed(sw.IsChecked == true); }, sw);
        if (row.Content is Grid g && g.Children.OfType<StackPanel>().FirstOrDefault() is { } s && s.Children[0] is TextBlock t) t.TextWrapping = TextWrapping.Wrap;
        return row;
    }

    public static Border IconBox(string glyph, string brush = "Accent", string bg = "Soft")
    {
        var b = new Border { Width = 34, Height = 34, CornerRadius = new CornerRadius(10), Child = Icon(glyph, 16, brush) };
        ((TextBlock)b.Child).HorizontalAlignment = HorizontalAlignment.Center;
        return b.Res(Border.BackgroundProperty, bg);
    }

    public static TextBlock Section(string title)
    {
        var t = Text(title.ToUpper(I18n.Culture), 12, FontWeights.Bold, "Muted");
        t.Margin = new Thickness(6, 10, 6, 2);
        return t;
    }

    public static Border Pill(string text, string fg, string bg)
    {
        var b = new Border
        {
            CornerRadius = new CornerRadius(20),
            Padding = new Thickness(10, 3, 10, 3),
            Child = Text(text, 12, FontWeights.SemiBold, fg, wrap: false),
            VerticalAlignment = VerticalAlignment.Center,
            HorizontalAlignment = HorizontalAlignment.Left,
        };
        return b.Res(Border.BackgroundProperty, bg);
    }

    public static Border Note(string text, string fg, string bg)
    {
        var b = new Border { CornerRadius = new CornerRadius(12), Padding = new Thickness(12, 9, 12, 9), Child = Text(text, 13, brush: fg) };
        return b.Res(Border.BackgroundProperty, bg);
    }

    private static readonly Dictionary<string, BitmapImage?> FlagCache = new();

    public static FrameworkElement Flag(string? countryCode, double size = 30)
    {
        var cc = (countryCode ?? "").ToLowerInvariant();
        if (!FlagCache.TryGetValue(cc, out var img))
        {
            img = null;
            if (cc.Length == 2 && cc.All(char.IsAsciiLetterLower))
            {
                try
                {
                    var bi = new BitmapImage();
                    bi.BeginInit();
                    bi.UriSource = new Uri($"pack://application:,,,/flags/{cc}.png");
                    bi.CacheOption = BitmapCacheOption.OnLoad;
                    bi.EndInit();
                    bi.Freeze();
                    img = bi;
                }
                catch { /* no flag for this code */ }
            }
            FlagCache[cc] = img;
        }
        if (img is null)
        {
            var globe = IconBox(Icons.Globe);
            globe.Width = globe.Height = size;
            globe.CornerRadius = new CornerRadius(size / 2);
            return globe;
        }
        return new Image { Source = img, Width = size, Height = size };
    }

    public static Image Logo(double size)
    {
        var bi = new BitmapImage(new Uri("pack://application:,,,/Assets/logo.png"));
        return new Image { Source = bi, Width = size, Height = size };
    }

    /// <summary>A segmented control (e.g. theme, All/Favorites).</summary>
    public static Border Segmented(IEnumerable<(string Value, string Label)> items, string selected, Action<string> pick)
    {
        var grid = new UniformGridPanel();
        foreach (var (value, label) in items)
        {
            var on = value == selected;
            var b = new Button { Content = Text(label, 13, FontWeights.SemiBold, on ? "Ink" : "Muted", wrap: false), Tag = "flat", Height = 34, Padding = new Thickness(6, 0, 6, 0) };
            b.SetResourceReference(FrameworkElement.StyleProperty, "Btn");
            if (on) b.SetResourceReference(Control.BackgroundProperty, "Card");
            ((TextBlock)b.Content).HorizontalAlignment = HorizontalAlignment.Center;
            b.Click += (_, _) => pick(value);
            grid.Children.Add(b);
        }
        var border = new Border { CornerRadius = new CornerRadius(14), Padding = new Thickness(3), Child = grid };
        return border.Res(Border.BackgroundProperty, "Soft");
    }

    /// <summary>Equal-width columns (System.Windows.Controls.Primitives.UniformGrid with one row).</summary>
    private sealed class UniformGridPanel : System.Windows.Controls.Primitives.UniformGrid
    {
        public UniformGridPanel() => Rows = 1;
    }

    public static TextBox Input(string placeholder, string value = "")
    {
        var t = new TextBox { Text = value };
        AddPlaceholder(t, placeholder, () => t.Text.Length == 0);
        return t;
    }

    public static PasswordBox Password(string placeholder)
    {
        var p = new PasswordBox();
        AddPlaceholder(p, placeholder, () => p.Password.Length == 0);
        return p;
    }

    /// <summary>Placeholder text drawn behind an empty input.</summary>
    private static void AddPlaceholder(Control input, string placeholder, Func<bool> empty)
    {
        System.Windows.Automation.AutomationProperties.SetName(input, placeholder);
        var hint = new VisualBrush
        {
            Stretch = Stretch.None,
            AlignmentX = I18n.Rtl ? AlignmentX.Right : AlignmentX.Left,
            AlignmentY = AlignmentY.Center,
            Visual = new TextBlock { Text = placeholder, FontSize = 14, Margin = new Thickness(13, 0, 13, 0), Foreground = new SolidColorBrush(Color.FromRgb(0x8B, 0x7A, 0x86)), FlowDirection = I18n.Flow },
        };
        void Update()
        {
            if (empty()) input.Background = hint;
            else input.SetResourceReference(Control.BackgroundProperty, "Card");
        }
        input.Loaded += (_, _) => Update();
        if (input is TextBox tb) tb.TextChanged += (_, _) => Update();
        if (input is PasswordBox pb) pb.PasswordChanged += (_, _) => Update();
    }
}
