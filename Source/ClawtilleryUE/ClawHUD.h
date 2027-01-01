// Clawtillery: native HUD with status, wind, teams, weapon, minimap, cat tags and arsenal.
#pragma once

#include "CoreMinimal.h"
#include "Dom/JsonObject.h"
#include "GameFramework/HUD.h"
#include "ClawProfile.h"
#include "ClawStory.h"
#include "ClawCup.h"
#include "InputCoreTypes.h"
#include "ClawHUD.generated.h"

class UFont;
class UTexture2D;
struct FClawTeamEditor;
struct FClawProfile;

enum class EClawLayer : uint8
{
	None, Teams, Typing, Discard, Campaign, Quit, Host, Setup, Leave, Lobby, Hold, Watch, Result, Pause, Portrait, Update, Mouse, Handover
};

enum class EClawTap : uint8
{
	Empty, Key, SetupRow, Start, Team, Cat, Paint, Detail, Save, Listen, Paste, Letter, Erase, Caret, StoryPage, Chapter,
	Mouse // sensitivity panel: Step for minus and plus, otherwise Index is a place on the track in tenths
};

struct FClawMenuTap
{
	EClawTap Type = EClawTap::Empty;
	int32 Index = 0, Step = 0, Wheel = 0;
	FKey Key;
};

struct FClawMenuHit
{
	FClawMenuTap Tap;
	float X, Y, W, H;
};

enum class EClawIcon : uint8
{
	Map, Rules, Teams, Cat, Bot, Skill, Crate, Play, Flag, Palette, Tag, Breed, Fur, Eye, Hat, Body, Outfit, Mood, Mic, Language, Mouse, Save, Globe, Invite, Book, Clock, Heart, Wind, Star, Trophy, Pause, Back, Restart, Exit, Warning, Target, Pin, Bolt, Shield, Dice, Music, FlagEnd, Medal, Lock, People, Home
};

struct FClawCatView
{
	int32 Portrait[4] = {};
	FString Id;
	FString Name;
	int32 Team = INDEX_NONE;
	FVector Pos = FVector::ZeroVector; // simulation axes: x right, y up, z down on the map
	float Hp = 0.f;
	float Pitch = 0.f;
	float Change = 0.f; // health won or lost a moment ago, 0 once the number has faded
	bool bCovered = false;
	bool bBoxed = false; // the cardboard fort hides name and health
	bool bLook = false; // Portrait holds the real look, otherwise the simulation did not report one
	bool bLow = false; // the rising water is right below the paws
};

struct FClawTeamView
{
	int32 Portrait[4] = {};
	FString Name;
	FLinearColor Color = FLinearColor::White;
	float Hp = 0.f;
	int32 Alive = 0;
	int32 Size = 0; // cats at the start of the match
	bool bBot = false;
	bool bLook = false; // Portrait holds the real look of one of its cats
};

// Rising water as this screen has seen it in the running match. Heights are simulation units.
struct FClawTide
{
	static constexpr float Unknown = -1.e6f;

	float Level = Unknown;
	float Until = 0.f; // simulation time up to which a rise counts as news
	int32 First = 0; // round of the first tide, 0 if the host does not report it
	bool bRisen = false;
};

// Last known health of one cat. Times are simulation seconds, so a pause holds the number.
struct FClawHurt
{
	float Hp = 0.f;
	float Change = 0.f;
	float Until = 0.f;
};

// The open bill of the pub as the simulation reports it, see billView in Host.cjs.
struct FClawBillView
{
	int32 Cat = INDEX_NONE; // index into the living cats, INDEX_NONE while nobody owes anything
	int32 Amount = 0;
	FString Due;
	FString Tip;
	bool bDueNow = false; // charged at the end of the running turn
	bool bHand = false; // the debtor may still pass it on in this turn
	bool bSeen = false; // this screen has a clear line to the debtor
};

struct FClawSetup
{
	enum ERow : int32 { Map, Rules, Bill, Players, Cats, Bots, Skill, Crates, Rare, Start, RowCount };

	// Price of a mug in "Die Zeche", keep in step with AMOUNT of CT.Bill in rules.js.
	static constexpr int32 BillHp = 20;

	int32 Value[Start] = {0, 0, 0, 4, 4, 0, 2, -1, 1};
	int32 Row = Map;
	bool bFresh = false, bTideHelp = false, bHome = false;
	EClawTide Tide = EClawTide::Map;
	int32 RulesBefore = 0; // where ToggleQuick() returns to, Standard unless something else was chosen

	void Load(const FString& InLevel, const FString& InScheme, int32 InPlayers, int32 InCats, int32 InBots, int32 InSkill, int32 InCrates, bool bInTavernBill = false, bool bInRareCrates = true);
	void Move(int32 Step);
	void Change(int32 Step);
	bool IsEnabled(int32 Id) const;
	/** "Die Zeche" as the match gets it. Another map keeps the wish in the draft, but never plays by it. */
	bool HasTavernBill() const { return Value[Bill] > 0 && IsEnabled(Bill); }
	/** Whether the host has to be told that "Seltene Kisten" are off. They are part of "Kistenwahn", see CT.rareCrates in sim.js. */
	bool SkipsRareCrates() const { return Value[Rare] == 0 && IsEnabled(Rare); }
	/** Whether the last tide is scored with this draft, otherwise it is a draw. Keep in step with CT.tideRule in sim.js. */
	bool ScoresTide() const;
	/** The random map is drawn later, so the rule is still open. */
	bool IsTideOpen() const { return Tide == EClawTide::Map && LevelKey() == TEXT("random"); }
	/** Switches to the other rule. Where that is the default of the map, the draft follows the map again. */
	void ToggleTide();
	bool IsQuick() const;
	/** One key or click to "Schnelle Runde" and back to the rule set from before. */
	void ToggleQuick();
	static int32 Lowest(int32 Id);
	int32 Highest(int32 Id) const;
	FString Text(int32 Id) const;
	FString Hint() const;
	FString LevelKey() const;
	FString SchemeKey() const;
};

// Another game version for a guest that is still joining. The own host process loads and installs,
// this side only shows the state and passes on one explicit request per offer.
struct FClawUpdate
{
	enum EStep : uint8 { None, Check, Offer, Loading, Ready, Restart };
	enum EAsk : uint8 { Idle, Wanted, Sent };

	EStep Step = None;
	EAsk Ask = Idle; // the request for the current step, spent until the step or the release changes
	FString Local, Target; // releases like 20261226-091222, empty while unknown
	double Total = 0., Got = 0.; // bytes, Total is 0 while unknown
	double Since = 0.; // when this step appeared

	/** Takes one answer. False for invalid data and for a restart that this player has not asked for. */
	bool Read(const FJsonObject& Net, double Now);
	/** One explicit press. It only counts for the step that was already on screen. */
	bool Press(const FClawUpdate& Shown, double Now);
	/** Takes back a request that has not been sent yet. */
	void Withdraw() { if (Ask == Wanted) { Ask = Idle; } }
	/** The request for the next packet, exactly once, otherwise null. */
	const TCHAR* TakeAsk();
};

// Online room as the host process reports it, plus local prompts. It never holds the invitation.
struct FClawNet
{
	enum EState : uint8 { Off, Opening, Lobby, Play, Hold };

	EState State = Off;
	int32 Seat = INDEX_NONE;
	int32 Players = 0;
	TArray<FString> Names; // one entry per seat, empty while the seat is free
	FString Message; // Original for lobby state comparisons
	FString MessageText; // Local display only
	FString Flash; // short local feedback
	FString Link; // what is known about the line, see #link in runtime/Room.cjs
	int32 CompactSeats = 0; // 2 or 3 if a lobby has vacant, unreserved seats
	int32 Left = 0; // seconds until the opening gives up or the room behind the result closes
	bool bHost = false;
	bool bReady = false;
	bool bDelivering = false; // the room is still there behind the result
	bool bSending = false; // a guest does not have the whole result yet
	bool bMine = false;
	bool bAskLeave = false;
	FClawUpdate Update;
};

UCLASS()
class CLAWTILLERYUE_API AClawHUD : public AHUD
{
	GENERATED_BODY()

public:
	// Written every frame by the simulation bridge and the input controller.
	TSharedPtr<FJsonObject> Frame;
	bool bArsenal = false;
	int32 Choice = 0;
	/** Name of the key or button that reaches the host as "F" while the arsenal is open. The controller keeps it in step with the mapping. */
	FString ArsenalFilterKey = TEXT("F");
	bool bOverview = false;
	FString Problem;
	FString LocalRelease;
	bool bSetup = false;
	bool bMusicAvailable = false, bMusicOn = true;
	FClawSetup Setup;
	FClawCup Cup;
	bool bStory = false;
	int32 StoryPick = 0, ResumePage = 0;
    uint32 StoryMedals = 0;
    bool bCustomCast = false, bHasCast = false;
	TArray<FClawMission> Book;
	FClawNet Room;
	bool bAskHost = false;
	bool bHostReady = false, bHostChecking = false;
	bool bHostPending = false; // the protection of an earlier room is not confirmed yet
	bool bHostKeep = false; // the next room stays open for a rematch after every match, chosen anew each time
	FString HostStatus;
	double NextShieldPoll=0., ShieldPendingSince=-1.;
	bool bShieldWarning=false, bShieldInSetup=false;
	bool bAskQuit = false;
	/** The separate update program is running. Its card in the setup then points to that window. */
	bool bUpdaterOpen = false;
	/** Mouse sensitivity panel. The speed is also shown in the setup and the pause menu. */
	bool bMouse = false, bMouseFailed = false;
	double MouseSpeed = 1.;
	int32 QuickValues[6]={};
	FString MouseNote;
	bool bShowSubtitles=false;
	TWeakObjectPtr<class UClawLines> VoiceChannel;
	TSharedPtr<FClawTeamEditor> TeamEditor;
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> TeamPreview;
	uint64 TeamPreviewKey = 0;

	bool HasTeamPreview(uint64 Key) const;
	bool TakeTeamPreview(uint64 Key, const FString& Pixels);
	void DropTeamPreview();

	/** Caches the mission book once and reads the active mission from every new frame. */
	void TakeStory(const TSharedPtr<FJsonObject>& Next);

	void TakeChart(const TSharedPtr<FJsonObject>& Next);
	void TakeRoster(const FClawProfile& Committed);

	/** Length of the simulation wind vector that is displayed as 100 %. */
	float FullWind = 1.f;

	virtual void DrawHUD() override;

private:
	friend class FClawPointer;
	TArray<FClawMenuHit> MenuHits;
	FVector2D MenuCursor = FVector2D(-1., -1.);
	EClawLayer MenuLayer = EClawLayer::None;
	void Button(const FKey& Key, float X, float Y, float W, float H);
	void Hot(EClawTap Type, float X, float Y, float W, float H, int32 Index=0, int32 Step=0);
	void BlockMenu(EClawLayer Layer = EClawLayer::None);
	void FinishMenu();
	int32 HitAt(FVector2D Fraction) const;
	TArray<FClawTeamView> SetupRoster;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UTexture2D>> SetupArt;
	uint32 SetupArtTried = 0;

	UTexture2D* FindSetupArt(int32 Index);
	bool DrawCrestArt(float X, float Y, float Size);
	bool DrawMapArt(int32 Index, float X, float Y, float W, float H, float TextEnd);
	bool DrawChapterArt(int32 Part, float X, float Y, float W, float H);

	void ReadFrame();
	void DrawTopBar();
	void DrawWind();
	void DrawTeams();
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> RadarSurface;
	void DrawMinimap();
	/** Every crate on the big map. A new one stands out for a few seconds, what is inside stays secret. */
	void DrawMapCrates();
	void DrawWeapon();
	void DrawReticle();
	FVector2D MapCursor() const;
	void DrawPitch(float X, float Y);
	/** Remaining shots, the reach of the paw and warnings about cover, right below the crosshair. */
	void DrawAimCue(float X, float Y, bool bAiming);
	/** Small wind arrow with its strength beside the crosshair. Same directions and colours as the compass. */
	void DrawDrift(float X, float Y);
	void DrawShots(float X, float Y, float W, float H);
	void DrawCatTags();
	/** Debtor, amount, due time and whether the bill can be passed on. Top left, clear of crosshair and weapon card. */
	void DrawBill();
	/** Small torn receipt around the given centre. */
	void BillMark(float X, float Y, float H);
	/** True if the mission or the online room already uses the top left corner. */
	bool HasSidePanel() const;
	FVector2D BillSeat() const;
	/** Lower end of everything in the top left corner, 0 while no toast has to keep clear of it. */
	float SideEnd() const;
	void DrawArsenal();
	bool bArsenalFilter = false; // this screen may switch between the usable and all weapons, set by DrawArsenal
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> WeaponAtlas;
	bool bTriedWeaponAtlas = false;
	bool WeaponIcon(int32 Index, float CentreX, float CentreY, float Size, float Opacity = 1.f);
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> MenuAtlas;
	bool bTriedMenuAtlas = false;
	void Badge(EClawIcon Id, float X, float Y, float Size, float Opacity = 1.f);
	void PortraitLayer(int32 SlotId, float X, float Y, float Size, float Opacity);
	void Kitty(int32 Breed, int32 Fur, int32 Eye, int32 Hat, float X, float Y, float Size);
	/** The real portrait, or the plain cat emblem while the look is unknown. It never shows a wrong coat. */
	void CatFace(const int32 (&Look)[4], bool bKnown, float X, float Y, float Size);
	void DescribeWeapon(const FString& Text, float X, float Y, float W, float H);
	/** Call for the next player. It takes the middle of the top bar for a moment and covers nothing else. */
	void DrawHandoff(float X, float W);
	/** True once the player in control really does something, so the call has done its job. */
	bool TakesOver(double Now);
	/** Notice about the rising water, right above the minimap. */
	void DrawTide(float Right, float Bottom);
	void ReadTide(const TSharedPtr<FJsonObject>& Turn);
	void DrawRetreat();
	void DrawWinner();
	void DrawRange();
	void DrawGuide();
	void DrawSetup();
	void DrawHome(float X, float Y);
	void DrawStory();
	void DrawMission();
	void DrawGoal();
	void DrawInvite(float X, float Y, float W);
	void DrawTeamHint(float X, float Y, float W);
	bool DrawTeamEditor();
	void DrawAskHost();
	void DrawAskLeave();
	void DrawAskQuit();
	void DrawMouse();
	void DrawLobby();
	void DrawUpdate();
	void DrawOnline();
	/** Draws one key with its action and returns the X position for the next one. */
	float KeyChip(const FString& Key, const FString& Action, float X, float Y);
	void Paragraph(const FString& Text, float X, float Y, float W, float Size, const FLinearColor& Color);

	// Primitives in layout units. The layout is at least 1920 x 1080 units.
	void Fill(const FLinearColor& Color, float X, float Y, float W, float H);
	void Panel(float X, float Y, float W, float H, const FLinearColor& Edge);
	void Stroke(float X0, float Y0, float X1, float Y1, const FLinearColor& Color, float Width);
	void Ring(float X, float Y, float Radius, const FLinearColor& Color, float Width, float Fraction = 1.f);
	void Disc(float X, float Y, float Radius, const FLinearColor& Color);
	/** Team symbol: disc, square, triangle or diamond by seat, readable without the colour. */
	void TeamMark(int32 Index, float X, float Y, float R, const FLinearColor& Color, const FLinearColor& Rim);
	void Paw(float X, float Y, float R, const FLinearColor& Color);
	void Crest(float X, float Y, float R);
	void Label(const FString& Text, float X, float Y, float Size, const FLinearColor& Color, float Align = 0.f, float MaxW = 0.f);
	/** One centred line. With a team its symbol comes first, for names that several crews may use. */
	void Toast(const FString& Text, float Y, const FLinearColor& Edge, int32 Team = INDEX_NONE);
	/** Outer width of that line, also for the space that the cat tags keep clear. */
	float ToastWidth(const FString& Text, float Y, int32 Team = INDEX_NONE);
	float TextWidth(const FString& Text, float Size);
	UFont* PickFont(float Size, float& OutScale, bool bBold = false) const;
	FLinearColor TeamTint(int32 Index) const;
	/** True while this screen controls the active cat: no bot and no other online player. */
	bool IsMyTurn() const;

	TArray<FClawCatView> Cats;
	TArray<FClawTeamView> Teams;
	TArray<float> PeakHp;
	TMap<FString, FClawHurt> Hurts;
	UFont* Fonts[3] = {};
	float FontH[3] = {};
	UFont* Crisp = nullptr;
	float CrispH = 0.f;
	float Unit = 1.f;
	float ViewW = 1920.f;
	float ViewH = 1080.f;
	float EdgeX = 24.f; // side margin of the corner panels, larger beyond 21:9
	float TeamNameW = 96.f;
	float TeamPanelW = 348.f;
	FVector ViewLoc = FVector::ZeroVector;
	FRotator ViewRot = FRotator::ZeroRotator;

	FString CatId;
	FString LastCatId;
	FString WeaponId;
	FString Phase;
	FString Notice;
	int32 ActiveCat = INDEX_NONE;
	int32 ActiveTeam = INDEX_NONE;
	int32 LastTeam = INDEX_NONE;
	int32 WeaponSlot = INDEX_NONE;
	int32 Winner = INDEX_NONE;
	int32 RoundNo = 1;
	int32 LastRound = 0;
	float TimeLeft = 0.f;
	float ClockSpan = 45.f;
	float Power = 0.f;
	float WindX = 0.f;
	float WindZ = 0.f;
	float SimTime = 0.f;
	double HandoffFrom = 0.0;
	double HandoffUntil = 0.0;
	float HandoffLeft = 0.f;
	float HandoffLook = 0.f; // mouse travel since the call began
	int32 ShotsMax = 0; // shots of the equipped weapon per turn, 0 for a single attack
	int32 ShotsLeft = 0;
	int32 FuseSeconds = 3;
	int32 PawCue = 0; // what the paw would meet right now: 0 nothing, 1 rival, 2 own team, 3 the loose card
	bool bFlee = false;
	bool bCharging = false;
	bool bOver = false;
	bool bHandoff = false;
	bool bTeamChanged = false;
	bool bPitch = false;

	// Help for the shot in hand. Empty unless this screen aims or charges in its own turn.
	FString AimPress; // what the trigger does: hold, tap or mark
	FString AimWarn;
	float AimWarnW = 0.f;
	bool bAimDanger = false; // the warning is about an explosion, not just a blocked muzzle
	bool bDrift = false; // the wind bends this shot

	FClawTide Tide;
	FString TideNote; // empty while the water is no topic
	bool bTideAlarm = false; // the water rises now or already threatens a cat of this player

	FClawBillView Bill;
	FString BillNote; // what just happened to the bill and what the landlord says, empty most of the time
	int32 BillNoteTeam = INDEX_NONE; // crew of the cat named in it

	int32 MissionNo = 0; // 1 to 32, 0 in a free match
	FString MissionStatus, MissionTip;
	float MissionPower = 0.f; // release mark for the untouched first shot only
	FString MissionLost; // why a race is lost, empty in every other case
	FString MissionWhy; // why the rivals win any other mission although the player still has cats
	float MissionShare = -1.f;
	FVector MissionGoal = FVector::ZeroVector;
	bool bMissionGoal = false;
};
