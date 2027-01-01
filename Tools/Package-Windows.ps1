[CmdletBinding()]
param(
    [string]$EngineRoot = $env:UE_ROOT,
    [switch]$TestsOnly,
    [switch]$CheckOnly,
    [switch]$ImportSurfaces,
    [ValidateRange(-1,15)][int]$ProbeAdapter=-1,
    [switch]$StageOnly,
    [ValidateRange(1,8)][int]$TestWorkers=1
)
$ErrorActionPreference = 'Stop'
# Explicit DXGI index for this packaging session only. Never persist an adapter in the game or profile.
$probeGraphics=if($ProbeAdapter -ge 0){" -gpupreference=0 -graphicsadapter=$ProbeAdapter -RenderOffscreen"}else{''}
$Root = Split-Path $PSScriptRoot
$Project = Join-Path $Root 'ClawtilleryUE.uproject'
$Node = Join-Path $Root 'runtime\node\node.exe'
$License = Join-Path $Root 'runtime\node\LICENSE'
$Surfaces = 'Timber','Stone','Grain','Sunset','Day','Night','Lagoon','Slate','Lawn','Reef','Enamel','Alloy','Frost','Felt','Pelt','Inlay_tavern','Inlay_winter','Inlay_pirates','Inlay_backyard','Inlay_market','Inlay_orbit','Inlay_harbor','Inlay_lounge','Inlay_kitchen','Inlay_bath','Inlay_rooftops','Inlay_aquarium','Inlay_abbey','Inlay_hirnsdorf','Inlay_graz','Inlay_schloss','Inlay_weedshop','Inlay_casa','Inlay_hdorf','Inlay_b54','Inlay_tankstelle','Inlay_screens'
# Relief and roughness of the ground pictures.
$Surfaces += 'Timber','Stone','Grain','Slate','Lawn','Reef','Enamel','Alloy','Frost','Felt' | ForEach-Object { "${_}_Form" }
# Walls and roofs of the backdrop.
$Surfaces += 'Wall_brick','Wall_roof','Wall_board','Wall_plaster','Wall_block','Wall_leaf','Wall_cloth','Wall_metal','Wall_rock'
$Stamp = Join-Path $Root 'Saved\ClawSurfaces.txt'
$Tracks = 'menu','harbor','tavern','pirates','aquarium','rooftops','market','bath','winter','lounge','backyard','orbit','kitchen','abbey'
$TrackSecond = 48000 * 2 * 2
$MusicSource = Join-Path $Root 'runtime\Music'
$MusicPrefix = 'Clawtillery/ClawtilleryUE/runtime/Music/'
$Arts = $Tracks -replace '^menu$','crest'
$Arts += 'hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle','trophy','chapter1','chapter2','chapter3','chapter4','arsenal','helm'
$ArtBytes = 1024 * 256 * 4
$ArsenalBytes = 2048 * 2304 * 4
$ArtSource = Join-Path $Root 'runtime\Showcase'
$ArtPrefix = 'Clawtillery/ClawtilleryUE/runtime/Showcase/'
$Effects = 'launch','cannon','scatter','rapid','throw','swing','jet','beam','blast','heavy','splash','bounce','pickup','jump','land','crack'
$EffectSecond = 48000 * 2
$EffectSource = Join-Path $Root 'runtime\Effects'
$EffectPrefix = 'Clawtillery/ClawtilleryUE/runtime/Effects/'
$GuardSource = Join-Path $PSScriptRoot 'ClawGuard.cs'
$Guard = Join-Path $Root 'runtime\ClawGuard.exe'
$GuardStamp = Join-Path $Root 'Saved\ClawGuard.txt'
$UpdateExe = Join-Path $Root 'Saved\Clawtillery-Update.exe'
$UpdateInputs = @('UpdatePack.cs','UpdateFenster.cs','Update.manifest') | ForEach-Object {Join-Path $PSScriptRoot $_}
$UpdateRefs = @('/r:System.dll','/r:System.Core.dll','/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll')
$Csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
function Invoke-ClawStep([string]$File, [string[]]$Arguments) {
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$File exited with code $LASTEXITCODE" }
}
# Compile the network helper only when its source or the built file changed.
function Update-ClawGuard {
    $source = (Get-FileHash -LiteralPath $GuardSource -Algorithm SHA256).Hash
    if ((Test-Path -LiteralPath $Guard) -and (Test-Path -LiteralPath $GuardStamp)) {
        $built = (Get-FileHash -LiteralPath $Guard -Algorithm SHA256).Hash
        if ((Get-Content -LiteralPath $GuardStamp -TotalCount 1) -eq "$source $built") { return }
    }
    Invoke-ClawStep $Csc @('/nologo','/target:exe','/platform:x64','/optimize+','/r:System.dll','/r:System.Core.dll','/r:System.Web.Extensions.dll',"/out:$Guard",$GuardSource)
    New-Item (Split-Path $GuardStamp) -ItemType Directory -Force | Out-Null
    $built = (Get-FileHash -LiteralPath $Guard -Algorithm SHA256).Hash
    Set-Content -LiteralPath $GuardStamp -Value "$source $built" -Encoding ASCII
}
# Names every missing, changed or additional file of an unpacked release.
function Assert-ClawRelease([string]$Folder, [string]$Id) {
    $report = @(& $Node '--no-addons' (Join-Path $PSScriptRoot 'ReleaseFiles.cjs') '--verify' $Folder $Id)
    if ($LASTEXITCODE -ne 0) { throw "The unpacked ZIP in $Folder differs from the signed release: $($report -join ' | ')" }
    Write-Host ($report -join ' ')
}
function Assert-ClawTracks([string]$Folder) {
    foreach ($id in $Tracks) {
        $file = Join-Path $Folder "$id.pcm"
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing track $file" }
        $bytes = (Get-Item -LiteralPath $file).Length
        if ($bytes % 4 -ne 0) { throw "Track $file is not aligned to whole stereo frames ($bytes bytes)" }
        if ($bytes -lt 20 * $TrackSecond -or $bytes -gt 100 * $TrackSecond) {
            throw "Track $file lasts $([math]::Round($bytes / $TrackSecond, 2)) s. Allowed are 20 to 100 s"
        }
    }
    $extra = @(Get-ChildItem -LiteralPath $Folder -Filter '*.pcm' -File | Where-Object { $Tracks -notcontains $_.BaseName })
    if ($extra) { throw "Unexpected tracks in ${Folder}: $($extra.Name -join ', ')" }
}
function Assert-ClawArts([string]$Folder) {
    foreach ($id in $Arts) {
        $file = Join-Path $Folder "$id.bgra"
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing art $file" }
        $bytes = (Get-Item -LiteralPath $file).Length
        $expected = if ($id -eq 'arsenal') { $ArsenalBytes } elseif ($id -eq 'helm') { 2048 * 1024 * 4 } else { $ArtBytes }
        if ($bytes -ne $expected) { throw "Art $file has $bytes bytes. Expected $expected for raw BGRA8 (crest and trophy 512x512, maps and chapters 1024x256, arsenal 2048x2304, helm 2048x1024)" }
    }
}
function Assert-ClawEffects([string]$Folder) {
    foreach ($id in $Effects) {
        $file = Join-Path $Folder "$id.pcm"
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing effect $file" }
        $bytes = (Get-Item -LiteralPath $file).Length
        if ($bytes % 2 -ne 0) { throw "Effect $file is not aligned to whole mono samples ($bytes bytes)" }
        if ($bytes * 10 -lt $EffectSecond -or $bytes -gt 4 * $EffectSecond) {
            throw "Effect $file lasts $([math]::Round($bytes / $EffectSecond, 3)) s. Allowed are 0.1 to 4 s"
        }
    }
    $extra = @(Get-ChildItem -LiteralPath $Folder -Filter '*.pcm' -File | Where-Object { $Effects -notcontains $_.BaseName })
    if ($extra) { throw "Unexpected effects in ${Folder}: $($extra.Name -join ', ')" }
}
function Get-ClawSurfaceGaps {
    $known = @(if (Test-Path -LiteralPath $Stamp) { Get-Content -LiteralPath $Stamp })
    foreach ($name in $Surfaces) {
        $hash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot "Surfaces\$name.png") -Algorithm SHA256).Hash
        $cached = Test-Path -LiteralPath (Join-Path $Root "Content\Claw\T_$name.uasset")
        if (!$cached -or $known -notcontains "$name=$hash") { $name }
    }
}
function Get-ClawEngineVersion([string]$Path) {
    $file = [IO.Path]::Combine($Path, 'Engine\Build\Build.version')
    if (!(Test-Path -LiteralPath $file)) { return [version]'0.0' }
    $data = Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
    return [version]('{0}.{1}.{2}' -f $data.MajorVersion, $data.MinorVersion, $data.PatchVersion)
}
function Find-ClawEngine {
    if ($EngineRoot) { return $EngineRoot }
    $base = @($env:ProgramFiles,$env:USERPROFILE | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Epic Games' })
    $choices = @(Get-ChildItem -LiteralPath $base -Filter 'UE_5.*' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
    $installs = Join-Path $env:ProgramData 'Epic\UnrealEngineLauncher\LauncherInstalled.dat'
    if (Test-Path -LiteralPath $installs) {
        $choices += @((Get-Content -Raw -LiteralPath $installs | ConvertFrom-Json).InstallationList |
            Where-Object { $_.AppName -like 'UE_5.*' } | Select-Object -ExpandProperty InstallLocation)
    }
    $choices | Where-Object { $_ -and (Test-Path -LiteralPath ([IO.Path]::Combine($_, 'Engine\Binaries\Win64\UnrealEditor-Cmd.exe'))) } |
        Sort-Object { Get-ClawEngineVersion $_ } -Descending | Select-Object -First 1
}
if (-not (Test-Path -LiteralPath $Node) -or -not (Test-Path -LiteralPath $License)) {
    throw 'Missing runtime/node. Run Tools\Get-Node.ps1 first.'
}
if ((Get-FileHash $Node -Algorithm SHA256).Hash -ne '86FC4785327DB5F5C7558DC6156C543B433C313E813A222E088086222AB4AFA6') { throw 'Unexpected node.exe. Run Tools\Get-Node.ps1.' }
foreach ($file in (@($Csc,$GuardSource,(Join-Path $Root "runtime\CheckUpdate.cjs")) + $UpdateInputs)) {
    if (!(Test-Path -LiteralPath $file)) { throw "Missing $file" }
}
if (!$CheckOnly) {
    Update-ClawGuard
    # Standalone updater uses the packaged Node runtime to verify the existing signed inventory.
    New-Item (Split-Path $UpdateExe) -ItemType Directory -Force | Out-Null
    Invoke-ClawStep $Csc (@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',"/out:$UpdateExe","/win32manifest:$($UpdateInputs[2])") + $UpdateRefs + $UpdateInputs[0..1])
    Invoke-ClawStep $Node @('--no-addons','--check',(Join-Path $Root 'runtime\CheckUpdate.cjs'))
    $PackTests = Join-Path $Root 'Saved\UpdatePack-tests.exe'
    Invoke-ClawStep $Csc (@('/nologo','/target:exe','/platform:x64','/optimize+','/codepage:65001','/main:Clawtillery.UpdatePackTests',"/out:$PackTests") + $UpdateRefs + @($UpdateInputs[0],(Join-Path $PSScriptRoot 'UpdatePack.test.cs')))
    Invoke-ClawStep $PackTests @($Root)
    $WindowTests = Join-Path $Root 'Saved\UpdateFenster-tests.exe'
    Invoke-ClawStep $Csc (@('/nologo','/target:exe','/platform:x64','/optimize+','/codepage:65001','/main:Clawtillery.FensterTests',"/out:$WindowTests") + $UpdateRefs + $UpdateInputs[0..1] + @((Join-Path $PSScriptRoot 'UpdateFenster.test.cs')))
    Invoke-ClawStep $WindowTests @()
    Invoke-ClawStep $Node @('--no-addons','--test','Tools\CheckUpdate.test.cjs','Tools\UpdateMenue.test.cjs')
    # Compile a separate offline harness. It never opens a tunnel or changes preferences.
    $GuardTests = Join-Path $Root 'Saved\ClawGuard-tests.exe'
    New-Item (Split-Path $GuardTests) -ItemType Directory -Force | Out-Null
    Invoke-ClawStep $Csc @('/nologo','/target:exe','/platform:x64','/optimize+','/main:Clawtillery.GuardTests','/r:System.Web.Extensions.dll',"/out:$GuardTests",$GuardSource,(Join-Path $PSScriptRoot 'ClawGuard.test.cs'))
    Invoke-ClawStep $GuardTests @()
    Invoke-ClawStep $Node @('--no-addons','--test','Tools\Laserkante82.test.cjs','Tools\WayBack.test.cjs')
    $Tests = @('runtime\Match.test.cjs','Tools\Scene.test.cjs','Tools\Voice.test.cjs','Tools\Looks.test.cjs','Tools\Sight.test.cjs','Tools\Close.test.cjs','Tools\Acting.test.cjs','Tools\Impact.test.cjs','Tools\Online.test.cjs','Tools\InternetLogin.test.cjs','Tools\Effects.test.cjs')
    foreach ($name in 'Spalte82','Seilzug82','Kratzluft82','Story','Rotation','Supply','Ballistics','Solid','CameraEdges','Contact','CastBalance','Expression','Scope','Reveal','InputFeel','Groom','Director','Rejoin','Rematch','Latency','Surface','Modes','Kistenwahn','Abwurf','CratePaths','CrateLanding','WeaponAll','GeometryPipe','Utility66',
        'MovementFinal','EffectView','TurnPan','ContactFinal','SeatsFinal','StageFinal',
        'Thunfischkette82','AimCue70','TeamRead70','BlastRead70','HazardRead70','ArsenalChoice70','TavernBill70') { $Tests += "Tools\$name.test.cjs" }
    $Tests = @($Tests | ForEach-Object { Join-Path $Root $_ })
    foreach ($file in $Tests) {
        if (!(Test-Path -LiteralPath $file)) { throw "Missing test $file" }
    }
    # The cast double replaces the file reader. Never load it into the general test process.
    Invoke-ClawStep $Node @('--no-addons','--test','Tools\Dialogue66.test.cjs','Tools\SoftStart.test.cjs','Tools\League.test.cjs','Tools\Wurfecke82.test.cjs')
    if ($TestWorkers -gt 1) {
        $previousWorkers=$env:CLAW_ROUTE_WORKERS
        try {
            $env:CLAW_ROUTE_WORKERS="$TestWorkers"
            Invoke-ClawStep $Node (@('--no-addons','--test',"--test-concurrency=$TestWorkers") + $Tests)
        } finally { $env:CLAW_ROUTE_WORKERS=$previousWorkers }
    } else {
        Invoke-ClawStep $Node (@('--no-addons','--test','--test-isolation=none') + $Tests)
    }
    # Run suites which use stand-ins, virtual clocks, or private network fixtures in fresh processes.
    # Recorded camera scenes pin the old spawn order. Keep that test double in its own Node process.
    $ExtraTests = @(
        'OpeningTips','LaunchCamera','Region','Hirnsdorf','Boards','Courtyards','Shutters','FairStart','CameraFinal','CameraSwing','SillJump','AimReturn','CalmCut','NameField80','Posen90','Hundlauf82','Leuchtschrift89','Rasen95'
        'TavernSetup70','TavernOnline70','TurnWait70','TavernBot70','CrateReach70','FrameNight','ContinuityNight','PointerNight','SpeechNight','SceneryNight','Districts71','LowSet72','Ready72','ScreenImpact72','Einblendung77','Release72','Cast77','Schutz77','Raum77','Bon77','Rand77','Glas77','Wasser77','Bildlauf77','Podest77','Wechsel77','ParticlesNight'
        'TavernRead70','FlightView80','HintRows','SupplyNight','EndNight','BadFlut82','HotPaths74','Dekoplatz94','Mouse74','Nah75','Gain75'
        'DropLane70','Minzstreuung82','Props','Topf88','Fenster96','Regen93'
        'CraterFront70','GoalMark','Kernliste','Flora','Facades','Anfahrt83'
        'Flug83','Zugwechsel83','Uebergabe83','Streifflug91','Eckschuss94','Steilhang83','Rumpf83','Flugkulisse84'
        'Blitz86','Buddel85','Knall84','Kneipe83','Wand87','Kanten88'
        'CampaignCheckNight','Mausblick94','RosterCheckNight','ActingCheckNight','RoomCheckNight','TacticsCheckNight','TrajectoryCheckNight'
        'Flame78','Tempo78','Aspect80','Fallschirm79','JetStart79','Hound79','MintTide81','VacHop','GuidanceNight','BotBudgetNight','ResumeNight','FootingNight','Hinweise80','Menuetext82','Finale82','Bodentexturen','Krater88','Fell92','Straeuben95'
        'NextCatFlight','Killcam','Drama','Mehrfachschaden','Rueckstoss97','Welle','UiStory','UiArmory','UiEvents','UiLanguage','Range','Cup','Feierabend'
    ) | ForEach-Object { Join-Path $PSScriptRoot ("$_.test.cjs") }
    Invoke-ClawStep $Node (@('--no-addons','--test',("--test-concurrency="+[Math]::Max(3,$TestWorkers))) + $ExtraTests)
}
if ($TestsOnly) { return }
foreach ($name in $Surfaces) {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot "Surfaces\$name.png") -PathType Leaf)) { throw "Missing input Tools\Surfaces\$name.png" }
}
Assert-ClawTracks $MusicSource
Assert-ClawArts $ArtSource
Assert-ClawEffects $EffectSource
$UE = Find-ClawEngine
if (!$UE) { throw 'Unreal Editor fehlt. UE 5.7 installieren oder -EngineRoot mit dem UE-Ordner angeben.' }
$UEVersion = Get-ClawEngineVersion $UE
if ($UEVersion -lt [version]'5.7') { throw "UE 5.7 oder neuer wird benoetigt. Gefunden: $UEVersion in $UE" }
$Editor = Join-Path $UE 'Engine\Binaries\Win64\UnrealEditor-Cmd.exe'
$Build = Join-Path $UE 'Engine\Build\BatchFiles\Build.bat'
$Uat = Join-Path $UE 'Engine\Build\BatchFiles\RunUAT.bat'
$Deps = Join-Path $UE 'Engine\Binaries\ThirdParty\AppLocalDependencies'
foreach ($file in $Editor,$Build,$Uat,$Deps) {
    if (!(Test-Path -LiteralPath $file)) { throw "Required engine file missing $file" }
}
$VSWhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (!(Test-Path $VSWhere)) { throw 'Install the Visual Studio C++ Build Tools, MSVC and the Windows SDK.' }
$VS = & $VSWhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$VS) { throw 'Missing Visual Studio C++ x64 tools' }
$Kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\Include'
if (!(Get-ChildItem -LiteralPath $Kits -Filter '10.0.*' -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'um\Windows.h') })) { throw 'Missing Windows SDK' }
$NetFx = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\NETFXSDK'
if (!(Get-ChildItem -LiteralPath $NetFx -Filter '4.8*' -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'Include\um\mscoree.h') })) { throw 'Missing .NET Framework SDK 4.8. Add it under Individual components in the Visual Studio Installer.' }
Write-Host "Editor $Editor"
Write-Host "Compiler $VS"
if ($CheckOnly) { return }
$Out = Join-Path $Root ('Dist\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $Out) { throw "Archive already exists $Out" }
New-Item $Out -ItemType Directory | Out-Null
Invoke-ClawStep $Build @('ClawtilleryUEEditor','Win64','Development',"-Project=$Project",'-WaitMutex','-NoHotReloadFromIDE')
$Script = Join-Path $PSScriptRoot 'BuildMaterials.py'
if ($ImportSurfaces -or (Get-ClawSurfaceGaps)) {
    $ticket = [guid]::NewGuid().ToString('N')
    $env:CLAW_IMPORT = $ticket
    try {
        $import = Start-Process -FilePath $Editor -WindowStyle Hidden -PassThru -WorkingDirectory $Root -ArgumentList "`"$Project`" -ExecutePythonScript=`"$($Script.Replace('\','/'))`" -unattended -nop4 -NoSplash -NoSound -RenderOffscreen -NoLoadingScreen -stdout"
        $null = $import.Handle
    }
    finally { $env:CLAW_IMPORT = $null }
    if (!$import.WaitForExit(1200000)) {
        $import.Kill()
        throw 'The surface import did not finish within twenty minutes. See Saved\Logs'
    }
    $done = @(if (Test-Path -LiteralPath $Stamp) { Get-Content -LiteralPath $Stamp }) -contains "ticket=$ticket"
    if ($import.ExitCode -ne 0 -or !$done) { throw "Surface import failed. Exit code $($import.ExitCode), success marker $done. See Saved\Logs" }
}
$gaps = @(Get-ClawSurfaceGaps)
if ($gaps) { throw "Surfaces not imported: $($gaps -join ', ')" }
foreach ($name in $Surfaces) { if (!(Test-Path (Join-Path $Root "Content\Claw\T_$name.uasset"))) { throw "Asset T_$name not generated" } }
# From UE 5.9 on a commandlet compiles materials only with a renderer.
Invoke-ClawStep $Editor @($Project,'-run=pythonscript',"-script=$($Script.Replace('\','/'))",'-unattended','-nop4','-nosplash','-stdout','-NoSound','-AllowCommandletRendering','-RenderOffscreen')
foreach ($asset in 'M_Paint','M_Solid','M_Weathered','M_Coat','M_Ground','M_GroundLite','M_Tide','M_TideLite','M_Spark','M_Sky','M_SkyLite','M_Iris','M_Strand','M_Atelier','M_Pyro','T_Timber','T_Stone','T_Grain','T_Sunset','T_Day','T_Night','T_Lagoon','T_Slate','T_Lawn','T_Reef','T_Enamel','T_Alloy','T_Frost','T_Felt','T_Pelt','T_Inlay_tavern','T_Inlay_winter','T_Inlay_pirates','T_Inlay_backyard','T_Inlay_market','T_Inlay_orbit','T_Inlay_harbor','T_Inlay_lounge','T_Inlay_kitchen','T_Inlay_bath','T_Inlay_rooftops','T_Inlay_aquarium','T_Inlay_abbey','T_Inlay_hirnsdorf','T_Inlay_graz','T_Inlay_schloss','T_Inlay_weedshop','T_Inlay_casa','T_Inlay_hdorf','T_Inlay_b54','T_Inlay_tankstelle','T_Inlay_screens') {
    if (!(Test-Path (Join-Path $Root "Content\Claw\$asset.uasset"))) { throw "Asset $asset not generated" }
}
Invoke-ClawStep $Uat @('BuildCookRun',"-project=$Project",'-noP4','-unattended','-target=ClawtilleryUE','-platform=Win64',
    '-clientconfig=Shipping','-build','-cook','-map=/Engine/Maps/Entry','-stage','-pak','-iostore','-archive',
    "-archivedirectory=$Out","-applocaldirectory=$Deps",'-nodebuginfo','-utf8output')
$Staged = Join-Path $Out 'Windows'
if (!(Test-Path -LiteralPath $Staged -PathType Container)) { throw "Packaged folder missing $Staged" }
# The zip keeps this folder name as its single top-level folder.
Rename-Item -LiteralPath $Staged -NewName 'Clawtillery'
$Pack = Join-Path $Out 'Clawtillery'
$Game = Join-Path $Pack 'ClawtilleryUE'
$Exe = Join-Path $Pack 'ClawtilleryUE.exe'
if (!(Test-Path $Exe) -or !(Test-Path (Join-Path $Game 'Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe'))) { throw 'Packaged executable missing' }
$Loose = Join-Path $Game 'runtime'
New-Item $Loose -ItemType Directory -Force | Out-Null
# Package code from an explicit list. Never ship local test adapters or backup files.
$CodePrefix = 'Clawtillery/ClawtilleryUE/runtime/'
$CodeFiles = @(
    'Range.cjs',
    'Host.cjs','Drama.cjs','Killcam.cjs','CrateShow.cjs','UiStory.cjs','UiArmory.cjs','UiEvents.cjs','Cast.cjs','Hafen77.json','Report77.cjs','VoiceRoles.cjs','VoiceBanks.json','VoiceText.json','Match.cjs','Scene.cjs','Visuals.cjs','Flora.cjs','Flora.json','Trinkets.cjs','Facades.cjs','Showpieces.cjs','Props.cjs','Acting.cjs','Room.cjs','Online.cjs','Release.cjs','CheckUpdate.cjs','Fitting.cjs','ClawGuard.exe',
    'node\LICENSE',
    'node\node.exe',
    'core\aftermath.js',
    'core\ai.js',
    'core\armory.js',
    'core\art.js',
    'core\atmosphere.js',
    'core\campaign.js',
    'core\coats.js',
    'core\dioramas.js',
    'core\dredge.js',
    'core\express.js',
    'core\forge.js',
    'core\gl.js',
    'core\levels.js',
    'core\mesher.js',
    'core\rules.js',
    'core\salvage.js',
    'core\scenery.js',
    'core\signatures.js',
    'core\sim.js',
    'core\spectacle.js',
    'core\terrain.js',
    'core\toyart.js',
    'core\util.js',
    'core\view.js',
    'core\voices-defamily-combat.js',
    'core\voices-defamily-film0.js',
    'core\voices-defamily-film1.js',
    'core\voices-defamily-film2.js',
    'core\voices-defamily-film3.js',
    'core\voices-decartoon-combat.js',
    'core\voices-dedry-combat.js',
    'core\voices-at-combat.js',
    'core\voices-at-film0.js',
    'core\voices-at-film1.js',
    'core\voices-at-film2.js',
    'core\voices-at-film3.js',
    'core\voices-deundertaker-combat.js',
    'core\voices-deblock-combat.js',
    'core\voices-derescue-combat.js',
    'core\voices-deberlin-combat.js',
    'core\voices-dedrill-combat.js',
    'core\voices-deoffice-combat.js',
    'core\voices-defarm-combat.js',
    'core\voices-defairy-combat.js',
    'core\voices-enfamily-combat.js',
    'core\voices-enfamily-film0.js',
    'core\voices-enfamily-film1.js',
    'core\voices-enfamily-film2.js',
    'core\voices-enfamily-film3.js',
    'core\voices-encartoon-combat.js',
    'core\voices-endry-combat.js',
    'core\voices-en-combat.js',
    'core\voices-en-film0.js',
    'core\voices-en-film1.js',
    'core\voices-en-film2.js',
    'core\voices-en-film3.js',
    'core\voices-enroast-combat.js',
    'core\voices-enscot-combat.js',
    'core\voices-ennature-combat.js',
    'core\voices-enmob-combat.js',
    'core\voices-entexas-combat.js',
    'core\voices-envictor-combat.js',
    'core\voices-enmovie-combat.js',
    'core\voices-entoon-combat.js',
    'core\voices-esfamily-combat.js',
    'core\voices-esfamily-film0.js',
    'core\voices-esfamily-film1.js',
    'core\voices-esfamily-film2.js',
    'core\voices-esfamily-film3.js',
    'core\voices-escartoon-combat.js',
    'core\voices-esdry-combat.js',
    'core\voices-esrough-combat.js',
    'core\voices-esmadrid-combat.js',
    'core\voices-esandaluz-combat.js',
    'core\voices-esmexico-combat.js',
    'core\voices-esargentina-combat.js',
    'core\voices-esnovela-combat.js',
    'core\voices-esgol-combat.js',
    'core\voices-espirate-combat.js',
    'core\voices-estoon-combat.js',
    'core\worldlife.js',
    'vendor\ws\index.js',
    'vendor\ws\LICENSE',
    'vendor\ws\package.json',
    'vendor\ws\lib\buffer-util.js',
    'vendor\ws\lib\constants.js',
    'vendor\ws\lib\event-target.js',
    'vendor\ws\lib\extension.js',
    'vendor\ws\lib\limiter.js',
    'vendor\ws\lib\permessage-deflate.js',
    'vendor\ws\lib\receiver.js',
    'vendor\ws\lib\sender.js',
    'vendor\ws\lib\stream.js',
    'vendor\ws\lib\subprotocol.js',
    'vendor\ws\lib\validation.js',
    'vendor\ws\lib\websocket-server.js',
    'vendor\ws\lib\websocket.js'
)
$ProtectedFiles = @{}
Copy-Item -LiteralPath $UpdateExe -Destination (Join-Path $Pack 'Clawtillery-Update.exe') -ErrorAction Stop
foreach ($part in $CodeFiles) {
    $from = Join-Path $Root "runtime\$part"
    $target = Join-Path $Loose $part
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    Copy-Item -LiteralPath $from -Destination $target -Force
    $ProtectedFiles[$CodePrefix + $part.Replace('\','/')] = (Get-FileHash -LiteralPath $from -Algorithm SHA256).Hash
}
foreach ($binaryPath in 'ClawtilleryUE.exe','Clawtillery-Update.exe','ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe') {
    $ProtectedFiles["Clawtillery/$binaryPath"] = (Get-FileHash -LiteralPath (Join-Path $Pack $binaryPath) -Algorithm SHA256).Hash
}
$Music = Join-Path $Loose 'Music'
New-Item $Music -ItemType Directory -Force | Out-Null
foreach ($id in $Tracks) {
    Copy-Item -LiteralPath (Join-Path $MusicSource "$id.pcm") -Destination (Join-Path $Music "$id.pcm") -Force
}
$Showcase = Join-Path $Loose 'Showcase'
New-Item $Showcase -ItemType Directory -Force | Out-Null
foreach ($id in $Arts) {
    Copy-Item -LiteralPath (Join-Path $ArtSource "$id.bgra") -Destination (Join-Path $Showcase "$id.bgra") -Force
}
$EffectTarget = Join-Path $Loose 'Effects'
New-Item $EffectTarget -ItemType Directory -Force | Out-Null
foreach ($id in $Effects) {
    Copy-Item -LiteralPath (Join-Path $EffectSource "$id.pcm") -Destination (Join-Path $EffectTarget "$id.pcm") -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Spielen.txt') -Destination $Pack
foreach ($extra in 'Teams.txt','Spielen.en.txt','Teams.en.txt','Neu.en.txt','Fehlerbericht.cmd','Neu.txt','Clawtillery.example.json','Clawtillery-Low.cmd','Clawtillery-Nativ.cmd') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $extra) -Destination $Pack
}
if (!(Get-ChildItem -LiteralPath $Pack -File -Recurse -Filter 'vcruntime140.dll')) { throw 'App-local VC runtime missing' }
Invoke-ClawStep (Join-Path $Loose 'node\node.exe') @('--no-addons',(Join-Path $PSScriptRoot 'CheckPack.cjs'),$Loose)
$Shipping = Join-Path $Game 'Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe'
$probe = Start-Process -FilePath $Shipping -WorkingDirectory (Split-Path $Shipping) -PassThru -WindowStyle Hidden -ArgumentList '-ClawProbe -ClawProfileTest -ClawMusicAssets -ClawEffectsAssets -NoSound -nosplash -unattended -nullrhi -windowed'
$null = $probe.Handle
if (!$probe.WaitForExit(180000)) {
    $probe.Kill()
    throw 'The packaged game did not finish its self test within three minutes'
}
if ($probe.ExitCode -ne 42) { throw "Packaged game failed its self test with music and effect assets. Exit code $($probe.ExitCode)" }
if (Test-Path -LiteralPath (Join-Path $Pack 'Clawtillery.json')) { throw 'The self test left a Clawtillery.json behind' }
# Run the actual Shipping executable until the local simulation and the
# Unreal renderer have exchanged two seconds of data with all sixteen cats.
$probe = Start-Process -FilePath $Shipping -WorkingDirectory (Split-Path $Shipping) -PassThru -WindowStyle Hidden -ArgumentList ('-ClawProbe -ClawPixels -ClawMap=tavern -ClawBots=4 -ClawSeed=476 -unattended -NoSound -NoSplash -windowed -ResX=1280 -ResY=720' + $probeGraphics)
# Windows PowerShell can lose ExitCode unless the handle is opened early.
$null = $probe.Handle
$child = $null
$deadline = (Get-Date).AddMinutes(3)
while (!$probe.WaitForExit(250) -and (Get-Date) -lt $deadline) {
    if (!$child) {
        $child = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($probe.Id)" |
            Where-Object { $_.ExecutablePath -like '*\ClawtilleryUE\runtime\node\node.exe' } | Select-Object -First 1
    }
}
if (!$probe.HasExited) {
    $probe.Kill()
    throw 'The packaged game did not finish its startup check within three minutes'
}
if ($probe.ExitCode -eq 43) { throw 'The packaged simulation ran, but the rendered 3D view was blank' }
if ($probe.ExitCode -ne 42) { throw "Packaged game failed its 16-cat startup check. Exit code $($probe.ExitCode)" }
if (!$child) { throw 'The packaged game was never seen running its own runtime\node\node.exe' }
$left = Get-CimInstance Win32_Process -Filter "ProcessId=$($child.ProcessId)" | Where-Object { $_.CreationDate -eq $child.CreationDate }
if ($left) { throw "The simulation process $($child.ProcessId) survived the game" }
# Repeat the start with the shipped example profile. This mode only reads.
$probe = Start-Process -FilePath $Shipping -WorkingDirectory (Split-Path $Shipping) -PassThru -WindowStyle Hidden -ArgumentList ('-ClawProbe -ClawUseProfile -ClawSeed=476 -unattended -NoSound -NoSplash -windowed -ResX=1280 -ResY=720' + $probeGraphics)
$null = $probe.Handle
if (!$probe.WaitForExit(180000)) {
    $probe.Kill()
    throw 'The packaged game did not finish its profile check within three minutes'
}
if ($probe.ExitCode -ne 42) { throw "Packaged game failed its check with Clawtillery.example.json. Exit code $($probe.ExitCode)" }
if (Test-Path -LiteralPath (Join-Path $Pack 'Clawtillery.json')) { throw 'The read-only profile check left a Clawtillery.json behind' }
# Players start the small root executable. It waits for the game and returns its exit code.
$probe = Start-Process -FilePath $Exe -WorkingDirectory $Pack -PassThru -WindowStyle Hidden -ArgumentList ('-ClawProbe -ClawUseProfile -ClawSeed=476 -unattended -NoSound -NoSplash -windowed -ResX=1280 -ResY=720' + $probeGraphics)
$null = $probe.Handle
if (!$probe.WaitForExit(180000)) {
    $stuck = @($probe.Id) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($probe.Id)" | Select-Object -ExpandProperty ProcessId)
    foreach ($id in $stuck) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
    throw 'ClawtilleryUE.exe did not finish its profile check within three minutes'
}
if ($probe.ExitCode -ne 42) { throw "ClawtilleryUE.exe failed its profile check. Exit code $($probe.ExitCode)" }
if (Test-Path -LiteralPath (Join-Path $Pack 'Clawtillery.json')) { throw 'The profile check of ClawtilleryUE.exe left a Clawtillery.json behind' }
& (Join-Path $PSScriptRoot 'Sign-Release.ps1') -Pack $Pack -Release (Split-Path $Out -Leaf)
$Zip = Join-Path $Out 'Clawtillery-Win64.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
# Keep standard ZIP/Deflate for all existing updaters. SmallestSize is available on .NET 6+.
$compression = if ([Enum]::IsDefined([IO.Compression.CompressionLevel], "SmallestSize")) {
    [IO.Compression.CompressionLevel]::SmallestSize
} else { [IO.Compression.CompressionLevel]::Optimal }
[IO.Compression.ZipFile]::CreateFromDirectory($Pack,$Zip,$compression,$true)
Write-Host "Portable ZIP ($compression): $((Get-Item -LiteralPath $Zip).Length) bytes"
$archive = [IO.Compression.ZipFile]::OpenRead($Zip)
try {
    $entries = @($archive.Entries | ForEach-Object { $_.FullName.Replace('\','/') })
    $zipHashes = @{}
    foreach ($entry in $archive.Entries) {
        $entryName = $entry.FullName.Replace('\','/')
        if (!$ProtectedFiles.ContainsKey($entryName) -and $entryName -like "$CodePrefix*" -and $entryName -notlike "$MusicPrefix*" -and $entryName -notlike "$ArtPrefix*" -and $entryName -notlike "$EffectPrefix*" -and $entry.Name) { throw "Unexpected file in packaged runtime: $entryName" }
        if (!$ProtectedFiles.ContainsKey($entryName) -and $entryName -notlike "$MusicPrefix*" -and $entryName -notlike "$ArtPrefix*" -and $entryName -notlike "$EffectPrefix*") { continue }
        $stream = $entry.Open()
        try { $zipHashes[$entryName] = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
        finally { $stream.Dispose() }
    }
}
finally { $archive.Dispose() }
foreach ($entryName in $ProtectedFiles.Keys) {
    if ($zipHashes[$entryName] -ne $ProtectedFiles[$entryName]) { throw "Missing or modified code in ZIP: $entryName" }
}
Write-Host "Verified $($ProtectedFiles.Count) code and runtime files in the portable ZIP."
# An update unpacked over an older folder must never replace the player's own file.
if ($entries -contains 'Clawtillery/Clawtillery.json') { throw 'Zip must not contain a real Clawtillery.json' }
if ($entries -notcontains 'Clawtillery/Clawtillery-Nativ.cmd') { throw 'Zip is missing the native resolution launcher' }
foreach ($need in 'ClawtilleryUE.exe','Clawtillery-Update.exe','ClawtilleryUE/runtime/CheckUpdate.cjs','Clawtillery.release','Clawtillery-Low.cmd','Spielen.txt','Teams.txt','Spielen.en.txt','Teams.en.txt','Neu.en.txt','Fehlerbericht.cmd','Neu.txt','Clawtillery.example.json','ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe','ClawtilleryUE/runtime/Host.cjs','ClawtilleryUE/runtime/node/node.exe','ClawtilleryUE/runtime/node/LICENSE','ClawtilleryUE/runtime/Acting.cjs','ClawtilleryUE/runtime/Room.cjs','ClawtilleryUE/runtime/Online.cjs','ClawtilleryUE/runtime/Fitting.cjs','ClawtilleryUE/runtime/ClawGuard.exe','ClawtilleryUE/runtime/vendor/ws/index.js','ClawtilleryUE/runtime/vendor/ws/LICENSE') {
    if ($entries -notcontains "Clawtillery/$need") { throw "Zip is missing Clawtillery/$need" }
}
$zipTracks = @($entries | Where-Object { $_ -like "$MusicPrefix*" })
foreach ($id in $Tracks) {
    $entryName = "$MusicPrefix$id.pcm"
    if ($zipTracks -cnotcontains $entryName) { throw "Zip is missing $entryName" }
    $packedHash = (Get-FileHash -LiteralPath (Join-Path $Music "$id.pcm") -Algorithm SHA256).Hash
    if ($zipHashes[$entryName] -ne $packedHash) { throw "Zip entry $entryName differs from the packaged track" }
}
if ($zipTracks.Count -ne $Tracks.Count) { throw "Zip must hold exactly $($Tracks.Count) files under runtime/Music. Found: $($zipTracks -join ', ')" }
$zipArts = @($entries | Where-Object { $_ -like "$ArtPrefix*" })
foreach ($id in $Arts) {
    $entryName = "$ArtPrefix$id.bgra"
    if ($zipArts -cnotcontains $entryName) { throw "Zip is missing $entryName" }
    $packedHash = (Get-FileHash -LiteralPath (Join-Path $Showcase "$id.bgra") -Algorithm SHA256).Hash
    if ($zipHashes[$entryName] -ne $packedHash) { throw "Zip entry $entryName differs from the packaged art" }
}
if ($zipArts.Count -ne $Arts.Count) { throw "Zip must hold exactly $($Arts.Count) files under runtime/Showcase. Found: $($zipArts -join ', ')" }
$zipEffects = @($entries | Where-Object { $_ -like "$EffectPrefix*" })
foreach ($id in $Effects) {
    $entryName = "$EffectPrefix$id.pcm"
    if ($zipEffects -cnotcontains $entryName) { throw "Zip is missing $entryName" }
    $packedHash = (Get-FileHash -LiteralPath (Join-Path $EffectTarget "$id.pcm") -Algorithm SHA256).Hash
    if ($zipHashes[$entryName] -ne $packedHash) { throw "Zip entry $entryName differs from the packaged effect" }
}
if ($zipEffects.Count -ne $Effects.Count) { throw "Zip must hold exactly $($Effects.Count) files under runtime/Effects. Found: $($zipEffects -join ', ')" }
# Treat the finished ZIP like a first download: unpack it outside the build tree, compare every file
# with the signed list and start both quality levels with empty user folders.
$TempParent = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath
$FreshLeaf = 'Clawtillery-Frisch-' + [guid]::NewGuid().ToString('N')
$FreshRoot = Join-Path $TempParent $FreshLeaf
if(Test-Path -LiteralPath $FreshRoot){throw "Temporary folder already exists"}
$Fresh = Join-Path $FreshRoot 'Spiele für Gäste\Clawtillery'
$Release = Split-Path $Out -Leaf
Write-Host "Unpacking the finished ZIP to $Fresh"
[IO.Compression.ZipFile]::ExtractToDirectory($Zip,(Split-Path $Fresh))
Assert-ClawRelease $Fresh $Release
foreach ($file in 'ClawtilleryUE.exe','ClawtilleryUE\Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe') {
    $state = (Get-AuthenticodeSignature -LiteralPath (Join-Path $Fresh $file)).Status
    if ($state -ne 'Valid') { Write-Warning "Windows code signature of ${file}: $state. SmartScreen may warn on other PCs." }
}
# The Low options come from the shipped launcher, so a broken launcher fails here as well.
$launcher = Get-Content -Raw -LiteralPath (Join-Path $Fresh 'Clawtillery-Low.cmd')
if ($launcher -notmatch 'ClawtilleryUE\.exe"\s+(-ClawLow\b[^\r\n]*)') { throw 'Clawtillery-Low.cmd does not start ClawtilleryUE.exe with -ClawLow' }
$levels = [ordered]@{ low = $Matches[1].Trim(); medium = '-ClawMedium -windowed -ResX=1280 -ResY=720'; ultra = '-windowed -ResX=1280 -ResY=720' }
foreach ($level in $levels.Keys) {
    $user = Join-Path $FreshRoot $level
    $flags = "-ClawProbe -ClawPixels -ClawReviewStats -ClawSeconds=5 -ClawMap=tavern -ClawBots=4 -ClawSeed=476 -unattended -NoSound -NoSplash -RenderOffscreen $($levels[$level]) " + '"-UserDir=' + $user + '"'
    if($ProbeAdapter -ge 0){$flags+=" -gpupreference=0 -graphicsadapter=$ProbeAdapter"}
    $probe = Start-Process -FilePath (Join-Path $Fresh 'ClawtilleryUE.exe') -WorkingDirectory $Fresh -PassThru -WindowStyle Hidden -ArgumentList $flags
    $null = $probe.Handle
    if (!$probe.WaitForExit(300000)) {
        $stuck = @($probe.Id) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($probe.Id)" | Select-Object -ExpandProperty ProcessId)
        foreach ($id in $stuck) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
        throw "The unpacked game did not finish its $level start within five minutes. See $user"
    }
    if ($probe.ExitCode -eq 43) { throw "The unpacked game showed a blank 3D view on $level. See $user" }
    if ($probe.ExitCode -ne 42) { throw "The unpacked game failed its $level start. Exit code $($probe.ExitCode). See $user" }
    $graphics = Join-Path $user 'Saved\ClawGraphics.txt'
    $used = if (Test-Path -LiteralPath $graphics) { Get-Content -LiteralPath $graphics -TotalCount 1 }
    if ($used -notlike "* / $level / *") { throw "The unpacked game did not run on $level. Found: $used" }
    Write-Host "Unpacked game started on $level"
}
# The starts must not leave a profile or any other file in the portable folder.
Assert-ClawRelease $Fresh $Release
$Resolved = (Resolve-Path -LiteralPath $FreshRoot).ProviderPath
if ($Resolved -ne (Join-Path $TempParent $FreshLeaf) -or $FreshLeaf -notmatch '^Clawtillery-Frisch-[0-9a-f]{32}$' -or
    ((Get-Item -LiteralPath $Resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    @(Get-ChildItem -LiteralPath $Resolved -Recurse -Force -Attributes ReparsePoint).Count) { throw 'Unexpected probe directory' }
Remove-Item -LiteralPath $Resolved -Recurse -Force -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $FreshRoot) { Write-Warning "Could not remove $FreshRoot" }
Get-FileHash $Zip -Algorithm SHA256 | Format-List
# Preserve a fixed executable path for machines using the local firewall rule.
# Other workstations continue to produce just the versioned release.
if (!$StageOnly -and (Test-Path -LiteralPath (Join-Path $Root 'Dist\Aktuell\Clawtillery\ClawtilleryUE.exe') -PathType Leaf)) {
    try {
        $buildName = Split-Path -Leaf (Split-Path -Parent $Zip)
        & (Join-Path $PSScriptRoot 'Update-Aktuell.ps1') -Build $buildName
    } catch {
        Write-Warning "Portable ZIP is ready. Could not refresh Dist\Aktuell. $($_.Exception.Message)"
    }
}
Write-Host "Portable build $Zip"
