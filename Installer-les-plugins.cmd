@echo off
setlocal
title Plugins Vencord
rem Installe ou met a jour les plugins de github.com/smehk/vencord-userplugins dans Vencord.
set "PLUGINS_INSTALLER=%~f0"
rem Sans cela, les modules de PowerShell 7 empechent Windows PowerShell de trouver ses commandes.
set "PSModulePath="
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -Command "$code = [IO.File]::ReadAllText($env:PLUGINS_INSTALLER, [Text.Encoding]::UTF8); & ([ScriptBlock]::Create($code.Substring($code.LastIndexOf('# --- PowerShell ---'))))"
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%

# --- PowerShell ---
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression

$repo = 'smehk/vencord-userplugins'
$release = "https://github.com/$repo/releases/download/plugins"
$maxFileSize = 2MB
$french = (Get-UICulture).TwoLetterISOLanguageName -eq 'fr'

function T([string]$fr, [string]$en) { if ($french) { $fr } else { $en } }

function Get-Download([string]$name, [string]$path) {
    # WebClient accepte aussi les chemins avec des crochets.
    $client = New-Object Net.WebClient
    try { $client.DownloadFile("$release/$name", $path) } finally { $client.Dispose() }
}

# Renvoie $null si le dossier ne vient pas d'un ZIP numéroté de ce dépôt.
function Get-PluginVersion([string]$folder, [string]$name) {
    try {
        $data = [IO.File]::ReadAllText([IO.Path]::Combine($folder, 'version.json')) | ConvertFrom-Json
        if ($data.source -ceq "$repo/$name" -and $data.version -is [int]) { return $data.version }
    } catch { }
    return $null
}

function Expand-Plugin([string]$zip, [string]$folder, $plugin) {
    [void][IO.Directory]::CreateDirectory($folder)
    $stream = [IO.File]::OpenRead($zip)
    try {
        $archive = New-Object IO.Compression.ZipArchive $stream
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName -cnotmatch '\A(?:[A-Za-z]+\.(?:tsx?|css)|version\.json|LICENSE)\z' -or $entry.Length -gt $maxFileSize) {
                throw (T "$($plugin.Name) : le ZIP contient un fichier inattendu." "$($plugin.Name): the ZIP contains an unexpected file.")
            }
            $source = $entry.Open()
            # CreateNew refuse deux fichiers du même nom.
            $target = New-Object IO.FileStream ([IO.Path]::Combine($folder, $entry.FullName)), ([IO.FileMode]::CreateNew)
            try { $source.CopyTo($target) } finally { $target.Dispose(); $source.Dispose() }
        }
    } finally { $stream.Dispose() }

    $hasIndex = [IO.File]::Exists([IO.Path]::Combine($folder, 'index.ts')) -or [IO.File]::Exists([IO.Path]::Combine($folder, 'index.tsx'))
    if (-not $hasIndex -or (Get-PluginVersion $folder $plugin.Name) -ne $plugin.Version) {
        throw (T "$($plugin.Name) : le ZIP est incomplet." "$($plugin.Name): the ZIP is incomplete.")
    }
}

function Copy-Folder([string]$from, [string]$to) {
    [void][IO.Directory]::CreateDirectory($to)
    foreach ($file in [IO.Directory]::GetFiles($from)) { [IO.File]::Copy($file, [IO.Path]::Combine($to, [IO.Path]::GetFileName($file))) }
    foreach ($folder in [IO.Directory]::GetDirectories($from)) { Copy-Folder $folder ([IO.Path]::Combine($to, [IO.Path]::GetFileName($folder))) }
}

function Get-BlockedMessage([string]$folder) {
    $protected = $false
    try { $protected = (Get-MpPreference -ErrorAction Stop).EnableControlledFolderAccess -eq 1 } catch { }
    if (-not $protected) {
        return (T "Impossible d'écrire dans « $folder ». Vérifie que tu as le droit de modifier ce dossier. Aucun plugin n'a été modifié." `
            "Cannot write to `"$folder`". Check that you are allowed to change this folder. No plugin was changed.")
    }
    return (T @"
Impossible d'écrire dans « $folder ».
L'accès contrôlé aux dossiers de Windows est activé et bloque probablement PowerShell. Aucun plugin n'a été modifié.

Tu as deux possibilités :
  1. Sans autoriser PowerShell : télécharge les ZIP que tu veux, extrais chacun dans un dossier du même nom,
     puis glisse ces dossiers dans l'onglet Plugins de Vencord Manager. Il n'accepte que les plugins absents.
  2. Avec cet installateur : Sécurité Windows > Protection contre les virus et menaces >
     Gérer la protection contre les ransomwares > Autoriser une application via un dispositif d'accès contrôlé
     aux dossiers > Ajouter une application autorisée > Applications récemment bloquées > powershell.exe.
     Relance ce fichier, puis retire PowerShell de la liste : tant qu'il y est, tous les scripts PowerShell
     peuvent modifier tes dossiers protégés.
"@ @"
Cannot write to "$folder".
Windows controlled folder access is turned on and is probably blocking PowerShell. No plugin was changed.

You have two options:
  1. Without allowing PowerShell: download the ZIP files you want, extract each one into a folder with the same
     name, then drag these folders into the Plugins tab of Vencord Manager. It only accepts missing plugins.
  2. With this installer: Windows Security > Virus & threat protection > Manage ransomware protection >
     Allow an app through Controlled folder access > Add an allowed app > Recently blocked apps > powershell.exe.
     Run this file again, then remove PowerShell from the list: while it is there, every PowerShell script
     can change your protected folders.
"@)
}

$lock = $null
$staging = $null
$swap = $null
$data = $null
$backups = $null
$exitCode = 0
try {
    # Même dossier que Vencord Manager : 3e ligne de ses préférences, sinon Documents\Vencord.
    $settings = [IO.Path]::Combine($env:LOCALAPPDATA, 'VencordLauncher')
    $preferences = [IO.Path]::Combine($settings, 'preferences.txt')
    $vencord = ''
    if ([IO.File]::Exists($preferences)) {
        $lines = [IO.File]::ReadAllLines($preferences)
        if ($lines.Count -gt 2) { $vencord = $lines[2].Trim() }
    }
    if (-not $vencord) { $vencord = [IO.Path]::Combine([Environment]::GetFolderPath('MyDocuments'), 'Vencord') }

    $package = [IO.Path]::Combine($vencord, 'package.json')
    $isVencord = [IO.File]::Exists($package) -and [IO.Directory]::Exists([IO.Path]::Combine($vencord, 'src')) -and
        ([IO.File]::ReadAllText($package) | ConvertFrom-Json).name -eq 'vencord'
    if (-not $isVencord) {
        throw (T "Vencord est introuvable dans « $vencord ». Ouvre Vencord Manager et attends qu'il ait fini de préparer Vencord, puis relance ce fichier." `
            "Vencord was not found in `"$vencord`". Open Vencord Manager, wait until it finishes setting up Vencord, then run this file again.")
    }
    Write-Host (T "Dossier de Vencord : $vencord" "Vencord folder: $vencord")

    # Même verrou que Vencord Manager, pour ne pas écrire dans Vencord en même temps que lui.
    [void][IO.Directory]::CreateDirectory($settings)
    try {
        $lock = New-Object IO.FileStream ([IO.Path]::Combine($settings, 'operation.lock')), ([IO.FileMode]::OpenOrCreate), ([IO.FileAccess]::Write), ([IO.FileShare]::None)
    } catch {
        throw (T "Vencord Manager travaille déjà dans ce dossier. Attends qu'il ait fini, puis relance ce fichier." `
            "Vencord Manager is already working in this folder. Wait until it finishes, then run this file again.")
    }

    $plugins = [IO.Path]::Combine($vencord, 'src', 'userplugins')
    # Les téléchargements et les sauvegardes restent hors de Vencord.
    $data = [IO.Path]::Combine($env:LOCALAPPDATA, 'VencordUserplugins')
    $backups = [IO.Path]::Combine($data, 'sauvegardes')
    $id = [Guid]::NewGuid().ToString('N')
    # Sur le même disque que userplugins, pour remplacer un plugin d'un seul coup. Supprimé à la fin.
    $swap = [IO.Path]::Combine($vencord, 'src', ".plugins-import-$id")
    try {
        [void][IO.Directory]::CreateDirectory($plugins)
        [void][IO.Directory]::CreateDirectory($swap)
    } catch {
        throw (Get-BlockedMessage $plugins)
    }
    $staging = [IO.Path]::Combine($data, "telechargement-$id")
    [void][IO.Directory]::CreateDirectory($staging)

    Write-Host (T 'Recherche des dernières versions...' 'Checking for the latest versions...')
    $manifestFile = [IO.Path]::Combine($staging, 'updates.json')
    Get-Download 'updates.json' $manifestFile
    $manifest = [IO.File]::ReadAllText($manifestFile) | ConvertFrom-Json

    $install = @()
    $unknown = @()
    Write-Host ''
    foreach ($item in $manifest.PSObject.Properties) {
        $plugin = [pscustomobject]@{ Name = $item.Name; Version = $item.Value.version; Hash = $item.Value.sha256 }
        if ($plugin.Name -cnotmatch '\A[A-Za-z]+\z' -or $plugin.Version -isnot [int] -or $plugin.Hash -cnotmatch '\A[0-9a-f]{64}\z') {
            throw (T 'La liste des plugins est invalide.' 'The plugin list is invalid.')
        }
        $target = [IO.Path]::Combine($plugins, $plugin.Name)
        $disabled = [IO.Path]::Combine($plugins, '.vencord-disabled-' + $plugin.Name)

        if ([IO.Directory]::Exists($disabled)) {
            Write-Host "  $($plugin.Name) : $(T 'désactivé dans Vencord Manager, non modifié' 'disabled in Vencord Manager, left unchanged')"
        } elseif (-not [IO.Directory]::Exists($target)) {
            Write-Host "  $($plugin.Name) : $(T 'à installer' 'to install')"
            $install += $plugin
        } else {
            $installed = Get-PluginVersion $target $plugin.Name
            if ($null -eq $installed) {
                Write-Host "  $($plugin.Name) : $(T 'déjà présent, sans numéro de version' 'already there, without a version number')"
                $unknown += $plugin
            } elseif ($installed -lt $plugin.Version) {
                Write-Host "  $($plugin.Name) : $(T 'à mettre à jour' 'to update') ($installed -> $($plugin.Version))"
                $install += $plugin
            } else {
                Write-Host "  $($plugin.Name) : $(T 'déjà à jour' 'already up to date')"
            }
        }
    }

    if ($unknown.Count) {
        Write-Host ''
        Write-Host (T "Impossible de savoir si ces plugins sont plus anciens : $($unknown.Name -join ', ')." `
            "Cannot tell whether these plugins are older: $($unknown.Name -join ', ').")
        Write-Host (T 'Ils peuvent contenir tes propres modifications. Si tu les remplaces, une sauvegarde sera gardée.' `
            'They may contain your own changes. If you replace them, a backup will be kept.')
        if ((Read-Host (T 'Les remplacer ? (o/N)' 'Replace them? (y/N)')) -match '\A\s*[oOyY]') { $install += $unknown }
    }

    # Tout est téléchargé et vérifié avant de modifier un seul plugin.
    if ($install.Count) { Write-Host "`n$(T 'Téléchargement...' 'Downloading...')" }
    foreach ($plugin in $install) {
        $zip = [IO.Path]::Combine($staging, $plugin.Name + '.zip')
        # GitHub peut encore renvoyer l'ancien ZIP après une publication.
        $verified = $false
        for ($try = 1; $try -le 3 -and -not $verified; $try++) {
            if ($try -gt 1) { Start-Sleep -Seconds 5 }
            Get-Download "$($plugin.Name).zip" $zip
            $verified = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -eq $plugin.Hash
        }
        if (-not $verified) {
            throw (T "$($plugin.Name) : le téléchargement est incomplet ou vient de changer. Réessaie dans quelques minutes." `
                "$($plugin.Name): the download is incomplete or has just changed. Try again in a few minutes.")
        }
        Expand-Plugin $zip ([IO.Path]::Combine($staging, $plugin.Name)) $plugin
    }

    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($plugin in $install) {
        $target = [IO.Path]::Combine($plugins, $plugin.Name)
        $backup = [IO.Path]::Combine($backups, "$($plugin.Name)-$stamp")
        $new = [IO.Path]::Combine($swap, $plugin.Name)
        $old = [IO.Path]::Combine($swap, "$($plugin.Name).old")
        $replace = [IO.Directory]::Exists($target)
        Copy-Folder ([IO.Path]::Combine($staging, $plugin.Name)) $new
        if ($replace) {
            try {
                Copy-Folder $target $backup
                [IO.Directory]::Move($target, $old)
            } catch {
                # Le plugin n'a pas changé : cette sauvegarde est inutile.
                try { [IO.Directory]::Delete($backup, $true) } catch { }
                throw
            }
        }
        try {
            [IO.Directory]::Move($new, $target)
        } catch {
            if ($replace) { [IO.Directory]::Move($old, $target) }
            throw
        }
        Write-Host "  $($plugin.Name) : OK"
    }

    Write-Host ''
    if ($install.Count) {
        if ([IO.Directory]::Exists($backups)) { Write-Host (T "Sauvegardes : $backups" "Backups: $backups") }
        Write-Host -ForegroundColor Green (T "Terminé. Ouvre Vencord Manager et clique sur « Appliquer »." 'Done. Open Vencord Manager and click "Apply".')
        Write-Host (T 'Active ensuite les plugins dans Discord : Paramètres > Vencord > Plugins.' `
            'Then enable the plugins in Discord: Settings > Vencord > Plugins.')
    } else {
        Write-Host -ForegroundColor Green (T 'Rien à installer.' 'Nothing to install.')
    }
} catch {
    $exitCode = 1
    $reason = $_.Exception.GetBaseException()
    Write-Host ''
    Write-Host -ForegroundColor Red "$(T 'Erreur' 'Error') : $($reason.Message)"
    if ($reason -is [IO.IOException] -or $reason -is [UnauthorizedAccessException]) {
        Write-Host (T "Un fichier est peut-être ouvert dans une autre application, ou Windows a refusé l'accès. Ferme les fichiers ouverts, puis relance ce fichier." `
            'A file may be open in another app, or Windows may have denied access. Close any open files, then run this file again.')
    }
} finally {
    foreach ($folder in $swap, $staging) {
        if ($folder -and [IO.Directory]::Exists($folder)) {
            try { [IO.Directory]::Delete($folder, $true) } catch { }
        }
    }
    # Sans sauvegarde, aucun dossier vide ne reste : Delete refuse un dossier qui contient des fichiers.
    foreach ($folder in $backups, $data) {
        if ($folder -and [IO.Directory]::Exists($folder)) {
            try { [IO.Directory]::Delete($folder) } catch { }
        }
    }
    if ($lock) { $lock.Dispose() }
}
exit $exitCode
