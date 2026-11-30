// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Cache;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

internal enum State { Missing, Outdated, Current, Unknown, Disabled, Waiting, Downloading, Installing, Done, Failed }

// Une erreur dont le message peut être affiché tel quel.
internal sealed class UserError : Exception
{
    // Short est affiché sous chaque plugin quand le message complet est déjà en haut de la fenêtre.
    public readonly string Short;

    public UserError(string message, string shortMessage = null) : base(message) { Short = shortMessage ?? message; }
}

internal static class Text
{
    private static readonly bool French = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "fr";

    public static string T(string fr, string en) { return French ? fr : en; }
}

internal sealed class Plugin : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler PropertyChanged;

    public readonly int Version;
    public readonly string Hash;
    public readonly State Found;
    private readonly int? installed;

    public Plugin(string name, int version, string hash, State found, int? installed)
    {
        Name = name;
        Version = version;
        Hash = hash;
        Found = State = found;
        this.installed = installed;
        if (found == State.Disabled)
            Reason = Text.T("Désactivé dans Vencord Manager, il ne sera pas modifié.", "Disabled in Vencord Manager, it will not be changed.");
    }

    public string Name { get; private set; }
    public State State { get; private set; }
    public int Percent { get; private set; }
    public int Attempt { get; private set; }
    public string Reason { get; private set; }
    public bool Replace { get; set; }

    public string ReplaceLabel { get { return Text.T("Remplacer", "Replace"); } }
    public string ReplaceName { get { return ReplaceLabel + " " + Name; } }
    public bool CanReplace { get { return State == State.Unknown; } }
    public bool IsDownloading { get { return State == State.Downloading; } }
    public bool HasReason { get { return !String.IsNullOrEmpty(Reason); } }
    public bool ToInstall { get { return Found == State.Missing || Found == State.Outdated || (Found == State.Unknown && Replace); } }

    public string Status
    {
        get
        {
            switch (State)
            {
                case State.Missing: return Text.T("À installer", "To install");
                case State.Outdated: return Text.T("Mise à jour ", "Update ") + installed + " → " + Version;
                case State.Current: return Text.T("À jour", "Up to date");
                case State.Unknown: return Text.T("Version inconnue", "Unknown version");
                case State.Disabled: return Text.T("Désactivé", "Disabled");
                case State.Waiting: return Text.T("En attente", "Waiting");
                case State.Downloading:
                    return (Attempt > 1 ? Text.T("Nouvel essai ", "Retry ") + Attempt + "/3, " : Text.T("Téléchargement ", "Downloading ")) + Percent + " %";
                case State.Installing: return Text.T("Installation", "Installing");
                case State.Done: return Text.T("Installé", "Installed");
                default: return Text.T("Bloqué", "Blocked");
            }
        }
    }

    public void Set(State state, int percent = 0, int attempt = 1, string reason = null)
    {
        if (State == state && Percent == percent && Attempt == attempt && Reason == reason) return;
        State = state;
        Percent = percent;
        Attempt = attempt;
        Reason = reason;
        // Une chaîne vide actualise toutes les propriétés. WPF repasse lui-même sur le fil de la fenêtre.
        var changed = PropertyChanged;
        if (changed != null) changed(this, new PropertyChangedEventArgs(""));
    }
}

internal sealed class Installer
{
    private const string Repo = "smehk/vencord-userplugins";
    private const long MaxZipSize = 10 * 1024 * 1024;
    private const long MaxFileSize = 2 * 1024 * 1024;

    private readonly string release;
    private readonly int retryDelay;
    private readonly string settings;
    private readonly string data;

    public Installer(string release = "https://github.com/" + Repo + "/releases/download/plugins", int retryDelay = 5000)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        this.release = release;
        this.retryDelay = retryDelay;
        string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        settings = Path.Combine(local, "VencordLauncher");
        data = Path.Combine(local, "VencordUserplugins");
        Vencord = FindVencord();
    }

    public string Vencord { get; private set; }
    public string Backups { get { return Path.Combine(data, "sauvegardes"); } }
    private string Plugins { get { return Path.Combine(Vencord, "src", "userplugins"); } }

    // Même dossier que Vencord Manager : 3e ligne de ses préférences, sinon Documents\Vencord.
    private string FindVencord()
    {
        try
        {
            string[] lines = File.ReadAllLines(Path.Combine(settings, "preferences.txt"));
            if (lines.Length > 2 && Regex.IsMatch(lines[2], @"^[A-Za-z]:[\\/]")) return Path.GetFullPath(lines[2].Trim());
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (ArgumentException) { }
        catch (NotSupportedException) { }
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Vencord");
    }

    // Ne modifie rien : compare seulement les plugins installés à ceux de GitHub.
    public List<Plugin> Check()
    {
        Vencord = FindVencord();
        if (!IsVencord())
            throw new UserError(Text.T(
                "Vencord est introuvable dans « " + Vencord + " ». Ouvre Vencord Manager et attends qu’il ait fini de préparer Vencord, puis réessaie.",
                "Vencord was not found in “" + Vencord + "”. Open Vencord Manager, wait until it finishes setting up Vencord, then try again."));

        Dictionary<string, object> manifest;
        try
        {
            using (var buffer = new MemoryStream())
            {
                Download("updates.json", buffer, null);
                manifest = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(System.Text.Encoding.UTF8.GetString(buffer.ToArray()));
            }
        }
        catch (Exception error)
        {
            if (error is ArgumentException || error is InvalidOperationException && !(error is WebException)) throw InvalidList();
            throw new UserError(Explain(error));
        }
        if (manifest == null || manifest.Count == 0) throw InvalidList();

        var plugins = new List<Plugin>();
        foreach (var item in manifest.OrderBy(item => item.Key, StringComparer.OrdinalIgnoreCase))
        {
            var entry = item.Value as Dictionary<string, object>;
            object version = null, hash = null;
            if (!Regex.IsMatch(item.Key, @"\A[A-Za-z]+\z") || entry == null ||
                !entry.TryGetValue("version", out version) || !(version is int) ||
                !entry.TryGetValue("sha256", out hash) || !Regex.IsMatch(hash as string ?? "", @"\A[0-9a-f]{64}\z"))
                throw InvalidList();
            int? installed;
            State found = Find(item.Key, (int)version, out installed);
            plugins.Add(new Plugin(item.Key, (int)version, (string)hash, found, installed));
        }
        return plugins;
    }

    // Un plugin bloqué n'empêche pas d'installer les autres.
    public void Install(IList<Plugin> plugins)
    {
        foreach (var plugin in plugins) plugin.Set(State.Waiting);
        string id = Guid.NewGuid().ToString("N");
        string staging = Path.Combine(data, "telechargement-" + id);
        // Sur le même disque que userplugins, pour remplacer un plugin d'un seul coup. Supprimé à la fin.
        string swap = Path.Combine(Vencord, "src", ".plugins-import-" + id);
        FileStream operation = null;
        try
        {
            operation = LockVencord();
            try
            {
                Directory.CreateDirectory(Plugins);
                Directory.CreateDirectory(swap);
            }
            catch (Exception error)
            {
                if (!(error is IOException || error is UnauthorizedAccessException)) throw;
                throw new UserError(BlockedMessage(),
                    Text.T("Windows refuse l’écriture dans userplugins.", "Windows denied writing to userplugins."));
            }
            Directory.CreateDirectory(staging);

            string stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
            foreach (var plugin in plugins)
            {
                try
                {
                    string folder = Path.Combine(staging, plugin.Name);
                    Extract(DownloadPlugin(plugin, staging), folder, plugin);
                    plugin.Set(State.Installing);
                    Put(plugin, folder, swap, Path.Combine(Backups, plugin.Name + "-" + stamp));
                    plugin.Set(State.Done);
                }
                catch (Exception error)
                {
                    plugin.Set(State.Failed, reason: Explain(error));
                }
            }
        }
        catch (Exception error)
        {
            var failure = error as UserError ?? new UserError(Explain(error));
            foreach (var plugin in plugins) if (plugin.State == State.Waiting) plugin.Set(State.Failed, reason: failure.Short);
            throw failure;
        }
        finally
        {
            foreach (string folder in new[] { swap, staging }) Delete(folder, true);
            // Sans sauvegarde, aucun dossier vide ne reste : Delete refuse un dossier qui contient des fichiers.
            foreach (string folder in new[] { Backups, data }) Delete(folder, false);
            if (operation != null) operation.Dispose();
        }
    }

    private bool IsVencord()
    {
        try
        {
            if (!Directory.Exists(Path.Combine(Vencord, "src"))) return false;
            var package = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(Vencord, "package.json")));
            object name;
            return package != null && package.TryGetValue("name", out name) && "vencord".Equals(name);
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
    }

    private State Find(string name, int version, out int? installed)
    {
        installed = null;
        string target = Path.Combine(Plugins, name);
        if (Directory.Exists(Path.Combine(Plugins, ".vencord-disabled-" + name))) return State.Disabled;
        if (!Directory.Exists(target)) return State.Missing;
        installed = ReadVersion(target, name);
        if (installed == null) return State.Unknown;
        return installed < version ? State.Outdated : State.Current;
    }

    // Renvoie null si le dossier ne vient pas d'un ZIP numéroté de ce dépôt.
    private static int? ReadVersion(string folder, string name)
    {
        try
        {
            var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(folder, "version.json")));
            object source, version;
            if (json != null && json.TryGetValue("source", out source) && (Repo + "/" + name).Equals(source) &&
                json.TryGetValue("version", out version) && version is int) return (int)version;
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
        return null;
    }

    // Même verrou que Vencord Manager, pour ne pas écrire dans Vencord en même temps que lui.
    private FileStream LockVencord()
    {
        Directory.CreateDirectory(settings);
        try
        {
            return new FileStream(Path.Combine(settings, "operation.lock"), FileMode.OpenOrCreate, FileAccess.Write, FileShare.None);
        }
        catch (IOException error)
        {
            if (!IsSharing(error)) throw;
            throw new UserError(Text.T("Vencord Manager travaille déjà dans ce dossier. Attends qu’il ait fini, puis réessaie.",
                "Vencord Manager is already working in this folder. Wait until it finishes, then try again."));
        }
    }

    private string DownloadPlugin(Plugin plugin, string staging)
    {
        string zip = Path.Combine(staging, plugin.Name + ".zip");
        // GitHub peut encore renvoyer l'ancien ZIP après une publication.
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            if (attempt > 1) Thread.Sleep(retryDelay);
            int current = attempt;
            plugin.Set(State.Downloading, 0, current);
            using (var file = new FileStream(zip, FileMode.Create, FileAccess.ReadWrite))
            {
                Download(plugin.Name + ".zip", file, percent => plugin.Set(State.Downloading, percent, current));
                file.Position = 0;
                using (var sha = SHA256.Create())
                    if (BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "").ToLowerInvariant() == plugin.Hash) return zip;
            }
        }
        throw new UserError(Text.T("Le fichier de GitHub ne correspond pas à la version attendue. Il vient peut-être de changer. Réessaie dans quelques minutes.",
            "The file from GitHub does not match the expected version. It may have just changed. Try again in a few minutes."));
    }

    private void Download(string name, Stream output, Action<int> progress)
    {
        var request = (HttpWebRequest)WebRequest.Create(release + "/" + name);
        request.UserAgent = "Plugins-Vencord";
        request.Timeout = request.ReadWriteTimeout = 30000;
        request.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
        using (var response = request.GetResponse())
        using (var input = response.GetResponseStream())
            Copy(input, output, MaxZipSize, total =>
            {
                if (progress != null && response.ContentLength > 0) progress((int)Math.Min(100, total * 100 / response.ContentLength));
            });
    }

    private static void Copy(Stream input, Stream output, long limit, Action<long> progress)
    {
        var buffer = new byte[16 * 1024];
        long total = 0;
        int read;
        while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            total += read;
            if (total > limit) throw new UserError(Text.T("Le fichier est trop gros.", "The file is too large."));
            output.Write(buffer, 0, read);
            if (progress != null) progress(total);
        }
    }

    private static void Extract(string zip, string folder, Plugin plugin)
    {
        Directory.CreateDirectory(folder);
        using (var archive = ZipFile.OpenRead(zip))
            foreach (var entry in archive.Entries)
            {
                if (!Regex.IsMatch(entry.FullName, @"\A(?:[A-Za-z]+\.(?:tsx?|css)|version\.json|LICENSE)\z"))
                    throw new UserError(Text.T("Le ZIP contient un fichier inattendu.", "The ZIP contains an unexpected file."));
                if (File.Exists(Path.Combine(folder, entry.FullName)))
                    throw new UserError(Text.T("Le ZIP contient deux fois le même fichier.", "The ZIP contains the same file twice."));
                using (var input = entry.Open())
                using (var output = new FileStream(Path.Combine(folder, entry.FullName), FileMode.CreateNew))
                    Copy(input, output, MaxFileSize, null);
            }
        if (!(File.Exists(Path.Combine(folder, "index.ts")) || File.Exists(Path.Combine(folder, "index.tsx"))) ||
            ReadVersion(folder, plugin.Name) != plugin.Version)
            throw new UserError(Text.T("Le ZIP est incomplet.", "The ZIP is incomplete."));
    }

    private void Put(Plugin plugin, string folder, string swap, string backup)
    {
        // Le dossier a pu changer depuis la vérification : ne jamais remplacer sans accord.
        int? installed;
        if (!plugin.ToInstall || Find(plugin.Name, plugin.Version, out installed) != plugin.Found)
            throw new UserError(Text.T("Ce plugin a changé pendant l’installation, il n’a pas été modifié. Réessaie.",
                "This plugin changed during the installation and was left unchanged. Try again."));

        string target = Path.Combine(Plugins, plugin.Name);
        string next = Path.Combine(swap, plugin.Name);
        string previous = next + ".old";
        bool replace = plugin.Found != State.Missing;
        CopyFolder(folder, next);
        if (replace)
        {
            try
            {
                CopyFolder(target, backup);
                Directory.Move(target, previous);
            }
            catch (Exception)
            {
                // Le plugin n'a pas changé : cette sauvegarde est inutile.
                Delete(backup, true);
                throw;
            }
        }
        try
        {
            Directory.Move(next, target);
        }
        catch (Exception)
        {
            if (replace) Directory.Move(previous, target);
            throw;
        }
    }

    private static void CopyFolder(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (string file in Directory.GetFiles(from)) File.Copy(file, Path.Combine(to, Path.GetFileName(file)));
        foreach (string folder in Directory.GetDirectories(from)) CopyFolder(folder, Path.Combine(to, Path.GetFileName(folder)));
    }

    private static void Delete(string folder, bool recursive)
    {
        try { if (Directory.Exists(folder)) Directory.Delete(folder, recursive); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static UserError InvalidList()
    {
        return new UserError(Text.T("La liste des plugins reçue de GitHub est invalide. Réessaie dans quelques minutes.",
            "The plugin list received from GitHub is invalid. Try again in a few minutes."));
    }

    private string BlockedMessage()
    {
        if (!IsFolderProtectionOn())
            return Text.T("Impossible d’écrire dans « " + Plugins + " ». Vérifie que tu as le droit de modifier ce dossier.",
                "Cannot write to “" + Plugins + "”. Check that you are allowed to change this folder.");
        return Text.T(
            "Windows bloque probablement cette application avec l’accès contrôlé aux dossiers. Dans Sécurité Windows, ouvre « Protection contre les virus et menaces », « Gérer la protection contre les ransomwares », puis « Autoriser une application via un dispositif d’accès contrôlé aux dossiers ». Ajoute cette application depuis les applications récemment bloquées, puis réessaie. Tu pourras ensuite retirer l’autorisation.",
            "Windows is probably blocking this app with Controlled folder access. In Windows Security, open “Virus & threat protection”, “Manage ransomware protection”, then “Allow an app through Controlled folder access”. Add this app from the recently blocked apps, then try again. You can remove the permission afterwards.");
    }

    private static bool IsFolderProtectionOn()
    {
        const string key = @"Windows Defender\Windows Defender Exploit Guard\Controlled Folder Access";
        foreach (string root in new[] { @"SOFTWARE\Policies\Microsoft\", @"SOFTWARE\Microsoft\" })
        {
            try
            {
                using (var settings = Registry.LocalMachine.OpenSubKey(root + key))
                    if (settings != null && 1.Equals(settings.GetValue("EnableControlledFolderAccess"))) return true;
            }
            catch (System.Security.SecurityException) { }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
        }
        return false;
    }

    private static bool IsSharing(IOException error)
    {
        int code = error.HResult & 0xffff;
        return code == 32 || code == 33;
    }

    private static string Explain(Exception error)
    {
        if (error is UserError) return error.Message;

        var web = error as WebException;
        if (web != null)
        {
            var response = web.Response as HttpWebResponse;
            if (response != null)
            {
                int code = (int)response.StatusCode;
                return code == 404
                    ? Text.T("Ce fichier est introuvable sur GitHub (erreur 404).", "This file was not found on GitHub (error 404).")
                    : Text.T("GitHub a renvoyé l’erreur " + code + ". Réessaie dans quelques minutes.", "GitHub returned error " + code + ". Try again in a few minutes.");
            }
            return web.Status == WebExceptionStatus.Timeout
                ? Text.T("GitHub ne répond pas. Réessaie dans quelques minutes.", "GitHub is not responding. Try again in a few minutes.")
                : Text.T("Impossible de contacter GitHub. Vérifie ta connexion Internet.", "Cannot reach GitHub. Check your internet connection.");
        }

        if (error is InvalidDataException || error is ArgumentException || error is NotSupportedException)
            return Text.T("Le ZIP est abîmé.", "The ZIP is damaged.");

        var io = error as IOException;
        if (io != null && io.InnerException is System.Net.Sockets.SocketException)
            return Text.T("La connexion a été coupée pendant le téléchargement.", "The connection was lost during the download.");
        if (io != null && (io.HResult & 0xffff) == 112)
            return Text.T("Il n’y a plus assez de place sur le disque.", "There is not enough disk space.");
        if (io != null && IsSharing(io))
            return Text.T("Un fichier de ce plugin est ouvert dans une autre application. Ferme-la, puis réessaie.",
                "A file from this plugin is open in another app. Close it, then try again.");
        if (io != null && (io.HResult & 0xffff) == 5 || error is UnauthorizedAccessException)
            return Text.T("Windows refuse l’accès à ce plugin. Ferme les applications qui l’utilisent, puis réessaie.",
                "Windows denied access to this plugin. Close any apps using it, then try again.");
        return Text.T("Erreur inattendue : ", "Unexpected error: ") + error.Message;
    }
}
