# Bilan du PC : LECTURE SEULE. Ce script ne supprime, ne modifie et n'envoie rien.
# Il écrit un fichier « bilan-pc.txt » sur le Bureau et le copie dans le presse-papiers.
$ErrorActionPreference = 'SilentlyContinue'
$debut = Get-Date
$lignes = New-Object System.Collections.Generic.List[string]
function Dire($t) { $lignes.Add([string]$t) }
function Titre($t) { Dire ''; Dire "=== $t ==="; Write-Host "  $t..." -ForegroundColor Cyan }
function Tableau($objets) { $s = ($objets | Format-Table -AutoSize | Out-String -Width 170).Trim("`r", "`n"); if ($s.Trim()) { Dire $s } else { Dire '(rien)' } }
function Go($o) { [math]::Round([double]$o / 1GB, 1) }
function Court($t, $n) { $t = [string]$t; if ($t.Length -gt $n) { $t.Substring(0, $n - 1) + '~' } else { $t } }
Write-Host ''
Write-Host 'Bilan du PC en cours : 5 a 15 minutes, surtout pour les disques. Rien ne sera modifie.' -ForegroundColor Green

Titre 'MACHINE'
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = @(Get-CimInstance Win32_Processor)[0]
Dire "Windows    : $($os.Caption) $((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').DisplayVersion) (build $($os.BuildNumber))"
Dire "Processeur : $($cpu.Name) ($($cpu.NumberOfCores) coeurs)"
Dire "RAM        : $(Go $cs.TotalPhysicalMemory) Go, libre maintenant : $([math]::Round($os.FreePhysicalMemory / 1MB, 1)) Go"
Dire "Allume depuis : $([math]::Round(((Get-Date) - $os.LastBootUpTime).TotalDays, 1)) jours"
Dire "Alimentation  : $((powercfg /getactivescheme) -replace '^.*\(|\)\s*$', '')"
Tableau (Get-CimInstance Win32_PhysicalMemory | Select-Object DeviceLocator, @{N='Go';E={Go $_.Capacity}}, @{N='VitesseMax';E={$_.Speed}}, @{N='VitesseReelle';E={$_.ConfiguredClockSpeed}})

Titre 'CARTE GRAPHIQUE'
Tableau (Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion, @{N='DatePilote';E={$_.DriverDate.ToString('yyyy-MM-dd')}}, @{N='Ecran';E={"$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution) a $($_.CurrentRefreshRate) Hz (max $($_.MaxRefreshRate))"}})
$smi = Get-Command nvidia-smi.exe
if ($smi) { Dire (& $smi.Source --query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw --format=csv | Out-String).Trim() }
$noms = @{}; Get-Process | ForEach-Object { $noms[[string]$_.Id] = $_.ProcessName }
$vram = @{}
Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory | ForEach-Object { if ($_.Name -match '^pid_(\d+)_') { $k = $noms[$Matches[1]]; if ($k) { $vram[$k] += [double]$_.DedicatedUsage } } }
Dire 'Memoire de la carte graphique par programme :'
Tableau ($vram.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 10 @{N='Programme';E={$_.Name}}, @{N='Mo';E={[math]::Round($_.Value / 1MB)}} | Where-Object { $_.Mo -gt 0 })
Dire "Planification GPU (HwSchMode, 2 = active) : $((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers').HwSchMode)   Mode Jeu (vide ou 1 = actif) : $((Get-ItemProperty 'HKCU:\Software\Microsoft\GameBar').AutoGameModeEnabled)"

Titre 'RAM PAR PROGRAMME'
$ram = @{}; $nb = @{}; $hd = @{}
Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -notin '_Total', 'Idle' } | ForEach-Object { $k = $_.Name -replace '#\d+$', ''; $ram[$k] += [double]$_.WorkingSetPrivate; $nb[$k] += 1; $hd[$k] += [double]$_.HandleCount }
Tableau ($ram.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 25 @{N='Programme';E={$_.Name}}, @{N='Mo';E={[math]::Round($_.Value / 1MB)}}, @{N='Processus';E={$nb[$_.Name]}}, @{N='Handles';E={$hd[$_.Name]}})
$fuites = @($hd.GetEnumerator() | Where-Object { $_.Value -gt 20000 -and $_.Name -notin 'svchost', 'chrome', 'msedge' })
Dire "Programmes avec trop de handles (plus de 20 000) : $(if ($fuites) { ($fuites | ForEach-Object { "$($_.Name) = $($_.Value)" }) -join ', ' } else { 'aucun' })"

Titre 'DEMARRAGE AVEC WINDOWS'
$etat = @{}
foreach ($r in 'HKCU:', 'HKLM:') { foreach ($s in 'Run', 'Run32', 'StartupFolder') {
  $cle = Get-Item "$r\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\$s"
  if ($cle) { foreach ($v in $cle.GetValueNames()) { $o = $cle.GetValue($v); if ($o -is [byte[]] -and $o.Length) { $etat[$v] = if ($o[0] % 2) { 'desactive' } else { 'ACTIF' } } } }
} }
Tableau (Get-CimInstance Win32_StartupCommand | Where-Object { $_.User -notmatch 'NT AUTHORITY|AUTORITE' } | Sort-Object Name -Unique | Select-Object @{N='Etat';E={ $e = $etat[$_.Name]; if (!$e) { $e = $etat["$($_.Name).lnk"] }; if ($e) { $e } else { 'ACTIF' } }}, @{N='Nom';E={Court $_.Name 40}}, @{N='Commande';E={Court $_.Command 100}})
Dire 'Services automatiques qui ne viennent pas de Windows :'
Tableau (Get-CimInstance Win32_Service -Filter "StartMode='Auto'" | Where-Object { $_.PathName -and $_.PathName -notmatch '\\Windows\\' } | Sort-Object DisplayName | Select-Object State, @{N='Service';E={Court $_.DisplayName 55}}, @{N='Fichier';E={Court ($_.PathName -replace '"', '') 90}})
Dire 'Taches planifiees qui ne viennent pas de Windows :'
Tableau (Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' } | Select-Object @{N='Tache';E={Court ($_.TaskName -replace 'S-1-5-21[\d-]+', '<SID>') 60}}, @{N='Fichier';E={Court (($_.Actions | ForEach-Object { $_.Execute }) -join ' ; ') 90}})

Titre 'PROGRAMMES INSTALLES'
$prog = Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName } | Sort-Object DisplayName -Unique
$prog = @($prog | Select-Object @{N='Go';E={ if ($_.EstimatedSize) { [math]::Round($_.EstimatedSize / 1MB, 2) } }}, @{N='Installe';E={ if ($_.InstallDate -match '^(\d{4})(\d\d)(\d\d)$') { "$($Matches[1])-$($Matches[2])-$($Matches[3])" } }}, @{N='Programme';E={Court $_.DisplayName 60}}, @{N='Editeur';E={Court $_.Publisher 35}})
Dire "$($prog.Count) programmes"
Tableau ($prog | Sort-Object Go -Descending)
Dire 'Applis du Microsoft Store :'
Dire ((Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.SignatureKind -eq 'Store' } | Sort-Object Name | ForEach-Object { $_.Name }) -join ', ')

Titre 'JEUX STEAM'
$steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam').SteamPath
if ($steam) {
  $bibs = @([regex]::Matches((Get-Content -Raw (Join-Path $steam 'steamapps\libraryfolders.vdf')), '"path"\s+"([^"]+)"') | ForEach-Object { $_.Groups[1].Value -replace '\\\\', '\' })
  $jeux = foreach ($b in $bibs) { foreach ($f in Get-ChildItem (Join-Path $b 'steamapps') -Filter 'appmanifest_*.acf') {
    $c = Get-Content -Raw -Encoding UTF8 $f.FullName
    $j = if ($c -match '"LastPlayed"\s+"(\d+)"') { [long]$Matches[1] } else { 0 }
    [pscustomobject]@{ Go = $(if ($c -match '"SizeOnDisk"\s+"(\d+)"') { Go $Matches[1] }); DernierePartie = $(if ($j -gt 0) { ([DateTime]'1970-01-01').AddSeconds($j).ToString('yyyy-MM-dd') } else { 'jamais' }); Jeu = $(if ($c -match '"name"\s+"([^"]+)"') { Court $Matches[1] 60 }); Disque = $b.Substring(0, 2) }
  } }
  Tableau ($jeux | Sort-Object Go -Descending)
} else { Dire 'Steam absent' }

Titre 'DISQUES'
Tableau (Get-PhysicalDisk | Select-Object FriendlyName, MediaType, HealthStatus, @{N='Go';E={Go $_.Size}})
$disques = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3')
Tableau ($disques | Select-Object DeviceID, VolumeName, @{N='TotalGo';E={Go $_.Size}}, @{N='LibreGo';E={Go $_.FreeSpace}}, @{N='Rempli';E={ if ($_.Size) { "$([math]::Round(100 - 100 * $_.FreeSpace / $_.Size)) %" } }})

Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.IO;
public class Balayage {
  public Dictionary<string, long> Dossiers = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
  public List<KeyValuePair<long, string>> Gros = new List<KeyValuePair<long, string>>();
  public long Fichiers = 0, Refus = 0;
  public long Aller(string chemin, int niveau) {
    long total = 0; IEnumerator<FileSystemInfo> e;
    try { e = new DirectoryInfo(chemin).EnumerateFileSystemInfos().GetEnumerator(); } catch { Refus++; return 0; }
    using (e) {
      while (true) {
        FileSystemInfo x;
        try { if (!e.MoveNext()) break; x = e.Current; } catch { Refus++; break; }
        try {
          int a = (int)x.Attributes;
          if ((a & 0x10) != 0) {
            // Raccourcis de dossiers et dossiers seulement dans le nuage : on n'y entre pas.
            if ((a & 0x400) != 0 || (a & 0x40000) != 0) continue;
            total += Aller(x.FullName, niveau + 1);
          } else {
            Fichiers++;
            // Fichier OneDrive pas telecharge : il ne prend pas de place.
            if ((a & 0x401000) != 0) continue;
            long n = ((FileInfo)x).Length; total += n;
            if (n >= 1073741824L) Gros.Add(new KeyValuePair<long, string>(n, x.FullName));
          }
        } catch { Refus++; }
      }
    }
    if (niveau <= 6 && total >= 1073741824L) Dossiers[chemin] = total;
    return total;
  }
}
'@
$moi = [regex]::Escape("\Users\$env:USERNAME")
function Cacher($t) { $t -replace "(?i)$moi(?=\\|$)", '\Users\<moi>' }
foreach ($d in $disques) {
  Titre "CE QUI REMPLIT $($d.DeviceID)"
  $b = New-Object Balayage
  $somme = $b.Aller("$($d.DeviceID)\", 0)
  Dire "$($b.Fichiers) fichiers lus, $(Go $somme) Go trouves, $($b.Refus) endroits proteges"
  Dire 'Dossiers (Go) :'
  $gardes = $b.Dossiers.GetEnumerator() | Where-Object { $_.Key.TrimEnd('\').Length -gt 2 } | Sort-Object Value -Descending | Select-Object -First 70
  # Tri strict : chaque sous-dossier reste sous son dossier (« Program Files » avant « Program Files (x86) »).
  $sep = [string][char]1
  $cles = [string[]]@($gardes | ForEach-Object { $_.Key.Replace('\', $sep) })
  [Array]::Sort($cles, [StringComparer]::OrdinalIgnoreCase)
  foreach ($c in $cles) { $k = $c.Replace($sep, '\'); $n = ($k.TrimEnd('\') -split '\\').Count - 2; Dire ('{0,8:N1}  {1}{2}' -f ($b.Dossiers[$k] / 1GB), ('  ' * $n), $(if ($n) { Split-Path $k -Leaf } else { $k })) }
  Dire 'Plus gros fichiers (Go) :'
  foreach ($x in ($b.Gros | Sort-Object Key -Descending | Select-Object -First 25)) { Dire ('{0,8:N1}  {1}' -f ($x.Key / 1GB), $x.Value) }
}

Titre 'PLUS GROS TELECHARGEMENTS'
$tel = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
Tableau (Get-ChildItem $tel -File | Sort-Object Length -Descending | Select-Object -First 20 @{N='Go';E={[math]::Round($_.Length / 1GB, 2)}}, @{N='Date';E={$_.LastWriteTime.ToString('yyyy-MM-dd')}}, @{N='Fichier';E={Court $_.Name 90}})

Dire ''; Dire "Bilan fait en $([math]::Round(((Get-Date) - $debut).TotalMinutes, 1)) min"
$texte = Cacher ($lignes -join "`r`n")
$texte = $texte -replace "(?i)\b$([regex]::Escape($env:COMPUTERNAME))\b", '<PC>'
$fichier = Join-Path ([Environment]::GetFolderPath('Desktop')) 'bilan-pc.txt'
[IO.File]::WriteAllText($fichier, $texte, (New-Object Text.UTF8Encoding $true))
$texte | Set-Clipboard
Write-Host ''
Write-Host 'Termine ! Le bilan est deja copie : colle-le dans la conversation avec Ctrl+V.' -ForegroundColor Green
Write-Host "Une copie est sur ton Bureau : bilan-pc.txt" -ForegroundColor Green
