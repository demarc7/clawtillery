#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "Dom/JsonObject.h"
#include "HAL/PlatformProcess.h"
#include "ClawHUD.h"
#include "ClawLines.h"
#include "ClawProfile.h"
#include "Async/Future.h"
#include "ClawGameMode.generated.h"

class AClawStage;
class FClawPointer;
struct FClawTeamEditor;

// For renderers that cannot run Unreal's built-in dynamic resolution (e.g. DX12 in UE 5.7).
struct FClawGpuScale
{
    int32 Percent=0, Pressure=0;
    float Budget=1000.f/60.f;
    bool Sample(float GpuMs,int32 Cap);
};

struct FClawFrameRow
{
    double At=0, Sim=0;
    float Span=0.f, Head=0.f, Tail=0.f, Outside=0.f;
    float Receive=0.f, Read=0.f, Parse=0.f, Show=0.f, Ipc=0.f;
    float Moved=0.f, Turned=0.f, Fov=0.f;
    int32 Messages=0, Payload=0, Items=0, Assets=0, Components=0, Phase=-1;
    FName CameraCue;
    float PreviousView = 0.f;
    int32 GeoLoads=0, GeoTerrainVerts=0, GeoOtherVerts=0;
    float GeoRead=0.f, GeoConvert=0.f, GeoSubmit=0.f, GeoTerrain=0.f, GeoOther=0.f;
    float GeoInlineOther=0.f, GeoInlineTerrain=0.f, GeoFileOther=0.f, GeoFileTerrain=0.f, GeoMask=0.f, GeoTop=0.f;
    uint32 GeoTopKey=0;
    int32 GeoTopBytes=0, GeoTopSource=0;
    bool bBusy=false;
    // ms: request to answer, age of the shown state, simulated time thrown away by a long frame.
    float Answer=0.f, Age=0.f, Lost=0.f;
    float Gpu=0.f, Scale=0.f; // time the graphics card spent on the last finished frame, percent per axis it rendered
    float Say=0.f, SayDecode=0.f, SayFace=0.f;
    int32 Blasts=0;
    bool bFocus=false;
};

// Rematch in the same online room, as the own host process reports it with every answer.
struct FClawRematch
{
    bool bOver=false;  // the result is on screen
    bool bOpen=false;  // the room still exists behind the result
    bool bKept=false;  // host: the room stays for a rematch
    bool bAsked=false; // host: on the way back to the lobby
    bool bAgree=false; // guest: has not agreed to the next match yet
    int32 Rounds=0;    // finished matches in this room
};

UCLASS()
class CLAWTILLERYUE_API AClawGameMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    AClawGameMode();
};

UCLASS()
class CLAWTILLERYUE_API AClawController : public APlayerController
{
    GENERATED_BODY()
public:
    AClawController();
    virtual void BeginPlay() override;
    virtual void PlayerTick(float DeltaSeconds) override;
    virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
    const FClawRematch& GetRematch() const { return Rematch; }
private:
    friend class FClawPointer;
    TSharedPtr<FClawPointer> Pointer;
    FClawMenuTap Tap;
    void OpenPointer();
    void TickPointer();
    void ClosePointer();
    bool Pressed(const FKey& Key) const;
    UPROPERTY() TObjectPtr<AClawStage> Stage;
    FProcHandle Process;
    void* Reader = nullptr;
    void* Writer = nullptr;
    FString Pending, Cache, Level, Scheme, Quality;
    TSharedPtr<FJsonObject> WaitingForTiles;
    int32 WaitingChars=0;
    int32 Bots=0, Skill=2, Seed=-1;
    double SentAt=0, Accumulator=0;
    // Simulated time that a long frame may catch up on. Anything beyond is dropped.
    static constexpr double MaxBacklog=8./60.;
    bool bBusy=false, bPausedLocal=false, bReady=false, bFocused=true, bProbe=false;
    bool bKillcamLive=false, bKillcamSaving=false, bClipKeyQueued=false;
    bool bMenuOpen=false, bMapOpen=false;
    FClawSetup Draft;
    FClawProfile Profile;
    double NoticeUntil=0;
    FString NoticeShown; // text of the profile that TickNotice() has put on screen
    int32 Players=4, CatsPerTeam=4, CrateRate=-1;
    // The wish for "Die Zeche". Send() only passes it on for a free match in the harbour pub.
    bool bTavernBill=false;
    // "Seltene Kisten" of "Kistenwahn". Send() only mentions them when they are off.
    bool bRareCrates=true;
    EClawTide Tide=EClawTide::Map;
    float SetupLead=0.f;
    bool bSetupOpen=false, bSetupOffered=false, bSetupWasPaused=false, bFromSetup=false;
    void LoadProfile();
    void TickNotice();
    bool WantsSetup() const;
    bool TickSetup(float DeltaSeconds);
    void OpenSetup(bool bAtStart);
    void CloseSetup();
    void StartFromSetup();
    bool bAskQuit=false;
    bool TickEnd(bool bMenu);
    // The separate update program, key U in the setup. The handle only tells whether its window is still open.
    FProcHandle Updater;
    bool UpdaterOpen();
    void OpenUpdater();
    TSharedPtr<FClawTeamEditor> TeamEditor;
    bool bTeamKeyFree=false;
    bool TeamsOpen() const;
    bool TickTeams();
    void OpenTeams();
    void CloseTeams(const FString& Note);
    void SaveTeams();
    void BeginTeamText();
    void EndTeamText(bool bKeep);
    void HoldMatch(bool bHold);
    // Mouse sensitivity, key O. The panel edits Profile.Sensitivity itself, so the team editor always starts from it.
    // bMouseKeys hides all keys and clicks of a tick from everything else, also in the tick that closes the panel.
    bool bMouseOpen=false, bMouseKeys=false, bMouseHeld=false, bMouseUnsaved=false, bMouseFailed=false;
    double MouseSaveAt=0;
    // What the simulation knows. Send() passes on every difference, wherever it was changed.
    bool bUiEnglishSent=false;
    double MouseSent=-1;
    FString MouseNote;
    bool CanOpenMouse() const;
    void TickMouse();
    void OpenMouse();
    void CloseMouse();
    void SetMouse(double Value);
	void QuickControl(int32 Id, int32 Direction);
	void SaveComfortSoon();
	bool bTextVoices=false;
    void SaveMouse();
    void ShowMouse();
    uint64 FitKey=0;
    int32 FitTicket=0;
    bool bFitSent=false;
    double PreviewUntil=0;
    bool PreviewDue() const;
    void AddPreview(FJsonObject& Packet);
    void TakePreview(const TSharedPtr<FJsonObject>& Frame);
    void ForgetPreview();
    // Campaign: Story is the active mission from 1 to 32, 0 means a free match.
    int32 Story=0, StoryPick=0, StoryResult=-2;
    bool bPersonalRun=false;
    bool bStoryOpen=false, bStoryWasPaused=false;
    bool TickStory();
    void HoldStory(bool bHold);
    // Online match: the own host process owns the room and the network, this class only polls it.
    FClawNet Room;
    // Room secrets. They never reach the HUD, the log, a file or a command line.
    FString JoinCode, Invitation;
    FString NetNotice;
    double FlashUntil=0;
    bool bOnline=false, bHosting=false, bAskHost=false, bNetStart=false, bNetControl=false;
    TFuture<FString> HostCheck;
    void BeginHostCheck();
    bool TickInvite();
    void JoinFromClipboard();
    void StartOnline(bool bAsHost, const FString& Code);
    void LeaveOnline(FString Why, bool bFarewell=true);
    void SayFarewell();
    void TickOnline(float DeltaSeconds);
    bool TickRoomKeys();
    bool TakeNet(const TSharedPtr<FJsonObject>& Frame);
    void WriteNet(FJsonObject& Packet, FJsonObject& Init);
    void ReleaseKeys();
    void Flash(const TCHAR* Text);
    void ShowRoom();
    // Rematch: NetWish is the one explicit request that goes out with the next packet.
    FClawRematch Rematch;
    const TCHAR* NetWish=nullptr;
    void TickRematch();
    void ReturnToLobby();
    // Guest update: LeaveBy waits for an answer that may already start the installation,
    // UpdateQuitAt is only set by a restart that this player has asked for.
    double LeaveBy=0, UpdateQuitAt=0;
    bool TickUpdateExit();
    void ClearNetNotice();
    bool bPixels=false;
    // Opt-in review and stability runs, only ever set together with -ClawProbe.
    FString Review, TurnSource, TurnKey, TurnTimes;
    int32 ProbeSeconds=2, ReviewHold=0;
    double ProbeUntil=0, ReviewRetry=0;
    // -ClawImpact captures the first explosion, -ClawDelay= seconds after it in simulated time.
    bool bImpact=false;
    float ImpactDelay=.13f;
    double ImpactDue=-1, ImpactNow=0;
    bool bReviewStats=false, bProbeDue=false;
    bool bNativeOutput=false, bMedium=false;
    FString GradeName() const { return bMedium ? FString(TEXT("medium")) : Quality; }
    int32 LastPercent=0;
    FClawGpuScale GpuScale;
    void RefreshScale(int32 Width,int32 Height);
    bool bAllowFinish=false, bFinishedEarly=false;
    bool PlainProbe() const { return bProbe && !bImpact && (Review.IsEmpty() || Review==TEXT("hud")) && ProbePortrait==0 && FaceTest.IsEmpty(); }
    int32 StatsFrames=0, StatsTurns=0, Hitches=0, LongHitches=0;
    double StatsStart=0, StatsTick=0, StatsWall=0, StatsWorst=0, StatsSim=0;
    static constexpr int32 MaxProbeRows=65536;
    // -ClawProbeVoice: speech is otherwise off in every probe, so its cost could not be measured.
    bool bFrameCsv=false, bMeasureStart=false, bProbeVoice=false;
    // Platform time of the start marks, 0 before. StateAt is the request that led to the shown state.
    double MarkScene=0, MarkPicture=0, MarkInput=0, StateAt=0;
    TArray<double> MarkBlasts;
    int32 ProbeTurns=0;
    TArray<FClawFrameRow> ProbeRows;
    TArray<FString> ProbePhases;
    FClawFrameRow ProbeRow;
    int32 ProbeRowsLost=0;
    double ProbeTickStart=0, ProbeTail=0;
    FVector ProbeView=FVector::ZeroVector, ProbeAim=FVector::ZeroVector;
    FDelegateHandle ShotHandle;
    TArray<TSharedPtr<FJsonValue>> Events;
    TSet<FKey> Held;
    FString RangeKind, RangeCode;
    bool bRetryRange=false;
    void StartRange(bool bWeekly);
    FClawCup Cup;
    void StartGame(bool bKeepRange=false,bool bKeepCup=false);
    void Shutdown();
    void Fail(const FString& Why);
    void FinishProbe(uint8 Code);
    void CheckPixels(int32 Width, int32 Height, const TArray<FColor>& Colors);
    void TakeShot();
    bool SetupImpact(const TCHAR* Args);
    bool ImpactReached(const TSharedPtr<FJsonObject>& Frame);
    void PrepareReview(const TSharedPtr<FJsonObject>& Frame);
    void TrackTurn(const TSharedPtr<FJsonObject>& Frame);
    void TrackFrame();
    void WriteStats(uint8 Code);
    void WriteRunInfo(uint8 Code) const;
    void BeginProbeTick();
    void EndProbeTick();
    void NoteLostTime(float DeltaSeconds);
    void NoteProbeMessage(const FJsonObject& Frame, int32 Size);
    FClawFrameRow CloseProbeRow(double Before);
    FString FrameReport() const;
    FString WriteFrameCsv() const;
    void Capture();
    void CaptureKeys();
    static constexpr int32 NoPortrait=MIN_int32;
    bool bPortrait=false, bOverlayShown=true;
    int32 PortraitCat=0, PortraitSent=NoPortrait, ProbePortrait=0;
    int32 PortraitWanted() const { return bPortrait?PortraitCat:NoPortrait; }
    void SetPortrait(bool bOn);
    void TickPortrait(bool bModal);
    // Face for a silent portrait probe: open and closed are held, voice follows a measured clip.
    // Empty in a normal game.
    FString FaceTest;
    void AddSpeech(FJsonObject& Packet);
    // -ClawFaceTest=voice: keys of one bundled clip, decoded and measured but never played.
    TArray<FClawFace> FaceKeys;
    int32 FaceEnd=0, FaceLast=INDEX_NONE, FaceFed=0, FaceVaried=0;
    float FaceLow=0.f, FaceTop=0.f;
    bool FaceFromClip() const { return FaceTest==TEXT("voice"); }
    bool TakeFaceClip(const TSharedPtr<FJsonObject>& Frame);
    FClawFace NextFaceKey(double Ahead);
    void WriteFaceStats(uint8 Code);
    void Send(int32 Steps, bool bInit);
    void Receive();
    void PresentFrame(const TSharedPtr<FJsonObject>& Frame,int32 Chars);
};
