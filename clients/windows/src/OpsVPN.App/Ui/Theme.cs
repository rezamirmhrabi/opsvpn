using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Win32;

namespace OpsVPN.App.Ui;

/// <summary>Light/dark palettes (same colours as the Android app and the extension).</summary>
public static class Theme
{
    public static bool Dark { get; private set; }

    private static readonly Dictionary<string, string> Light = new()
    {
        ["Canvas"] = "#FAF7F5", ["Card"] = "#FFFFFF", ["Ink"] = "#2B1F2B", ["Muted"] = "#8B7A86", ["Line"] = "#EEE6EA",
        ["Soft"] = "#F3E9EF", ["Accent"] = "#7B4A6A", ["Hover"] = "#0A000000", ["Inverse"] = "#000000", ["OnInverse"] = "#FFFFFF",
        ["AmberText"] = "#A15C00",
    };

    private static readonly Dictionary<string, string> DarkPalette = new()
    {
        ["Canvas"] = "#0C0A0C", ["Card"] = "#17131A", ["Ink"] = "#F5F0ED", ["Muted"] = "#A89AA4", ["Line"] = "#29212A",
        ["Soft"] = "#241B26", ["Accent"] = "#C07FA6", ["Hover"] = "#14FFFFFF", ["Inverse"] = "#FFFFFF", ["OnInverse"] = "#000000",
        ["AmberText"] = "#F59E0B",
    };

    /// <param name="mode">light, dark or system.</param>
    public static void Apply(string mode)
    {
        Dark = mode == "dark" || (mode != "light" && SystemUsesDark());
        foreach (var (key, hex) in Dark ? DarkPalette : Light)
        {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            brush.Freeze();
            Application.Current.Resources[key] = brush;
        }
        foreach (Window w in Application.Current.Windows) TitleBar(w);
    }

    public static bool SystemUsesDark()
    {
        try
        {
            using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return k?.GetValue("AppsUseLightTheme") is int v && v == 0;
        }
        catch { return false; }
    }

    /// <summary>Dark window title bar on Windows 10 20H1+ / 11.</summary>
    public static void TitleBar(Window w)
    {
        var hwnd = new WindowInteropHelper(w).Handle;
        if (hwnd == IntPtr.Zero) return;
        var on = Dark ? 1 : 0;
        _ = DwmSetWindowAttribute(hwnd, 20, ref on, sizeof(int));
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
}
