# Menage du disque C, etape 1. Rien n'est supprime pour de bon, sauf le cache NVIDIA (qui se refait tout seul).
# Chaque etape demande ton accord. « A-supprimer » reste sur D tant que tu ne l'effaces pas toi-meme.
param([switch]$Oui)
$ErrorActionPreference = 'Continue'
$tel = Join-Path $env:USERPROFILE 'Downloads'
$corbeille = 'D:\A-supprimer'
$rangement = 'D:\Rangement'

$aJeter = @('Archive (essai 1).zip', 'dossier [avec crochets]', 'absent.iso')
$aRanger = @('a garder')

$journal = Join-Path ([Environment]::GetFolderPath('Desktop')) 'menage-journal.txt'
function Dire($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c; Add-Content -LiteralPath $journal -Value $t -Encoding UTF8 }
function Go($o) { [math]::Round([double]$o / 1GB, 1) }
function Libre($d) { [double](Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$d'").FreeSpace }
function Demander($q) { if ($Oui) { return $true }; do { $r = Read-Host "$q (O = oui, N = non)" } until ($r -match '^[OoNn]'); $r -match '^[Oo]' }
function Taille($p) { $x = Get-Item -LiteralPath $p -Force; if ($x.PSIsContainer) { [double](Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } else { [double]$x.Length } }
function Trouver($noms) { foreach ($n in $noms) { $p = Join-Path $tel $n; if (Test-Path -LiteralPath $p) { [pscustomobject]@{ Nom = $n; Chemin = $p; Octets = (Taille $p) } } } }
function Deplacer($objets, $dest) {
  $besoin = ($objets | Measure-Object Octets -Sum).Sum
  if ((Libre 'D:') -lt $besoin + 20GB) { Dire "Pas assez de place sur D : etape annulee." 'Red'; return }
  New-Item -ItemType Directory -Force $dest | Out-Null
  foreach ($o in $objets) {
    Write-Host "  $($o.Nom) ($(Go $o.Octets) Go)..." -NoNewline
    $commun = '/R:1', '/W:1', '/NP', '/NFL', '/NDL', '/NJH', '/NJS', '/NC', '/NS'
    if ((Get-Item -LiteralPath $o.Chemin -Force).PSIsContainer) { robocopy $o.Chemin (Join-Path $dest $o.Nom) /E /MOVE @commun | Out-Null }
    else { robocopy $tel $dest $o.Nom /MOV @commun | Out-Null }
    # Robocopy efface l'original seulement apres une copie reussie ; 8 et plus = echec.
    if ($LASTEXITCODE -lt 8 -and -not (Test-Path -LiteralPath $o.Chemin)) { Write-Host ' ok' -ForegroundColor Green; Add-Content -LiteralPath $journal -Value "deplace : $($o.Chemin) -> $dest" -Encoding UTF8 }
    else { Write-Host ''; Dire "  Pas tout deplace : $($o.Nom) (fichier ouvert ?). L'original est encore la." 'Yellow' }
  }
}

if (-not (Test-Path 'D:\')) { Write-Host 'Disque D introuvable : rien n''a ete fait.' -ForegroundColor Red; exit 1 }
$avant = Libre 'C:'
Dire ''
Dire "MENAGE DU DISQUE C - $(Get-Date -Format 'yyyy-MM-dd HH:mm')" 'Cyan'
Dire "Libre sur C au depart : $(Go $avant) Go"

$x = @(Trouver $aJeter)
if ($x.Count) {
  Dire ''; Dire "1) Mettre de cote dans $corbeille : $(Go ($x | Measure-Object Octets -Sum).Sum) Go" 'Cyan'
  $x | Sort-Object Octets -Descending | ForEach-Object { Write-Host ('   {0,6:N1} Go  {1}' -f ($_.Octets / 1GB), $_.Nom) }
  if (Demander 'Deplacer ces fichiers ?') { Deplacer $x $corbeille } else { Dire 'Etape 1 sautee.' }
}

$x = @(Trouver $aRanger)
if ($x.Count) {
  Dire ''; Dire "2) Ranger sur D (tu les gardes) dans $rangement : $(Go ($x | Measure-Object Octets -Sum).Sum) Go" 'Cyan'
  $x | ForEach-Object { Write-Host ('   {0,6:N1} Go  {1}' -f ($_.Octets / 1GB), $_.Nom) }
  Write-Host '   Ferme VMware et tes emulateurs avant de dire oui.' -ForegroundColor Yellow
  if (Demander 'Deplacer ces dossiers ?') { Deplacer $x $rangement } else { Dire 'Etape 2 sautee.' }
}

$cache = Join-Path $env:LOCALAPPDATA 'NVIDIA\DXCache'
if (Test-Path -LiteralPath $cache) {
  $t = Taille $cache
  Dire ''; Dire "3) Vider le cache de la carte graphique : $(Go $t) Go" 'Cyan'
  Write-Host '   Sans danger. Tes jeux chargeront un peu plus lentement la premiere fois.'
  if (Demander 'Vider ce cache ?') { Get-ChildItem -LiteralPath $cache -File -Force | Remove-Item -Force -ErrorAction SilentlyContinue; Dire "Cache vide : $(Go ($t - (Taille $cache))) Go recuperes" 'Green' } else { Dire 'Etape 3 sautee.' }
}

$h = Get-ChildItem 'C:\' -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'hiberfil.sys' }
if ($h) {
  Dire ''; Dire "4) Couper la veille prolongee : $(Go $h.Length) Go" 'Cyan'
  Write-Host '   La veille normale marche encore. Pour revenir en arriere : powercfg /h on'
  if (Demander 'Couper la veille prolongee ?') { powercfg /h off; if ($LASTEXITCODE -eq 0) { Dire 'Veille prolongee coupee.' 'Green' } else { Dire 'Refuse : relance PowerShell en administrateur.' 'Yellow' } } else { Dire 'Etape 4 sautee.' }
}

$apres = Libre 'C:'
Dire ''
Dire "TERMINE. Libre sur C : $(Go $avant) Go -> $(Go $apres) Go (+$(Go ($apres - $avant)) Go)" 'Green'
Dire "Garde $corbeille une semaine ou deux. Si rien ne te manque, supprime ce dossier."
Dire 'Journal : menage-journal.txt, sur ton Bureau.'
