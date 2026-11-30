# Compile l'application avec le compilateur inclus dans Windows : Build.ps1 -OutputPath Plugins-Vencord.exe
param([Parameter(Mandatory)][string] $OutputPath)

$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$references = @('WPF\WindowsBase', 'WPF\PresentationCore', 'WPF\PresentationFramework', 'System.Xaml', 'System.Web.Extensions',
    'System.IO.Compression', 'System.IO.Compression.FileSystem') | ForEach-Object { "/reference:$framework\$_.dll" }

& "$framework\csc.exe" /nologo /codepage:65001 /target:winexe /optimize+ /warnaserror+ "/out:$output" @references `
    "/win32manifest:$PSScriptRoot\app.manifest" "/resource:$PSScriptRoot\Window.xaml,Window.xaml" `
    "$PSScriptRoot\Core.cs" "$PSScriptRoot\App.cs"
if ($LASTEXITCODE -ne 0) { throw "La compilation a échoué." }
