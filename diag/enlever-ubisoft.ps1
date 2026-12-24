# Enleve Ubisoft Connect et tous les jeux installes par lui, sans compte Ubisoft.
# Montre d'abord la liste, et ne fait rien sans ton accord. Les jeux effaces ne vont pas dans la corbeille.
param([switch]$Oui)
$ErrorActionPreference = 'Continue'
function Dire($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Go($o) { [math]::Round([double]$o / 1GB, 1) }
function Libre { $s = 0; Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { $s += [double]$_.FreeSpace }; $s }
function Taille($p) { [double](Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum }
function Propre($p) { if (!$p) { return $null }; try { [IO.Path]::GetFullPath(([string]$p).Trim('"').Replace('/', '\')).TrimEnd('\') } catch { $null } }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$admin) { Dire 'Ouvre PowerShell en administrateur, puis relance la commande. Rien n''a ete fait.' 'Red'; exit 1 }

$racine = @('HKLM:\SOFTWARE\WOW6432Node\Ubisoft\Launcher', 'HKLM:\SOFTWARE\Ubisoft\Launcher') | Where-Object { Test-Path $_ } | Select-Object -First 1
$desinst = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
$lanceur = if ($racine) { Propre (Get-ItemProperty $racine).InstallDir }
if (!$lanceur) { $lanceur = Join-Path ${env:ProgramFiles(x86)} 'Ubisoft\Ubisoft Game Launcher' }

# Jeux connus du lanceur : numero, dossier, nom.
$jeux = @{}
if ($racine) { Get-ChildItem "$racine\Installs" -ErrorAction SilentlyContinue | ForEach-Object { $jeux[$_.PSChildName] = Propre $_.GetValue('InstallDir') } }
foreach ($d in $desinst) { Get-ChildItem $d -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^Uplay Install (\d+)$' } | ForEach-Object { $id = $_.PSChildName -replace '\D'; if (!$jeux[$id]) { $jeux[$id] = Propre $_.GetValue('InstallLocation') } } }

# Refuse tout dossier trop general : disque entier, Windows, Program Files, dossiers personnels, bibliotheque Steam...
function Sur($p) {
  if (!$p -or $p.Length -le 3 -or $p -notmatch '^[A-Za-z]:\\') { return $false }
  $proteges = $env:windir, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData, "$env:SystemDrive\Users", $env:USERPROFILE, $lanceur
  foreach ($x in $proteges) { if ("$x\".StartsWith("$p\", 'OrdinalIgnoreCase')) { return $false } }
  if ("$p\".StartsWith("$env:windir\", 'OrdinalIgnoreCase')) { return $false }
  foreach ($x in 'steamapps', 'Riot Client', 'Windows', 'Users') { if (Test-Path -LiteralPath (Join-Path $p $x)) { return $false } }
  $true
}
$liste = @(foreach ($id in $jeux.Keys) {
  $p = $jeux[$id]; $nom = $null
  foreach ($d in $desinst) { if (!$nom) { $nom = (Get-ItemProperty "$d\Uplay Install $id" -ErrorAction SilentlyContinue).DisplayName } }
  if (!$nom -and $p) { $nom = Split-Path $p -Leaf }
  $la = [bool]($p -and (Test-Path -LiteralPath $p))
  [pscustomobject]@{ Id = $id; Nom = $nom; Dossier = $p; La = $la; Sur = ($la -and (Sur $p)); Octets = $(if ($la -and (Sur $p)) { Taille $p } else { 0 }) }
})
$aLanceur = Test-Path -LiteralPath $lanceur
if (!$aLanceur -and !$liste.Count) { Dire 'Aucune trace d''Ubisoft sur ce PC.' 'Green'; exit 0 }

Dire ''; Dire 'CE QUI SERA ENLEVE POUR DE BON' 'Cyan'
if ($aLanceur) { Dire "   Ubisoft Connect  ($lanceur)" }
foreach ($j in $liste | Where-Object Sur | Sort-Object Octets -Descending) { Dire ('   {0,6:N1} Go  {1}  ({2})' -f ($j.Octets / 1GB), $j.Nom, $j.Dossier) }
foreach ($j in $liste | Where-Object { $_.La -and !$_.Sur }) { Dire "   NON TOUCHE, dossier trop general : $($j.Nom) ($($j.Dossier))" 'Yellow' }
Dire ''; Dire 'Les sauvegardes de ces jeux gardees sur ce PC partent aussi.' 'Yellow'
Dire 'Quelqu''un d''autre utilise ce PC ? Demande-lui avant : ces jeux partent pour tout le monde.' 'Yellow'
if (!$Oui) { do { $r = Read-Host 'Tout enlever ? (O = oui, N = non)' } until ($r -match '^[OoNn]'); if ($r -notmatch '^[Oo]') { Dire 'Rien n''a ete fait.'; exit 0 } }
$avant = Libre

# 1) Fermer Ubisoft et ses jeux (seulement les programmes qui viennent de ces dossiers).
$dossiers = @($lanceur) + @($liste | Where-Object Sur | ForEach-Object Dossier)
Get-Process | Where-Object { $c = $_.Path; $c -and ($dossiers | Where-Object { $c.StartsWith("$_\", 'OrdinalIgnoreCase') }) } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep 2

# 2) Desinstaller le lanceur avec son propre desinstalleur, en silence.
$u = Join-Path $lanceur 'Uninstall.exe'
if (Test-Path -LiteralPath $u) {
  Dire 'Desinstallation d''Ubisoft Connect...' 'Cyan'
  Start-Process -FilePath $u -ArgumentList '/S' -Wait
  $fin = (Get-Date).AddSeconds(120); while ((Test-Path -LiteralPath $u) -and (Get-Date) -lt $fin) { Start-Sleep 2 }
}

# 3) Effacer les jeux.
foreach ($j in $liste | Where-Object Sur) {
  if (Test-Path -LiteralPath $j.Dossier) { Dire "Suppression de $($j.Nom)..." 'Cyan'; cmd.exe /c rd /s /q "$($j.Dossier)" }
}
# 4) Restes : dossier du lanceur, cache, tache planifiee, lignes dans la liste des applis.
if ((Split-Path $lanceur -Leaf) -eq 'Ubisoft Game Launcher' -and (Test-Path -LiteralPath $lanceur)) { cmd.exe /c rd /s /q "$lanceur" }
$c = Join-Path $env:LOCALAPPDATA 'Ubisoft Game Launcher'; if (Test-Path -LiteralPath $c) { cmd.exe /c rd /s /q "$c" }
Get-ScheduledTask -TaskName 'Ubisoft Connect*' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
foreach ($j in $liste | Where-Object { !$_.La -or ($_.Sur -and !(Test-Path -LiteralPath $_.Dossier)) }) {
  foreach ($d in $desinst) { Remove-Item "$d\Uplay Install $($j.Id)" -Recurse -Force -ErrorAction SilentlyContinue }
  if ($racine) { Remove-Item "$racine\Installs\$($j.Id)" -Recurse -Force -ErrorAction SilentlyContinue }
}

Dire ''
$restes = @(@($liste | Where-Object Sur | ForEach-Object Dossier) + $lanceur | Where-Object { Test-Path -LiteralPath $_ })
if ($restes) { Dire 'Il reste des dossiers (fichiers ouverts ?). Redemarre le PC et relance l''outil :' 'Yellow'; $restes | ForEach-Object { Dire "   $_" } }
else { Dire "TERMINE : plus rien d'Ubisoft. $(Go ((Libre) - $avant)) Go recuperes." 'Green' }
