// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Threading;

[assembly: AssemblyTitle("Plugins pour Vencord")]
[assembly: AssemblyProduct("Plugins pour Vencord")]
[assembly: AssemblyVersion("1.0.0.0")]

internal sealed class App
{
    private readonly Installer installer;
    private readonly Window window;
    private List<Plugin> plugins = new List<Plugin>();
    private Func<Task> action;
    private bool busy;

    public App(Installer installer)
    {
        this.installer = installer;
        using (var xaml = Assembly.GetExecutingAssembly().GetManifestResourceStream("Window.xaml"))
            window = (Window)XamlReader.Load(xaml);
        window.Title = View<TextBlock>("Heading").Text = Text.T("Plugins pour Vencord", "Plugins for Vencord");
        ShowFolder();
        View<Button>("Action").Click += async (sender, e) => { if (action != null) await action(); };
        // Cocher un plugin sans version change ce que fera le bouton. Contrairement à Click,
        // ces événements fonctionnent aussi avec un lecteur d'écran.
        var ticked = new RoutedEventHandler((sender, e) => window.Dispatcher.BeginInvoke(new Action(() =>
        {
            if (View<ItemsControl>("List").IsEnabled) ShowReady();
        })));
        window.AddHandler(ToggleButton.CheckedEvent, ticked);
        window.AddHandler(ToggleButton.UncheckedEvent, ticked);
        window.Closing += (sender, e) =>
        {
            if (!busy) return;
            e.Cancel = true;
            View<TextBlock>("Summary").Text = Text.T("Attends la fin avant de fermer la fenêtre.", "Wait until this finishes before closing the window.");
        };
        window.SourceInitialized += (sender, e) =>
        {
            int dark = 1;
            DwmSetWindowAttribute(new WindowInteropHelper(window).Handle, 20, ref dark, sizeof(int));
        };
    }

    public Window Window { get { return window; } }

    [STAThread]
    private static void Main()
    {
        var app = new App(new Installer());
        app.window.Loaded += async (sender, e) => await app.Check();
        new Application().Run(app.window);
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    private T View<T>(string name) where T : class { return (T)window.FindName(name); }

    private async Task Check()
    {
        if (await Refresh()) ShowReady();
    }

    private async Task<bool> Refresh()
    {
        Begin(Text.T("Recherche des dernières versions…", "Checking for the latest versions…"), Text.T("Recherche…", "Checking…"));
        // Garde les choix de la personne quand elle réessaie.
        var replace = new HashSet<string>(plugins.Where(plugin => plugin.Replace).Select(plugin => plugin.Name));
        UserError error = null;
        try
        {
            var found = await Task.Run(() => installer.Check());
            foreach (var plugin in found) plugin.Replace = replace.Contains(plugin.Name);
            Show(found);
        }
        catch (UserError failure) { error = failure; }
        ShowFolder();
        busy = false;
        if (error == null) return true;
        ShowNotice(error.Message);
        Ready(Text.T("Aucun plugin n’a été modifié.", "No plugin was changed."), Text.T("Réessayer", "Try again"), Check);
        return false;
    }

    private async Task Install()
    {
        var selected = plugins.Where(plugin => plugin.ToInstall).ToList();
        Begin(Text.T("Installation des plugins…", "Installing plugins…"), Text.T("Installation…", "Installing…"));
        UserError error = null;
        try { await Task.Run(() => installer.Install(selected)); }
        catch (UserError failure) { error = failure; }
        busy = false;
        ShowResult(selected, error);
    }

    private async Task Retry()
    {
        if (!await Refresh()) return;
        if (plugins.Any(plugin => plugin.ToInstall)) await Install();
        else ShowReady();
    }

    public void Show(List<Plugin> found)
    {
        plugins = found;
        foreach (var plugin in plugins) plugin.PropertyChanged += (sender, e) => Follow((Plugin)sender);
        View<ItemsControl>("List").ItemsSource = plugins;
    }

    // Garde visible le plugin en cours de téléchargement.
    private void Follow(Plugin plugin)
    {
        if (plugin.State != State.Downloading || plugin.Percent != 0) return;
        window.Dispatcher.BeginInvoke(new Action(() =>
        {
            var row = View<ItemsControl>("List").ItemContainerGenerator.ContainerFromItem(plugin) as FrameworkElement;
            if (row != null) row.BringIntoView();
        }), DispatcherPriority.Background);
    }

    public void ShowReady()
    {
        if (busy) return;
        int count = plugins.Count(plugin => plugin.ToInstall);
        string summary = count == 0
            ? Text.T("Rien à installer.", "Nothing to install.")
            : count + (count == 1 ? Text.T(" plugin à installer ou mettre à jour.", " plugin to install or update.")
                                  : Text.T(" plugins à installer ou mettre à jour.", " plugins to install or update."));
        if (plugins.Any(plugin => plugin.Found == State.Unknown))
            summary += Text.T(" Les plugins sans version peuvent contenir tes modifications. Coche seulement ceux à remplacer. Une sauvegarde sera gardée.",
                " Plugins without a version may contain your changes. Only tick the ones to replace. A backup will be kept.");
        if (count == 0) Ready(summary, Text.T("Fermer", "Close"), Close);
        else Ready(summary, Text.T("Installer", "Install"), Install);
    }

    public void ShowResult(List<Plugin> selected, UserError error)
    {
        int done = selected.Count(plugin => plugin.State == State.Done);
        int failed = selected.Count - done;
        if (failed > 0)
        {
            if (error != null) ShowNotice(error.Message);
            Ready(error != null && done == 0
                    ? Text.T("Aucun plugin n’a été modifié.", "No plugin was changed.")
                    : Text.T("Installés : ", "Installed: ") + done + Text.T(". Bloqués : ", ". Blocked: ") + failed
                        + Text.T(". La raison est indiquée sous chaque plugin bloqué.", ". The reason is shown below each blocked plugin."),
                Text.T("Réessayer", "Try again"), Retry);
            View<ItemsControl>("List").IsEnabled = false;
            return;
        }
        string summary = Text.T("Terminé. Dans Vencord Manager, clique sur « Appliquer à… ».", "Done. In Vencord Manager, click “Apply to…”.");
        if (selected.Any(plugin => plugin.Found != State.Missing))
            summary += Text.T(" Sauvegardes : ", " Backups: ") + installer.Backups;
        Ready(summary, Text.T("Fermer", "Close"), Close);
        // Les cases ne servent plus tant que la liste n'a pas été actualisée.
        View<ItemsControl>("List").IsEnabled = false;
    }

    public void ShowNotice(string message)
    {
        View<TextBlock>("NoticeText").Text = message;
        View<Border>("Notice").Visibility = message == null ? Visibility.Collapsed : Visibility.Visible;
    }

    private void ShowFolder()
    {
        var folder = View<TextBlock>("Folder");
        folder.Text = installer.Vencord;
        folder.ToolTip = installer.Vencord;
    }

    private Task Close()
    {
        window.Close();
        return Task.FromResult(true);
    }

    public void Begin(string summary, string label)
    {
        busy = true;
        ShowNotice(null);
        View<TextBlock>("Summary").Text = summary;
        var button = View<Button>("Action");
        button.Content = label;
        button.IsEnabled = false;
        View<ItemsControl>("List").IsEnabled = false;
    }

    private void Ready(string summary, string label, Func<Task> next)
    {
        action = next;
        View<TextBlock>("Summary").Text = summary;
        var button = View<Button>("Action");
        button.Content = label;
        button.IsEnabled = true;
        View<ItemsControl>("List").IsEnabled = true;
    }
}
