# De Office Assistent naast de Windows Verkenner installeren, voor jezelf
# (geen beheerdersrechten nodig). Start met installeer.cmd (dubbelklikken).
#
#   installeer.cmd            installeren of bijwerken (de oude wordt overschreven)
#   verwijder.cmd             weer verwijderen
#
# Wat het doet:
#   - een eigen Python (de embeddable versie van python.org) in
#     %LOCALAPPDATA%\OfficeAssistent\python, met pywebview (WebView2),
#     pywin32 en pypdf; je bestaande Python blijft zoals hij is;
#   - het programma in %LOCALAPPDATA%\OfficeAssistent\app;
#   - het rechtermuismenu "Office Assistent" bij bestanden, mappen en de
#     achtergrond van een map (in Windows 11 onder "Meer opties weergeven");
#   - een snelkoppeling in het Startmenu.
# Inloggen en instellingen (in %LOCALAPPDATA%\OfficeAssistent\web en \cache)
# blijven bij bijwerken bewaard.

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$Doel = Join-Path $env:LOCALAPPDATA "OfficeAssistent"
$Py = Join-Path $Doel "python"
$App = Join-Path $Doel "app"
$PyVersie = "3.12.8"

function Ok($t) { Write-Host "  [OK] $t" -ForegroundColor Green }
function Let($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Stop-Met($t) { Write-Host "  [X]  $t" -ForegroundColor Red; Read-Host "Druk op Enter om te sluiten"; exit 1 }

Write-Host ""
Write-Host "Office Assistent voor de Windows Verkenner" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path (Join-Path $Hier "instellingen.json"))) {
  Let "instellingen.json ontbreekt: download de assistent van de Office-pagina van je omgeving (daar zit het adres in)."
}

# 1. WebView2 (in Windows 11 standaard; in Windows 10 meestal via Edge).
$wv = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
$heeftWv = @("HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wv", "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv", "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$wv") |
  Where-Object { (Test-Path $_) -and (Get-ItemProperty $_ -ErrorAction SilentlyContinue).pv } | Select-Object -First 1
if ($heeftWv) { Ok "WebView2 aanwezig" } else { Let "WebView2 niet gevonden. Installeer de Evergreen Runtime: https://developer.microsoft.com/microsoft-edge/webview2/" }

# 2. Een eigen Python, alleen als die er nog niet is (of een andere versie is).
New-Item -ItemType Directory -Force -Path $Doel, $App | Out-Null
$pythonw = Join-Path $Py "pythonw.exe"
$python = Join-Path $Py "python.exe"
$huidig = if (Test-Path $python) { (& $python -c "import platform; print(platform.python_version())" 2>$null) } else { "" }
if ($huidig -ne $PyVersie) {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "amd64" }
  $zip = Join-Path $env:TEMP "python-$PyVersie-embed-$arch.zip"
  try {
    Invoke-WebRequest "https://www.python.org/ftp/python/$PyVersie/python-$PyVersie-embed-$arch.zip" -OutFile $zip -UseBasicParsing
  } catch { Stop-Met "Python kon niet worden gedownload (python.org). Is er internet, of blokkeert een proxy het?" }
  if (Test-Path $Py) { Remove-Item -Recurse -Force $Py }
  Expand-Archive $zip -DestinationPath $Py -Force
  Remove-Item $zip
  # site-packages aanzetten (de embeddable versie doet dat niet vanzelf) en de map van het programma erbij.
  $pth = Get-ChildItem $Py -Filter "python*._pth" | Select-Object -First 1
  $regels = Get-Content $pth.FullName | Where-Object { $_ -notmatch "^#?\s*import site" }
  Set-Content $pth.FullName -Value ($regels + @("Lib\site-packages", "..\app", "import site")) -Encoding ascii
  try {
    Invoke-WebRequest "https://bootstrap.pypa.io/get-pip.py" -OutFile (Join-Path $Py "get-pip.py") -UseBasicParsing
  } catch { Stop-Met "pip kon niet worden gedownload (bootstrap.pypa.io)." }
  & $python (Join-Path $Py "get-pip.py") --no-warn-script-location -q
  if ($LASTEXITCODE -ne 0) { Stop-Met "pip kon niet worden geinstalleerd." }
  Ok "Python $PyVersie in $Py"
} else { Ok "Python $PyVersie (al aanwezig)" }
& $python -m pip install -q --no-warn-script-location --upgrade "pywebview>=5,<6" pywin32 pypdf
if ($LASTEXITCODE -ne 0) { Stop-Met "pywebview, pywin32 of pypdf kon niet worden geinstalleerd (pypi.org)." }
Ok "pywebview, pywin32 en pypdf"

# 3. Het programma (de oude versie wordt overschreven; je inlog en instellingen blijven).
foreach ($m in @("oa_verkenner", "oa_windows", "iconen")) {
  if (Test-Path (Join-Path $App $m)) { Remove-Item -Recurse -Force (Join-Path $App $m) }
  Copy-Item -Recurse (Join-Path $Hier $m) (Join-Path $App $m)
}
Copy-Item (Join-Path $Hier "start.pyw"), (Join-Path $Hier "versie.txt") $App -Force
if (Test-Path (Join-Path $Hier "instellingen.json")) { Copy-Item (Join-Path $Hier "instellingen.json") $App -Force }
# De pictogrammen voor mappen die een dossier of zaak zijn (desktop.ini verwijst hiernaar).
$ico = Join-Path $Doel "data\iconen"
New-Item -ItemType Directory -Force -Path $ico | Out-Null
Copy-Item (Join-Path $Hier "iconen\*.ico") $ico -Force
$versie = (Get-Content (Join-Path $Hier "versie.txt")).Trim()
Ok "Office Assistent $versie in $App"

# 4. Het rechtermuismenu (alleen voor jou: HKCU).
$start = "`"$pythonw`" `"$(Join-Path $App 'start.pyw')`""
$icoon = Join-Path $App "iconen\oa-verkenner.ico"
function Menu($sleutel, $arg) {
  $basis = "HKCU:\Software\Classes\$sleutel\shell\OfficeAssistent"
  if (Test-Path -LiteralPath $basis) { Remove-Item -LiteralPath $basis -Recurse -Force }
  New-Item -Path $basis -Force | Out-Null
  Set-ItemProperty -LiteralPath $basis -Name "MUIVerb" -Value "Office Assistent"
  Set-ItemProperty -LiteralPath $basis -Name "Icon" -Value $icoon
  Set-ItemProperty -LiteralPath $basis -Name "SubCommands" -Value ""
  $items = @(@("01openen", "Assistent openen", ""), @("02meta", "Metadateren", "--module meta "), @("03clas", "Classificeren", "--module clas "))
  foreach ($i in $items) {
    $k = "$basis\shell\$($i[0])"
    New-Item -Path "$k\command" -Force | Out-Null
    Set-ItemProperty -LiteralPath $k -Name "MUIVerb" -Value $i[1]
    Set-ItemProperty -LiteralPath "$k\command" -Name "(default)" -Value "$start $($i[2])`"$arg`""
  }
}
Menu "*" "%1"
Menu "Directory" "%1"
Menu "Directory\Background" "%V"
Ok "Rechtermuismenu Office Assistent (Windows 11: onder Meer opties weergeven)"

# 5. Snelkoppeling in het Startmenu.
$lnk = Join-Path ([Environment]::GetFolderPath("Programs")) "Office Assistent.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $pythonw
$s.Arguments = "`"$(Join-Path $App 'start.pyw')`""
$s.WorkingDirectory = $App
$s.IconLocation = $icoon
$s.Description = "De Office Assistent naast de Verkenner"
$s.Save()
Ok "Snelkoppeling Office Assistent in het Startmenu"

Write-Host ""
Write-Host "Klaar. Klik met de rechtermuisknop op een document of map: Office Assistent." -ForegroundColor Cyan
Write-Host "Of start Office Assistent uit het Startmenu: het venster volgt wat je in de Verkenner selecteert."
Write-Host ""
Read-Host "Druk op Enter om te sluiten"
