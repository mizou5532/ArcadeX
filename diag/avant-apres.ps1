# Vraie appli empaquetée, inscrite au démarrage de Windows, faux Sunshine : compte les clés StartupApproved\Run.
$exe = (Resolve-Path "$env:APP_DIR\dist\win-unpacked\ArcadeX.exe").Path
New-Item -Force 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' | Out-Null
New-Item -Force 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' | Out-Null
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'com.steammm.app' -Value "`"$exe`" --hidden"
New-Item -Force -ItemType Directory 'C:\Program Files\Sunshine' | Out-Null; Set-Content 'C:\Program Files\Sunshine\sunshine.exe' ''
Invoke-WebRequest https://live.sysinternals.com/handle64.exe -OutFile "$env:TEMP\handle64.exe" -UseBasicParsing
$app = Start-Process $exe -ArgumentList "--user-data-dir=$env:TEMP\profil-essai" -PassThru
function Cles { (& "$env:TEMP\handle64.exe" -accepteula -nobanner -a -p $app.Id | Select-String 'StartupApproved\\Run').Count }
Start-Sleep 30
$serie = @(); 1..5 | ForEach-Object { $serie += "$(Cles)"; if ($_ -lt 5) { Start-Sleep 30 } }
"RESULTAT $env:VERSION | cles StartupApproved ouvertes, toutes les 30 s : $($serie -join ' -> ') | handles au total : $((Get-Process -Id $app.Id).HandleCount)"
Stop-Process -Id $app.Id -Force
