# EifelNav installer: no Python or other software needed, only Windows PowerShell (built into Windows).
# Normally started by "Install EifelNav.bat" / "Uninstall EifelNav.bat" in the folder above.
#
#   installer.ps1 [-Uninstall] [-Game "<Assetto Corsa EVO folder>"] [-Mods "<mods folder>"] [-Mode auto|loader|standalone] [-Yes]
#
# auto: with ACE UI App Loader installed, EifelNav is added as a loader app (files copied);
#       otherwise EifelNav.kspkg is built from the game's own hud.html (read from YOUR installation,
#       never redistributed) plus the EifelNav files.
param(
    [switch]$Uninstall,
    [string]$Game = "",
    [string]$Mods = "",
    [ValidateSet("auto", "loader", "standalone")][string]$Mode = "auto",
    [switch]$Yes
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$UiDir = Join-Path $Root "ui"
$Scripts = @("eifelnav-data.js", "eifelnav-locate.js", "eifelnav-map.js", "eifelnav-guide.js",
             "eifelnav-search.js", "eifelnav-host.js", "eifelnav.js")
$Styles = @("eifelnav.css")
$Mark = "<!-- EifelNav -->"
$Disabled = ".disabled-by-eifelnav"

function Say($text, $color) { if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text } }
function Fail($text) { Say ""; Say "ERROR: $text" Red; exit 1 }
function Ask($question) {
    if ($Yes) { return $true }
    $a = Read-Host "$question [Y/N]"
    return $a -match '^(y|yes|s|si|j|ja)$'
}

# ---------------------------------------------------------------- .kspkg reader / writer
# Layout: file data (8-byte XOR mask when flag 0x100), then a 64 MiB table of 256-byte entries
# (also masked): path[0:224], flags u16 @228, path length u16 @230, hash u64 @232, size u64 @240, offset u64 @248.
Add-Type -Language CSharp -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

public static class EifelNavKspkg {
    static readonly byte[] KEY = { 193, 53, 17, 125, 169, 33, 151, 159 };
    const int TABLE = 64 * 1024 * 1024;

    public static void Mask(byte[] b) { for (int i = 0; i < b.Length; i++) b[i] ^= KEY[i & 7]; }

    public static ulong Hash(string name) {
        ulong h = 14695981039346656037UL;
        string s = name.ToLowerInvariant();
        unchecked { foreach (char c in s) h = (h ^ (ulong)c) * 1099511628211UL * 1099511628211UL; }
        return h;
    }

    static byte[] ReadTable(FileStream f) {
        byte[] t = new byte[TABLE];
        f.Seek(f.Length - TABLE, SeekOrigin.Begin);
        int got = 0;
        while (got < TABLE) { int n = f.Read(t, got, TABLE - got); if (n <= 0) throw new IOException("truncated archive"); got += n; }
        Mask(t);
        return t;
    }

    // returns the (unmasked) content of one file, or null if the archive does not contain it
    public static byte[] ReadFile(string archive, string path) {
        string want = path.Replace('/', '\\').ToLowerInvariant();
        using (FileStream f = new FileStream(archive, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
            byte[] t = ReadTable(f);
            for (int pos = 0; pos < TABLE; pos += 256) {
                if (t[pos] == 0) continue;
                int n = BitConverter.ToUInt16(t, pos + 230);
                if (n == 0 || n > 224) continue;
                string name = Encoding.UTF8.GetString(t, pos, n).Replace('/', '\\').ToLowerInvariant();
                if (name != want) continue;
                int flags = BitConverter.ToUInt16(t, pos + 228);
                long size = (long)BitConverter.ToUInt64(t, pos + 240), off = (long)BitConverter.ToUInt64(t, pos + 248);
                byte[] data = new byte[size];
                f.Seek(off, SeekOrigin.Begin);
                int got = 0;
                while (got < size) { int r = f.Read(data, got, (int)size - got); if (r <= 0) throw new IOException("truncated file"); got += r; }
                if ((flags & 256) != 0) Mask(data);
                return data;
            }
        }
        return null;
    }

    // hash and "is a folder" of every entry, in table order
    public static void ReadIndex(string archive, List<ulong> hashes, List<bool> dirs) {
        using (FileStream f = new FileStream(archive, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
            byte[] t = ReadTable(f);
            for (int pos = 0; pos < TABLE; pos += 256) {
                ulong h = BitConverter.ToUInt64(t, pos + 232);
                if (h == 0) break;
                hashes.Add(h); dirs.Add((t[pos + 228] & 1) != 0);
            }
        }
    }

    public class Entry { public ulong H; public string Name; public long Off; public long Size; public int Flags; }

    // All entries of the package, sorted: the files, their folders, <copies> entries for overridePath (a file of
    // the game that this package replaces) and <pads> empty folders. See EifelNavLookup for why.
    public static List<Entry> Entries(string[] names, long[] offsets, long[] sizes, string overridePath, int copies, int pads) {
        List<Entry> entries = new List<Entry>();
        HashSet<string> dirs = new HashSet<string>();
        for (int i = 0; i < names.Length; i++) {
            string name = names[i].Replace('/', '\\').ToLowerInvariant();
            string[] parts = name.Split('\\');
            for (int k = 1; k < parts.Length; k++) dirs.Add(string.Join("\\", parts, 0, k));
            int n = name == overridePath.ToLowerInvariant() ? copies : 1;
            for (int k = 0; k < n; k++) {
                Entry e = new Entry();
                e.H = Hash(name); e.Off = offsets[i]; e.Size = sizes[i]; e.Flags = 256;
                e.Name = k == 0 ? name : "uiresources\\eifelnav\\dup\\" + k.ToString("D4");
                entries.Add(e);
            }
            if (n > 1) dirs.Add("uiresources\\eifelnav\\dup");
        }
        for (int k = 0; k < pads; k++) dirs.Add("uiresources\\eifelnav\\pad\\" + k.ToString("D3"));
        if (pads > 0) dirs.Add("uiresources\\eifelnav\\pad");
        foreach (string d in dirs) { Entry e = new Entry(); e.H = Hash(d); e.Name = d; e.Flags = 1; entries.Add(e); }
        entries.Sort(delegate (Entry a, Entry b) { int c = a.H.CompareTo(b.H); return c != 0 ? c : string.CompareOrdinal(a.Name, b.Name); });
        return entries;
    }

    public static void Write(string outPath, string[] names, byte[][] datas, string overridePath, int copies, int pads) {
        const int MB = 1024 * 1024;   // 1 MB empty header, data area padded to 1 MB: same as the official packages
        string tmp = outPath + ".tmp";
        long[] offs = new long[names.Length], sizes = new long[names.Length];
        using (FileStream f = new FileStream(tmp, FileMode.Create, FileAccess.Write)) {
            f.Write(new byte[MB], 0, MB);
            long len = MB;
            for (int i = 0; i < names.Length; i++) {
                int pad = (int)((16 - len % 16) % 16);
                f.Write(new byte[pad], 0, pad); len += pad;
                offs[i] = len; sizes[i] = datas[i].Length;
                byte[] m = (byte[])datas[i].Clone();
                Mask(m);
                f.Write(m, 0, m.Length); len += m.Length;
            }
            int endPad = (int)((MB - len % MB) % MB);
            f.Write(new byte[endPad], 0, endPad);
            List<Entry> entries = Entries(names, offs, sizes, overridePath, copies, pads);
            byte[] t = new byte[TABLE];
            for (int i = 0; i < entries.Count; i++) {
                int pos = i * 256;
                byte[] nb = Encoding.UTF8.GetBytes(entries[i].Name);
                Buffer.BlockCopy(nb, 0, t, pos, nb.Length);
                Buffer.BlockCopy(BitConverter.GetBytes((ushort)entries[i].Flags), 0, t, pos + 228, 2);
                Buffer.BlockCopy(BitConverter.GetBytes((ushort)nb.Length), 0, t, pos + 230, 2);
                Buffer.BlockCopy(BitConverter.GetBytes(entries[i].H), 0, t, pos + 232, 8);
                Buffer.BlockCopy(BitConverter.GetBytes((ulong)entries[i].Size), 0, t, pos + 240, 8);
                Buffer.BlockCopy(BitConverter.GetBytes((ulong)entries[i].Off), 0, t, pos + 248, 8);
            }
            Mask(t);
            f.Write(t, 0, t.Length);
        }
        if (File.Exists(outPath)) File.Delete(outPath);
        File.Move(tmp, outPath);
    }
}
// Predicts which copy of a file the game uses when several packages contain it.
// The game keeps one table for all packages: for each one (content.kspkg first, then mods\*.kspkg by name) it
// appends the entries and sorts the whole table by hash with MSVC's std::sort, which is not stable; a lookup takes
// the first entry with the hash. So the winner depends on every hash in the table, and can be computed by
// repeating the same sort. (How the game resolves files was documented by the ACE UI App Loader project.)
public static class EifelNavLookup {
    public struct Rec { public ulong H; public int P; }
    static Rec[] a;

    static void Swap(int i, int j) { Rec t = a[i]; a[i] = a[j]; a[j] = t; }
    static void Med3(int f, int m, int l) {
        if (a[m].H < a[f].H) Swap(m, f);
        if (a[l].H < a[m].H) { Swap(l, m); if (a[m].H < a[f].H) Swap(m, f); }
    }
    static void Insertion(int first, int last) {
        for (int i = first + 1; i < last; i++) {
            Rec v = a[i]; int j = i;
            if (v.H < a[first].H) { for (; j > first; j--) a[j] = a[j - 1]; }
            else { for (; v.H < a[j - 1].H; j--) a[j] = a[j - 1]; }
            a[j] = v;
        }
    }
    static void Partition(int first, int last, out int pf, out int pl) {
        int mid = first + ((last - first) >> 1), end = last - 1, count = end - first;
        if (count > 40) {
            int step = (count + 1) >> 3, two = step << 1;
            Med3(first, first + step, first + two); Med3(mid - step, mid, mid + step);
            Med3(end - two, end - step, end); Med3(first + step, mid, end - step);
        } else Med3(first, mid, end);
        pf = mid; pl = pf + 1;
        while (first < pf && a[pf - 1].H == a[pf].H) pf--;
        while (pl < last && a[pl].H == a[pf].H) pl++;
        int gf = pl, gl = pf;
        for (;;) {
            for (; gf < last; gf++) {
                if (a[pf].H < a[gf].H) continue;
                if (a[gf].H < a[pf].H) break;
                if (pl != gf) Swap(pl, gf);
                pl++;
            }
            for (; first < gl; gl--) {
                if (a[gl - 1].H < a[pf].H) continue;
                if (a[pf].H < a[gl - 1].H) break;
                if (--pf != gl - 1) Swap(pf, gl - 1);
            }
            if (gl == first && gf == last) return;
            if (gl == first) { if (pl != gf) Swap(pf, pl); pl++; Swap(pf, gf); pf++; gf++; }
            else if (gf == last) { if (--gl != --pf) Swap(gl, pf); Swap(pf, --pl); }
            else { Swap(gf, --gl); gf++; }
        }
    }
    static void Sort(int first, int last, long ideal) {
        for (;;) {
            if (last - first <= 32) { Insertion(first, last); return; }
            if (ideal <= 0) throw new System.InvalidOperationException("heap sort fallback not supported");
            int pf, pl; Partition(first, last, out pf, out pl);
            ideal = (ideal >> 1) + (ideal >> 2);
            if (pf - first < last - pl) { Sort(first, pf, ideal); first = pl; } else { Sort(pl, last, ideal); last = pf; }
        }
    }
    // a package as the lookup sees it
    public class Pkg {
        public string Name; public ulong[] H; public bool[] Dir;
        public static Pkg Read(string path) {
            List<ulong> h = new List<ulong>(); List<bool> d = new List<bool>();
            EifelNavKspkg.ReadIndex(path, h, d);
            Pkg p = new Pkg(); p.Name = Path.GetFileName(path); p.H = h.ToArray(); p.Dir = d.ToArray(); return p;
        }
    }

    // builds the game's table: content first, then the others by upper-case name
    static Rec[] Table(Pkg content, List<Pkg> mods, out List<Pkg> order) {
        order = new List<Pkg>(mods);
        order.Sort(delegate (Pkg x, Pkg y) { return string.CompareOrdinal(x.Name.ToUpperInvariant(), y.Name.ToUpperInvariant()); });
        order.Insert(0, content);
        int total = 0; foreach (Pkg p in order) total += p.H.Length;
        a = new Rec[total]; int n = 0;
        for (int p = 0; p < order.Count; p++) {
            foreach (ulong h in order[p].H) { a[n].H = h; a[n].P = p; n++; }
            if (p > 0) Sort(0, n, n);   // content.kspkg is already sorted, without equal hashes
        }
        return a;
    }
    static int Find(Rec[] t, ulong hash) {
        int lo = 0, hi = t.Length;
        while (lo < hi) { int m = lo + (hi - lo) / 2; if (t[m].H < hash) lo = m + 1; else hi = m; }
        return lo < t.Length && t[lo].H == hash ? t[lo].P : -1;
    }

    // name of the package whose copy of <path> the game uses
    public static string Winner(string content, string[] mods, string path) {
        List<Pkg> l = new List<Pkg>(), order; foreach (string m in mods) l.Add(Pkg.Read(m));
        int w = Find(Table(Pkg.Read(content), l, out order), EifelNavKspkg.Hash(path));
        return w < 0 ? "" : order[w].Name;
    }

    public class Plan { public int Copies, Pads, Wins, Tests; public bool KeepsOthers; }

    // Chooses how many copies and empty folders make the game use our <path>, given the packages installed now.
    // Among the layouts that win (without changing what the other packages win) takes the one that also wins most
    // often with random further packages, so that installing a car mod later is unlikely to switch EifelNav off.
    public static Plan Choose(string contentPath, string[] otherPaths, string ownName, string[] names, string path) {
        Pkg content = Pkg.Read(contentPath);
        List<Pkg> others = new List<Pkg>(), order; foreach (string o in otherPaths) others.Add(Pkg.Read(o));
        ulong hash = EifelNavKspkg.Hash(path);
        HashSet<ulong> inGame = new HashSet<ulong>(content.H);
        Dictionary<ulong, string> before = new Dictionary<ulong, string>();   // files other mods replace -> who wins
        Rec[] t0 = Table(content, others, out order);
        foreach (Pkg o in others) for (int i = 0; i < o.H.Length; i++)
            if (!o.Dir[i] && o.H[i] != hash && inGame.Contains(o.H[i])) before[o.H[i]] = order[Find(t0, o.H[i])].Name;

        Random rng = new Random(20261217);
        List<List<Pkg>> futures = new List<List<Pkg>>();
        for (int s = 0; s < 16; s++) {
            List<Pkg> f = new List<Pkg>();
            for (int k = 1 + rng.Next(6); k > 0; k--) {
                Pkg p = new Pkg(); p.Name = "0ABCKMTZ"[rng.Next(8)] + "_" + s + "_" + k + ".kspkg"; p.H = new ulong[250 + rng.Next(900)];
                byte[] b = new byte[8];
                for (int i = 0; i < p.H.Length; i++) { rng.NextBytes(b); p.H[i] = BitConverter.ToUInt64(b, 0) | 1; }
                Array.Sort(p.H); f.Add(p);
            }
            futures.Add(f);
        }

        Plan best = null;
        foreach (bool keep in new bool[] { true, false }) {
            foreach (int copies in new int[] { 32, 96, 64, 16, 128, 1 }) {
                int found = 0;
                for (int pads = 0; pads < 40 && found < 5; pads++) {
                    List<EifelNavKspkg.Entry> e = EifelNavKspkg.Entries(names, new long[names.Length], new long[names.Length], path, copies, pads);
                    Pkg own = new Pkg(); own.Name = ownName; own.H = new ulong[e.Count];
                    for (int i = 0; i < e.Count; i++) own.H[i] = e[i].H;
                    List<Pkg> all = new List<Pkg>(others); all.Add(own);
                    Rec[] t = Table(content, all, out order);
                    if (order[Find(t, hash)] != own) continue;
                    if (keep) {
                        bool same = true;
                        foreach (KeyValuePair<ulong, string> b in before) if (order[Find(t, b.Key)].Name != b.Value) { same = false; break; }
                        if (!same) continue;
                    }
                    found++;
                    Plan p = new Plan(); p.Copies = copies; p.Pads = pads; p.Tests = futures.Count; p.KeepsOthers = keep;
                    foreach (List<Pkg> f in futures) {
                        List<Pkg> more = new List<Pkg>(all); more.AddRange(f);
                        Rec[] tf = Table(content, more, out order);
                        if (order[Find(tf, hash)] == own) p.Wins++;
                    }
                    if (best == null || p.Wins > best.Wins) best = p;
                }
            }
            if (best != null) return best;
        }
        return null;
    }
}
"@

# ---------------------------------------------------------------- locations
function Get-SavedGames {
    try {
        $v = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders" -ErrorAction Stop)."{4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4}"
        if ($v) { return [Environment]::ExpandEnvironmentVariables($v) }
    } catch { }
    return (Join-Path $env:USERPROFILE "Saved Games")
}

function Find-Game {
    $libs = New-Object System.Collections.Generic.List[string]
    foreach ($key in "HKCU:\Software\Valve\Steam", "HKLM:\SOFTWARE\WOW6432Node\Valve\Steam", "HKLM:\SOFTWARE\Valve\Steam") {
        try {
            $p = Get-ItemProperty $key -ErrorAction Stop
            foreach ($s in @($p.SteamPath, $p.InstallPath)) {
                if (-not $s) { continue }
                $s = $s -replace '/', '\'
                $libs.Add($s)
                $vdf = Join-Path $s "steamapps\libraryfolders.vdf"
                if (Test-Path $vdf) {
                    foreach ($m in [regex]::Matches([IO.File]::ReadAllText($vdf), '"path"\s+"([^"]+)"')) {
                        $libs.Add(($m.Groups[1].Value -replace '\\\\', '\'))
                    }
                }
            }
        } catch { }
    }
    foreach ($d in [IO.DriveInfo]::GetDrives()) {
        if ($d.DriveType -ne "Fixed") { continue }
        $libs.Add((Join-Path $d.RootDirectory.FullName "SteamLibrary"))
        $libs.Add((Join-Path $d.RootDirectory.FullName "Program Files (x86)\Steam"))
        $libs.Add((Join-Path $d.RootDirectory.FullName "Steam"))
    }
    foreach ($l in $libs) {
        $g = Join-Path $l "steamapps\common\Assetto Corsa EVO"
        if (Test-Path (Join-Path $g "content.kspkg")) { return $g }
    }
    return $null
}

function Pick-Folder($description) {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
        $dlg.Description = $description
        if ($dlg.ShowDialog() -eq "OK") { return $dlg.SelectedPath }
    } catch { }
    return $null
}

# ---------------------------------------------------------------- start
$version = "?"
try { $version = (Get-Content (Join-Path $UiDir "app.json") -Raw | ConvertFrom-Json).version } catch { }
Say ""
Say "  EifelNav $version - installer" Cyan
Say "  ----------------------------------------"
Say ""

if (-not (Test-Path (Join-Path $UiDir "eifelnav.js"))) { Fail "the 'ui' folder is missing next to the installer. Extract the whole zip first." }

$ace = Join-Path (Get-SavedGames) "ACE"
if (-not $Mods) { $Mods = Join-Path $ace "mods" }
$loaderPkg = Join-Path $Mods "ACEUIAppLoader.kspkg"
$loaderApp = Join-Path $Mods "uiresources\ACEUIAppLoader\eifelnav"
$marker = Join-Path $ace "Video\ACEUIAppLoader-eifelnav.settingspreset"
$ownPkg = Join-Path $Mods "EifelNav.kspkg"
$evoNav = Join-Path $Mods "EvoNav.kspkg"

# ---------------------------------------------------------------- uninstall
if ($Uninstall) {
    $did = $false
    if (Test-Path $ownPkg) { Remove-Item -Force $ownPkg; Say "Removed $ownPkg"; $did = $true }
    if (Test-Path $loaderApp) { Remove-Item -Recurse -Force $loaderApp; Say "Removed $loaderApp"; $did = $true }
    if (Test-Path $marker) { Remove-Item -Force $marker; $did = $true }
    if (Test-Path ($evoNav + $Disabled)) {
        if (Ask "EvoNav was disabled by the EifelNav installer. Enable it again?") {
            Move-Item -Force ($evoNav + $Disabled) $evoNav; Say "EvoNav enabled again."
        }
    }
    Say ""
    if ($did) { Say "EifelNav has been removed. Restart the game." Green } else { Say "EifelNav was not installed." Yellow }
    exit 0
}

if (-not (Test-Path $ace)) {
    Fail "$ace not found. Start Assetto Corsa EVO once, then run the installer again."
}

if ($Mode -eq "auto") { $Mode = if (Test-Path $loaderPkg) { "loader" } else { "standalone" } }

# ---------------------------------------------------------------- loader app
if ($Mode -eq "loader") {
    Say "ACE UI App Loader found: installing EifelNav as a loader app."
    New-Item -ItemType Directory -Force $loaderApp | Out-Null
    foreach ($f in @("app.json") + $Scripts + $Styles) { Copy-Item -Force (Join-Path $UiDir $f) $loaderApp }
    New-Item -ItemType Directory -Force (Split-Path $marker) | Out-Null
    if (-not (Test-Path $marker)) { New-Item -ItemType File $marker | Out-Null }
    if (Test-Path $ownPkg) { Remove-Item -Force $ownPkg; Say "Removed the old standalone EifelNav.kspkg (not needed with the loader)." }
    Say ""
    Say "Done: EifelNav $version installed in $loaderApp" Green
    Say "Fully restart the game, then drive in the Eifel Free Roam."
    exit 0
}

# ---------------------------------------------------------------- standalone package
Say "Standalone install (ACE UI App Loader not needed)."
if (Test-Path $loaderPkg) {
    Fail "ACE UI App Loader is installed and also replaces the game's hud.html. Run the installer without -Mode standalone to install EifelNav as a loader app."
}
if (Test-Path $evoNav) {
    Say ""
    Say "EvoNav is installed. Only one mod can replace the game's hud.html, so EvoNav and EifelNav can't run together." Yellow
    if (-not (Ask "Disable EvoNav (it is only renamed, the uninstaller can restore it)?")) { Fail "installation cancelled." }
    Move-Item -Force $evoNav ($evoNav + $Disabled)
    Say "EvoNav disabled."
}

if (-not $Game) { $Game = Find-Game }
if (-not $Game) {
    Say "Assetto Corsa EVO was not found automatically. Choose its folder (the one containing content.kspkg)." Yellow
    $Game = Pick-Folder "Choose the Assetto Corsa EVO folder (the one containing content.kspkg)"
    if (-not $Game) { Fail "game folder not chosen." }
}
$content = Join-Path $Game "content.kspkg"
if (-not (Test-Path $content)) { Fail "content.kspkg not found in $Game" }
Say "Game: $Game"

Say "Reading the game's hud.html..."
$hudBytes = [EifelNavKspkg]::ReadFile($content, "uiresources\hud.html")
if (-not $hudBytes) { Fail "uiresources\hud.html not found in content.kspkg (game update?)." }
$utf8 = New-Object System.Text.UTF8Encoding($false)
$html = $utf8.GetString($hudBytes)
$anchor = "<script src='js/cohtml.js'></script>"
if ($html.Contains($Mark)) { Fail "the game's hud.html already contains EifelNav (unexpected)." }
if (-not $html.Contains($anchor)) { Fail "unexpected hud.html (game update?): please report it on the EifelNav GitHub page." }
$indent = "`n    "   # (the game's page is otherwise unchanged)
$tags = @($Mark) + ($Styles | ForEach-Object { "<link rel='stylesheet' type='text/css' href='eifelnav/$_'>" }) +
        ($Scripts | ForEach-Object { "<script src='eifelnav/$_'></script>" })
$i = $html.IndexOf($anchor) + $anchor.Length
$html = $html.Substring(0, $i) + $indent + ($tags -join $indent) + $html.Substring($i)

$names = New-Object System.Collections.Generic.List[string]
$datas = New-Object System.Collections.Generic.List[byte[]]
$names.Add("uiresources\hud.html"); $datas.Add($utf8.GetBytes($html))
foreach ($f in $Scripts + $Styles) { $names.Add("uiresources\eifelnav\$f"); $datas.Add([IO.File]::ReadAllBytes((Join-Path $UiDir $f))) }

New-Item -ItemType Directory -Force $Mods | Out-Null
$hudPath = "uiresources\hud.html"
$others = [string[]]@(Get-ChildItem $Mods -Filter *.kspkg | Where-Object { $_.Name -ne "EifelNav.kspkg" -and $_.Extension -eq ".kspkg" } | ForEach-Object { $_.FullName })
$rivals = @()
foreach ($o in $others) {
    if ([EifelNavKspkg]::ReadFile($o, $hudPath)) {
        $rivals += Split-Path $o -Leaf
    }
}
Say "Finding a package layout that the game will load (about 10 seconds)..."
$plan = [EifelNavLookup]::Choose($content, $others, "EifelNav.kspkg", $names.ToArray(), $hudPath)
if (-not $plan -and $rivals) { Fail "another mod replaces the same HUD page of the game, and the game would use that one: $($rivals -join ', '). Move it out of $Mods and run the installer again." }
if (-not $plan) { Fail "no working package layout found with the mods installed now. Please report it on the EifelNav GitHub page." }
if (-not $plan.KeepsOthers) { Say "Note: another installed mod that replaces game files may stop working." Yellow }

if ($rivals) { Say "Note: $($rivals -join ', ') also replaces the game's HUD page. Only one can work, and it will be EifelNav." Yellow }
Say "Writing $ownPkg ..."
try {
    [EifelNavKspkg]::Write($ownPkg, $names.ToArray(), $datas.ToArray(), $hudPath, $plan.Copies, $plan.Pads)
} catch {
    if (Test-Path "$ownPkg.tmp") { Remove-Item -Force "$ownPkg.tmp" }
    Fail "could not write $ownPkg. Close the game and try again. ($($_.Exception.Message))"
}
$winner = [EifelNavLookup]::Winner($content, [string[]]($others + $ownPkg), $hudPath)
if ($winner -ne "EifelNav.kspkg") { Fail "the game would load the HUD page of '$winner' instead of EifelNav's. Please report it on the EifelNav GitHub page." }
# self-check: read every file back
for ($k = 0; $k -lt $names.Count; $k++) {
    $back = [EifelNavKspkg]::ReadFile($ownPkg, $names[$k])
    if (-not $back -or [Convert]::ToBase64String($back) -ne [Convert]::ToBase64String($datas[$k])) { Fail "verification failed for $($names[$k])." }
}
if (Test-Path $loaderApp) { Remove-Item -Recurse -Force $loaderApp }

Say ""
Say ("Done: EifelNav {0} installed ({1:N1} MB, {2} files verified)." -f $version, ((Get-Item $ownPkg).Length / 1MB), $names.Count) Green
Say "Fully restart the game, then drive in the Eifel Free Roam."
Say "Run this installer again after a game update, and whenever you add or remove other .kspkg mods." Yellow
exit 0
