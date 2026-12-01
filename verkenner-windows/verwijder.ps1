# De Office Assistent naast de Windows Verkenner verwijderen (alleen voor jou).
# Wat de assistent in mappen schreef (.oa-map, de afdruk in bestanden) blijft:
# dat hoort bij de stukken. Pictogrammen van mappen vallen terug op een gewone map.

$ErrorActionPreference = "SilentlyContinue"
$Doel = Join-Path $env:LOCALAPPDATA "OfficeAssistent"

Get-Process pythonw | Where-Object { $_.Path -like "$Doel\*" } | Stop-Process -Force
foreach ($sleutel in @("*", "Directory", "Directory\Background")) {
  Remove-Item -LiteralPath "HKCU:\Software\Classes\$sleutel\shell\OfficeAssistent" -Recurse -Force
}
Remove-Item (Join-Path ([Environment]::GetFolderPath("Programs")) "Office Assistent.lnk") -Force
$bewaar = Read-Host "Ook je inlog en instellingen verwijderen? (j/N)"
if ($bewaar -match "^[jJ]") {
  Remove-Item -Recurse -Force $Doel
} else {
  foreach ($m in @("app", "python")) { Remove-Item -Recurse -Force (Join-Path $Doel $m) }
}
Write-Host "  [OK] De Office Assistent is verwijderd." -ForegroundColor Green
Read-Host "Druk op Enter om te sluiten"
