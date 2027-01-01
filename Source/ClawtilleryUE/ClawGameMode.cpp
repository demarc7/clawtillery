#include "ClawGameMode.h"
#include "ClawUi.h"
#include "ClawEffects.h"
#include "ClawFrameBudget.h"
#include "RHI.h"
#include "DynamicRHI.h"
#include "DynamicResolutionState.h"
#include "ClawHUD.h"
#include "ClawLines.h"
#include "ClawMusic.h"
#include "ClawStage.h"
#include "ClawTeamEditor.h"
#include "Camera/CameraActor.h"
#include "Camera/PlayerCameraManager.h"
#include "Dom/JsonValue.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Misc/App.h"
#include "Engine/World.h"
#include "Framework/Application/SlateApplication.h"
#include "GenericPlatform/GenericPlatformDriver.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMisc.h"
#include "Scalability.h"
#include "InputCoreTypes.h"
#include "Kismet/KismetSystemLibrary.h"
#include "ImageUtils.h"
#include "Misc/CommandLine.h"
#include "Misc/DelayedAutoRegister.h"
#include "Misc/FileHelper.h"
#include "Misc/OutputDeviceRedirector.h"
#include "Misc/Paths.h"
#include "Misc/ScopeExit.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Policies/CondensedJsonPrintPolicy.h"
#include "UnrealClient.h"

namespace
{
    // A native frame may append big, local mesh buffers after a tab. No raw
    // tabs can occur inside JSON.stringify strings. Require an exact partition
    // and keep the ordinary JSON path for the lobby, small frames and tools.
    bool ReadLocalFrame(const FString& Record,TSharedPtr<FJsonObject>& Frame)
    {
        int32 Boundary=0;
        const bool bBulk=Record.FindChar(TEXT('\t'),Boundary);
        const auto Stream=TJsonReaderFactory<>::Create(bBulk ? Record.Left(Boundary) : Record);
        if (!FJsonSerializer::Deserialize(Stream,Frame) || !Frame.IsValid()) return false;
        if (!bBulk) return true;
        const TArray<TSharedPtr<FJsonValue>>* Lengths=nullptr;
        if (!Frame->TryGetArrayField(TEXT("inline"),Lengths) || !Lengths || Lengths->IsEmpty() || Lengths->Num()>512) return false;
        TSharedRef<FJsonObject> InlineMeshes=MakeShared<FJsonObject>();
        int32 From=Boundary+1;
        for (const auto& Entry:*Lengths)
        {
            const TArray<TSharedPtr<FJsonValue>>* Pair=nullptr;
            if (!Entry || !Entry->TryGetArray(Pair) || !Pair || Pair->Num()!=2) return false;
            FString Key;
            double Span=0.;
            if ((*Pair)[0]->Type!=EJson::String || !(*Pair)[0]->TryGetString(Key)
                || Key.IsEmpty() || Key.Len()>10 || Key[0]==TEXT('0') || InlineMeshes->HasField(Key)) return false;
            for (const TCHAR Char:Key) if (Char<TEXT('0') || Char>TEXT('9')) return false;
            if ((*Pair)[1]->Type!=EJson::Number || !(*Pair)[1]->TryGetNumber(Span) || !FMath::IsFinite(Span)
                || Span<4. || Span>double(Record.Len()-From)) return false;
            const int32 Count=static_cast<int32>(Span);
            if (double(Count)!=Span || (Count&3)!=0) return false;
            InlineMeshes->SetStringField(Key,Record.Mid(From,Count));
            From+=Count;
        }
        if (From!=Record.Len()) return false;
        Frame->SetObjectField(TEXT("inline"),InlineMeshes);
        return true;
    }

    bool ProbeFrameTest(FString& Problem)
    {
        TSharedPtr<FJsonObject> Frame;
        const bool bGood=ReadLocalFrame(TEXT("{\"inline\":{\"3\":\"QUJD\"}}"),Frame)
            && Frame->GetObjectField(TEXT("inline"))->GetStringField(TEXT("3"))==TEXT("QUJD")
            && ReadLocalFrame(TEXT("{\"tag\":\"a\\tb\",\"inline\":[[\"12\",4],[\"6\",8]]}\tQUJDREVGSElK"),Frame)
            && Frame->GetObjectField(TEXT("inline"))->GetStringField(TEXT("12"))==TEXT("QUJD")
            && Frame->GetObjectField(TEXT("inline"))->GetStringField(TEXT("6"))==TEXT("REVGSElK")
            && Frame->GetStringField(TEXT("tag"))==TEXT("a\tb")
            && !ReadLocalFrame(TEXT("{\"inline\":[[\"2\",8]]}\tQUJD"),Frame)
            && !ReadLocalFrame(TEXT("{\"inline\":[[\"3\",4],[\"3\",4]]}\tQUJDQUJD"),Frame)
            && !ReadLocalFrame(TEXT("{\"inline\":[[\"1\",4]]}\tQUJDQUJD"),Frame)
            && !ReadLocalFrame(TEXT("{\"inline\":[[\"4\",4.1]]}\tQUJDQUJD"),Frame);
        if (!bGood) Problem=CT_UI("Uebertragung der lokalen Szenengeometrie fehlerhaft.", "Local scene data could not be transferred.");
        return bGood;
    }

    float ProbeMsSince(double Start)
    {
        return float((FPlatformTime::Seconds()-Start)*1000.);
    }

    // Guards the UE 5.7.4 skinning deadlock workaround in DefaultEngine.ini.
    // Record effective CVars, not just the requested group. Does not touch the portable profile.
    FString ClawRenderSnapshot(const FString& Grade)
    {
        FString Report=FString::Printf(TEXT("Clawtillery rendering / %s / noRT launch %d\n"),*Grade,
            FParse::Param(FCommandLine::Get(),TEXT("noraytracing"))?1:0);
        const TCHAR* Keys[]={TEXT("sg.ResolutionQuality"),TEXT("r.ScreenPercentage"),TEXT("sg.ShadowQuality"),
            TEXT("sg.AntiAliasingQuality"),TEXT("sg.GlobalIlluminationQuality"),TEXT("sg.ReflectionQuality"),
            TEXT("sg.EffectsQuality"),TEXT("sg.PostProcessQuality"),TEXT("sg.TextureQuality"),TEXT("sg.FoliageQuality"),
            TEXT("r.Shadow.Virtual.Enable"),TEXT("r.Shadow.CSM.MaxCascades"),TEXT("r.AntiAliasingMethod"),
            TEXT("r.TemporalAA.Upsampling"),TEXT("r.RayTracing"),TEXT("r.RayTracing.Geometry.ProceduralMeshes"),
            TEXT("r.Lumen.HardwareRayTracing"),TEXT("r.Lumen.HardwareRayTracing.HitLighting.Allowed"),TEXT("r.Lumen.DiffuseIndirect.Allow"),TEXT("r.Lumen.Reflections.Allow"),
            TEXT("r.Lumen.HardwareRayTracing.LightingMode"),TEXT("r.Lumen.Reflections.HardwareRayTracing"),
            TEXT("r.DynamicRes.OperationMode"),TEXT("r.DynamicRes.MinScreenPercentage"),TEXT("r.DynamicRes.FrameTimeBudget"),
            TEXT("r.ReflectionMethod"),TEXT("r.DynamicGlobalIlluminationMethod"),TEXT("r.MotionBlurQuality"),
            TEXT("r.Skinning.Buffers.AsyncUpdate"),TEXT("r.GTSyncType"),TEXT("t.MaxFPS")};
        for (const TCHAR* Key : Keys)
        {
            const IConsoleVariable* Var=IConsoleManager::Get().FindConsoleVariable(Key);
            Report+=FString::Printf(TEXT("%s=%s\n"),Key,Var?*Var->GetString():TEXT("unavailable"));
        }
        return Report;
    }
    // Reserve room for the first explosion on very large displays. The UI and
    // aim projection always use the full viewport. Smaller views stay native.
    int32 UltraPercent(int32 Width,int32 Height)
    {
        if (Width<=0 || Height<=0) return 100;
        const double Pixels=double(Width)*double(Height);
        if (Pixels<=7320000.) return 100;
        return FMath::Clamp(FMath::RoundToInt(float(100.*FMath::Sqrt(7320000./Pixels))),94,100);
    }
    // Medium renders about as many pixels as a full HD screen has, whatever the window. TSR builds the rest.
    int32 MediumPercent(int32 Width,int32 Height)
    {
        if (Width<=0 || Height<=0) return 100;
        return FMath::Clamp(FMath::RoundToInt(float(100.*FMath::Sqrt(2073600./(double(Width)*double(Height))))),50,100);
    }
    // How far the engine may lower the scale of a level while the graphics card misses 60 pictures a second.
    int32 LowestPercent(int32 Percent) { return FMath::Max(33,FMath::DivideAndRoundNearest(Percent*2,3)); }

#if !WITH_EDITOR
    // Ray tracing, window and warm-up are fixed long before BeginPlay. A stored or detected level therefore
    // joins the command line before the renderer starts, and everything later sees a start like Clawtillery-Low.cmd.
    const FDelayedAutoRegisterHelper GraphicsAtStart(EDelayedRegisterRunPhase::IniSystemReady,[]
    {
        const FString Flags=FClawProfile::StartFlags();
        if (!Flags.IsEmpty()) FCommandLine::Append(*Flags);
    });
#endif

    void ConfigureClawLow()
    {
        // Select the inexpensive renderer once at launch. Never persist these overrides in user settings.
        const auto Set=[](const TCHAR* Name,int32 Value)
        {
            if (IConsoleVariable* V=IConsoleManager::Get().FindConsoleVariable(Name))
                if (!V->TestFlags(ECVF_ReadOnly)) V->Set(Value,ECVF_SetByCode);
        };
        Set(TEXT("r.Shadow.Virtual.Enable"),0);
        Set(TEXT("r.Shadow.CSM.MaxCascades"),2);
        Set(TEXT("r.RayTracing.Geometry.ProceduralMeshes"),0);
        Set(TEXT("r.Lumen.HardwareRayTracing"),0);
        Set(TEXT("r.DynamicGlobalIlluminationMethod"),0);
        Set(TEXT("r.ReflectionMethod"),0);
        Set(TEXT("r.AntiAliasingMethod"),2);
        Set(TEXT("r.TemporalAA.Upsampling"),1);
        Set(TEXT("r.ScreenPercentage"),80);
    }

    void ConfigureClawMedium()
    {
        // The scene of Ultra with cheaper light, shadows and reflections. Never stored in user settings either.
        Scalability::FQualityLevels Medium=Scalability::GetQualityLevels();
        Medium.SetFromSingleQualityLevel(2);
        Medium.ViewDistanceQuality=3;
        Medium.TextureQuality=3;
        Scalability::SetQualityLevels(Medium);
        // This level of the engine skips the light where a ray hits. Without it every ray that meets a shape
        // of the game comes back black, see LightingMode in DefaultEngine.ini.
        if (IConsoleVariable* Light=IConsoleManager::Get().FindConsoleVariable(TEXT("r.Lumen.HardwareRayTracing.HitLighting.Allowed")))
            Light->Set(1,ECVF_SetByCode);
    }

    bool ProbeRenderConfigTest(FString& Problem)
    {
        const IConsoleVariable* AsyncSkinning=IConsoleManager::Get().FindConsoleVariable(TEXT("r.Skinning.Buffers.AsyncUpdate"));
        if (!AsyncSkinning)
        {
            Problem=TEXT("r.Skinning.Buffers.AsyncUpdate fehlt in dieser Engine-Version. Deadlock-Schutz neu pruefen.");
            return false;
        }
        if (AsyncSkinning->GetBool())
        {
            Problem=TEXT("r.Skinning.Buffers.AsyncUpdate ist aktiv, muss aber 0 sein (Deadlock-Schutz, DefaultEngine.ini).");
            return false;
        }
        const IConsoleVariable* RayResidency=IConsoleManager::Get().FindConsoleVariable(TEXT("r.RayTracing.UseReferenceBasedResidency"));
        if (!RayResidency)
        {
            Problem=TEXT("r.RayTracing.UseReferenceBasedResidency fehlt in dieser Engine-Version. Absturzschutz neu pruefen.");
            return false;
        }
        if (RayResidency->GetBool())
        {
            Problem=TEXT("r.RayTracing.UseReferenceBasedResidency ist aktiv, muss aber 0 sein (Absturzschutz, DefaultEngine.ini).");
            return false;
        }
        return true;
    }

    enum class EClawEndStep : uint8 { None, Menu, Ask, Stay, Quit };

    struct FClawEndKeys
    {
        bool bProbe=false,bTeams=false,bAskHost=false,bMenu=false,bAsk=false;
        bool bEnd=false,bEnter=false,bEscape=false;
    };

    EClawEndStep NextClawEndStep(const FClawEndKeys& At)
    {
        if (At.bProbe) return EClawEndStep::None;
        if (At.bAsk)
        {
            if (At.bEscape) return EClawEndStep::Stay;
            return At.bEnter?EClawEndStep::Quit:EClawEndStep::None;
        }
        if (At.bTeams || At.bAskHost || !At.bEnd) return EClawEndStep::None;
        return At.bMenu?EClawEndStep::Ask:EClawEndStep::Menu;
    }

    bool ProbeEndKeyTest(FString& Problem)
    {
        for (int32 Bits=0;Bits<256;++Bits)
        {
            FClawEndKeys At;
            At.bProbe=(Bits&1)!=0;
            At.bTeams=(Bits&2)!=0;
            At.bAskHost=(Bits&4)!=0;
            At.bMenu=(Bits&8)!=0;
            At.bAsk=(Bits&16)!=0;
            At.bEnd=(Bits&32)!=0;
            At.bEnter=(Bits&64)!=0;
            At.bEscape=(Bits&128)!=0;
            const EClawEndStep Step=NextClawEndStep(At);
            const bool bAsking=!At.bProbe && At.bAsk;
            const bool bFree=!At.bProbe && !At.bAsk && !At.bTeams && !At.bAskHost && At.bEnd;
            const bool bRight=(Step==EClawEndStep::Quit)==(bAsking && At.bEnter && !At.bEscape)
                && (Step==EClawEndStep::Stay)==(bAsking && At.bEscape)
                && (Step==EClawEndStep::Ask)==(bFree && At.bMenu)
                && (Step==EClawEndStep::Menu)==(bFree && !At.bMenu);
            if (bRight) continue;
            Problem=FString::Printf(TEXT("Die Ende-Taste reagiert falsch (Fall %d)."),Bits);
            return false;
        }
        return true;
    }

    // What the key U does in the setup. Automated runs, rooms and a window that is already open never start anything.
    enum class EClawUpdaterStep : uint8 { None, Source, Missing, Start };

    struct FClawUpdaterState
    {
        bool bProbe=false,bOnline=false,bOpen=false,bPack=false,bFound=false;
    };

    EClawUpdaterStep NextClawUpdaterStep(const FClawUpdaterState& At)
    {
        if (At.bProbe || At.bOnline || At.bOpen) return EClawUpdaterStep::None;
        if (!At.bPack) return EClawUpdaterStep::Source;
        return At.bFound?EClawUpdaterStep::Start:EClawUpdaterStep::Missing;
    }

    bool ProbeUpdaterTest(FString& Problem)
    {
        for (int32 Bits=0;Bits<32;++Bits)
        {
            FClawUpdaterState At;
            At.bProbe=(Bits&1)!=0;
            At.bOnline=(Bits&2)!=0;
            At.bOpen=(Bits&4)!=0;
            At.bPack=(Bits&8)!=0;
            At.bFound=(Bits&16)!=0;
            const EClawUpdaterStep Step=NextClawUpdaterStep(At);
            const bool bFree=!At.bProbe && !At.bOnline && !At.bOpen;
            const bool bRight=(Step==EClawUpdaterStep::Start)==(bFree && At.bPack && At.bFound)
                && (Step==EClawUpdaterStep::Missing)==(bFree && At.bPack && !At.bFound)
                && (Step==EClawUpdaterStep::Source)==(bFree && !At.bPack);
            if (bRight) continue;
            Problem=FString::Printf(TEXT("Die Update-Taste reagiert falsch (Fall %d)."),Bits);
            return false;
        }
        // The update program lies beside the launcher, so a packaged game has to find that folder.
        FString Launcher;
        if (!FClawProfile::PackFile(TEXT("ClawtilleryUE.exe"),Launcher) || IFileManager::Get().FileExists(*Launcher)) return true;
        Problem=CT_UI("Der Spielordner mit ClawtilleryUE.exe wird nicht gefunden.", "Could not find the game folder containing ClawtilleryUE.exe.");
        return false;
    }

    void ClearKeysAndHold(TArray<TSharedPtr<FJsonValue>>& Queue, bool bHold)
    {
        Queue.Reset();
        const auto Release=MakeShared<FJsonObject>();
        Release->SetBoolField(TEXT("clear"),true);
        Queue.Add(MakeShared<FJsonValueObject>(Release));
        const auto Pause=MakeShared<FJsonObject>();
        Pause->SetBoolField(TEXT("pause"),bHold);
        Queue.Add(MakeShared<FJsonValueObject>(Pause));
    }

    bool ProbeHoldTest(FString& Problem)
    {
        TArray<TSharedPtr<FJsonValue>> Queue;
        const auto Shot=MakeShared<FJsonObject>();
        Shot->SetStringField(TEXT("key"),TEXT("LeftMouseButton"));
        Shot->SetBoolField(TEXT("down"),false);
        Queue.Add(MakeShared<FJsonValueObject>(Shot));
        ClearKeysAndHold(Queue,true);
        ClearKeysAndHold(Queue,false);
        bool bClear=false,bPause=true;
        if (Queue.Num()==2 && Queue[0]->AsObject()->TryGetBoolField(TEXT("clear"),bClear) && bClear
            && Queue[1]->AsObject()->TryGetBoolField(TEXT("pause"),bPause) && !bPause) return true;
        Problem=TEXT("Nach einem kurzen Menuebesuch bleiben Tasten in der Simulation gedrueckt.");
        return false;
    }

    bool ProbeMatchOver(const FJsonObject& Frame, double Limit)
    {
        const TSharedPtr<FJsonObject>* Turn=nullptr;
        FString Phase;
        double Time=0.;
        return Frame.TryGetObjectField(TEXT("turn"),Turn) && (*Turn)->TryGetStringField(TEXT("phase"),Phase)
            && Phase.Equals(TEXT("over")) && Frame.TryGetNumberField(TEXT("time"),Time) && Time<Limit;
    }

    bool ProbeEarlyEndTest(FString& Problem)
    {
        auto Ended=[](const TCHAR* Phase, double Time)
        {
            const auto Turn=MakeShared<FJsonObject>();
            Turn->SetStringField(TEXT("phase"),Phase);
            FJsonObject Frame;
            Frame.SetObjectField(TEXT("turn"),Turn);
            Frame.SetNumberField(TEXT("time"),Time);
            return ProbeMatchOver(Frame,173.);
        };
        if (Ended(TEXT("over"),90.) && !Ended(TEXT("over"),173.) && !Ended(TEXT("aim"),90.) && !ProbeMatchOver(FJsonObject(),173.)) return true;
        Problem=TEXT("Erkennung des vorzeitigen Match-Endes ist fehlerhaft.");
        return false;
    }

    // Result of a mission: -2 while it runs, -1 for a draw, otherwise the winning team. The player is team 0.
    int32 StoryOutcome(const FJsonObject& Frame)
    {
        const TSharedPtr<FJsonObject>* Turn=nullptr;
        FString Phase;
        if (!Frame.TryGetObjectField(TEXT("turn"),Turn) || !(*Turn)->TryGetStringField(TEXT("phase"),Phase) || Phase!=TEXT("over")) return -2;
        int32 Winner=-1;
        if (!(*Turn)->TryGetNumberField(TEXT("winner"),Winner)) Winner=-1;
        return Winner;
    }

    // The mission behind F5. Only a victory leads on, 0 opens the book after the finale.
    int32 StoryAfter(int32 Page, int32 Result)
    {
        return Result==0 && Page==FClawMission::Count ? 0 : FClawProfile::ContinueChapter(Page,Result==0);
    }

    // Every result of all missions, from the frame of the host to F5 and to the page that P continues with.
    bool ProbeStoryTest(FString& Problem)
    {
        auto Shown=[](const TCHAR* Phase, int32 Winner)
        {
            const auto Turn=MakeShared<FJsonObject>();
            Turn->SetStringField(TEXT("phase"),Phase);
            // The host sends null as long as nobody has won.
            if (Winner<-1) Turn->SetField(TEXT("winner"),MakeShared<FJsonValueNull>());
            else Turn->SetNumberField(TEXT("winner"),Winner);
            FJsonObject Frame;
            Frame.SetObjectField(TEXT("turn"),Turn);
            return StoryOutcome(Frame);
        };
        if (Shown(TEXT("aim"),-2)!=-2 || Shown(TEXT("retreat"),-2)!=-2 || StoryOutcome(FJsonObject())!=-2 || Shown(TEXT("over"),-2)!=-1
            || Shown(TEXT("over"),-1)!=-1 || Shown(TEXT("over"),0)!=0 || Shown(TEXT("over"),1)!=1 || StoryAfter(0,-2)!=0)
        {
            Problem=TEXT("Kampagne: Das Ergebnis einer Mission wird falsch gelesen.");
            return false;
        }
        for (int32 Page=1;Page<=FClawMission::Count;++Page)
        {
            // Restart in a running mission, defeat, draw and victory.
            for (const int32 Result:{-2,1,-1,0})
            {
                const bool bWin=Result==0;
                const int32 Next=StoryAfter(Page,Result), Wanted=!bWin?Page:Page<FClawMission::Count?Page+1:0;
                const int32 Resume=Wanted>0?Wanted:Page;
                const uint32 Medal=bWin?1u<<(Page-1):0u;
                FClawProfile Run;
                Run.RecordChapter(Page,false);
                if (bWin) Run.RecordChapter(Page,true);
                const bool bEnded=Next==Wanted && Run.ChapterLast==Page && Run.ChapterResume==Resume && Run.Medals==Medal;
                // The next start keeps the medal.
                Run.RecordChapter(Resume,false);
                if (bEnded && Run.ChapterLast==Resume && Run.ChapterResume==Resume && Run.Medals==Medal) continue;
                Problem=FString::Printf(TEXT("Kampagne: Mission %d fuehrt nach Ergebnis %d falsch weiter."),Page,Result);
                return false;
            }
        }
        return true;
    }

    // "Die Zeche" is agreed for a free match in the pub. Missions, other maps and the random map of F6 never carry it.
    bool PlaysTavernBill(bool bWanted, const FString& Map, int32 Mission)
    {
        return bWanted && Mission==0 && Map==TEXT("tavern");
    }

    // "Seltene Kisten" only exist in the free match "Kistenwahn", every other packet stays as it was.
    bool SkipsRareCrates(bool bWanted, const FString& Rules, int32 Mission)
    {
        return !bWanted && Mission==0 && Rules==TEXT("cratecraze");
    }

    // House rule and "Schnelle Runde" in the setup, driven like the arrow keys, a click and the R key do it.
    bool ProbeSetupTest(FString& Problem)
    {
        auto Expect=[&Problem](bool bPassed, const TCHAR* Step)
        {
            if (!bPassed && Problem.IsEmpty()) Problem=FString::Printf(TEXT("Menuetest: %s"),Step);
        };
        auto Open=[](const TCHAR* Map, const TCHAR* Rules, bool bWanted)
        {
            FClawSetup Menu;
            Menu.Load(Map,Rules,4,4,0,2,-1,bWanted);
            return Menu;
        };
        auto Reaches=[](FClawSetup Menu, int32 Way)
        {
            Menu.Row=FClawSetup::Start;
            for (int32 I=0;I<FClawSetup::RowCount;++I)
            {
                Menu.Move(Way);
                if (Menu.Row==FClawSetup::Bill) return true;
            }
            return false;
        };
        const FClawProfile::FMatch Shipped{};
        FClawSetup Pub=Open(*Shipped.Map,*Shipped.Scheme,Shipped.bTavernBill);
        Expect(Pub.LevelKey()==TEXT("tavern") && Pub.SchemeKey()==TEXT("standard") && !Pub.HasTavernBill()
            && Pub.Text(FClawSetup::Bill)==TEXT("Aus"),TEXT("Kneipe, Standard und ausgeschaltete Zeche als Voreinstellung"));
        Expect(Reaches(Pub,1) && Reaches(Pub,-1),TEXT("Zeche mit den Pfeiltasten erreichen"));

        const FString Price=FString::Printf(TEXT("%d LP"),FClawSetup::BillHp);
        Pub.Row=FClawSetup::Bill;
        const bool bPriced=Pub.Hint().Contains(Price);
        Pub.Change(1);
        Expect(bPriced && Pub.HasTavernBill() && Pub.Text(FClawSetup::Bill).Contains(Price) && Pub.SchemeKey()==TEXT("standard")
            && Pub.Value[FClawSetup::Players]==4 && Pub.Value[FClawSetup::Cats]==4 && Pub.Value[FClawSetup::Crates]==-1,
            TEXT("Zeche einschalten, Betrag zeigen, andere Werte behalten"));

        // The wish stays in the draft, but another map neither offers nor plays the rule.
        for (const TCHAR* Map:{TEXT("harbor"),TEXT("random")})
        {
            FClawSetup Away=Open(Map,TEXT("standard"),true);
            Away.Row=FClawSetup::Bill;
            Away.Change(1);
            Expect(!Away.HasTavernBill() && Away.Value[FClawSetup::Bill]==1 && !Reaches(Away,1) && !Reaches(Away,-1)
                && !PlaysTavernBill(true,Map,0),TEXT("andere Karten kennen keine Zeche"));
            Away.Row=FClawSetup::Map;
            for (int32 I=0;I<=Away.Highest(FClawSetup::Map) && Away.LevelKey()!=TEXT("tavern");++I) Away.Change(1);
            Expect(Away.HasTavernBill(),TEXT("zurueck in der Kneipe gilt die Wahl wieder"));
        }
        Expect(PlaysTavernBill(true,TEXT("tavern"),0) && !PlaysTavernBill(false,TEXT("tavern"),0) && !PlaysTavernBill(true,TEXT("tavern"),1),
            TEXT("Zeche nur im freien Spiel"));

        for (const TCHAR* Rules:{TEXT("standard"),TEXT("artillery")})
        {
            FClawSetup Menu=Open(TEXT("tavern"),Rules,true);
            Menu.ToggleQuick();
            const FString Hint=Menu.Hint();
            Expect(Menu.IsQuick() && Menu.Row==FClawSetup::Rules && Hint.Contains(TEXT("60 LP")) && Hint.Contains(TEXT("30 Sekunden"))
                && Menu.HasTavernBill(),TEXT("Schnelle Runde waehlen"));
            Menu.ToggleQuick();
            Expect(Menu.SchemeKey()==Rules && Menu.HasTavernBill(),TEXT("zurueck zum vorherigen Regelwerk"));
        }
        // "Seltene Kisten" is on by default and locked wherever it means nothing.
        {
            FClawSetup Craze=Open(TEXT("tavern"),TEXT("cratecraze"),false);
            Craze.Row=FClawSetup::Crates;
            Craze.Move(1);
            Expect(Craze.Row==FClawSetup::Rare && Craze.Text(FClawSetup::Rare)==TEXT("An") && !Craze.SkipsRareCrates(),
                TEXT("Seltene Kisten in Kistenwahn voreingestellt"));
            Craze.Change(1);
            Expect(Craze.SkipsRareCrates() && Craze.Text(FClawSetup::Rare)==TEXT("Aus"),TEXT("Seltene Kisten ausschalten"));
            Craze.Value[FClawSetup::Crates]=0;
            Expect(!Craze.IsEnabled(FClawSetup::Rare),TEXT("ohne Kisten keine seltenen"));
            FClawSetup Other=Open(TEXT("tavern"),TEXT("cratechaos"),false);
            Other.Row=FClawSetup::Crates;
            Other.Move(1);
            Expect(Other.Row==FClawSetup::Start && !Other.IsEnabled(FClawSetup::Rare),TEXT("andere Regelwerke kennen keine seltenen Kisten"));
            Expect(SkipsRareCrates(false,TEXT("cratecraze"),0) && !SkipsRareCrates(true,TEXT("cratecraze"),0)
                && !SkipsRareCrates(false,TEXT("standard"),0) && !SkipsRareCrates(false,TEXT("cratecraze"),1),
                TEXT("Seltene Kisten nur in Kistenwahn abwaehlen"));
        }
        // Without a choice the bath scores the last tide. A choice counts on every map until it is taken back.
        FClawSetup Bath=Open(TEXT("bath"),TEXT("standard"),false);
        Expect(Shipped.Tide==EClawTide::Map && Bath.ScoresTide() && !Pub.ScoresTide(),TEXT("Letzte Flut im Bad mit Wertung, sonst remis"));
        Bath.ToggleTide();
        Expect(!Bath.ScoresTide() && Bath.Tide==EClawTide::Draw,TEXT("Remis im Bad waehlen"));
        Bath.ToggleTide();
        Expect(Bath.ScoresTide() && Bath.Tide==EClawTide::Map,TEXT("zurueck zur Vorgabe im Bad"));
        for (const TCHAR* Map:{TEXT("tavern"),TEXT("random")})
        {
            FClawSetup Other=Open(Map,TEXT("standard"),false);
            const bool bOpen=Other.IsTideOpen();
            Other.ToggleTide();
            Expect(bOpen==(Other.LevelKey()==TEXT("random")) && Other.ScoresTide() && !Other.IsTideOpen(),TEXT("Wertung auf anderen Karten waehlen"));
            Other.ToggleTide();
            Expect(!Other.ScoresTide() && Other.Tide==EClawTide::Map,TEXT("zurueck zur Vorgabe der Karte"));
        }
        FClawSetup Stored=Open(TEXT("tavern"),TEXT("quick"),false);
        Stored.ToggleQuick();
        Expect(Stored.SchemeKey()==TEXT("standard"),TEXT("eine gespeicherte Schnelle Runde fuehrt zu Standard"));
        return Problem.IsEmpty();
    }

    bool ProbeMouseTest(FString& Problem)
    {
        const auto NextMouseSpeed=&FClawProfile::StepMouse;
        auto Expect=[&Problem](bool bPassed, const TCHAR* Step)
        {
            if (!bPassed && Problem.IsEmpty()) Problem=FString::Printf(TEXT("Mausempfindlichkeit: %s"),Step);
        };
        double Up=1.,Down=1.;
        for (int32 I=0;I<50;++I) Up=NextMouseSpeed(Up,1);
        for (int32 I=0;I<8;++I) Down=NextMouseSpeed(Down,-1);
        Expect(Up==6. && Down==.2,TEXT("50 Stufen bis 6, 8 Stufen bis 0,2"));
        Expect(NextMouseSpeed(Up,1)==6. && NextMouseSpeed(Down,-1)==.2,TEXT("an den Grenzen bleibt der Wert stehen"));
        Expect(NextMouseSpeed(1.25,-1)==1.2 && NextMouseSpeed(1.25,1)==1.3 && NextMouseSpeed(1.3,1)==1.4,TEXT("krumme Werte aus der Datei rasten ein"));
        // The profile compares exactly, so a place on the track and a step have to give the same number.
        bool bSame=true;
        for (int32 Tenth=2;Tenth<=60;++Tenth) bSame=bSame && NextMouseSpeed(Tenth/10.,0)==FClawProfile::MouseNotch(Tenth);
        Expect(bSame,TEXT("Leiste und Stufen treffen dieselben Werte"));
        return Problem.IsEmpty();
    }

    FString ProbeCsvPath()
    {
        return FPaths::ProjectSavedDir()/TEXT("ClawProbeFrames.csv");
    }
}

AClawGameMode::AClawGameMode()
{
    PlayerControllerClass=AClawController::StaticClass();
    HUDClass=AClawHUD::StaticClass();
    DefaultPawnClass=nullptr;
    bStartPlayersAsSpectators=false;
}

AClawController::AClawController()
{
    bAutoManageActiveCameraTarget=false;
}

void AClawController::BeginPlay()
{
    Super::BeginPlay();
    ClawFrameBudget::Refresh();
    if (!IsLocalController()) return;
    Level=TEXT("tavern"); Scheme=TEXT("standard");
    const TCHAR* Args=FCommandLine::Get();
    bProbe=FParse::Param(Args,TEXT("ClawProbe"));
    bPixels=FParse::Param(Args,TEXT("ClawPixels"));
#if PLATFORM_WINDOWS
    // Unattended offscreen clients must never keep the desktop awake by simulating
    // mouse input. UE's 50-second wake-up can stall both instances at the same time.
    // Release only the engine's local inhibitor. Leave normal play and PIE alone.
    if (bProbe && !GIsEditor && GEngine && FParse::Param(Args,TEXT("RenderOffscreen")))
    {
        GEngine->EnableScreenSaver(true);
    }
#endif
    if (bProbe && FParse::Param(Args,TEXT("ClawProfileTest")))
    {
        FString TestProblem;
        if (FClawProfile::SelfTest(TestProblem) && UClawLines::SelfTest(TestProblem,this) && UClawMusic::SelfTest(TestProblem) && UClawEffects::SelfTest(TestProblem) && FClawTeamEditor::SelfTest(TestProblem) && ProbeFrameTest(TestProblem) && ProbeRenderConfigTest(TestProblem) && ProbeEarlyEndTest(TestProblem) && ProbeEndKeyTest(TestProblem) && ProbeUpdaterTest(TestProblem) && ProbeHoldTest(TestProblem) && ProbeSetupTest(TestProblem) && ProbeMouseTest(TestProblem) && ProbeStoryTest(TestProblem) && AClawStage::TerrainFileSelfTest(TestProblem)) FinishProbe(42);
        else Fail(TestProblem);
        return;
    }
    // Before the options below, so that the command line wins.
    LoadProfile();
    // A render probe can switch languages without loading or modifying the player's profile.
    if (bProbe && FParse::Param(FCommandLine::Get(),TEXT("ClawEnglish"))) Profile.bUiEnglish=true;
    ClawUi::SetEnglish(Profile.bUiEnglish);
    FParse::Value(Args,TEXT("ClawMap="),Level);
    FParse::Value(Args,TEXT("ClawScheme="),Scheme);
    FParse::Value(Args,TEXT("ClawBots="),Bots);
    FParse::Value(Args,TEXT("ClawSkill="),Skill);
    FParse::Value(Args,TEXT("ClawSeed="),Seed);
    if (bProbe)
    {
        FParse::Value(Args,TEXT("ClawSeconds="),ProbeSeconds);
        // Opt in only for unattended end-to-end matches. Keep the 3-minute
        // bound of existing performance checks and invalid combinations.
        const bool bLongMatch=FParse::Param(Args,TEXT("ClawFullMatch"))
            && FParse::Param(Args,TEXT("ClawAllowFinish")) && FParse::Param(Args,TEXT("unattended"));
        ProbeSeconds=FMath::Clamp(ProbeSeconds,2,bLongMatch?1200:180);
        bReviewStats=FParse::Param(Args,TEXT("ClawReviewStats"));
        if (bPixels && FParse::Param(Args,TEXT("ClawSaveFrame"))) FParse::Value(Args,TEXT("ClawReview="),Review);
        if (!SetupImpact(Args)) return;
        // Opt-in runs must end on their own even if the match stops early.
        if (ProbeSeconds>2 || bReviewStats || bImpact || !Review.IsEmpty()) ProbeUntil=FPlatformTime::Seconds()+ProbeSeconds*2.+180.;
        // Replaces the previous result, so a crash cannot leave old numbers behind.
        if (bReviewStats) WriteStats(0);
        bFrameCsv=FParse::Param(Args,TEXT("ClawFrameCsv"));
        if (bFrameCsv && !bReviewStats)
        {
            Fail(TEXT("-ClawFrameCsv braucht -ClawReviewStats."));return;
        }
        if (bReviewStats) ProbeRows.Reserve(ProbeSeconds>180 ? 360000 : MaxProbeRows);
        if (bFrameCsv) IFileManager::Get().Delete(*ProbeCsvPath(),false,false,true);
        if (FParse::Param(Args,TEXT("ClawUseProfile")) && !Profile.bActive)
        {
            Fail(Profile.Notice);return;
        }
        if (!Review.IsEmpty() && Review!=TEXT("setup") && Review!=TEXT("hud") && Review!=TEXT("arsenal") && Review!=TEXT("book") && Review!=TEXT("teams") && Review!=TEXT("mouse"))
        {
            Fail(TEXT("Unbekannter Wert fuer -ClawReview. Erlaubt: setup, hud, arsenal, book, teams, mouse."));return;
        }
        if (Review==TEXT("teams") && !Profile.bActive)
        {
            Fail(TEXT("-ClawReview=teams braucht -ClawUseProfile."));return;
        }
        if (Review==TEXT("arsenal") && Bots>0)
        {
            Fail(TEXT("-ClawReview=arsenal braucht einen menschlichen Zug, also -ClawBots=0."));return;
        }
    }
    FString Wanted;
    const bool bPractice=FParse::Param(Args,TEXT("ClawRange"));
    const bool bWeekly=FParse::Value(Args,TEXT("ClawWeekly="),RangeCode,false) || FParse::Param(Args,TEXT("ClawWeekly"));
    if (bPractice || bWeekly)
    {
        if ((bPractice && bWeekly) || FCString::Stristr(Args,TEXT("ClawMission=")))
        {
            Fail(CT_UI("Nur einen Spielmodus angeben.", "Choose one game mode."));return;
        }
        RangeKind=bWeekly?TEXT("weekly"):TEXT("practice");
    }
    if (FParse::Value(Args,TEXT("ClawMission="),Wanted,false))
    {
        bool bNumber=!Wanted.IsEmpty() && Wanted.Len()<=9;
        for (const TCHAR Digit:Wanted) bNumber=bNumber && Digit>=TEXT('0') && Digit<=TEXT('9');
        Story=bNumber?FCString::Atoi(*Wanted):0;
        if (Story<1 || Story>FClawMission::Count)
        {
            Fail(TEXT("Ungueltiger Wert fuer -ClawMission. Erlaubt: 1 bis 32."));return;
        }
    }
    if (bProbe && bPixels && FParse::Param(Args,TEXT("ClawSaveFrame")) && FParse::Value(Args,TEXT("ClawPortrait="),ProbePortrait)
        && (ProbePortrait<1 || ProbePortrait>16 || !Review.IsEmpty()))
    {
        Fail(TEXT("-ClawPortrait erlaubt 1 bis 16, nicht zusammen mit -ClawReview."));return;
    }
    if (bProbe && FParse::Value(Args,TEXT("ClawFaceTest="),FaceTest)
        && (ProbePortrait<1 || (FaceTest!=TEXT("open") && FaceTest!=TEXT("closed") && !FaceFromClip())))
    {
        Fail(TEXT("-ClawFaceTest erlaubt open, closed oder voice und braucht -ClawPortrait."));return;
    }
    // Replaces the previous result, so a crash cannot leave old numbers behind.
    if (FaceFromClip()) WriteFaceStats(0);
    bAllowFinish=bProbe && FParse::Param(Args,TEXT("ClawAllowFinish"));
    // Keep an explicit, non-rendering match distinct from every pixel and performance test.
    const bool bLogicOnly=bProbe && !bPixels && GUsingNullRHI && FParse::Param(Args,TEXT("unattended"))
        && FParse::Param(Args,TEXT("ClawFullMatch")) && FParse::Param(Args,TEXT("ClawHeadlessMatch"))
        && !FParse::Param(Args,TEXT("ClawSaveFrame")) && !FParse::Param(Args,TEXT("ClawFrameCsv"));
    if (bAllowFinish && (!PlainProbe() || !bReviewStats || (!bPixels && !bLogicOnly)))
    {
        Fail(TEXT("-ClawAllowFinish braucht -ClawReviewStats und -ClawPixels, nicht zusammen mit -ClawImpact, -ClawReview (ausser hud), -ClawPortrait oder -ClawFaceTest."));return;
    }
    // GraphicsAtStart has already added the level from Clawtillery.json or the graphics card.
    Quality=FParse::Param(Args,TEXT("ClawLow"))?TEXT("low"):TEXT("ultra");
    bNativeOutput=Quality==TEXT("ultra") && FParse::Param(Args,TEXT("ClawNative"));
    // The runtime builds the same scene for Medium and Ultra. Only the renderer knows the difference.
    bMedium=Quality==TEXT("ultra") && !bNativeOutput && !FParse::Param(Args,TEXT("ClawUltra")) && FParse::Param(Args,TEXT("ClawMedium"));
    if (bMedium) ConfigureClawMedium();
    if (Quality==TEXT("low"))
    {
        Scalability::FQualityLevels Low=Scalability::GetQualityLevels();
        Low.SetFromSingleQualityLevel(1);
        Low.GlobalIlluminationQuality=0;
        Low.ReflectionQuality=0;
        Low.ResolutionQuality=80.f;
        Scalability::SetQualityLevels(Low);
        ConfigureClawLow();
    }
    if (bProbe && bReviewStats)
    {
        bMeasureStart=FParse::Param(Args,TEXT("ClawMeasureStart"));
        bProbeVoice=FParse::Param(Args,TEXT("ClawProbeVoice"));
        FParse::Value(Args,TEXT("ClawTurnLimit="),ProbeTurns);
        ProbeTurns=FMath::Clamp(ProbeTurns,0,100);
    }
    int32 ViewWidth=0,ViewHeight=0;
    GetViewportSize(ViewWidth,ViewHeight);
    RefreshScale(ViewWidth,ViewHeight);
    if (!bProbe || bReviewStats)
        FFileHelper::SaveStringToFile(ClawRenderSnapshot(GradeName()),*(FPaths::ProjectSavedDir()/TEXT("ClawGraphics.txt")));
    Stage=GetWorld()->SpawnActor<AClawStage>();
    if (!Stage || !Stage->Setup())
    {
        Fail(CT_UI("Materialien fehlen. Bitte Tools/Package-Windows.ps1 ausfuehren.", "Missing materials. Run Tools/Package-Windows.ps1."));
        return;
    }
    SetViewTarget(Stage->Camera.Get());
    SetInputMode(FInputModeGameOnly());
    bShowMouseCursor=false;
    if (!bProbe) OpenPointer();
    StartGame(!RangeKind.IsEmpty());
}

bool FClawGpuScale::Sample(float GpuMs,int32 Cap)
{
    // Reject missing timestamps. A burst of slow CPU frames or a single explosion
    // should not blur the picture. Recover more slowly, with room for the next step.
    if (!(GpuMs>0.f && GpuMs<500.f)) { Pressure=0; return false; }
    if (GpuMs>Budget*1.04f) Pressure=FMath::Max(0,Pressure)+1;
    else if (GpuMs<Budget*.82f) Pressure=FMath::Min(0,Pressure)-1;
    else Pressure=0;
    if (Pressure<16 && Pressure>-36) return false;
    const int32 Previous=Percent;
    Percent=FMath::Clamp(Percent+(Pressure>0 ? -6 : 3),LowestPercent(Cap),Cap);
    Pressure=0;
    return Previous!=Percent;
}

void AClawController::RefreshScale(int32 Width,int32 Height)
{
    if (Width<=0 || Height<=0 || !FApp::IsGame()) return;
    const int32 Target=bNativeOutput ? 100 : Quality!=TEXT("ultra") ? 80 : bMedium ? MediumPercent(Width,Height) : UltraPercent(Width,Height);
    if (Target==LastPercent) return;
    LastPercent=Target;
    // The card gets time for 60 pictures a second. Within it the full scale stays, so a fast card never changes it.
    float Budget=1000.f/60.f;
    if (bProbe) FParse::Value(FCommandLine::Get(),TEXT("ClawGpuBudget="),Budget); // stands in for a slower card
    const auto Set=[](const TCHAR* Name,float Value)
    {
        IConsoleVariable* V=IConsoleManager::Get().FindConsoleVariable(Name);
        if (V && !V->TestFlags(ECVF_ReadOnly)) V->Set(Value,ECVF_SetByCode);
    };
    GpuScale={Target,0,FMath::Clamp(Budget,1.f,100.f)};
    Set(TEXT("r.ScreenPercentage"),Target);
    Set(TEXT("r.DynamicRes.MaxScreenPercentage"),Target);
    Set(TEXT("r.DynamicRes.MinScreenPercentage"),LowestPercent(Target));
    Set(TEXT("r.DynamicRes.FrameTimeBudget"),Budget);
    Set(TEXT("r.DynamicRes.OperationMode"),bNativeOutput || !GRHISupportsDynamicResolution ? 0.f : 2.f);
}

void AClawController::StartRange(bool bWeekly)
{
    Story=0;
    bStoryOpen=bSetupOpen=false;
    RangeKind=bWeekly?TEXT("weekly"):TEXT("practice");
    RangeCode.Reset();
    StartGame(true);
}

void AClawController::StartGame(bool bKeepRange,bool bKeepCup)
{
    if (!bKeepCup || bOnline || Story>0 || bKeepRange) Cup=FClawCup{};
    if (!bKeepRange) { RangeKind.Reset();RangeCode.Reset(); }
    bRetryRange=false;
    StoryResult=-2;
    if (Story<=0 || bOnline) bPersonalRun=false;
    Shutdown();
    Stage->ResetStage();
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) { HUD->Problem.Empty();HUD->Frame.Reset(); }
    const FString Root=FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime"));
    const FString Exe=Root/TEXT("node/node.exe");
    const FString Host=Root/TEXT("Host.cjs");
    Cache=FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir()/TEXT("ClawScene")/FGuid::NewGuid().ToString());
    if (!IFileManager::Get().MakeDirectory(*Cache,true))
    {
        Fail(CT_UI("Der Szenenspeicher ist nicht beschreibbar.", "Cannot write to the scene cache."));return;
    }
    void* Out=nullptr;
    void* In=nullptr;
    if (!FPlatformProcess::CreatePipe(Reader,Out) || !FPlatformProcess::CreatePipe(In,Writer,true))
    {
        FPlatformProcess::ClosePipe(In,Out);Fail(CT_UI("Die lokalen Datenkanaele fehlen.", "The local data channels are unavailable."));return;
    }
    FString Args=FString::Printf(TEXT("--no-addons \"%s\" \"%s\" --geometry-tail"),*Host,*Cache);
    if (bNativeOutput) Args+=TEXT(" --claw-native");
    Process=FPlatformProcess::CreateProc(*Exe,*Args,false,true,true,nullptr,0,*Root,Out,In);
    FPlatformProcess::ClosePipe(In,Out);
    if (!Process.IsValid()){Fail(CT_UI("Laufzeit fehlt. Bitte den gesamten Spielordner entpacken.", "Missing runtime. Extract the entire game folder."));return;}
    if (Stage) Stage->ForgetGlide();
    Send(0,true);
}

void AClawController::SayFarewell()
{
    if (!Writer || !Process.IsValid() || !FPlatformProcess::IsProcRunning(Process)) return;
    if (!bBusy) FPlatformProcess::WritePipe(Writer,FString(TEXT("{\"stop\":true}\n")));
    FPlatformProcess::ClosePipe(nullptr,Writer);Writer=nullptr;
    const double Until=FPlatformTime::Seconds()+.15;
    while (FPlatformProcess::IsProcRunning(Process) && FPlatformTime::Seconds()<Until)
    {
        if (FPlatformProcess::ReadPipe(Reader).IsEmpty()) FPlatformProcess::Sleep(.002f);
    }
}

void AClawController::Shutdown()
{
    if (bMouseOpen)
    {
        // The match behind the panel ends here, so there is nothing left to resume. The value is still saved.
        bMouseHeld=false;
        CloseMouse();
    }
    if (Process.IsValid())
    {
        // A restart can beat CaptureKeys, or the previous response may have
        // held back the input queue. Flush only the explicit save press.
        // A duplicate S on this clip is idempotent in Killcam.store().
        if (bClipKeyQueued && Writer && FPlatformProcess::IsProcRunning(Process))
        {
            FPlatformProcess::WritePipe(Writer,FString(TEXT("{\"steps\":0,\"saveShownClip\":true}\n")));
            bKillcamSaving=true;
        }
        // The worker still needs files in Cache. Closing stdin asks Host.cjs to finish all pending clips.
        // A final answer can exceed the pipe capacity, so drain it even though we no longer draw it.
        if (bKillcamSaving && Writer && FPlatformProcess::IsProcRunning(Process))
        {
            FPlatformProcess::ClosePipe(nullptr,Writer);Writer=nullptr;
            const double SaveUntil=FPlatformTime::Seconds()+16.;
            while (FPlatformProcess::IsProcRunning(Process) && FPlatformTime::Seconds()<SaveUntil)
            {
                if (FPlatformProcess::ReadPipe(Reader).IsEmpty()) FPlatformProcess::Sleep(.005f);
            }
        }
        if (FPlatformProcess::IsProcRunning(Process)) FPlatformProcess::TerminateProc(Process);
        // Termination is asynchronous; an open geometry file would block the cleanup below.
        const double Until=FPlatformTime::Seconds()+2.;
        while (FPlatformProcess::IsProcRunning(Process) && FPlatformTime::Seconds()<Until) FPlatformProcess::Sleep(.005f);
        FPlatformProcess::CloseProc(Process);
    }
    SetPortrait(false);
    FPlatformProcess::ClosePipe(Reader,Writer);Reader=Writer=nullptr;
    if (!Cache.IsEmpty())
    {
        if (Stage) Stage->ReleaseTerrainFiles();
        // Only our GUID's directory, never the parent or another game session.
        IFileManager::Get().DeleteDirectory(*Cache,false,true);
        Cache.Empty();
    }
    if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
    Accumulator=0;Events.Reset();Pending.Empty();Held.Reset();
    WaitingForTiles.Reset();WaitingChars=0;
    if (auto* Effects=FindComponentByClass<UClawEffects>()) Effects->Silence();
    bReady=bBusy=bPausedLocal=bMenuOpen=bMapOpen=false;
    bKillcamLive=bKillcamSaving=bClipKeyQueued=false;
    bFitSent=false;
    ForgetPreview();
}

void AClawController::EndPlay(const EEndPlayReason::Type Why)
{
    ClosePointer();
    EndTeamText(false);
    if (bOnline) SayFarewell();
    Shutdown();
    // Only the own handle. The update window waits for the end of this game and has to outlive it.
    if (Updater.IsValid()) FPlatformProcess::CloseProc(Updater);
    if (auto* Music=FindComponentByClass<UClawMusic>()) Music->Halt();
    Super::EndPlay(Why);
}

void AClawController::Fail(const FString& Why)
{
    if (bOnline) { UE_LOG(LogTemp,Error,TEXT("Clawtillery: online session failed")); }
    else { UE_LOG(LogTemp,Error,TEXT("Clawtillery: %s"),*Why); }
    if (bOnline) {LeaveOnline(Why,false);return;}
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->Problem=Why;
    if (bProbe) {FinishProbe(1);return;}
    Shutdown();
}

void AClawController::FinishProbe(uint8 Code)
{
    if (FaceFromClip())
    {
        // A good picture of a face that never moved is not a pass.
        if (Code==42 && FaceVaried<2)
        {
            UE_LOG(LogTemp,Error,TEXT("Clawtillery: -ClawFaceTest=voice sent no moving face"));
            Code=1;
        }
        WriteFaceStats(Code);
    }
    if (bReviewStats) WriteStats(Code);
    // Only a forced exit reliably returns its code on Windows. It skips EndPlay,
    // so the child and its cache are cleaned up here first.
    Shutdown();
    if (GLog) GLog->Flush();
    FPlatformMisc::RequestExitWithStatus(true,Code);
}

void AClawController::CheckPixels(int32 Width, int32 Height, const TArray<FColor>& Colors)
{
    if (FParse::Param(FCommandLine::Get(),TEXT("ClawSaveFrame")) && Width>0 && Height>0 && int64(Colors.Num())==int64(Width)*Height)
    {
        TArray<FColor> Opaque=Colors;
        for (FColor& Pixel:Opaque) Pixel.A=255;
        TArray64<uint8> Png;
        FImageUtils::PNGCompressImageArray(Width,Height,TArrayView64<const FColor>(Opaque.GetData(),Opaque.Num()),Png);
        const FString SavePath=FPaths::ProjectSavedDir()/TEXT("ClawProbe.png");
        if (Png.IsEmpty() || !FFileHelper::SaveArrayToFile(Png,*SavePath))
        {
            UE_LOG(LogTemp,Warning,TEXT("Clawtillery: frame not saved to %s"),*SavePath);
        }
    }
    TMap<uint32,int32> Tones;
    int32 Samples=0,Peak=0;
    for (int32 I=0;I<Colors.Num();I+=97)
    {
        const FColor& C=Colors[I];
        int32& Count=Tones.FindOrAdd((uint32(C.R>>4)<<8)|(uint32(C.G>>4)<<4)|uint32(C.B>>4));
        ++Count;++Samples;
        Peak=FMath::Max(Peak,Count);
    }
    // A cleared or single-colour view is not a rendered scene.
    const bool bPicture=Width>0 && Height>0 && Tones.Num()>=16 && Peak*20<Samples*19;
    FinishProbe(uint8(bPicture?42:43));
}

bool AClawController::TakeFaceClip(const TSharedPtr<FJsonObject>& Frame)
{
    FString Clip;
    if (Frame->TryGetStringField(TEXT("probeClip"),Clip)) Frame->RemoveField(TEXT("probeClip"));
    if (!FaceKeys.IsEmpty()) return true;
    // A missing clip is empty here and is rejected by the decoder as well.
    if (!UClawLines::Analyse(Clip,FaceKeys))
    {
        Fail(TEXT("-ClawFaceTest=voice: Sprachclip v0_0 fehlt oder ist nicht dekodierbar und messbar."));
        return false;
    }
    FaceLow=1.f;FaceTop=0.f;
    for (const FClawFace& Key:FaceKeys)
    {
        FaceLow=FMath::Min(FaceLow,Key.Value[FClawFace::Open]);
        FaceTop=FMath::Max(FaceTop,Key.Value[FClawFace::Open]);
    }
    if (FaceTop-FaceLow<.2f)
    {
        Fail(TEXT("-ClawFaceTest=voice: Messung ergibt keine bewegte Mundoeffnung."));
        return false;
    }
    // Of the widest vowels, end on the one that follows the liveliest 0.6 s,
    // which is how long the portrait is shown before the screenshot.
    constexpr int32 Span=FClawFace::KeysPerSecond*6/10;
    float Best=-1.f;
    for (int32 Last=0;Last<FaceKeys.Num();++Last)
    {
        if (FaceKeys[Last].Value[FClawFace::Open]<FaceTop*.85f) continue;
        float Travel=0.f;
        for (int32 I=FMath::Max(1,Last-Span+1);I<=Last;++I)
        {
            Travel+=FMath::Abs(FaceKeys[I].Value[FClawFace::Open]-FaceKeys[I-1].Value[FClawFace::Open]);
        }
        if (Travel>Best) {Best=Travel;FaceEnd=Last;}
    }
    return true;
}

FClawFace AClawController::NextFaceKey(double Ahead)
{
    const auto* HUD=Cast<AClawHUD>(GetHUD());
    if (FaceKeys.IsEmpty() || !HUD || !HUD->Frame.IsValid()) return FClawFace();
    // Simulation time left until the screenshot once this packet has been stepped.
    // The chosen vowel is reached exactly then and held afterwards.
    const double Left=FMath::Max(0.,double(ProbeSeconds)-HUD->Frame->GetNumberField(TEXT("time"))-Ahead);
    const int32 Index=FMath::Clamp(FaceEnd-static_cast<int32>(Left*FClawFace::KeysPerSecond+.5),0,FaceKeys.Num()-1);
    const FClawFace& Key=FaceKeys[Index];
    // Packets after the captured frame are not evidence.
    if (!bProbeDue)
    {
        ++FaceFed;
        if (FaceKeys.IsValidIndex(FaceLast) && FMemory::Memcmp(Key.Value,FaceKeys[FaceLast].Value,sizeof(Key.Value))!=0) ++FaceVaried;
        FaceLast=Index;
    }
    return Key;
}

void AClawController::WriteFaceStats(uint8 Code)
{
    FString Text=TEXT("Clawtillery voice face probe: started, not finished\n");
    if (Code!=0)
    {
        const float LastOpen=FaceKeys.IsValidIndex(FaceLast)?FaceKeys[FaceLast].Value[FClawFace::Open]:0.f;
        Text=FString::Printf(TEXT("Clawtillery voice face probe: exit status %d\nMeasured keys: %d\nOpen min/max: %.3f / %.3f\n"),
            int32(Code),FaceKeys.Num(),FaceLow,FaceTop);
        Text+=FString::Printf(TEXT("Packets with a key: %d, changed from the one before: %d\nLast key: %d, open %.3f\n"),
            FaceFed,FaceVaried,FaceLast,LastOpen);
    }
    const FString StatsPath=FPaths::ProjectSavedDir()/TEXT("ClawFaceStats.txt");
    if (!FFileHelper::SaveStringToFile(Text,*StatsPath))
    {
        UE_LOG(LogTemp,Warning,TEXT("Clawtillery: face stats not saved to %s"),*StatsPath);
    }
}

void AClawController::AddSpeech(FJsonObject& Packet)
{
    const auto Speech=MakeShared<FJsonObject>();
    FClawFace Face;
    int32 CatId=INDEX_NONE;
    auto* Talker=FindComponentByClass<UClawLines>();
    if (bPortrait && FaceFromClip())
    {
        // Real measured keys, paced by the simulation steps of this packet.
        Face=NextFaceKey(Packet.GetNumberField(TEXT("steps"))/60.);
        Speech->SetNumberField(TEXT("portrait"),PortraitCat);
    }
    else if (bPortrait && !FaceTest.IsEmpty())
    {
        // A fixed pose for one screenshot. No clip is decoded or played.
        const bool bOpen=FaceTest==TEXT("open");
        Face.Value[FClawFace::Open]=bOpen?0.9f:0.f;
        Face.Value[FClawFace::Wide]=bOpen?0.25f:0.f;
        Face.Value[FClawFace::Press]=bOpen?0.f:1.f;
        Face.Value[FClawFace::Loud]=bOpen?0.8f:0.f;
        Face.Value[FClawFace::Accent]=bOpen?0.5f:0.f;
        Speech->SetNumberField(TEXT("portrait"),PortraitCat);
    }
    else if (Talker && Talker->Articulate(CatId,Face)) Speech->SetNumberField(TEXT("cat"),CatId);
    else return;
    for (int32 K=0;K<FClawFace::Count;++K) Speech->SetNumberField(FClawFace::Keys[K],Face.Value[K]);
    Packet.SetObjectField(TEXT("speech"),Speech);
}

void AClawController::Send(int32 Steps, bool bInit)
{
    TSharedRef<FJsonObject> Packet=MakeShared<FJsonObject>();
    if (bInit)
    {
        auto Init=MakeShared<FJsonObject>();
        // A cup overrides only this game's request. The setup draft, profile and normal restart stay untouched.
        const TCHAR* CupMap=Cup.Map==FClawCup::EMap::Casa?TEXT("casa"):Cup.Map==FClawCup::EMap::Graz?TEXT("graz"):TEXT("hdorf");
        Init->SetStringField(TEXT("level"),Cup.bActive?FString(CupMap):Level);
        Init->SetStringField(TEXT("scheme"),Cup.bActive?FString(TEXT("quick")):Scheme);
        // Online the room comes from the setup draft. A guest offers names for the largest room.
        const int32 TeamTotal=Cup.bActive?2:!bOnline?Players:bHosting?Draft.Value[FClawSetup::Players]:4;
        const int32 CatTotal=Cup.bActive?FClawCup::CatsPerSide:!bOnline?CatsPerTeam:bHosting?Draft.Value[FClawSetup::Cats]:4;
        Profile.Apply(*Init,TeamTotal,Story>0 && !bOnline ? 4 : CatTotal);
        if (!bOnline && !bProbe && Story==0 && (Cup.bActive || Players-Bots>1)) Init->SetBoolField(TEXT("hotseat"),true);
        if (!bOnline && Story>0 && Profile.bBringCrew && Profile.HasTeamList())
            Init->SetNumberField(TEXT("storyCrew"),Profile.CrewMask);
        // Apply() writes nothing without a usable file, but a speed chosen in this session still counts.
        Init->SetNumberField(TEXT("sensitivity"),Profile.Sensitivity);
        const FString SpeechChoice=UClawLines::Choice(bProbe && !bProbeVoice,Profile.VoiceBank);
	// A muted bank can still supply local captions. Never start the mixer for these packets.
	bTextVoices=!bProbe && SpeechChoice==TEXT("off") && !FParse::Param(FCommandLine::Get(),TEXT("NoSound"));
	Init->SetStringField(TEXT("voice"),bTextVoices?FString(TEXT("defamily")):SpeechChoice);
	Init->SetBoolField(TEXT("familyOnly"),Profile.bFamilyOnly);
        Init->SetNumberField(TEXT("players"),TeamTotal);
        Init->SetNumberField(TEXT("catsPerTeam"),CatTotal);
        Init->SetNumberField(TEXT("bots"),Cup.bActive?0:FMath::Clamp(Bots,0,Players));
        if (bFromSetup && !Cup.bActive) Init->SetNumberField(TEXT("cratesPerRound"),CrateRate);
        Init->SetNumberField(TEXT("botLevel"),FMath::Clamp(Skill,1,3));
        if (Seed>=0 && !Cup.bActive) Init->SetNumberField(TEXT("seed"),Seed);
        if (FaceFromClip()) Init->SetBoolField(TEXT("faceProbe"),true);
        // The host lets a mission override every match setting except the voice.
        if (Story>0) Init->SetNumberField(TEXT("story"),Story);
        if (!bOnline && !RangeKind.IsEmpty())
        {
            Init->SetStringField(TEXT("range"),RangeKind);
            if (!RangeCode.IsEmpty()) Init->SetStringField(TEXT("rangeCode"),RangeCode);
            if (bRetryRange) Init->SetBoolField(TEXT("rangeRetry"),true);
        }
        // Online the draft of the host decides, see WriteNet().
        if (!bOnline && !Cup.bActive && !Story && Tide!=EClawTide::Map) Init->SetStringField(TEXT("tideRule"),ClawTideKey(Tide));
        if (!bOnline && !Cup.bActive && PlaysTavernBill(bTavernBill,Level,Story)) Init->SetBoolField(TEXT("tavernBill"),true);
        if (!bOnline && !Cup.bActive && SkipsRareCrates(bRareCrates,Scheme,Story)) Init->SetBoolField(TEXT("rareCrates"),false);
        if (bOnline) WriteNet(*Packet,*Init);
        Packet->SetObjectField(TEXT("init"),Init);
        Packet->SetStringField(TEXT("quality"),Quality);
    }
    int32 W=0,H=0;GetViewportSize(W,H);
    RefreshScale(W,H);
    Packet->SetNumberField(TEXT("width"),W>0?W:1920);
    Packet->SetNumberField(TEXT("height"),H>0?H:1080);
    Packet->SetNumberField(TEXT("steps"),Steps);
    Packet->SetNumberField(TEXT("lensPercent"),Profile.FieldOfView);
    bUiEnglishSent=Profile.bUiEnglish;
    if (bUiEnglishSent) Packet->SetBoolField(TEXT("uiEnglish"),true);
    if (Profile.bNoShake) Packet->SetBoolField(TEXT("noShake"),true);
    if (Profile.bFamilyOnly) Packet->SetBoolField(TEXT("familyOnly"),true);
	if (Profile.bCalmCamera || (bProbe && FParse::Param(FCommandLine::Get(),TEXT("ClawCalm")))) Packet->SetBoolField(TEXT("calmCamera"),true);
    // Only changes, the start value travels in init. Goes out in the lobby and in a paused match as well.
    if (!bInit && MouseSent!=Profile.Sensitivity) Packet->SetNumberField(TEXT("mouseSensitivity"),Profile.Sensitivity);
    MouseSent=Profile.Sensitivity;
    PortraitSent=PortraitWanted();
    if (bPortrait) Packet->SetNumberField(TEXT("portrait"),PortraitCat);
    AddSpeech(*Packet);
    if (!bInit) AddPreview(*Packet);
    // The displayed frame owns the press, even if Receive() has just restored the match.
    if (bClipKeyQueued)
    {
        Packet->SetBoolField(TEXT("saveShownClip"),true);
        bKillcamSaving=true;
    }
    Packet->SetArrayField(TEXT("inputs"),Events);Events.Reset();
    bClipKeyQueued=false;
    if (bNetStart && !bInit) Packet->SetStringField(TEXT("netAction"),TEXT("start"));
    // Between two matches the host may have picked another map in the lobby.
    if (bNetStart && !bInit && Rematch.Rounds>0) Packet->SetStringField(TEXT("netLevel"),Draft.LevelKey());
    if (NetWish && !bNetStart && !bInit) Packet->SetStringField(TEXT("netAction"),NetWish);
    NetWish=nullptr;
    bNetStart=false;
    // The update request of a guest has its own slot, so no room key can replace or repeat it.
    if (bOnline && !bHosting && !bInit)
    {
        if (const TCHAR* Ask=Room.Update.TakeAsk()) Packet->SetStringField(TEXT("netAction"),Ask);
    }
    FString Json;
    const auto Stream=TJsonWriterFactory<TCHAR,TCondensedJsonPrintPolicy<TCHAR>>::Create(&Json);
    FJsonSerializer::Serialize(Packet,Stream);
    // The pipe is only safe for ASCII. Names may contain umlauts.
    if (bInit) FClawProfile::EscapeNonAscii(Json);
    // Windows WritePipe appends a newline on some engine branches. The host
    // also tolerates blank records, so explicitly delimit each request.
    Json.AppendChar(TEXT('\n'));
    if (!FPlatformProcess::WritePipe(Writer,Json))
    {
        Fail(CT_UI("Verbindung zur Simulation verloren.", "Lost contact with the simulation."));return;
    }
    bBusy=true;SentAt=FPlatformTime::Seconds();
}

void AClawController::Receive()
{
    const double ReadStart=bReviewStats?FPlatformTime::Seconds():0.;
    ON_SCOPE_EXIT { if (bReviewStats) ProbeRow.Receive+=ProbeMsSince(ReadStart); };
    // Keep bBusy until the whole picture is ready. This prevents the simulation
    // from rewriting files while the worker is reading the previous crater.
    if (WaitingForTiles)
    {
        if (!Stage->TilesReady(false)) return;
        const auto Ready=MoveTemp(WaitingForTiles);
        PresentFrame(Ready,WaitingChars);
        return;
    }
    for (int32 I=0;I<256;++I)
    {
        const FString Part=FPlatformProcess::ReadPipe(Reader);
        if (Part.IsEmpty()) break;
        Pending.Append(Part);
        if (Pending.Len()>8*1024*1024){Fail(CT_UI("Szenendaten zu gross.", "Scene data is too large."));return;}
        if (!Pending.EndsWith(TEXT("\n"))) continue;
        // The child's stderr can share this pipe. Log such lines instead of
        // treating a Node warning as a broken frame.
        TArray<FString> Lines;
        int32 FirstEnd=INDEX_NONE;
        if (Pending[0]==TEXT('{') && Pending.FindChar(TEXT('\n'),FirstEnd) && FirstEnd==Pending.Len()-1)
        {
            Pending.LeftChopInline(1,EAllowShrinking::No);
            if (Pending.EndsWith(TEXT("\r"))) Pending.LeftChopInline(1,EAllowShrinking::No);
            Lines.Add(MoveTemp(Pending));
        }
        else Pending.ParseIntoArrayLines(Lines);
        Pending.Reset();
        FString Record;
        for (FString& Line:Lines)
        {
            if (Line.StartsWith(TEXT("{"))) { Record=MoveTemp(Line); }
            else if (bOnline) { UE_LOG(LogTemp,Warning,TEXT("Clawtillery host: online diagnostic line withheld")); }
            else { UE_LOG(LogTemp,Warning,TEXT("Clawtillery host: %s"),*Line); }
        }
        if (Record.IsEmpty()) continue;
        TSharedPtr<FJsonObject> Frame;
        const double ParseStart=bReviewStats?FPlatformTime::Seconds():0.;
        const bool bValid=ReadLocalFrame(Record,Frame);
        if (bReviewStats)
        {
            ProbeRow.Parse+=ProbeMsSince(ParseStart);
            ProbeRow.Read+=float((ParseStart-ReadStart)*1000.);
            ProbeRow.Answer=float((ParseStart-SentAt)*1000.);
        }
        if (!bValid || !Frame.IsValid()){bBusy=false;Fail(CT_UI("Ungueltige Szenendaten.", "Invalid scene data."));return;}
        bKillcamLive=bKillcamSaving=false;
        Frame->TryGetBoolField(TEXT("killcamLive"),bKillcamLive);
        Frame->TryGetBoolField(TEXT("killcamSaving"),bKillcamSaving);
        Stage->PrepareTiles(*Frame,Cache);
        if (!Stage->TilesReady(true))
        {
            WaitingForTiles=MoveTemp(Frame);
            WaitingChars=Record.Len();
            return;
        }
        PresentFrame(Frame,Record.Len());
        return;
    }
    if (!FPlatformProcess::IsProcRunning(Process) || FPlatformTime::Seconds()-SentAt>45.)
        Fail(bOnline?CT_UI("Der Online-Dienst antwortet nicht mehr.", "The online service has stopped responding."):CT_UI("Die Simulation antwortet nicht. F5 startet neu.", "The simulation is not responding. Press F5 to restart."));
}

void AClawController::PresentFrame(const TSharedPtr<FJsonObject>& Frame,int32 Chars)
{
    bBusy=false;
    FString Error;
    if (Frame->TryGetStringField(TEXT("error"),Error))
    {
        // An echoed request must not put the invitation on screen or into the log.
        if (bOnline) Error=CT_UI("Der Online-Dienst meldet einen Fehler.", "The online service reported an error.");
        Fail(Error);return;
    }
    // Outside of play the answer has no scene. Showing one would lose geometry deltas.
    if (bOnline && !TakeNet(Frame)) return;
    if (FaceFromClip() && !TakeFaceClip(Frame)) return;
    int32 W=0,H=0;GetViewportSize(W,H);
    if (bReviewStats)
    {
        NoteProbeMessage(*Frame,Chars);
        Stage->bMeterLoads=bFrameCsv;
    }
    const double ShowStart=bReviewStats?FPlatformTime::Seconds():0.;
    const bool bShown=Stage->Show(Frame, Cache, W>0&&H>0?float(W)/H:16.f/9.f);
    // The engine answers what is covered one picture late. Told of the cut, it leaves the old answers aside
    // and draws the first picture in full. Otherwise a cat that was behind a wall before is missing in it.
    if (Stage->HasLeapt() && PlayerCameraManager) PlayerCameraManager->SetGameCameraCutThisFrame();
    if (bReviewStats)
    {
        ProbeRow.Show+=ProbeMsSince(ShowStart);
        ProbeRow.Components=Stage->GetComponents().Num();
        if (bFrameCsv)
        {
            const FClawLoadMeter Meter=Stage->LoadMeter;
            ProbeRow.GeoLoads+=Meter.Loads;
            ProbeRow.GeoTerrainVerts+=Meter.TerrainVerts;
            ProbeRow.GeoOtherVerts+=Meter.OtherVerts;
            ProbeRow.GeoRead+=float(Meter.Read*1000.);
            ProbeRow.GeoConvert+=float(Meter.Convert*1000.);
            ProbeRow.GeoSubmit+=float(Meter.Submit*1000.);
            ProbeRow.GeoTerrain+=float(Meter.Terrain*1000.);
            ProbeRow.GeoOther+=float(Meter.Other*1000.);
            ProbeRow.GeoInlineOther+=float(Meter.InlineOther*1000.);
            ProbeRow.GeoInlineTerrain+=float(Meter.InlineTerrain*1000.);
            ProbeRow.GeoFileOther+=float(Meter.FileOther*1000.);
            ProbeRow.GeoFileTerrain+=float(Meter.FileTerrain*1000.);
            ProbeRow.GeoMask+=float(Meter.Mask*1000.);
            const float TopMs=float(Meter.TopTime*1000.);
            if (TopMs>ProbeRow.GeoTop)
            {
                ProbeRow.GeoTop=TopMs;
                ProbeRow.GeoTopKey=Meter.TopKey;
                ProbeRow.GeoTopBytes=Meter.TopBytes;
                ProbeRow.GeoTopSource=Meter.TopSource;
            }
        }
    }
    if (!bShown)
    {
        Fail(CT_UI("Geometrie konnte nicht geladen werden.", "Could not load the geometry."));return;
    }
    bMapOpen=Frame->GetBoolField(TEXT("overview"));
    bMenuOpen=Frame->GetBoolField(TEXT("menu"));
    const bool bHearEffects=bReady && !bPausedLocal && !bSetupOpen && !bStoryOpen && !bAskHost && !bAskQuit && !TeamsOpen()
        && (!bOnline || Room.State==FClawNet::Play);
    bool bPendingLine=false;
    Frame->TryGetBoolField(TEXT("voiceSoon"),bPendingLine);
    UClawLines::For(this)->PrepareLine(bPendingLine && !bTextVoices && bHearEffects && Profile.SpeechVolume>0 && (!bProbe || bProbeVoice));
    if (bHearEffects)
    {
        if (UClawEffects* Effects=UClawEffects::For(this))
        {
            Effects->SetVolume(Profile.EffectsVolume*.01f);
            Effects->SetAmbience(Profile.AmbienceVolume*.01f);
            Effects->Hear(*Frame);
        }
    }
    Frame->RemoveField(TEXT("fx"));
    FString Clip;
    if (Frame->TryGetStringField(TEXT("voice"),Clip))
    {
        Frame->RemoveField(TEXT("voice"));
        // Cat 0 is a real cat. Without an id the line still plays, only the face rests.
        int32 TalkingCat=INDEX_NONE;
        if (!Frame->TryGetNumberField(TEXT("voiceCat"),TalkingCat)) TalkingCat=INDEX_NONE;
        double Intoxication=0.;
        int32 VoiceTone=0;
        Frame->TryGetNumberField(TEXT("voiceTipsy"),Intoxication);
        Frame->TryGetNumberField(TEXT("voiceTone"),VoiceTone);
        FString VoiceText,VoiceScore;
        Frame->TryGetStringField(TEXT("voiceText"),VoiceText);
        Frame->TryGetStringField(TEXT("voiceScore"),VoiceScore);
        bool bFiltered=false;
		Frame->TryGetBoolField(TEXT("filtered"),bFiltered);
		if (bHearEffects && (!Profile.bFamilyOnly || bFiltered) && (!bTextVoices || Profile.bSubtitles || FParse::Param(FCommandLine::Get(),TEXT("ClawSubtitles"))))
		{
			UClawLines* Speaker=UClawLines::For(this);
            Speaker->SetVolume(bTextVoices?0.f:Profile.SpeechVolume*.01f);
            Speaker->Say(Clip,TalkingCat,float(Intoxication),VoiceTone,VoiceScore,VoiceText);
            if (bReviewStats)
            {
                ProbeRow.Say+=float(Speaker->Cost.Total);
                ProbeRow.SayDecode+=float(Speaker->Cost.Decode);
                ProbeRow.SayFace+=float(Speaker->Cost.Face);
            }
        }
    }
    if (auto* HUD=Cast<AClawHUD>(GetHUD()))
    {
        HUD->bShowSubtitles=Profile.bSubtitles || FParse::Param(FCommandLine::Get(),TEXT("ClawSubtitles"));
        HUD->VoiceChannel=FindComponentByClass<UClawLines>();
        if (!bOnline && !bReady) Frame->TryGetStringField(TEXT("localRelease"), HUD->LocalRelease);
        HUD->TakeChart(Frame);
        if (Cup.bActive) Cup.Observe(StoryOutcome(*Frame));
        HUD->Cup=Cup;
        if (Story>0 && !bOnline && StoryResult==-2)
        {
            StoryResult=StoryOutcome(*Frame);
            if (bPersonalRun && !bProbe && StoryResult==0)
            {
                Profile.RecordChapter(Story,true);
                NoticeUntil=0.;
            }
        }
        HUD->TakeStory(Frame);
        HUD->Frame=Frame; HUD->bArsenal=bMenuOpen; HUD->bOverview=bMapOpen;
        HUD->Choice=static_cast<int32>(Frame->GetNumberField(TEXT("choice")));
    }
    // A room keeps the init from before its lobby. Repeat the speed once at the start of every online match.
    if (bOnline && !bReady) MouseSent=-1.;
    bReady=true;
    TakePreview(Frame);
    if (bReviewStats) TrackTurn(Frame);
    bFinishedEarly=PlainProbe() && ProbeMatchOver(*Frame,ProbeSeconds);
    if (bFinishedEarly && (!bAllowFinish || StatsFrames<1))
    {
        Fail(FString::Printf(TEXT("Match vorzeitig beendet: %.1f s von %d s simuliert. Kuerzere Laeufe brauchen -ClawAllowFinish und gemessene Bilder."),
            Frame->GetNumberField(TEXT("time")),ProbeSeconds));
        return;
    }
    if (bProbe && (bFinishedEarly || (ProbeTurns>0 && StatsTurns>=ProbeTurns && PlainProbe()) || (bImpact ? ImpactReached(Frame) : Frame->GetNumberField(TEXT("time"))>=double(ProbeSeconds))))
    {
        // Distinct success code: a launcher which exits early must not pass.
        int32 TeamCount=Players, CatCount=Players*CatsPerTeam;
        bool bChapter=true;
        if (Story>0)
        {
            const TSharedPtr<FJsonObject>* Chapter=nullptr;
            int32 Number=0, PerTeam=0;
            bChapter=Frame->TryGetObjectField(TEXT("chapter"),Chapter)
                && (*Chapter)->TryGetNumberField(TEXT("story"),Number) && Number==Story
                && (*Chapter)->TryGetNumberField(TEXT("cats"),PerTeam) && PerTeam>0;
            TeamCount=2;CatCount=TeamCount*PerTeam;
        }
        else if (!RangeKind.IsEmpty())
        {
            const TSharedPtr<FJsonObject>* Drill=nullptr;
            FString Kind;
            bChapter=Frame->TryGetObjectField(TEXT("range"),Drill)
                && (*Drill)->TryGetStringField(TEXT("kind"),Kind) && Kind==RangeKind;
            TeamCount=2;CatCount=2;
        }
        const bool bLoaded=bChapter && Frame->GetArrayField(TEXT("cats")).Num()==CatCount
            && Frame->GetArrayField(TEXT("teams")).Num()==TeamCount && IsValid(Stage->Camera.Get());
        if (!bLoaded || !bPixels) {FinishProbe(uint8(bLoaded?42:1));return;}
        bProbeDue=true;
        // Hold the exact blast frame, let it render once more, then capture it.
        if (bImpact) ReviewHold=3;
        else if (Review.IsEmpty()) {Stage->Settle();TakeShot();}
        else PrepareReview(Frame);
    }
}

bool AClawController::SetupImpact(const TCHAR* Args)
{
    bImpact=FParse::Param(Args,TEXT("ClawImpact"));
    if (!bImpact) return true;
    if (!bPixels || !FParse::Param(Args,TEXT("ClawSaveFrame")) || !Review.IsEmpty() || FCString::Stristr(Args,TEXT("ClawPortrait=")))
    {
        Fail(TEXT("-ClawImpact braucht -ClawPixels und -ClawSaveFrame, ohne -ClawReview und -ClawPortrait."));
        return false;
    }
    FParse::Value(Args,TEXT("ClawDelay="),ImpactDelay);
    ImpactDelay=FMath::Clamp(ImpactDelay,0.f,3.f);
    // Nobody is at the controls, so somebody else has to fire the shot.
    if (Bots<=0) Bots=Players;
    return true;
}

bool AClawController::ImpactReached(const TSharedPtr<FJsonObject>& Frame)
{
    ImpactNow=Frame->GetNumberField(TEXT("time"));
    if (ImpactDue<0.)
    {
        if (Frame->GetArrayField(TEXT("blast")).Num()==3) ImpactDue=ImpactNow+double(ImpactDelay);
        else if (ImpactNow>FMath::Max(120.,double(ProbeSeconds)))
        {
            Fail(TEXT("-ClawImpact: kein Einschlag innerhalb der Zeitgrenze."));
            return false;
        }
    }
    return ImpactDue>=0. && ImpactNow>=ImpactDue-1.e-4;
}

void AClawController::TakeShot()
{
    if (ShotHandle.IsValid() || !GetWorld()->GetGameViewport()) return;
    // Hide the overlay so text cannot mask a blank 3D view. Only a review shows it.
    if (AHUD* Overlay=GetHUD()) Overlay->bShowHUD=!Review.IsEmpty();
    ShotHandle=UGameViewportClient::OnScreenshotCaptured().AddUObject(this,&AClawController::CheckPixels);
    FScreenshotRequest::RequestScreenshot(TEXT("ClawProbe"),false,false);
}

void AClawController::PrepareReview(const TSharedPtr<FJsonObject>& Frame)
{
    if (ReviewHold>0) return;
    if (Review==TEXT("teams"))
    {
        if (!bSetupOpen) OpenSetup(false);
        if (!TeamsOpen()) OpenTeams();
        if (!TeamsOpen())
        {
            Fail(CT_UI("Der Team-Editor braucht ein nutzbares Profil.", "The team editor needs a usable profile."));return;
        }
        if (FParse::Param(FCommandLine::Get(),TEXT("ClawReviewOptions"))) TeamEditor->bOptions=true;
        if (FParse::Param(FCommandLine::Get(),TEXT("ClawReviewShot")))
        {
            TeamEditor->ShotAt=FPlatformTime::Seconds()-.35;
            TeamEditor->ShotKey=TeamEditor->PreviewKey();
        }
        if (!Frame->GetBoolField(TEXT("paused"))) return;
        const auto* HUD=Cast<AClawHUD>(GetHUD());
        const uint64 Key=TeamEditor->PreviewKey();
        if (!HUD || !HUD->HasTeamPreview(Key))
        {
            if (!HUD || FitKey==Key) Fail(CT_UI("Keine gueltige Katzenvorschau.", "No valid cat preview."));
            return;
        }
    }
    else if (Review==TEXT("setup"))
    {
        // TickSetup pauses the match and fills the HUD exactly as after F2.
        if (!bSetupOpen) OpenSetup(false);
        Draft.bHome=FParse::Param(FCommandLine::Get(),TEXT("ClawHome"));
        if (!Frame->GetBoolField(TEXT("paused"))) return;
    }
    else if (Review==TEXT("mouse"))
    {
        // The panel as after the key O in a running match.
        if (!bMouseOpen) OpenMouse();
        if (!Frame->GetBoolField(TEXT("paused"))) return;
    }
    else if (Review==TEXT("book"))
    {
        auto* HUD=Cast<AClawHUD>(GetHUD());
        const int32 Page=FMath::Max(Story-1,0);
        if (!HUD || !HUD->Book.IsValidIndex(Page)) return;
        if (!bStoryOpen)
        {
            bStoryOpen=true;
            StoryPick=Page;
            HoldStory(true);
        }
        HUD->bStory=bStoryOpen;
        HUD->StoryPick=StoryPick;
        if (!Frame->GetBoolField(TEXT("paused"))) return;
    }
    else if (Review==TEXT("arsenal") && !bMenuOpen)
    {
        const double Now=Frame->GetNumberField(TEXT("time"));
        if (Now<ReviewRetry) return;
        auto Press=[this](bool bDown)
        {
            const auto Msg=MakeShared<FJsonObject>();
            Msg->SetStringField(TEXT("key"),EKeys::Tab.GetFName().ToString());
            Msg->SetBoolField(TEXT("down"),bDown);
            Events.Add(MakeShared<FJsonValueObject>(Msg));
        };
        // The match may refuse Tab between turns. Release it and try again.
        if (ReviewRetry>0.) Press(false);
        Press(true);
        ReviewRetry=Now+.5;
        return;
    }
    ReviewHold=3;
}

void AClawController::TrackTurn(const TSharedPtr<FJsonObject>& Frame)
{
    if (bProbeDue) return;
    const double LastSim=StatsSim;
    StatsSim=Frame->GetNumberField(TEXT("time"));
    // SentAt still belongs to the request that this scene answers.
    if (MarkScene<=0.) MarkScene=StateAt=FPlatformTime::Seconds();
    else if (StatsSim>LastSim) StateAt=SentAt;
    auto Scalar=[](const TSharedPtr<FJsonValue>& Field)
    {
        FString Text;
        if (Field.IsValid() && (Field->Type==EJson::String || Field->Type==EJson::Number)) Field->TryGetString(Text);
        return Text;
    };
    // Stay with the first readable source, otherwise a gap between turns would count twice.
    FString Current;
    const TSharedPtr<FJsonObject>* Turn=nullptr;
    if (TurnSource!=TEXT("active") && Frame->TryGetObjectField(TEXT("turn"),Turn))
    {
        Current=Scalar((*Turn)->TryGetField(TEXT("team")));
        if (!Current.IsEmpty()) TurnSource=TEXT("turn.team");
    }
    if (TurnSource!=TEXT("turn.team"))
    {
        Current=Scalar(Frame->TryGetField(TEXT("active")));
        if (!Current.IsEmpty()) TurnSource=TEXT("active");
    }
    if (Current.IsEmpty() || Current==TurnKey) return;
    if (!TurnKey.IsEmpty())
    {
        ++StatsTurns;
        TurnTimes+=FString::Printf(TEXT(" %.1f"),StatsSim);
    }
    TurnKey=Current;
}

void AClawController::TrackFrame()
{
    const double Before=StatsTick;
    StatsTick=FPlatformTime::Seconds();
    // The second pass means that the picture with the first scene is through the game thread.
    if (MarkPicture<=0. && Before>0.) MarkPicture=StatsTick;
    // The line may have been accepted on a different frame. Charge the game thread
    // for the hand-off only when it actually happened, independently of worker time.
    if (UClawLines* Channel=FindComponentByClass<UClawLines>())
    {
        ProbeRow.Say+=float(Channel->TickCost);
        Channel->TickCost=0.;
    }
    const FClawFrameRow Row=CloseProbeRow(Before);
    if (StatsStart==0.) StatsStart=StatsTick+(bMeasureStart?0.:FMath::Min(5.,ProbeSeconds*.5));
    if (bProbeDue || Before<StatsStart) return;
    const double Span=StatsTick-Before;
    StatsWall+=Span;
    StatsWorst=FMath::Max(StatsWorst,Span);
    ++StatsFrames;
    if (Span>.05) ++Hitches;
    if (Span>.1) ++LongHitches;
    if (ProbeRows.Num()<(ProbeSeconds>180 ? 360000 : MaxProbeRows)) ProbeRows.Add(Row);
    else ++ProbeRowsLost;
}

void AClawController::BeginProbeTick()
{
    ProbeTickStart=FPlatformTime::Seconds();
    ProbeRow.bBusy=bBusy;
    ProbeRow.Ipc=bBusy?float((ProbeTickStart-SentAt)*1000.):0.f;
    ProbeRow.bFocus=FSlateApplication::IsInitialized() && FSlateApplication::Get().IsActive();
}

// Same sum as in PlayerTick, but before the row is closed. The engine itself also cuts very long frames.
void AClawController::NoteLostTime(float DeltaSeconds)
{
    if (bPausedLocal) return;
    const double Cut=FMath::Max(0.,FApp::GetDeltaTime()-double(DeltaSeconds));
    ProbeRow.Lost=float((Cut+FMath::Max(0.,Accumulator+double(DeltaSeconds)-MaxBacklog))*1000.);
}

void AClawController::EndProbeTick()
{
    ProbeTail+=FPlatformTime::Seconds()-FMath::Max(StatsTick,ProbeTickStart);
}

void AClawController::NoteProbeMessage(const FJsonObject& Frame, int32 Size)
{
    ++ProbeRow.Messages;
    ProbeRow.Payload+=Size;
    for (const auto& Field:Frame.Values)
    {
        if (Field.Value.IsValid() && Field.Value->Type==EJson::Array) ProbeRow.Items+=Field.Value->AsArray().Num();
    }
    const TArray<TSharedPtr<FJsonValue>>* Assets=nullptr;
    ProbeRow.Assets=Frame.TryGetArrayField(TEXT("assets"),Assets)?Assets->Num():-1;
    FString PhaseName;
    const TSharedPtr<FJsonObject>* Turn=nullptr;
    if (!Frame.TryGetStringField(TEXT("phase"),PhaseName) && Frame.TryGetObjectField(TEXT("turn"),Turn))
    {
        (*Turn)->TryGetStringField(TEXT("phase"),PhaseName);
    }
    PhaseName=PhaseName.Left(24);
    FString Cue;
    if (Frame.TryGetStringField(TEXT("cameraCue"),Cue) && Cue.Len()<=24 && !Cue.IsEmpty() && !Cue.Contains(TEXT(",")) && !Cue.Contains(TEXT("\n")) && !Cue.Contains(TEXT("\r")))
        ProbeRow.CameraCue=FName(*Cue);
    ProbeRow.Phase=PhaseName.IsEmpty()?INDEX_NONE:ProbePhases.Find(PhaseName);
    if (!PhaseName.IsEmpty() && ProbeRow.Phase==INDEX_NONE && ProbePhases.Num()<32) ProbeRow.Phase=ProbePhases.Add(PhaseName);
    if (MarkInput<=0. && PhaseName==TEXT("aim")) MarkInput=FPlatformTime::Seconds();
    const TArray<TSharedPtr<FJsonValue>>* Blast=nullptr;
    if (Frame.TryGetArrayField(TEXT("blast"),Blast) && Blast->Num()==3)
    {
        ++ProbeRow.Blasts;
        if (MarkBlasts.Num()<3) MarkBlasts.Add(FPlatformTime::Seconds());
    }
}

FClawFrameRow AClawController::CloseProbeRow(double Before)
{
    FClawFrameRow Row=ProbeRow;
    Row.At=StatsTick-StatsStart;
    Row.Sim=StatsSim;
    Row.Span=float((StatsTick-Before)*1000.);
    Row.Head=float((StatsTick-ProbeTickStart)*1000.);
    Row.Tail=float(ProbeTail*1000.);
    Row.Outside=FMath::Max(0.f,Row.Span-Row.Head-Row.Tail);
    Row.Age=float((StatsTick-StateAt)*1000.);
    if (!GUsingNullRHI) Row.Gpu=float(FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0)));
    if (GEngine)
    {
        FDynamicResolutionStateInfos Scale;
        GEngine->GetDynamicResolutionCurrentStateInfos(Scale);
        if (Scale.Status==EDynamicResolutionStatus::Enabled) Row.Scale=100.f*Scale.ResolutionFractionApproximations[GDynamicPrimaryResolutionFraction];
        else if (!GUsingNullRHI)
        {
            static const auto* Fixed=IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
            if (Fixed) Row.Scale=Fixed->GetFloat();
        }
    }
    if (PlayerCameraManager)
    {
        const FVector NewView=PlayerCameraManager->GetCameraLocation();
        const FVector NewAim=PlayerCameraManager->GetCameraRotation().Vector();
        Row.Moved=float(FVector::Dist(NewView,ProbeView));
        Row.Turned=float(FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(NewAim,ProbeAim),-1.,1.))));
        Row.Fov=PlayerCameraManager->GetFOVAngle();
        Row.PreviousView=Stage ? Stage->PreviousViewShare() : 0.f;
        ProbeView=NewView;
        ProbeAim=NewAim;
    }
    ProbeRow=FClawFrameRow();
    ProbeRow.Phase=Row.Phase;
    ProbeRow.CameraCue=Row.CameraCue;
    ProbeRow.Components=Row.Components;
    ProbeTail=0.;
    return Row;
}

FString AClawController::FrameReport() const
{
    if (ProbeRows.IsEmpty()) return FString();
    TArray<float> Sorted, Answers, Gpu, Scales;
    Sorted.Reserve(ProbeRows.Num());
    int32 Bands[4]={0,0,0,0};
    double SlowInside=0., SlowOutside=0., Lost=0.;
    float Oldest=0.f;
    for (const FClawFrameRow& Row:ProbeRows)
    {
        Sorted.Add(Row.Span);
        if (Row.Answer>0.f) Answers.Add(Row.Answer);
        if (Row.Gpu>0.f) Gpu.Add(Row.Gpu);
        if (Row.Scale>0.f) Scales.Add(Row.Scale);
        Lost+=Row.Lost;
        Oldest=FMath::Max(Oldest,Row.Age);
        if (Row.Span<=25.f) continue;
        ++Bands[Row.Span>100.f?3:Row.Span>50.f?2:Row.Span>33.3f?1:0];
        SlowInside+=Row.Head+Row.Tail;
        SlowOutside+=Row.Outside;
    }
    Sorted.Sort();
    Answers.Sort();
    Gpu.Sort();
    Scales.Sort();
    const int32 Count=Sorted.Num();
    auto Rank=[](const TArray<float>& From,int32 PerMille)
    {
        return From.IsEmpty() ? 0.f : From[FMath::Clamp((From.Num()*PerMille+999)/1000-1,0,From.Num()-1)];
    };
    FString Text=FString::Printf(TEXT("Frame time ms: p50 %.1f, p95 %.1f, p99 %.1f, p99.9 %.1f\n"),Rank(Sorted,500),Rank(Sorted,950),Rank(Sorted,990),Rank(Sorted,999));
    Text+=FString::Printf(TEXT("Answer time ms: p50 %.1f, p95 %.1f, p99 %.1f over %d answers\n"),Rank(Answers,500),Rank(Answers,950),Rank(Answers,990),Answers.Num());
    // Tells a slow card from a slow processor, which the frame time alone cannot.
    if (!Gpu.IsEmpty()) Text+=FString::Printf(TEXT("GPU time ms: p50 %.1f, p95 %.1f, p99 %.1f\n"),Rank(Gpu,500),Rank(Gpu,950),Rank(Gpu,990));
    if (!Scales.IsEmpty()) Text+=FString::Printf(TEXT("Scene scale %%: lowest %.0f, middle %.0f, highest %.0f\n"),Scales[0],Rank(Scales,500),Scales.Last());
    Text+=FString::Printf(TEXT("Discarded simulation time: %.1f ms. Oldest shown state: %.1f ms\n"),Lost,Oldest);
    Text+=FString::Printf(TEXT("Frames over 25 ms: %d (25-33: %d, 33-50: %d, 50-100: %d, over 100: %d)\n"),
        Bands[0]+Bands[1]+Bands[2]+Bands[3],Bands[0],Bands[1],Bands[2],Bands[3]);
    Text+=FString::Printf(TEXT("Time in frames over 25 ms: controller %.1f ms, outside %.1f ms\n"),SlowInside,SlowOutside);
    for (int32 I=0;I<ProbePhases.Num();++I) Text+=FString::Printf(TEXT("Phase %d: %s\n"),I,*ProbePhases[I]);
    if (Bands[2]+Bands[3]==0) return Text;
    Text+=TEXT("Frames over 50 ms (*) and two neighbours each side, at most 200 rows\n");
    Text+=TEXT("frame end_s sim_s frame_ms controller_ms outside_ms show_ms messages payload_chars components phase cam_move_uu\n");
    int32 Listed=0;
    for (int32 I=0;I<Count && Listed<200;++I)
    {
        bool bNear=false;
        for (int32 J=FMath::Max(0,I-2);J<=FMath::Min(Count-1,I+2);++J) bNear=bNear || ProbeRows[J].Span>50.f;
        if (!bNear) continue;
        ++Listed;
        const FClawFrameRow& Row=ProbeRows[I];
        Text+=FString::Printf(TEXT("%s%d %.3f %.2f %.1f %.1f %.1f %.1f %d %d %d %d %.0f\n"),Row.Span>50.f?TEXT("*"):TEXT(" "),
            I,Row.At,Row.Sim,Row.Span,Row.Head+Row.Tail,Row.Outside,Row.Show,Row.Messages,Row.Payload,Row.Components,Row.Phase,Row.Moved);
    }
    return Text;
}

FString AClawController::WriteFrameCsv() const
{
    FString Csv=TEXT("frame,end_s,sim_s,frame_ms,controller_ms,head_ms,tail_ms,outside_ms,receive_ms,read_ms,parse_ms,show_ms,messages,payload_chars,items,assets,components,phase,busy,ipc_age_ms,cam_move_uu,cam_turn_deg,fov_deg,geo_loads,geo_terrain_verts,geo_other_verts,geo_read_ms,geo_convert_ms,geo_submit_ms,geo_terrain_ms,geo_other_ms,geo_inline_other_ms,geo_inline_terrain_ms,geo_file_other_ms,geo_file_terrain_ms,geo_mask_ms,geo_top_ms,geo_top_key,geo_top_bytes,geo_top_source,ipc_ms,state_age_ms,lost_ms,blast,say_ms,say_decode_ms,say_face_ms,focus,camera_cue,previous_view\n");
    Csv.Reserve(ProbeRows.Num()*360+720);
    for (int32 I=0;I<ProbeRows.Num();++I)
    {
        const FClawFrameRow& Row=ProbeRows[I];
        Csv+=FString::Printf(TEXT("%d,%.4f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%d,%d,%d,%d,%d,%d,%d,%.3f,%.2f,%.3f,%.2f,%d,%d,%d,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%u,%d,%d,%.3f,%.3f,%.3f,%d,%.3f,%.3f,%.3f,%d,%s,%.4f\n"),
            I,Row.At,Row.Sim,Row.Span,Row.Head+Row.Tail,Row.Head,Row.Tail,Row.Outside,Row.Receive,Row.Read,Row.Parse,Row.Show,
            Row.Messages,Row.Payload,Row.Items,Row.Assets,Row.Components,Row.Phase,int32(Row.bBusy),
            Row.Ipc,Row.Moved,Row.Turned,Row.Fov,
            Row.GeoLoads,Row.GeoTerrainVerts,Row.GeoOtherVerts,Row.GeoRead,Row.GeoConvert,Row.GeoSubmit,Row.GeoTerrain,Row.GeoOther,
            Row.GeoInlineOther,Row.GeoInlineTerrain,Row.GeoFileOther,Row.GeoFileTerrain,Row.GeoMask,
            Row.GeoTop,Row.GeoTopKey,Row.GeoTopBytes,Row.GeoTopSource,
            Row.Answer,Row.Age,Row.Lost,Row.Blasts,Row.Say,Row.SayDecode,Row.SayFace,int32(Row.bFocus),*Row.CameraCue.ToString(),Row.PreviousView);
    }
    if (!FFileHelper::SaveStringToFile(Csv,*ProbeCsvPath())) return TEXT("Frame data: not saved\n");
    return FString::Printf(TEXT("Frame data: %d rows in ClawProbeFrames.csv, %d dropped\n"),ProbeRows.Num(),ProbeRowsLost);
}

void AClawController::WriteStats(uint8 Code)
{
    FString Text=TEXT("Clawtillery probe: started, not finished\n");
    if (Code!=0)
    {
        Text=FString::Printf(TEXT("Clawtillery probe: exit status %d\nSimulated: %.1f s of %d s requested\n"),int32(Code),StatsSim,ProbeSeconds);
        if (bAllowFinish || bFinishedEarly)
        {
            Text+=FString::Printf(TEXT("Match finished early: %s\nEarly finish allowed: %s\n"),
                bFinishedEarly?TEXT("yes"):TEXT("no"),bAllowFinish?TEXT("yes"):TEXT("no"));
        }
        if (StatsFrames>0 && StatsWall>0.)
        {
            Text+=FString::Printf(TEXT("Measured after warmup: %d frames in %.1f s wall clock\nAverage fps: %.1f\nSlowest frame: %.1f ms\n"),
                StatsFrames,StatsWall,StatsFrames/StatsWall,StatsWorst*1000.);
            Text+=FString::Printf(TEXT("Hitches over 50 ms: %d, of these over 100 ms: %d\n"),Hitches,LongHitches);
        }
        else Text+=TEXT("Measured after warmup: no frames\n");
        if (TurnSource.IsEmpty()) Text+=TEXT("Completed turns: not readable from the frame\n");
        else Text+=FString::Printf(TEXT("Completed turns: %d (from %s)\nTurn changes at simulated s:%s\n"),StatsTurns,*TurnSource,*TurnTimes);
        Text+=FrameReport();
        if (Stage) Text+=FString::Printf(TEXT("Prepared material draws: %d\n"),Stage->WarmedMaterials());
        if (Stage) Text+=FString::Printf(TEXT("Terrain jobs: %d, deferred: %d, peak wait: %.3f ms, peak latency: %.3f ms\n"),
            Stage->TileJobs,Stage->TileDeferrals,Stage->MaxTileWaitMs,Stage->MaxTileLatencyMs);
        Text+=FString::Printf(TEXT("Warmup excluded: %.1f s. Limit: %d turns (0 uses time only).\n"),bMeasureStart?0.:FMath::Min(5.,ProbeSeconds*.5),ProbeTurns);
        Text+=ClawRenderSnapshot(GradeName());
        if (bFrameCsv) Text+=WriteFrameCsv();
    }
    const FString StatsPath=FPaths::ProjectSavedDir()/TEXT("ClawProbeStats.txt");
    if (!FFileHelper::SaveStringToFile(Text,*StatsPath))
    {
        UE_LOG(LogTemp,Warning,TEXT("Clawtillery: stats not saved to %s"),*StatsPath);
    }
    WriteRunInfo(Code);
}

// What a run was measured on and when its start got where, for Tools/Frame77.cjs.
// Times count in seconds from the start of the process, -1 means never.
void AClawController::WriteRunInfo(uint8 Code) const
{
    const auto Info=MakeShared<FJsonObject>();
    Info->SetNumberField(TEXT("exit"),Code);
    if (Code!=0)
    {
        const auto Since=[](double At) { return At>0. ? At-GStartTime : -1.; };
        FString MapName=Level;
        double RealSeed=Seed;
        const auto* HUD=Cast<AClawHUD>(GetHUD());
        if (HUD && HUD->Frame.IsValid())
        {
            HUD->Frame->TryGetStringField(TEXT("level"),MapName);
            HUD->Frame->TryGetNumberField(TEXT("seed"),RealSeed);
        }
        int32 Wide=0,High=0,Focused=0;
        GetViewportSize(Wide,High);
        for (const FClawFrameRow& Row:ProbeRows) Focused+=int32(Row.bFocus);
        // The monitor owner can be different from the adapter rendering this process.
        // Leave an absent adapter blank so the measurement tool rejects incomplete data.
        const auto& Device=GRHIGlobals.GpuInfo;
        Info->SetBoolField(TEXT("rendering"),!GUsingNullRHI);
        const FString Card=GUsingNullRHI?FString():Device.AdapterName;
        const FGPUDriverInfo Driver=FPlatformMisc::GetGPUDriverInfo(Card);
        const IConsoleVariable* Scale=IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
        Info->SetStringField(TEXT("build"),IFileManager::Get().GetTimeStamp(FPlatformProcess::ExecutablePath()).ToIso8601());
        Info->SetStringField(TEXT("engine"),FApp::GetBuildVersion());
        Info->SetStringField(TEXT("cpu"),FPlatformMisc::GetCPUBrand().TrimStartAndEnd());
        Info->SetNumberField(TEXT("threads"),FPlatformMisc::NumberOfCoresIncludingHyperthreads());
        Info->SetStringField(TEXT("gpu"),Card.TrimStartAndEnd());
        Info->SetStringField(TEXT("driver"),Device.AdapterUserDriverVersion.IsEmpty()?Driver.UserDriverVersion:Device.AdapterUserDriverVersion);
        Info->SetStringField(TEXT("driver_internal"),Device.AdapterInternalDriverVersion.IsEmpty()?Driver.InternalDriverVersion:Device.AdapterInternalDriverVersion);
        Info->SetNumberField(TEXT("width"),Wide);
        Info->SetNumberField(TEXT("height"),High);
        Info->SetNumberField(TEXT("screen_percent"),Scale?Scale->GetFloat():-1.f);
        Info->SetNumberField(TEXT("max_fps"),GEngine?GEngine->GetMaxFPS():-1.f);
        Info->SetStringField(TEXT("quality"),GradeName());
        Info->SetStringField(TEXT("map"),MapName);
        Info->SetNumberField(TEXT("seed"),RealSeed);
        Info->SetNumberField(TEXT("focus"),ProbeRows.IsEmpty()?0.:double(Focused)/ProbeRows.Num());
        Info->SetBoolField(TEXT("sound"),GetWorld()->GetAudioDeviceRaw()!=nullptr);
        Info->SetStringField(TEXT("voice"),UClawLines::Choice(bProbe && !bProbeVoice,Profile.VoiceBank));
        Info->SetNumberField(TEXT("rows"),ProbeRows.Num());
        Info->SetNumberField(TEXT("dropped"),ProbeRowsLost);
        Info->SetNumberField(TEXT("measured_from_s"),Since(StatsStart));
        Info->SetNumberField(TEXT("scene_s"),Since(MarkScene));
        Info->SetNumberField(TEXT("picture_s"),Since(MarkPicture));
        Info->SetNumberField(TEXT("input_s"),Since(MarkInput));
        const auto* Talker=FindComponentByClass<UClawLines>();
        Info->SetNumberField(TEXT("sound_s"),Since(Talker?Talker->FirstHeardAt:0.));
        Info->SetNumberField(TEXT("lines_heard"),Talker?Talker->HeardLines:0);
        Info->SetNumberField(TEXT("voice_worker_max_ms"),Talker?Talker->WorkerPeakMs:0.);
        const auto* Music=FindComponentByClass<UClawMusic>();
        const auto* Effects=FindComponentByClass<UClawEffects>();
        Info->SetNumberField(TEXT("music_starts"),Music?Music->MusicStarts:0);
        Info->SetNumberField(TEXT("effect_starts"),Effects?Effects->EffectStarts:0);
        Info->SetNumberField(TEXT("air_starts"),Effects?Effects->AirStarts:0);
        Info->SetNumberField(TEXT("line_wait_ms"),Talker?Talker->LongestWait*1000.:0.);
        TArray<TSharedPtr<FJsonValue>> Blasts;
        for (const double At:MarkBlasts) Blasts.Add(MakeShared<FJsonValueNumber>(Since(At)));
        Info->SetArrayField(TEXT("blasts_s"),Blasts);
    }
    FString Json;
    const auto Stream=TJsonWriterFactory<TCHAR,TCondensedJsonPrintPolicy<TCHAR>>::Create(&Json);
    FJsonSerializer::Serialize(Info,Stream);
    const FString InfoPath=FPaths::ProjectSavedDir()/TEXT("ClawProbeRun.json");
    if (!FFileHelper::SaveStringToFile(Json,*InfoPath,FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
    {
        UE_LOG(LogTemp,Warning,TEXT("Clawtillery: run info not saved to %s"),*InfoPath);
    }
}

void AClawController::SetPortrait(bool bOn)
{
    if (bPortrait==bOn) return;
    bPortrait=bOn;
    AHUD* Overlay=GetHUD();
    if (!IsValid(Overlay)) return;
    if (bOn) bOverlayShown=Overlay->bShowHUD;
    Overlay->bShowHUD=!bOn && bOverlayShown;
}

void AClawController::TickPortrait(bool bModal)
{
    if (bProbe)
    {
        const auto* HUD=Cast<AClawHUD>(GetHUD());
        if (ProbePortrait==0 || !HUD || !HUD->Frame.IsValid()) return;
        if (HUD->Frame->GetNumberField(TEXT("time"))<ProbeSeconds-.6) return;
        PortraitCat=ProbePortrait-1;
        SetPortrait(true);
        if (bProbeDue && !HUD->Frame->GetObjectField(TEXT("camera"))->HasField(TEXT("focus")))
        {
            UE_LOG(LogTemp,Warning,TEXT("Clawtillery: portrait %d has no clear view, normal camera used"),ProbePortrait);
        }
        return;
    }
    if (!bPausedLocal || bModal || bMenuOpen || bMapOpen)
    {
        SetPortrait(false);
        return;
    }
    if (Pressed(EKeys::F4))
    {
        PortraitCat=0;
        SetPortrait(!bPortrait);
    }
    else if (bPortrait)
    {
        PortraitCat+=int32(Pressed(EKeys::Right))-int32(Pressed(EKeys::Left));
    }
}

void AClawController::Capture()
{
    // An automated run must not pause when another window takes the focus.
    if (bProbe) return;
    auto Add=[this](){
        const auto Entry=MakeShared<FJsonObject>();
        Events.Add(MakeShared<FJsonValueObject>(Entry));
        return Entry;
    };
    const bool bActive=!FSlateApplication::IsInitialized() || FSlateApplication::Get().IsActive();
    if (bActive!=bFocused)
    {
        bFocused=bActive;
        if (!bFocused)
        {
            Events.Reset();Held.Reset();
            // The child will not see these key releases, so clear its held keys too.
            Add()->SetBoolField(TEXT("clear"),true);
            bPausedLocal=true; Add()->SetBoolField(TEXT("pause"),true);
        }
    }
    if (!bFocused) return;
    if ((Pressed(EKeys::Escape) || Pressed(EKeys::MiddleMouseButton)) && (bPausedLocal || (!bMenuOpen && !bMapOpen)))
    {
        bPausedLocal=!bPausedLocal;
        if (auto* HUD=Cast<AClawHUD>(GetHUD()); HUD && HUD->Frame.IsValid()) HUD->Frame->SetBoolField(TEXT("paused"),bPausedLocal);
        Held.Reset();
        if (bPausedLocal) Add()->SetBoolField(TEXT("clear"),true);
        Add()->SetBoolField(TEXT("pause"),bPausedLocal);
        return;
    }
    if (bPausedLocal) return;
    if (!bOnline)
    {
        const auto* HUD=Cast<AClawHUD>(GetHUD());
        FString SeatKey;
        if (HUD && HUD->Frame.IsValid() && HUD->Frame->TryGetStringField(TEXT("passTo"),SeatKey))
        {
            Held.Reset();
            if (Pressed(EKeys::Enter)) Add()->SetStringField(TEXT("acceptTurn"),SeatKey);
            return;
        }
    }
    CaptureKeys();
}

void AClawController::CaptureKeys()
{
    if (bShowMouseCursor || bMouseKeys) return;
    auto Add=[this](){
        const auto Entry=MakeShared<FJsonObject>();
        Events.Add(MakeShared<FJsonValueObject>(Entry));
        return Entry;
    };
    static const FKey Keys[]={
        EKeys::W,EKeys::A,EKeys::S,EKeys::D,EKeys::Q,EKeys::E,EKeys::T,EKeys::C,EKeys::B,EKeys::U,
        EKeys::H,EKeys::R,EKeys::F,EKeys::Z,EKeys::X,EKeys::LeftShift,EKeys::RightShift,EKeys::Period,
        EKeys::SpaceBar,EKeys::One,EKeys::Two,EKeys::Three,EKeys::Four,EKeys::Five,EKeys::Left,EKeys::Right,
        EKeys::Up,EKeys::Down,EKeys::BackSpace,EKeys::Tab,EKeys::Escape,EKeys::Enter,
        EKeys::LeftMouseButton,EKeys::RightMouseButton
    };
    const int32 Wheel=int32(WasInputKeyJustPressed(EKeys::MouseScrollUp))-int32(WasInputKeyJustPressed(EKeys::MouseScrollDown));
    // A wheel step and its confirmation can be sampled in one frame.
    // In the open arsenal navigate first, otherwise keep Tab before the wheel.
    if (Wheel && bMenuOpen) Add()->SetNumberField(TEXT("wheel"),Wheel);
    for (const FKey& K:Keys)
    {
        auto Edge=[&](bool bDown)
        {
            const auto Msg=Add();
            Msg->SetStringField(TEXT("key"),K.GetFName().ToString());
            Msg->SetBoolField(TEXT("down"),bDown);
            if (bDown) Held.Add(K); else Held.Remove(K);
        };
        if (WasInputKeyJustPressed(K))
        {
            if (K==EKeys::S && bClipKeyQueued) {Edge(false);continue;}
            // Let go and pressed again within one frame: without both edges the release and the fresh press are lost.
            if (Held.Contains(K) && WasInputKeyJustReleased(K)) Edge(false);
            if (!Held.Contains(K)) Edge(true);
        }
        if (!IsInputKeyDown(K) && Held.Contains(K)) Edge(false);
    }
    if (Wheel && !bMenuOpen) Add()->SetNumberField(TEXT("wheel"),Wheel);
    float DX=0,DY=0;GetInputMouseDelta(DX,DY);
    if (DX!=0 || DY!=0)
    {
        // Merge moves while a request is in flight. Otherwise a high frame rate
        // overflows the queue below and releases keys that are still held.
        TSharedPtr<FJsonObject> Motion;
        if (!Events.IsEmpty()) Motion=Events.Last()->AsObject();
        if (Motion.IsValid() && Motion->HasField(TEXT("dx")))
        {
            DX+=float(Motion->GetNumberField(TEXT("dx")));
            DY-=float(Motion->GetNumberField(TEXT("dy")));
        }
        else
        {
            Motion=Add();
        }
        Motion->SetNumberField(TEXT("dx"),DX);Motion->SetNumberField(TEXT("dy"),-DY);
    }
    if (Events.Num()>48)
    {
        // Never block the game thread on a full input pipe if the child stalls.
        Events.Reset();Held.Reset();Add()->SetBoolField(TEXT("clear"),true);
        // The reset may drop a waiting resume. Unless it is repeated, the child stays paused.
        if (!bOnline) Add()->SetBoolField(TEXT("pause"),bPausedLocal);
    }
}

void AClawController::LoadProfile()
{
    // Automated runs ignore local settings unless a read-only look is requested.
    if (bProbe && !FParse::Param(FCommandLine::Get(),TEXT("ClawUseProfile"))) return;
    Profile.Load(bProbe);
    if (!Profile.bActive) return;
    Level=Profile.Match.Map;
    Scheme=Profile.Match.Scheme;
    Players=Profile.Match.Players;
    CatsPerTeam=Profile.Match.Cats;
    Bots=Profile.Match.Bots;
    Skill=Profile.Match.Skill;
    CrateRate=Profile.Match.Crates;
    bTavernBill=Profile.Match.bTavernBill;
    bRareCrates=Profile.Match.bRareCrates;
    Tide=Profile.Match.Tide;
    bFromSetup=CrateRate>=0;
}

void AClawController::TickNotice()
{
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (!HUD) return;
    // A later save may replace or settle the message. The old text must neither stay nor hide the new one.
    if (!NoticeShown.IsEmpty() && NoticeShown!=Profile.Notice)
    {
        if (HUD->Problem==NoticeShown) HUD->Problem.Empty();
        NoticeShown.Empty();
        NoticeUntil=0.;
    }
    if (Profile.Notice.IsEmpty()) return;
    const double Now=FPlatformTime::Seconds();
    if (NoticeUntil==0.) NoticeUntil=Now+20.;
    if (bSetupOpen || Now<NoticeUntil)
    {
        // A real failure keeps its place on screen.
        if (HUD->Problem.IsEmpty()) HUD->Problem=NoticeShown=Profile.Notice;
        return;
    }
    if (HUD->Problem==Profile.Notice) HUD->Problem.Empty();
    Profile.Notice.Empty();
    NoticeUntil=0.;
}

bool AClawController::WantsSetup() const
{
    if (bProbe || !RangeKind.IsEmpty()) return false;
    static const TCHAR* const Options[]={TEXT("ClawMap="),TEXT("ClawScheme="),TEXT("ClawBots="),TEXT("ClawSkill="),TEXT("ClawSeed="),TEXT("ClawMission=")};
    for (const TCHAR* Option:Options)
    {
        if (FCString::Stristr(FCommandLine::Get(),Option)) return false;
    }
    return true;
}

void AClawController::HoldMatch(bool bHold)
{
    bPausedLocal=bHold;
    Accumulator=0;Held.Reset();
    ClearKeysAndHold(Events,bHold);
}

bool AClawController::CanOpenMouse() const
{
    if (bAskQuit || bAskHost || bStoryOpen || TeamsOpen()) return false;
    if (!bOnline) return bSetupOpen || bReady;
    // Leaving and updating are questions of their own, nothing may cover them.
    return !Room.bAskLeave && Room.Update.Step==FClawUpdate::None && LeaveBy<=0. && UpdateQuitAt<=0.;
}

void AClawController::TickMouse()
{
    const bool bWasOpen=bMouseOpen;
    bMouseKeys=false; // this function reads the keys, everything after it no longer does
    if (!bMouseOpen)
    {
        if (!bProbe && Pressed(EKeys::O) && CanOpenMouse()) OpenMouse();
    }
    else if (!CanOpenMouse()) CloseMouse();
    else
    {
        const bool bPlace=Tap.Type==EClawTap::Mouse && Tap.Step==0;
        int32 Step=Tap.Type==EClawTap::Mouse?Tap.Step:0;
        for (const FKey& Key:{EKeys::Right,EKeys::Up,EKeys::D,EKeys::W,EKeys::MouseScrollUp,EKeys::Add,EKeys::Equals}) Step+=int32(Pressed(Key));
        for (const FKey& Key:{EKeys::Left,EKeys::Down,EKeys::A,EKeys::S,EKeys::MouseScrollDown,EKeys::Subtract,EKeys::Hyphen}) Step-=int32(Pressed(Key));
        if (Pressed(EKeys::Escape) || Pressed(EKeys::Enter) || Pressed(EKeys::O)) CloseMouse();
        else if (Tap.Type==EClawTap::Mouse && Tap.Index>=100) QuickControl(Tap.Index-100,Tap.Step);
		else if (Pressed(EKeys::K)) QuickControl(0,1);
		else if (Pressed(EKeys::U)) QuickControl(1,1);
        else if (Pressed(EKeys::L)) QuickControl(6,1);
		else if (Pressed(EKeys::X)) SetMouse(1.);
        else if (bPlace) SetMouse(FClawProfile::MouseNotch(Tap.Index));
        else if (Step!=0) SetMouse(FClawProfile::StepMouse(Profile.Sensitivity,FMath::Clamp(Step,-1,1)));
        // One write once the value rests, not one for every notch.
        if (bMouseUnsaved && FPlatformTime::Seconds()>=MouseSaveAt) SaveMouse();
    }
    bMouseKeys=bWasOpen || bMouseOpen;
    if (bMouseKeys) Tap=FClawMenuTap();
    ShowMouse();
}

void AClawController::OpenMouse()
{
    SetPortrait(false);
    bMouseOpen=true;
    bMouseFailed=false;
    MouseNote.Empty();
    // Online the match runs on, only without held keys. Offline it waits, unless a menu already holds it.
    bMouseHeld=!bOnline && !bSetupOpen && !bPausedLocal;
    if (bMouseHeld) HoldMatch(true);
    else if (bNetControl) ReleaseKeys();
    ShowMouse();
}

void AClawController::CloseMouse()
{
    const bool bPending=bMouseUnsaved;
    SaveMouse();
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (bPending && bMouseFailed)
    {
        // Nobody has seen this message in the panel, so it goes where the profile reports its other troubles.
        if (HUD && !Profile.Notice.IsEmpty() && HUD->Problem==Profile.Notice) HUD->Problem.Empty();
        Profile.Notice=MouseNote;
        NoticeUntil=0.;
    }
    bMouseOpen=false;
    if (bMouseHeld)
    {
        bMouseHeld=false;
        HoldMatch(false);
        if (HUD && HUD->Frame.IsValid()) HUD->Frame->SetBoolField(TEXT("paused"),false);
    }
    // The next picture has no menu layer any more, and with it the pointer captures the mouse again.
    ShowMouse();
}

void AClawController::SetMouse(double Value)
{
    const double Next=FMath::Clamp(Value,.2,6.);
    if (Next==Profile.Sensitivity) return;
    Profile.Sensitivity=Next;
	SaveComfortSoon();
}

void AClawController::QuickControl(int32 Id,int32 Direction)
{
	if (Id==0) Profile.bCalmCamera=!Profile.bCalmCamera;
	else if (Id==1) Profile.bSubtitles=!Profile.bSubtitles;
    else if (Id==6)
    {
        Profile.bUiEnglish=!Profile.bUiEnglish;
        ClawUi::SetEnglish(Profile.bUiEnglish);
    }
	else
	{
		int32* Levels[]={&Profile.SpeechVolume,&Profile.EffectsVolume,&Profile.MusicVolume,&Profile.AmbienceVolume};
		if (Id<2 || Id>=6 || Direction==0) return;
		int32& DialVolume=*Levels[Id-2];
		DialVolume=FMath::Clamp(DialVolume+(Direction>0?10:-10),0,100);
		if (Id==2 && !bTextVoices)
			if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->SetVolume(DialVolume*.01f);
	}
	SaveComfortSoon();
}

void AClawController::SaveComfortSoon()
{
	bMouseUnsaved=true;
    bMouseFailed=false;
    MouseNote.Empty();
    MouseSaveAt=FPlatformTime::Seconds()+.6;
}

void AClawController::SaveMouse()
{
    if (!bMouseUnsaved) return;
    bMouseUnsaved=false;
    const FString OldNotice=Profile.Notice;
    // Writes only what differs from the file, so all other settings and unknown entries stay as they are.
    bMouseFailed=!Profile.SaveTeamEdits(Profile,MouseNote);
    if (bMouseFailed)
    {
        // The speed stays in use for this session.
        if (MouseNote.IsEmpty()) MouseNote=CT_UI("Speichern fehlgeschlagen.", "Save failed.");
        return;
    }
    MouseNote=CT_UI("Gespeichert.", "Saved.");
    NoticeUntil=0.;
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (HUD && !OldNotice.IsEmpty() && HUD->Problem==OldNotice) HUD->Problem.Empty();
}

void AClawController::ShowMouse()
{
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (!HUD) return;
    HUD->bMouse=bMouseOpen;
    HUD->MouseSpeed=Profile.Sensitivity;
    if (!bMouseOpen) return;
    HUD->bMouseFailed=bMouseFailed;
	HUD->QuickValues[0]=int32(Profile.bCalmCamera);
	HUD->QuickValues[1]=int32(Profile.bSubtitles);
	HUD->QuickValues[2]=Profile.SpeechVolume;
	HUD->QuickValues[3]=Profile.EffectsVolume;
	HUD->QuickValues[4]=Profile.MusicVolume;
	HUD->QuickValues[5]=Profile.AmbienceVolume;
    HUD->MouseNote=MouseNote;
}

void AClawController::OpenSetup(bool bAtStart)
{
    Draft.Load(Level,Scheme,Players,CatsPerTeam,Bots,Skill,CrateRate,bTavernBill,bRareCrates);
    Draft.Row=FClawSetup::Map;
    Draft.bFresh=bAtStart;
    Draft.bHome=bAtStart;
    Draft.Tide=Tide;
    Draft.bTideHelp=false;
    SetupLead=bAtStart?1.5f:0.f;
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->TakeRoster(Profile);
    bSetupWasPaused=bPausedLocal;
    bSetupOffered=true;
    bSetupOpen=true;
}

void AClawController::CloseSetup()
{
    bSetupOpen=false;
    ClearNetNotice();
    if (!bPausedLocal || bSetupWasPaused) return;
    HoldMatch(false);
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (HUD && HUD->Frame.IsValid()) HUD->Frame->SetBoolField(TEXT("paused"),false);
}

void AClawController::StartFromSetup()
{
    Level=Draft.LevelKey();
    Scheme=Draft.SchemeKey();
    Players=Draft.Value[FClawSetup::Players];
    CatsPerTeam=Draft.Value[FClawSetup::Cats];
    Bots=Draft.Value[FClawSetup::Bots];
    Skill=Draft.Value[FClawSetup::Skill];
    CrateRate=Draft.Value[FClawSetup::Crates];
    bTavernBill=Draft.Value[FClawSetup::Bill]>0;
    bRareCrates=Draft.Value[FClawSetup::Rare]>0;
    Tide=Draft.Tide;
    Seed=-1;
    bFromSetup=true;
    Story=0;
    NoticeUntil=0.;
    Profile.Save({Level,Scheme,Players,CatsPerTeam,Bots,Skill,CrateRate,bTavernBill,Tide,bRareCrates});
    bSetupOpen=false;
    StartGame();
}

bool AClawController::TickEnd(bool bMenu)
{
    FClawEndKeys At;
    At.bProbe=bProbe;
    At.bTeams=TeamsOpen();
    At.bAskHost=bAskHost;
    At.bMenu=bMenu;
    At.bAsk=bAskQuit;
    At.bEnd=Pressed(EKeys::End);
    At.bEnter=Pressed(EKeys::Enter);
    At.bEscape=Pressed(EKeys::Escape);
    switch (NextClawEndStep(At))
    {
    case EClawEndStep::Menu:
        OpenSetup(false);
        return true;
    case EClawEndStep::Ask:
        bAskQuit=true;
        return true;
    case EClawEndStep::Stay:
        bAskQuit=false;
        return true;
    case EClawEndStep::Quit:
        UKismetSystemLibrary::QuitGame(this,this,EQuitPreference::Quit,false);
        return true;
    default:
        return bAskQuit;
    }
}

bool AClawController::UpdaterOpen()
{
    if (!Updater.IsValid()) return false;
    if (FPlatformProcess::IsProcRunning(Updater)) return true;
    FPlatformProcess::CloseProc(Updater);
    return false;
}

// The other program checks, loads and installs. Here the match just keeps waiting behind the setup,
// and nobody but the player closes the game.
void AClawController::OpenUpdater()
{
    FString File;
    FClawUpdaterState At;
    At.bProbe=bProbe;
    At.bOnline=bOnline;
    At.bOpen=UpdaterOpen();
    At.bPack=FClawProfile::PackFile(TEXT("Clawtillery-Update.exe"),File);
    At.bFound=At.bPack && IFileManager::Get().FileExists(*File);
    const EClawUpdaterStep Step=NextClawUpdaterStep(At);
    if (Step==EClawUpdaterStep::None) return;
    ClearNetNotice();
    if (Step==EClawUpdaterStep::Start)
    {
        // The same start as a double click in the game folder: a visible window, no arguments, no shell, no pipes.
        FPaths::MakePlatformFilename(File);
        Updater=FPlatformProcess::CreateProc(*File,TEXT(""),true,false,false,nullptr,0,*FPaths::GetPath(File),nullptr);
        if (Updater.IsValid()) return;
    }
    NetNotice=Step==EClawUpdaterStep::Source?CT_UI("Updates gibt es nur im fertigen Spielpaket, nicht im Editor oder Quellprojekt.", "Updates are only available in a packaged game."):
        Step==EClawUpdaterStep::Missing?CT_UI("Clawtillery-Update.exe fehlt im Spielordner. Bitte das Spielpaket neu entpacken und Clawtillery.json mitnehmen.", "Clawtillery-Update.exe is missing. Extract the game again and bring your Clawtillery.json along."):
        CT_UI("Das Update-Fenster startet nicht. Bitte Clawtillery-Update.exe im Spielordner von Hand starten.", "Could not open the updater. Start Clawtillery-Update.exe from your game folder.");
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->Problem=NetNotice;
}

bool AClawController::TickSetup(float DeltaSeconds)
{
    bool bConsumed=bSetupOpen;
    const bool bToggle=Pressed(EKeys::F2);
    if (!bSetupOffered && Process.IsValid())
    {
        bSetupOffered=true;
        if (WantsSetup()) OpenSetup(true);
    }
    else if (TickEnd(bSetupOpen))
    {
        bConsumed=true;
    }
    else if (!bSetupOpen)
    {
        if (bToggle) OpenSetup(false);
    }
    else if (TickTeams())
    {
        bConsumed=true;
    }
    else if (TickInvite())
    {
        // The room keys and the hosting question come before the ordinary setup keys.
    }
    else if (Pressed(EKeys::U)) OpenUpdater();
    else if (Pressed(EKeys::Home))
    {
        ClearNetNotice();
        Draft.bHome=!Draft.bHome;
    }
    else if (Pressed(EKeys::G)) StartRange(false);
    else if (Pressed(EKeys::J)) StartRange(true);
    else if (Draft.bHome && Pressed(EKeys::H))
    {
        Story=0;
        bStoryOpen=bSetupOpen=false;
        Cup.Begin();
        StartGame(false,true);
    }
    else if (Pressed(EKeys::T))
    {
        Draft.bHome=false;
        Draft.ToggleTide();
        Draft.bTideHelp=true;
        Draft.Row=FClawSetup::Rules;
    }
    else if (Pressed(EKeys::L))
    {
        const int32 CurrentBots=Draft.Value[FClawSetup::Bots], CurrentSkill=Draft.Value[FClawSetup::Skill];
        Draft.Load(TEXT("tavern"),TEXT("standard"),4,4,CurrentBots,CurrentSkill,-1,true);
        Draft.bHome=false;
        Draft.Tide=EClawTide::Map;
        Draft.bTideHelp=false;
        Draft.Row=FClawSetup::Bill;
    }
    else if (Pressed(EKeys::P) || (Draft.bHome && Pressed(EKeys::Enter)))
    {
        Story=FMath::Max(1,Profile.ChapterResume);
        bPersonalRun=!bProbe;
        if (bPersonalRun) { Profile.RecordChapter(Story,false); NoticeUntil=0.; }
        StoryPick=Story-1;
        bStoryOpen=bSetupOpen=false;
        StartGame();
    }
    else if (Tap.Type==EClawTap::SetupRow && Tap.Index>=0 && Tap.Index<FClawSetup::Start && Draft.IsEnabled(Tap.Index))
    {
        Draft.bTideHelp=false;
        Draft.Row=Tap.Index;
        const int32 Step=Tap.Wheel?Tap.Wheel:Tap.Step;
        if (Step) Draft.Change(Step);
    }
    else if (Tap.Type==EClawTap::Team && Tap.Index>=0 && Tap.Index<Draft.Value[FClawSetup::Players])
    {
        OpenTeams();
        if (TeamsOpen()) TeamEditor->Team=Tap.Index;
    }
    else if (Tap.Type==EClawTap::Start) StartFromSetup();
    else if (Pressed(EKeys::R))
    {
        if (!Draft.bHome || !Draft.IsQuick()) Draft.ToggleQuick();
        Draft.bHome=false;
        Draft.bTideHelp=false;
        Draft.Row=FClawSetup::Rules;
    }
    else if (Draft.bHome && bToggle) Draft.bHome=false;
    else if (!Process.IsValid() && Pressed(EKeys::F5))
    {
        bSetupOpen=false;
        bConsumed=false;
    }
    else if (bToggle || Pressed(EKeys::Escape)) CloseSetup();
    else if (Draft.bHome) { /* Only visible actions can change the setup. */ }
    else if (Pressed(EKeys::Enter))
    {
        if (Draft.Row==FClawSetup::Start) StartFromSetup();
        else Draft.Row=FClawSetup::Start;
    }
    else
    {
        auto Axis=[this](const FKey& Back,const FKey& BackAlt,const FKey& Next,const FKey& NextAlt)
        {
            return int32(Pressed(Next) || Pressed(NextAlt))
                -int32(Pressed(Back) || Pressed(BackAlt));
        };
        int32 Line=Axis(EKeys::Up,EKeys::W,EKeys::Down,EKeys::S);
        if (Line==0) Line=Axis(EKeys::MouseScrollUp,EKeys::MouseScrollUp,EKeys::MouseScrollDown,EKeys::MouseScrollDown);
        const int32 Step=Axis(EKeys::Left,EKeys::A,EKeys::Right,EKeys::D);
        if (Line!=0) Draft.Move(Line);
        else if (Step!=0) Draft.Change(Step);
    }
    if (bSetupOpen && bReady && !bPausedLocal)
    {
        SetupLead-=DeltaSeconds;
        if (SetupLead<=0.f) HoldMatch(true);
    }
    if (auto* HUD=Cast<AClawHUD>(GetHUD()))
    {
        HUD->bSetup=bSetupOpen;
        HUD->Setup=Draft;
        HUD->bAskHost=bSetupOpen && bAskHost;
        HUD->bAskQuit=bSetupOpen && bAskQuit;
        HUD->bUpdaterOpen=bSetupOpen && UpdaterOpen();
    }
    return bConsumed || bSetupOpen;
}

namespace ClawInput
{
    // Captured before the new turn was shown, so meant for the previous cat. The simulation ignores
    // aim, trigger and mouse moves between two turns; a waiting packet must not hand them on.
    // Releases, all other keys, pause and clear keep their order.
    static void ForgetPreviousCat(TArray<TSharedPtr<FJsonValue>>& Queue)
    {
        Queue.RemoveAll([](const TSharedPtr<FJsonValue>& Entry)
        {
            const TSharedPtr<FJsonObject> Msg=Entry->AsObject();
            if (!Msg.IsValid()) return false;
            if (Msg->HasField(TEXT("dx")) || Msg->HasField(TEXT("dy"))) return true;
            FString Key;
            bool bDown=false;
            return Msg->TryGetBoolField(TEXT("down"),bDown) && bDown
                && Msg->TryGetStringField(TEXT("key"),Key)
                && (Key==TEXT("Q") || Key==TEXT("LeftMouseButton"));
        });
    }
}

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawUiLanguageTest,"Clawtillery.UI.LanguageSwitch",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawUiLanguageTest::RunTest(const FString& Parameters)
{
    const bool Before=ClawUi::English();
    ON_SCOPE_EXIT { ClawUi::SetEnglish(Before); };
    FClawSetup Menu;
    Menu.Load(TEXT("tavern"),TEXT("standard"),4,4,0,2,-1,false);
    Menu.Row=FClawSetup::Rules;
    ClawUi::SetEnglish(false);
    const FString German=Menu.Hint();
    TestEqual(TEXT("German by default"),Menu.Text(FClawSetup::Bots),FString(TEXT("Keine")));
    ClawUi::SetEnglish(true);
    TestEqual(TEXT("Switch open menu"),Menu.Text(FClawSetup::Bots),FString(TEXT("None")));
    TestTrue(TEXT("Rule description changes"),Menu.Hint()!=German && Menu.Hint().Contains(TEXT("weapons")));
    TestTrue(TEXT("IDs are independent of display language"),Menu.LevelKey()==TEXT("tavern") && Menu.SchemeKey()==TEXT("standard"));
    ClawUi::SetEnglish(false);
    TestEqual(TEXT("Restore open menu"),Menu.Hint(),German);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawUltraScaleTest,"Clawtillery.Stage.UltraResolution",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawUltraScaleTest::RunTest(const FString& Parameters)
{
    TestEqual(TEXT("No viewport"),UltraPercent(0,0),100);
    TestEqual(TEXT("1080p"),UltraPercent(1920,1080),100);
    TestEqual(TEXT("Ultra-wide"),UltraPercent(3440,1440),100);
    TestEqual(TEXT("UHD"),UltraPercent(3840,2160),94);
    TestEqual(TEXT("Upper bound on reduction"),UltraPercent(7680,4320),94);
    TestEqual(TEXT("Medium without viewport"),MediumPercent(0,0),100);
    TestEqual(TEXT("Medium 1080p"),MediumPercent(1920,1080),100);
    TestEqual(TEXT("Medium 1440p"),MediumPercent(2560,1440),75);
    TestEqual(TEXT("Medium UHD"),MediumPercent(3840,2160),50);
    TestEqual(TEXT("Medium lower bound"),MediumPercent(7680,4320),50);
    TestEqual(TEXT("Ultra may drop to"),LowestPercent(94),63);
    TestEqual(TEXT("Low may drop to"),LowestPercent(80),53);
    TestEqual(TEXT("Medium UHD may drop to"),LowestPercent(50),33);
    FClawGpuScale Scale{94,0,16.f};
    for (int32 I=0;I<15;++I) Scale.Sample(20.f,94);
    Scale.Sample(0.f,94);
    Scale.Sample(24.f,94);
    TestEqual(TEXT("Ignore short peaks and unavailable GPU timing"),Scale.Percent,94);
    for (int32 I=0;I<160;++I) Scale.Sample(22.f,94);
    TestEqual(TEXT("Sustained load stops at the floor"),Scale.Percent,63);
    for (int32 I=0;I<100;++I) Scale.Sample(15.f,94);
    TestEqual(TEXT("No oscillation near the budget"),Scale.Percent,63);
    for (int32 I=0;I<500;++I) Scale.Sample(9.f,94);
    TestEqual(TEXT("Recover to the preset cap"),Scale.Percent,94);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawInputTurnSwitchTest,"Clawtillery.Input.TurnSwitch",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawInputTurnSwitchTest::RunTest(const FString& Parameters)
{
    TArray<TSharedPtr<FJsonValue>> Queue;
    auto Add=[&Queue]()
    {
        const auto Entry=MakeShared<FJsonObject>();
        Queue.Add(MakeShared<FJsonValueObject>(Entry));
        return Entry;
    };
    auto Edge=[&Add](const TCHAR* Key,bool bDown)
    {
        const auto Entry=Add();
        Entry->SetStringField(TEXT("key"),Key);
        Entry->SetBoolField(TEXT("down"),bDown);
    };
    auto Move=[&Add]()
    {
        const auto Entry=Add();
        Entry->SetNumberField(TEXT("dx"),40);
        Entry->SetNumberField(TEXT("dy"),-12);
    };
    auto Row=[&Queue]()
    {
        FString Text;
        for (const TSharedPtr<FJsonValue>& Item:Queue)
        {
            const TSharedPtr<FJsonObject> Msg=Item->AsObject();
            FString Key;
            bool bDown=false;
            if (Msg->TryGetStringField(TEXT("key"),Key) && Msg->TryGetBoolField(TEXT("down"),bDown))
            {
                Text+=Key;
                Text+=bDown?TEXT("+ "):TEXT("- ");
            }
            else if (Msg->HasField(TEXT("dx"))) Text+=TEXT("move ");
            else if (Msg->HasField(TEXT("wheel"))) Text+=TEXT("wheel ");
            else if (Msg->HasField(TEXT("clear"))) Text+=TEXT("clear ");
            else if (Msg->HasField(TEXT("pause"))) Text+=TEXT("pause ");
        }
        return Text;
    };

    // Q+Shift, a mouse move and a click are waiting when the next cat appears.
    Edge(TEXT("Q"),true);
    Edge(TEXT("LeftShift"),true);
    Move();
    Edge(TEXT("LeftMouseButton"),true);
    Move();
    ClawInput::ForgetPreviousCat(Queue);
    const FString Aim=Row();
    const FString AimWanted=TEXT("LeftShift+ ");
    TestEqual(TEXT("Only the modifier reaches the next cat"),Aim,AimWanted);

    // Let go and pressed again: the releases still go out, in order.
    Queue.Reset();
    Edge(TEXT("Q"),false);
    Edge(TEXT("Q"),true);
    Edge(TEXT("LeftMouseButton"),false);
    Edge(TEXT("LeftMouseButton"),true);
    ClawInput::ForgetPreviousCat(Queue);
    const FString Ups=Row();
    const FString UpsWanted=TEXT("Q- LeftMouseButton- ");
    TestEqual(TEXT("Releases are kept"),Ups,UpsWanted);

    // Everything else is untouched, above all pause and clear.
    Queue.Reset();
    Add()->SetBoolField(TEXT("clear"),true);
    Add()->SetBoolField(TEXT("pause"),false);
    Edge(TEXT("W"),true);
    Edge(TEXT("SpaceBar"),true);
    Move();
    Add()->SetNumberField(TEXT("wheel"),1);
    ClawInput::ForgetPreviousCat(Queue);
    const FString Rest=Row();
    const FString RestWanted=TEXT("clear pause W+ SpaceBar+ wheel ");
    TestEqual(TEXT("Pause, clear and other keys are kept"),Rest,RestWanted);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawMouseSpeedTest,"Clawtillery.Input.MouseSensitivity",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawMouseSpeedTest::RunTest(const FString& Parameters)
{
    FString Problem;
    if (!ProbeMouseTest(Problem)) AddError(Problem);
    return Problem.IsEmpty();
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawStoryProgressTest,"Clawtillery.Story.Progress",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawStoryProgressTest::RunTest(const FString& Parameters)
{
    FString Problem;
    if (!ProbeStoryTest(Problem)) AddError(Problem);
    return Problem.IsEmpty();
}
#endif

void AClawController::PlayerTick(float DeltaSeconds)
{
    ClawFrameBudget::Refresh();
    if (bReviewStats) BeginProbeTick();
    ON_SCOPE_EXIT { if (bReviewStats) EndProbeTick(); };
    Super::PlayerTick(DeltaSeconds);
    if (!IsLocalController()) return;
    if (!bNativeOutput && !GUsingNullRHI && !GRHISupportsDynamicResolution && LastPercent>0
        && GpuScale.Sample(float(FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0))),LastPercent))
    {
        if (IConsoleVariable* Scale=IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage")))
            Scale->Set(float(GpuScale.Percent),ECVF_SetByCode);
    }
    TickPointer();
    if (!Stage || !Stage->Camera)
    {
        TickEnd(true);
        if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->bAskQuit=bAskQuit;
        return;
    }
    TickMouse();
    if (UClawMusic* Music=UClawMusic::For(this))
    {
        Music->SetVolume(Profile.MusicVolume*.01f);
        auto* MusicHUD=Cast<AClawHUD>(GetHUD());
        if (MusicHUD) MusicHUD->bMusicAvailable=true;
        if (!TeamsOpen() && Pressed(EKeys::M))
        {
            const bool bAudible=Music->Toggle();
            if (MusicHUD) MusicHUD->bMusicOn=bAudible;
            const TCHAR* Note=bAudible?CT_UI("Musik an (M)", "Music on (M)"):CT_UI("Musik aus (M)", "Music off (M)");
            if (bOnline) Flash(Note);
            else if (MusicHUD && !bSetupOpen && !bPausedLocal) Music->Announce(Note,MusicHUD->Problem);
        }
        if (MusicHUD) Music->TickNotice(MusicHUD->Problem);
        const bool bHeld=bOnline && Room.State==FClawNet::Hold;
        const bool bRound=bOnline?(bHeld || Room.State==FClawNet::Play):(!bSetupOpen && !bStoryOpen && !TeamsOpen());
        int32 Track=INDEX_NONE;
        if (!bRound || !Process.IsValid()) Track=UClawMusic::Find(TEXT("menu"));
        else if (bReady && MusicHUD && MusicHUD->Frame.IsValid())
        {
            FString Playing;
            if (!MusicHUD->Frame->TryGetStringField(TEXT("level"),Playing) && !bOnline) Playing=Level;
            Track=UClawMusic::Find(Playing);
        }
        const auto* Commentary=UClawLines::For(this);
        Music->Follow(Track,bRound && (bPausedLocal || bHeld),Commentary->IsSpeaking(),Commentary->IsImminent());
    }
    // The setup screen is otherwise silent. Its sample shares the visible shot's lifetime.
    const bool bAuditioningShot=TeamsOpen() && TeamEditor->ShotActive(FPlatformTime::Seconds());
    if (!bAuditioningShot && (bPausedLocal || bSetupOpen || bStoryOpen || TeamsOpen() || (bOnline && Room.State!=FClawNet::Play)))
    {
        if (auto* Effects=FindComponentByClass<UClawEffects>()) Effects->Silence();
    }
    if (bOnline) {TickOnline(DeltaSeconds);return;}
    const bool bBookShot=bProbe && bStoryOpen;
    const bool bModal=bBookShot || (!bMouseKeys && !bAskHost && !bAskQuit && !TeamsOpen() && TickStory()) || TickSetup(DeltaSeconds) || bMouseKeys;
    if (bOnline) return;
    TickNotice();
    if (!bModal && !bPausedLocal && bKillcamLive && !bShowMouseCursor && WasInputKeyJustPressed(EKeys::S))
        bClipKeyQueued=true;
    if (!bModal && Pressed(EKeys::F6)) {Story=0;Level=TEXT("random");Seed=-1;StartGame();return;}
    if (!bModal && Cup.bActive)
    {
        const int32 Pick=Pressed(EKeys::F5)?0:bPausedLocal?-1:Pressed(EKeys::One)?1:Pressed(EKeys::Two)?2:-1;
        if (Pick>=0 && Cup.Advance(Pick)) {StartGame(false,true);return;}
    }
    if (!bModal && !RangeKind.IsEmpty() && Pressed(EKeys::F5))
    {
        // A failed host cannot supply the previous shot, but F5 still restarts the drill.
        if (!Process.IsValid()) {StartGame(true);return;}
        bRetryRange=true;
    }
    else if (!bModal && !Cup.bActive && Pressed(EKeys::F5))
    {
        if (const int32 Next=StoryAfter(Story,StoryResult); Next!=Story && !bProbe)
        {
            if (Next==0)
            {
                StoryPick=Story-1;
                bStoryWasPaused=bPausedLocal;
                bStoryOpen=true;
                HoldStory(true);
                return;
            }
            Story=Next;
            StoryPick=Story-1;
            if (bPersonalRun) {Profile.RecordChapter(Story,false);NoticeUntil=0.;}
        }
        StartGame();return;
    }
    if (!Process.IsValid()) return;
    if (ProbeUntil>0. && FPlatformTime::Seconds()>ProbeUntil)
    {
        Fail(TEXT("Zeitlimit des Prueflaufs erreicht."));return;
    }
    if (bBusy)
    {
        auto ShownTurn=[this]()->FIntVector
        {
            const auto* HUD=Cast<AClawHUD>(GetHUD());
            const TSharedPtr<FJsonObject>* Shown=nullptr;
            if (!HUD || !HUD->Frame.IsValid() || !HUD->Frame->TryGetObjectField(TEXT("turn"),Shown)) return FIntVector(-1,-1,-1);
            int32 Round=-1,Team=-1,Cat=-1;
            (*Shown)->TryGetNumberField(TEXT("round"),Round);
            (*Shown)->TryGetNumberField(TEXT("team"),Team);
            (*Shown)->TryGetNumberField(TEXT("catId"),Cat);
            return FIntVector(Round,Team,Cat);
        };
        const FIntVector Before=ShownTurn();
        const bool bHostAlive=!bProbe || FPlatformProcess::IsProcRunning(Process);
        Receive();
        if (!bHostAlive && bBusy)
        {
            Fail(TEXT("Simulationsprozess im Prueflauf unerwartet beendet, keine Antwort."));return;
        }
        if (ShownTurn()!=Before)
        {
            ClawInput::ForgetPreviousCat(Events);
        }
    }
    // Drain the old packet before geometry IDs start at one again. Reuse the
    // local process and its private cache so F5 keeps the previous shot.
    if (bRetryRange && !bBusy && !bModal && Process.IsValid())
    {
        ReturnToLobby();
        if (auto* Effects=FindComponentByClass<UClawEffects>()) Effects->Silence();
        bPausedLocal=false;
        ForgetPreview();
        Send(0,true);
        bRetryRange=false;
        return;
    }
    if (!bReady) return;
    // Once per rendered frame, also while the simulation is busy. Held captures show the exact scene.
    if (ReviewHold>0) Stage->Settle();
    else Stage->Glide(DeltaSeconds);
    if (bReviewStats)
    {
        NoteLostTime(DeltaSeconds);
        TrackFrame();
    }
    if (ReviewHold>0)
    {
        // No further steps are sent: the overlay is drawn once, then drawn again and captured.
        if (ReviewHold>1) --ReviewHold;
        if (ReviewHold==1) TakeShot();
        return;
    }
    if (!bModal) Capture();
    if ((bPausedLocal || bSetupOpen) && !TeamsOpen())
    {
        if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
    }
    TickPortrait(bModal);
    if (!bPausedLocal) Accumulator=FMath::Min(Accumulator+double(DeltaSeconds),MaxBacklog);
    if (bBusy) return;
    int32 Steps=FMath::FloorToInt(Accumulator*60.+1.e-6);
    // After the blast, stop on the requested delay even at a low frame rate.
    if (ImpactDue>=0.) Steps=FMath::Min(Steps,FMath::Max(1,static_cast<int32>((ImpactDue-ImpactNow)*60.+.5)));
    if (Steps==0 && Events.IsEmpty() && PortraitSent==PortraitWanted() && !PreviewDue() && MouseSent==Profile.Sensitivity && bUiEnglishSent==Profile.bUiEnglish) return;
    Accumulator=FMath::Max(0.,Accumulator-Steps/60.);
    Stage->Expect(Steps);
    Send(Steps,false);
}
