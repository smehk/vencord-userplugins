@echo off
setlocal
title Plugins Vencord
rem Installe ou met a jour les plugins de github.com/smehk/vencord-userplugins dans Vencord.
set "PLUGINS_INSTALLER=%~f0"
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

$lock = $null
$staging = $null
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
    # Hors de src, car Vencord chargerait aussi les sauvegardes.
    $backups = [IO.Path]::Combine($vencord, 'userplugins-backup')
    $staging = [IO.Path]::Combine($backups, '.new-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($plugins)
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
        Get-Download "$($plugin.Name).zip" $zip
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $plugin.Hash) {
            throw (T "$($plugin.Name) : le téléchargement est incomplet ou vient de changer. Réessaie dans quelques minutes." `
                "$($plugin.Name): the download is incomplete or has just changed. Try again in a few minutes.")
        }
        Expand-Plugin $zip ([IO.Path]::Combine($staging, $plugin.Name)) $plugin
    }

    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($plugin in $install) {
        $target = [IO.Path]::Combine($plugins, $plugin.Name)
        $backup = [IO.Path]::Combine($backups, "$($plugin.Name)-$stamp")
        $replace = [IO.Directory]::Exists($target)
        if ($replace) { [IO.Directory]::Move($target, $backup) }
        try {
            [IO.Directory]::Move([IO.Path]::Combine($staging, $plugin.Name), $target)
        } catch {
            if ($replace) { [IO.Directory]::Move($backup, $target) }
            throw
        }
        Write-Host "  $($plugin.Name) : OK"
    }

    Write-Host ''
    if ($install.Count) {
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
        Write-Host (T "Si l'accès est refusé, l'accès contrôlé aux dossiers de Windows bloque peut-être PowerShell. Un fichier ouvert dans une autre application peut aussi bloquer l'installation." `
            'If access is denied, Windows controlled folder access may be blocking PowerShell. A file open in another app can also block the installation.')
    }
} finally {
    if ($staging -and [IO.Directory]::Exists($staging)) {
        try { [IO.Directory]::Delete($staging, $true) } catch { }
    }
    # Pas de dossier de sauvegarde vide.
    if ($staging -and [IO.Directory]::Exists($backups)) {
        try { [IO.Directory]::Delete($backups) } catch { }
    }
    if ($lock) { $lock.Dispose() }
}
exit $exitCode
