#include "ClawGameMode.h"
#include "ClawUi.h"
#include "ClawStage.h"
#include "Async/Async.h"
#include "Misc/Paths.h"
#include "Misc/ScopeExit.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

#include "Dom/JsonValue.h"
#include "Framework/Application/SlateApplication.h"
#include "HAL/PlatformApplicationMisc.h"
#include "HAL/PlatformTime.h"
#include "InputCoreTypes.h"
#include "Kismet/KismetSystemLibrary.h"

namespace ClawLobbyUi
{
	// Only the explicit host action writes to the clipboard. Set privacy flags
	// before the text, and never report success when the clipboard is locked.
	static bool CopyInvitation(const FString& Code)
	{
#if PLATFORM_WINDOWS
		const HWND Owner = ::GetActiveWindow();
		const UINT History = ::RegisterClipboardFormatW(L"CanIncludeInClipboardHistory");
		const UINT Cloud = ::RegisterClipboardFormatW(L"CanUploadToCloudClipboard");
		if (!Owner || !History || !Cloud || !::OpenClipboard(Owner)) return false;
		ON_SCOPE_EXIT { ::CloseClipboard(); };
		auto Put = [](UINT Format, const void* Data, SIZE_T Bytes)
		{
			HGLOBAL Storage = ::GlobalAlloc(GMEM_MOVEABLE, Bytes);
			if (!Storage) return false;
			void* Target = ::GlobalLock(Storage);
			if (Target)
			{
				FMemory::Memcpy(Target,Data,Bytes);
				::GlobalUnlock(Storage);
				if (::SetClipboardData(Format,Storage)) return true;
			}
			::GlobalFree(Storage);
			return false;
		};
		const uint32 No = 0;
		return ::EmptyClipboard() && Put(History,&No,sizeof(No)) && Put(Cloud,&No,sizeof(No))
			&& Put(CF_UNICODETEXT,*Code,(Code.Len()+1)*sizeof(TCHAR));
#else
		FPlatformApplicationMisc::ClipboardCopy(*Code);
		FString Value;
		FPlatformApplicationMisc::ClipboardPaste(Value);
		return Value == Code;
#endif
	}

	constexpr int32 LongestCode = 360, LongestMessage = 160, LongestName = 40, MostSeats = 4;
	constexpr double PollSeconds = .05, FlashSeconds = 5.;

	static FLinearColor Srgb(uint8 R, uint8 G, uint8 B, float A = 1.f)
	{
		FLinearColor Result = FLinearColor::FromSRGBColor(FColor(R, G, B));
		Result.A = A;
		return Result;
	}

	static const FLinearColor Night = Srgb(4, 6, 16, .92f);
	static const FLinearColor Shade = Srgb(4, 6, 16, .72f);
	static const FLinearColor Solid = Srgb(9, 13, 30);
	static const FLinearColor Slot = Srgb(25, 36, 66);
	static const FLinearColor Gold = Srgb(242, 190, 84);
	static const FLinearColor Teal = Srgb(46, 205, 196);
	static const FLinearColor DeepTeal = Srgb(14, 84, 96);
	static const FLinearColor Cream = Srgb(255, 246, 220);
	static const FLinearColor Muted = Srgb(154, 168, 194);
	static const FLinearColor Alarm = Srgb(255, 84, 84);

	static FString CatsText(int32 PerTeam)
	{
		return PerTeam == 1 ? FString(CT_UI("1 Katze pro Team", "1 cat per team")) : CT_FMT("%d Katzen pro Team", "%d cats per team", PerTeam);
	}

	// Colour and name of a seat are fixed, see SEATS in runtime/Room.cjs.
	static const FLinearColor SeatTint[MostSeats] = {Srgb(237, 69, 64), Srgb(64, 133, 242), Srgb(77, 204, 107), Srgb(250, 204, 64)};
	static const TCHAR* SeatColour(int32 Id)
	{
		// Not static, the words follow the live language.
		const TCHAR* const Colours[MostSeats] = {CT_UI("Rot", "Red"), CT_UI("Blau", "Blue"), CT_UI("Gr\u00FCn", "Green"), CT_UI("Gelb", "Yellow")};
		return Colours[Id];
	}

	// Deadlines in seconds: JOIN, SETUP and REJOIN in runtime/Room.cjs. The first two only count until the room reports its own.
	constexpr int32 JoinLimit = 45, OpenLimit = 120, RejoinLimit = 45;

	static bool WatchWheel(const FClawNet& Room, bool bFocused, bool bBlocked)
	{
		return Room.State == FClawNet::Play && !Room.bMine && bFocused && !bBlocked && !Room.bAskLeave;
	}

	// What the room reports has no clock and no history, so the screen keeps its own short memory.
	// There is one local player per process. Every new room starts with an empty memory.
	struct FRoomMemo
	{
		FClawNet::EState State = FClawNet::Off;
		double At = 0.;
		bool bCut = false;
		bool bCopied = false;
		// "Die Zeche": the switch of the host in the lobby, afterwards whether it applies to this match.
		bool bTavernBill = false, bTidePoints = false;
		bool bPlainCrates = false; // "Kistenwahn" without its rare crates
		bool bTideByMap = false; // the host left the last tide to the map
		FString Gone[MostSeats]; // last player of a seat that has become free
		int32 TrimAsk = 0; // seats the host still has to confirm for a smaller room, 0 without the question
	};
	static FRoomMemo Memo;

	// Messages of the room may arrive in German or already localized, whatever the menu shows. Both count.
	static bool Opens(const FString& Message, const TCHAR* German, const TCHAR* Translated)
	{
		return Message.StartsWith(German, ESearchCase::CaseSensitive) || Message.StartsWith(Translated, ESearchCase::CaseSensitive);
	}

	// A guest without a line keeps its last room data. Only the message tells the difference.
	static bool LineCut(const FClawNet& Now)
	{
		return !Now.bHost && Opens(Now.Message, TEXT("Verbindung unterbrochen"), TEXT("Connection interrupted"));
	}

	static void Observe(const FClawNet& Now)
	{
		const bool bCut = LineCut(Now);
		if (Memo.At > 0. && Memo.State == Now.State && Memo.bCut == bCut) { return; }
		Memo.State = Now.State;
		Memo.bCut = bCut;
		Memo.At = FPlatformTime::Seconds();
	}

	static int32 Elapsed()
	{
		return Memo.At > 0. ? FMath::Max(0, static_cast<int32>(FPlatformTime::Seconds() - Memo.At)) : 0;
	}

	static bool IsTaken(const FClawNet& Now, int32 Id)
	{
		return Now.Names.IsValidIndex(Id) && !Now.Names[Id].IsEmpty();
	}

	static int32 FreeSeats(const FClawNet& Now)
	{
		int32 Count = 0;
		for (int32 i = 0; i < FMath::Clamp(Now.Players, 0, MostSeats); ++i) { Count += IsTaken(Now, i) ? 0 : 1; }
		return Count;
	}

	// Between two matches every seat can be taken while a consent is still missing.
	static bool MissesConsent(const FClawNet& Now)
	{
		return Opens(Now.Message, TEXT("Warte auf die Zusage"), TEXT("Waiting for confirmation"));
	}

	// Why the host cannot start yet. A full room never claims to have free seats.
	static FString StartLock(const FClawNet& Now)
	{
		const int32 Free = FreeSeats(Now);
		if (Free > 0) { return CT_FMT("Noch %d frei. Der Start geht erst mit vollem Raum.", "%d still free. You can only start with a full room.", Free); }
		return MissesConsent(Now) ? FString(CT_UI("Es fehlt noch die Zusage deiner Mitspieler.", "The other players haven't all confirmed yet."))
			: FString(CT_UI("Ein Mitspieler antwortet gerade nicht. Der Start geht erst danach.", "A player isn't responding right now. You can start once they're back."));
	}

	// The own Funnel check only proves the setup of this computer. The first guest proves that the invitation works.
	static FString HostLink(const FClawNet& Now)
	{
		if (Now.Link == TEXT("shared")) { return CT_UI("Freigabe gestartet", "Sharing started"); }
		if (Now.Link == TEXT("lost")) { return CT_UI("Verbindung verloren", "Connection lost"); }
		if (Now.Link != TEXT("guest")) { return CT_UI("Raum offen", "Room open"); }
		const int32 Guests = FMath::Clamp(Now.Players, 0, MostSeats) - FreeSeats(Now) - 1;
		return Guests > 1 ? CT_FMT("%d Gäste verbunden", "%d guests connected", Guests) : FString(CT_UI("Erster Gast verbunden", "First guest connected"));
	}

	// The room names only the first player it waits for, so nothing is claimed about the others.
	static bool IsAwaited(const FClawNet& Now, int32 Id)
	{
		return IsTaken(Now, Id) && (Now.Message.StartsWith(FString::Printf(TEXT("Warte auf %s \u2026"), *Now.Names[Id]))
			|| Now.Message.StartsWith(FString::Printf(TEXT("Waiting for %s \u2026"), *Now.Names[Id])));
	}

	static FString SeatNews(const TArray<FString>& Earlier, const FClawNet& Now)
	{
		if (Now.Names.Num() < Earlier.Num() && Now.Seat >= 0 && Now.Seat < MostSeats)
		{
			// A smaller room moves whole teams to other seats. Nobody has arrived or left.
			for (FString& Name : Memo.Gone) { Name.Empty(); }
			return CT_FMT("Der Raum hat jetzt %d Plätze. Du hast Platz %d · %s.", "The room now has %d seats. You're in seat %d · %s.", Now.Names.Num(), Now.Seat + 1, SeatColour(Now.Seat));
		}
		FString Arrived, Lost;
		const int32 Count = FMath::Min(FMath::Min(Earlier.Num(), Now.Names.Num()), MostSeats), Free = FreeSeats(Now);
		for (int32 i = 0; i < Count; ++i)
		{
			const bool bWas = !Earlier[i].IsEmpty(), bIs = IsTaken(Now, i);
			if (bIs) { Memo.Gone[i].Empty(); }
			if (bWas == bIs || i == Now.Seat) { continue; }
			if (bIs) { Arrived = Now.Names[i]; }
			else { Lost = Memo.Gone[i] = Earlier[i]; }
		}
		if (!Lost.IsEmpty()) { return CT_FMT("%s ist nicht mehr verbunden. Noch %d frei.", "%s is no longer connected. %d still free.", *Lost, Free); }
		if (Arrived.IsEmpty()) { return FString(); }
		return Free > 0 ? CT_FMT("%s ist da. Noch %d frei.", "%s has joined. %d still free.", *Arrived, Free)
			: CT_FMT("%s ist da. Alle Pl\u00E4tze sind besetzt.", "%s has joined. All seats are taken.", *Arrived);
	}

	struct FAdvice
	{
		const TCHAR* Answer;
		const TCHAR* AnswerEn; // the same answer once the host process has localized it
		const TCHAR* Step;
	};

	// Adds the next step to a known answer of runtime/Room.cjs. Any other text stays as it is.
	static FString WithAdvice(const FString& Text, bool bStarted)
	{
		// Not static, the steps follow the live language.
		const FAdvice Known[] = {
			{TEXT("Der Raum ist bereits voll."), TEXT("The room is already full."),
				CT_UI("Bitte den Gastgeber um einen freien Platz oder einen neuen Raum.", "Ask the host for a free seat or a new room.")},
			{TEXT("Die Einladung ist ung\u00FCltig oder abgelaufen."), TEXT("The invitation is invalid or has expired."),
				CT_UI("Kopiere den aktuellen Code vom Gastgeber und dr\u00FCcke F8.", "Copy the current code from the host and press F8.")},
			{TEXT("Die Partie l\u00E4uft bereits."), TEXT("The match is already running."),
				CT_UI("Beitreten kannst du erst, wenn der Gastgeber einen neuen Raum \u00F6ffnet.", "You can't join until the host opens a new room.")},
			{TEXT("Die Spielversionen passen nicht zusammen."), TEXT("The game versions don't match."),
				CT_UI("Gastgeber und G\u00E4ste brauchen dasselbe Spielpaket.", "Host and guests need the same game package.")},
			{TEXT("Der Raum ist nicht erreichbar."), TEXT("The room can't be reached."),
				CT_UI("Pr\u00FCfe dein Internet und ob der Raum noch offen ist, dann F8.", "Check your internet and whether the room is still open, then press F8.")},
			{TEXT("DNS findet den Raum noch nicht. Bitte sp\u00E4ter erneut beitreten."), TEXT("DNS can't find the room yet. Please try joining again later."),
				CT_UI("Ist er beim Gastgeber noch offen, hilft F8 mit demselben Code.", "If the host still has it open, press F8 with the same code.")},
			{TEXT("Schutz nicht best\u00E4tigt. Bitte Shields Up in Tailscale pr\u00FCfen."), TEXT("Protection not confirmed. Please check Shields Up in Tailscale."),
				CT_UI("Clawtillery pr\u00FCft ihn bei jedem Spielstart erneut.", "Clawtillery checks it again every time the game starts.")},
			{TEXT("Der Gastgeber hat das Spiel beendet."), TEXT("The host has quit the game."),
				CT_UI("F\u00FCr einen neuen Raum brauchst du eine neue Einladung.", "You need a new invitation for a new room.")},
			{TEXT("Ein Mitspieler hat die Partie verlassen."), TEXT("A player has left the match."),
				CT_UI("Sie ist damit f\u00FCr alle beendet.", "That ends it for everyone.")},
			{TEXT(" hat das Spiel verlassen."), TEXT(" has left the game."),
				CT_UI("Die Partie ist damit f\u00FCr alle beendet.", "That ends the match for everyone.")},
			{TEXT(" ist nicht zur\u00FCckgekehrt."), TEXT(" did not return."),
				CT_UI("Mit F7 kannst du einen neuen Raum \u00F6ffnen.", "Press F7 to open a new room.")},
			{TEXT("Die Lobby war zu lange offen und wurde geschlossen."), TEXT("The lobby was open too long and has been closed."),
				CT_UI("Mit F7 kannst du einen neuen Raum \u00F6ffnen.", "Press F7 to open a new room.")}
		};
		for (const FAdvice& Entry : Known)
		{
			if (Text.EndsWith(Entry.Answer, ESearchCase::CaseSensitive) || Text.EndsWith(Entry.AnswerEn, ESearchCase::CaseSensitive)) { return Text + TEXT(" ") + Entry.Step; }
		}
		if (Text == TEXT("Die Verbindung zum Gastgeber ist abgebrochen.") || Text == TEXT("The connection to the host was lost."))
		{
			return Text + (bStarted ? CT_UI(" Eine laufende Partie l\u00E4sst sich danach nicht fortsetzen.", " A match in progress can't be resumed after that.")
				: CT_UI(" Ist der Raum noch offen, hilft F8 mit demselben Code.", " If the room is still open, press F8 with the same code."));
		}
		return Text;
	}

	enum class EClip : uint8 { Good, Blank, Missing, Broken, Several };

	// Same shape as address() in runtime/Room.cjs. The host still decides whether the key is right.
	static bool IsWhole(const FString& Code)
	{
		int32 Dot = INDEX_NONE;
		if (Code.Len() > LongestCode || !Code.FindLastChar(TEXT('.'), Dot)) { return false; }
		const int32 KeyLen = Code.Len() - Dot - 1;
		if (KeyLen < 22 || KeyLen > 86 || !Code.Left(Dot).EndsWith(TEXT(".ts.net"), ESearchCase::CaseSensitive)) { return false; }
		// The pipe carries ASCII only.
		for (const TCHAR Letter : Code)
		{
			if (Letter <= TEXT(' ') || Letter > TEXT('~')) { return false; }
		}
		return true;
	}

	// Players often copy the whole chat message. Exactly one invitation in it is accepted.
	static EClip FindInvitation(const FString& Clip, FString& OutCode)
	{
		constexpr int32 LongestClip = 4096;
		OutCode.Empty();
		if (Clip.Len() > LongestClip) { return EClip::Missing; }
		TArray<FString> Words;
		Clip.ParseIntoArrayWS(Words);
		if (Words.IsEmpty()) { return EClip::Blank; }
		for (const FString& Word : Words)
		{
			if (!Word.StartsWith(TEXT("CLAW1."), ESearchCase::CaseSensitive) || Word.Equals(OutCode, ESearchCase::CaseSensitive)) { continue; }
			if (!OutCode.IsEmpty())
			{
				OutCode.Empty();
				return EClip::Several;
			}
			OutCode = Word;
		}
		if (OutCode.IsEmpty()) { return EClip::Missing; }
		if (IsWhole(OutCode)) { return EClip::Good; }
		OutCode.Empty();
		return EClip::Broken;
	}

	static FClawRematch RematchOf(const AHUD& Screen)
	{
		const AClawController* Own = Cast<AClawController>(Screen.GetOwningPlayerController());
		return Own ? Own->GetRematch() : FClawRematch();
	}

	// A new step rests briefly before it takes a key, so a double press never confirms the next one.
	constexpr double UpdateRest = .4, UpdateQuitDelay = 1.2, LeaveLimit = 5.;

	// Shape of a release: 20261226-091222. Anything else never reaches the screen.
	static bool IsRelease(const FString& Id)
	{
		if (Id.Len() != 15 || Id[8] != TEXT('-')) { return false; }
		for (int32 i = 0; i < 15; ++i)
		{
			if (i != 8 && (Id[i] < TEXT('0') || Id[i] > TEXT('9'))) { return false; }
		}
		const auto Part = [&Id](int32 At) { return (Id[At] - TEXT('0')) * 10 + (Id[At + 1] - TEXT('0')); };
		return Part(4) >= 1 && Part(4) <= 12 && Part(6) >= 1 && Part(6) <= 31 && Part(9) < 24 && Part(11) < 60 && Part(13) < 60;
	}

	static double ByteCount(const FJsonObject& Net, const TCHAR* Field)
	{
		double Value = 0.;
		return Net.TryGetNumberField(Field, Value) && FMath::IsFinite(Value) && Value > 0. && Value < 1.e12 ? Value : 0.;
	}

	static FString Megabytes(double Bytes)
	{
		const double Size = Bytes / (1024. * 1024.);
		if (Size >= 10. || Size <= 0.) { return FString::Printf(TEXT("%d MB"), FMath::RoundToInt32(Size)); }
		if (Size < 1.) { return CT_UI("unter 1 MB", "under 1 MB"); }
		const FString Exact = FString::Printf(TEXT("%.1f MB"), Size);
		return ClawUi::English() ? Exact : Exact.Replace(TEXT("."), TEXT(","));
	}

	static FString AboutMegabytes(double Bytes)
	{
		return Bytes < 1024. * 1024. ? Megabytes(Bytes) : FString(CT_UI("rund ", "about ")) + Megabytes(Bytes);
	}
}

bool FClawUpdate::Read(const FJsonObject& Net, double Now)
{
	const TSharedPtr<FJsonValue> Field = Net.TryGetField(TEXT("update"));
	if (!Field.IsValid() || Field->IsNull())
	{
		*this = FClawUpdate();
		return true;
	}
	static const TCHAR* const Words[] = {TEXT("check"), TEXT("offer"), TEXT("loading"), TEXT("ready"), TEXT("restart")};
	static_assert(UE_ARRAY_COUNT(Words) == Restart, "One word per step");
	FString Word, Own, Other;
	EStep Next = None;
	if (Field->Type == EJson::String && Field->TryGetString(Word))
	{
		for (int32 i = 0; i < static_cast<int32>(Restart); ++i)
		{
			if (Word.Equals(Words[i], ESearchCase::CaseSensitive)) { Next = static_cast<EStep>(i + 1); }
		}
	}
	bool bHostSide = false;
	Net.TryGetBoolField(TEXT("host"), bHostSide);
	Net.TryGetStringField(TEXT("localRelease"), Own);
	Net.TryGetStringField(TEXT("targetRelease"), Other);
	if (!ClawLobbyUi::IsRelease(Own)) { Own.Empty(); }
	if (!ClawLobbyUi::IsRelease(Other)) { Other.Empty(); }

	const bool bSameRelease = Other == Target;
	// Only the request that was really sent, for this very release, allows the game to close.
	const bool bAgreed = Step == Ready && Ask == Sent && bSameRelease;
	if (Next == None || bHostSide || (Next != Check && Other.IsEmpty()) || (Next == Restart && !bAgreed))
	{
		*this = FClawUpdate();
		return false;
	}
	if (Next != Step || !bSameRelease)
	{
		// A request for the previous step is void, sent or not. The next one needs a new press.
		Ask = Idle;
		Since = Now;
	}
	Step = Next;
	Local = MoveTemp(Own);
	Target = MoveTemp(Other);
	Total = ClawLobbyUi::ByteCount(Net, TEXT("updateBytes"));
	Got = FMath::Min(ClawLobbyUi::ByteCount(Net, TEXT("receivedBytes")), Total);
	return true;
}

bool FClawUpdate::Press(const FClawUpdate& Shown, double Now)
{
	if ((Step != Offer && Step != Ready) || Ask != Idle) { return false; }
	if (Shown.Step != Step || Shown.Target != Target || Now - Since < ClawLobbyUi::UpdateRest) { return false; }
	Ask = Wanted;
	return true;
}

const TCHAR* FClawUpdate::TakeAsk()
{
	if (Ask != Wanted) { return nullptr; }
	Ask = Sent;
	return Step == Offer ? TEXT("download") : Step == Ready ? TEXT("install") : nullptr;
}

// F5 is the only key for a rematch. The host first keeps the room, when opening it or during the match,
// and calls everybody back from the result with another press. That way a press in the very moment the
// match ends never skips the result. A guest agrees in the lobby. Delete gives up a kept room behind the result.
void AClawController::TickRematch()
{
	const bool bLobby = Room.State == FClawNet::Lobby;
	if (Pressed(EKeys::Delete) && bHosting && Rematch.bOver && Rematch.bOpen && Rematch.bKept && !Rematch.bAsked) { NetWish = TEXT("drop"); }
	if (Pressed(EKeys::F5))
	{
		if (bLobby) { NetWish = Rematch.bAgree ? TEXT("agree") : nullptr; }
		else if (!bHosting || Room.State == FClawNet::Opening) { NetWish = nullptr; }
		else if (!Rematch.bOver) { NetWish = Rematch.bKept ? TEXT("drop") : TEXT("keep"); }
		else if (Rematch.bOpen && !Rematch.bAsked) { NetWish = Rematch.bKept ? TEXT("rematch") : TEXT("keep"); }
	}
	if (!bHosting || !bLobby || Rematch.Rounds < 1 || bNetStart) { return; }
	const int32 Step = int32(Pressed(EKeys::Right)) - int32(Pressed(EKeys::Left));
	if (Step == 0) { return; }
	Draft.Row = FClawSetup::Map;
	Draft.Change(Step);
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Setup = Draft; }
}

// StartGame() for a room that lives on: process, cache folder and connection stay. The next match
// numbers its geometry from one again, so no part of the old scene may survive.
void AClawController::ReturnToLobby()
{
	if (Stage)
	{
		Stage->ResetStage();
		Stage->ForgetGlide();
	}
	if (auto* HUD = Cast<AClawHUD>(GetHUD()))
	{
		HUD->Frame.Reset();
		HUD->bArsenal = HUD->bOverview = false;
	}
	if (auto* Talker = FindComponentByClass<UClawLines>()) { Talker->Silence(); }
	Events.Reset();
	Held.Reset();
	Accumulator = 0.;
	bReady = bMenuOpen = bMapOpen = false;
	bNetStart = bNetControl = false;
	NetWish = nullptr;
	// An open question about leaving stays, so that its Enter never means something else.
}

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawLobbyFeedbackTest, "Clawtillery.Lobby.Feedback",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawLobbyFeedbackTest::RunTest(const FString& Parameters)
{
	using namespace ClawLobbyUi;
	const FString Host(TEXT("CLAW1.room.test.ts.net."));
	const FString First = Host + FString::ChrN(32, TEXT('a')), Second = Host + FString::ChrN(32, TEXT('b'));
	FString Code;
	TestTrue(TEXT("A plain invitation is found"), FindInvitation(First, Code) == EClip::Good && Code == First);
	TestTrue(TEXT("A chat message is searched"), FindInvitation(TEXT("Komm rein:\r\n") + First + TEXT("\r\nBis gleich"), Code) == EClip::Good && Code == First);
	TestTrue(TEXT("A repeated invitation counts once"), FindInvitation(First + TEXT(" ") + First, Code) == EClip::Good);
	TestTrue(TEXT("Two invitations are refused"), FindInvitation(First + TEXT(" ") + Second, Code) == EClip::Several && Code.IsEmpty());
	TestTrue(TEXT("A short key is refused"), FindInvitation(Host + TEXT("abc"), Code) == EClip::Broken && Code.IsEmpty());
	TestTrue(TEXT("Other hosts are refused"), FindInvitation(TEXT("CLAW1.example.com.") + FString::ChrN(32, TEXT('a')), Code) == EClip::Broken);
	TestTrue(TEXT("Other text is refused"), FindInvitation(TEXT("Hallo"), Code) == EClip::Missing && Code.IsEmpty());
	TestTrue(TEXT("An empty clipboard is named"), FindInvitation(TEXT(" \r\n"), Code) == EClip::Blank);

	const FString Full(TEXT("Der Raum ist bereits voll.")), Other(TEXT("Etwas anderes."));
	TestTrue(TEXT("A known answer keeps its text and gets a step"), WithAdvice(Full, false).StartsWith(Full) && WithAdvice(Full, false).Len() > Full.Len());
	TestTrue(TEXT("An unknown answer is unchanged"), WithAdvice(Other, true) == Other);

	FClawNet Table;
	Table.State = FClawNet::Play;
	TestTrue(TEXT("A spectator controls the local lens"), WatchWheel(Table, true, false));
	TestFalse(TEXT("No zoom over options"), WatchWheel(Table, true, true));
	TestFalse(TEXT("No zoom when unfocused"), WatchWheel(Table, false, false));
	Table.bMine = true;
	TestFalse(TEXT("The active player's wheel goes through CaptureKeys only"), WatchWheel(Table, true, false));
	Table.bMine = false;
	Table.State = FClawNet::Lobby;
	TestFalse(TEXT("No zoom in the lobby"), WatchWheel(Table, true, false));
	Table.bHost = true;
	Table.Players = 4;
	Table.Names = {TEXT("Rot"), TEXT("Blau"), TEXT("Gelb"), FString()};
	Table.Message = TEXT("Warte auf die Zusage von Blau …");
	TestTrue(TEXT("An open seat is counted first"), StartLock(Table).StartsWith(TEXT("Noch 1 frei.")));
	Table.Names[3] = TEXT("Mond");
	TestTrue(TEXT("A full table names the missing consent"), StartLock(Table).Contains(TEXT("Zusage")) && !StartLock(Table).Contains(TEXT("frei")));
	Table.Message = TEXT("Blau antwortet gerade nicht …");
	TestTrue(TEXT("A silent player is no missing consent"), StartLock(Table).Contains(TEXT("antwortet")) && !StartLock(Table).Contains(TEXT("frei")));

	Table.Link = TEXT("guest");
	TestTrue(TEXT("Several guests are counted without the host"), HostLink(Table) == TEXT("3 Gäste verbunden"));
	Table.Names = {TEXT("Rot"), TEXT("Blau"), FString(), FString()};
	TestTrue(TEXT("The first guest is named"), HostLink(Table) == TEXT("Erster Gast verbunden"));
	Table.Link = TEXT("lost");
	TestTrue(TEXT("A lost line is no open room"), HostLink(Table) == TEXT("Verbindung verloren"));
	Table.Link = TEXT("shared");
	TestTrue(TEXT("Without a guest only the Funnel is claimed"), HostLink(Table) == TEXT("Freigabe gestartet"));

	const TArray<FString> Earlier = {TEXT("Rot"), TEXT("Blau"), FString(), TEXT("Mond")};
	Table.Names = {TEXT("Rot"), TEXT("Blau"), TEXT("Mond")};
	Table.Players = 3;
	Table.Seat = 1;
	TestTrue(TEXT("A smaller room reports no arrival"), SeatNews(Earlier, Table).Contains(TEXT("3 Plätze")) && !SeatNews(Earlier, Table).Contains(TEXT("ist da")));
	Table.Seat = 2;
	TestTrue(TEXT("A smaller room names the new seat"), SeatNews(Earlier, Table).Contains(TEXT("Platz 3 · Grün")));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawLobbyUpdateTest, "Clawtillery.Lobby.Update",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawLobbyUpdateTest::RunTest(const FString& Parameters)
{
	const TCHAR* const New = TEXT("20261226-091222");
	const TCHAR* const Newer = TEXT("20261227-101500");
	double Clock = 100.;
	FClawUpdate Update;
	// Every answer comes a second later, so the short rest of a new step is over unless it is tested.
	const auto Answer = [&Update, &Clock](const TCHAR* Word, const TCHAR* Release)
	{
		const auto Net = MakeShared<FJsonObject>();
		Net->SetBoolField(TEXT("host"), false);
		Net->SetStringField(TEXT("update"), Word);
		Net->SetStringField(TEXT("localRelease"), TEXT("20261220-080000"));
		Net->SetStringField(TEXT("targetRelease"), Release);
		Net->SetNumberField(TEXT("updateBytes"), 1000.);
		Net->SetNumberField(TEXT("receivedBytes"), 5000.);
		Clock += 1.;
		return Update.Read(*Net, Clock);
	};
	const auto Press = [&Update, &Clock]() { return Update.Press(FClawUpdate(Update), Clock + .5); };
	const auto Sends = [&Update](const TCHAR* Word)
	{
		const TCHAR* Ask = Update.TakeAsk();
		return Ask && FCString::Strcmp(Ask, Word) == 0;
	};

	TestTrue(TEXT("An answer without the field is normal"), Update.Read(FJsonObject(), Clock) && Update.Step == FClawUpdate::None);
	TestFalse(TEXT("Nothing to confirm without an offer"), Press());
	TestFalse(TEXT("An unknown step is refused"), Answer(TEXT("Offer"), New));
	TestFalse(TEXT("An offer needs a valid release"), Answer(TEXT("offer"), TEXT("C:\\Spiel")));
	TestFalse(TEXT("A restart out of nowhere is refused"), Answer(TEXT("restart"), New));

	TestTrue(TEXT("The offer is taken, received bytes are limited"), Answer(TEXT("offer"), New) && Update.Got <= Update.Total);
	TestNull(TEXT("Nothing is sent without a press"), Update.TakeAsk());
	TestFalse(TEXT("A press right after the change does not count"), Update.Press(FClawUpdate(Update), Clock + .1));
	TestFalse(TEXT("A press on another screen does not count"), Update.Press(FClawUpdate(), Clock + .5));
	TestTrue(TEXT("One press asks for the download"), Press() && Sends(TEXT("download")));
	TestTrue(TEXT("The request is spent"), Answer(TEXT("offer"), New) && !Press() && !Update.TakeAsk());
	TestTrue(TEXT("A failed download may be tried again"), Answer(TEXT("loading"), New) && !Press() && Answer(TEXT("offer"), New) && Press());
	TestTrue(TEXT("Another release voids an unsent request"), Answer(TEXT("offer"), Newer) && !Update.TakeAsk());

	TestTrue(TEXT("A withdrawn request is not sent"), Answer(TEXT("ready"), New) && Press());
	Update.Withdraw();
	TestNull(TEXT("Nothing is left after the withdrawal"), Update.TakeAsk());
	TestTrue(TEXT("An unsent request allows no restart"), Press() && !Answer(TEXT("restart"), New));
	TestTrue(TEXT("The installation is asked for once"), Answer(TEXT("ready"), New) && Press() && Sends(TEXT("install")) && !Update.TakeAsk());
	Update.Withdraw();
	TestTrue(TEXT("A sent request stays valid while it is handled"), Answer(TEXT("ready"), New) && !Press());
	TestTrue(TEXT("The own request allows the restart"), Answer(TEXT("restart"), New) && Update.Step == FClawUpdate::Restart);

	Update = FClawUpdate();
	TestTrue(TEXT("The consent belongs to one release"), Answer(TEXT("ready"), New) && Press() && Sends(TEXT("install")) && !Answer(TEXT("restart"), Newer));
	return true;
}
#endif

void AClawController::ShowRoom()
{
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Room = Room; }
}

void AClawController::Flash(const TCHAR* Text)
{
	Room.Flash = Text;
	FlashUntil = FPlatformTime::Seconds() + ClawLobbyUi::FlashSeconds;
}

void AClawController::ClearNetNotice()
{
	auto* HUD = Cast<AClawHUD>(GetHUD());
	if (HUD && !NetNotice.IsEmpty() && HUD->Problem == NetNotice) { HUD->Problem.Empty(); }
	NetNotice.Empty();
}

void AClawController::BeginHostCheck()
{
	auto* HUD=Cast<AClawHUD>(GetHUD());
	if (!HUD) return;
	HUD->bHostReady=HUD->bHostPending=false;
	HUD->bHostChecking=true;
	HUD->HostStatus=CT_UI("Tailscale, HTTPS und Funnel werden gepr\u00FCft ...","Checking Tailscale, HTTPS and Funnel ...");
	if (HostCheck.IsValid() && !HostCheck.IsReady()) return;
	const FString Guard=FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime/ClawGuard.exe"));
	// The language is read here on the game thread, the worker only gets the finished texts.
	const TCHAR* const PipeText=CT_UI("Prüfkanal nicht verfügbar.","Check channel unavailable.");
	const TCHAR* const StartText=CT_UI("ClawGuard.exe konnte nicht gestartet werden.","ClawGuard.exe could not be started.");
	const TCHAR* const StopText=CT_UI("Prüfung abgebrochen. Tailscale prüfen und erneut versuchen.","Check aborted. Please check Tailscale and try again.");
	const TCHAR* const FailText=CT_UI("Prüfung fehlgeschlagen. Bitte Spielordner und ClawGuard.exe prüfen.","Check failed. Please check the game folder and ClawGuard.exe.");
	// No UObject access in the worker. Only --check can run before explicit confirmation.
	HostCheck=Async(EAsyncExecution::ThreadPool,[Guard,PipeText,StartText,StopText,FailText]() -> FString
	{
		void* ReadEnd=nullptr;
		void* WriteEnd=nullptr;
		if (!FPlatformProcess::CreatePipe(ReadEnd,WriteEnd)) return FString(PipeText);
		ON_SCOPE_EXIT { FPlatformProcess::ClosePipe(ReadEnd,WriteEnd); };
		FProcHandle CheckProcess=FPlatformProcess::CreateProc(*Guard,TEXT("--check"),false,true,true,nullptr,0,nullptr,WriteEnd);
		if (!CheckProcess.IsValid()) return FString(StartText);
		ON_SCOPE_EXIT { FPlatformProcess::CloseProc(CheckProcess); };
		const double Limit=FPlatformTime::Seconds()+20.;
		FString Message;
		while (FPlatformProcess::IsProcRunning(CheckProcess))
		{
			Message+=FPlatformProcess::ReadPipe(ReadEnd);
			if (Message.Len()>4096 || FPlatformTime::Seconds()>=Limit)
			{
				FPlatformProcess::TerminateProc(CheckProcess);
				return FString(StopText);
			}
			FPlatformProcess::Sleep(.025f);
		}
		Message+=FPlatformProcess::ReadPipe(ReadEnd);
		int32 ExitCode=-1;
		if (FPlatformProcess::GetProcReturnCode(CheckProcess,&ExitCode))
		{
			Message.TrimStartAndEndInline();
			if (ExitCode==0 && Message==TEXT("OK")) return FString();
			if (Message.RemoveFromStart(TEXT("FAIL "))) return Message.Left(160);
		}
		return FString(FailText);
	});
}

// The protection helper has a fixed German protocol. Keep it intact and
// translate its diagnostic only after checking the result on the game thread.
static FString ClawHostDiagnostic(const FString& Error)
{
	if (!ClawUi::English() || Error.IsEmpty()) return Error;
	static const struct { const TCHAR* Source; const TCHAR* English; } Messages[] = {
		{TEXT("Das Internetspiel konnte nicht sicher gestartet werden."),TEXT("Could not safely start online play.")},
		{TEXT("Schutzhelfer nicht unabhängig. Spiel direkt im Windows-Explorer starten."),TEXT("The protection helper needs to run independently. Launch the game directly in Windows Explorer.")},
		{TEXT("Shields Up konnte nicht wiederhergestellt werden. Bitte Tailscale prüfen."),TEXT("Could not restore Shields Up. Check Tailscale.")},
		{TEXT("Tailscale fehlt. Bitte auf dem Host installieren und anmelden."),TEXT("Install Tailscale on the host and sign in.")},
		{TEXT("Tailscale antwortet nicht."),TEXT("Tailscale is not responding.")},
		{TEXT("Tailscale in der Taskleiste verbinden und erneut versuchen."),TEXT("Connect Tailscale from the system tray and try again.")},
		{TEXT("Tailscale ist getrennt. In der Taskleiste verbinden und erneut prüfen."),TEXT("Tailscale is disconnected. Connect from the system tray and check again.")},
		{TEXT("Tailscale ist offline. Bitte Verbindung und Anmeldung prüfen."),TEXT("Tailscale is offline. Check your connection and sign-in.")},
		{TEXT("Tailscale hat keinen gültigen DNS-Namen. Bitte MagicDNS prüfen."),TEXT("Tailscale has no valid DNS name. Check MagicDNS.")},
		{TEXT("HTTPS ist in Tailscale nicht aktiviert."),TEXT("HTTPS is disabled in Tailscale.")},
		{TEXT("Funnel ist für dieses Gerät nicht freigegeben."),TEXT("Funnel is not enabled for this device.")},
		{TEXT("Der Funnel-Port ist für dieses Gerät nicht freigegeben."),TEXT("This device does not have permission to use this Funnel port.")},
		{TEXT("Eine bestehende Tailscale-Freigabe ist aktiv. Sie bleibt unverändert."),TEXT("An existing Tailscale share is active. It will be left unchanged.")},
		{TEXT("Schutzprüfung hat zu lange gedauert."),TEXT("The protection check timed out.")},
		{TEXT("Es läuft bereits ein Internetspiel."),TEXT("An online match is already running.")},
		{TEXT("Der Tailscale-Schutzhelfer kann hier nicht unabhängig laufen."),TEXT("The Tailscale protection helper cannot run independently here.")},
		{TEXT("Tailscale-Schutz konnte nicht sicher umgeschaltet werden."),TEXT("Could not safely change Tailscale protection.")},
	};
	for (const auto& Entry : Messages) if (Error==Entry.Source) return Entry.English;
	return Error;
}

bool AClawController::TickInvite()
{
	if (bProbe) { return false; }
	if (bAskHost)
	{
		auto* HUD=Cast<AClawHUD>(GetHUD());
		if (HUD && Pressed(EKeys::R)) { HUD->bHostKeep=!HUD->bHostKeep; }
		if (Pressed(EKeys::Escape)) { bAskHost=false; }
		else if (HUD && HostCheck.IsValid() && HostCheck.IsReady())
		{
			const FString Error=HostCheck.Consume();
			HUD->bHostChecking=false;
			HUD->bHostReady=Error.IsEmpty();
			// Answer of ClawGuard --check while the marker of an earlier room is still there.
			HUD->bHostPending=Error.StartsWith(TEXT("Schutz wird noch verwaltet"),ESearchCase::CaseSensitive);
			HUD->HostStatus=HUD->bHostReady?FString(CT_UI("Tailscale verbunden. HTTPS und Funnel f\u00FCr 8443 erlaubt. Noch keine Freigabe.","Tailscale connected. HTTPS and Funnel allowed for 8443. Nothing shared yet."))
				:HUD->bHostPending?FString(CT_UI("Shields Up ist nach dem letzten Raum noch nicht best\u00E4tigt.","Shields Up isn't confirmed yet after the last room.")):ClawHostDiagnostic(Error);
		}
		else if (Pressed(EKeys::F7)) BeginHostCheck();
		else if (HUD && HUD->bHostReady && Pressed(EKeys::Enter)) StartOnline(true,FString());
		return true;
	}
	if (Pressed(EKeys::F7))
	{
		ClearNetNotice();
		bAskHost = true;
		// Longer access is never carried over from an earlier room.
		if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->bHostKeep = false; }
		BeginHostCheck();
		return true;
	}
	if (Pressed(EKeys::F8))
	{
		JoinFromClipboard();
		return true;
	}
	return false;
}

void AClawController::JoinFromClipboard()
{
	FString Clip, Code;
	FPlatformApplicationMisc::ClipboardPaste(Clip);
	// The clipboard may hold anything private, so its content is never shown.
	switch (ClawLobbyUi::FindInvitation(Clip, Code))
	{
	case ClawLobbyUi::EClip::Good:
		StartOnline(false, Code);
		return;
	case ClawLobbyUi::EClip::Blank:
		NetNotice = CT_UI("In der Zwischenablage liegt kein Text. Kopiere zuerst den Code vom Gastgeber und dr\u00FCcke dann F8.", "There is no text on the clipboard. Copy the code from the host first, then press F8.");
		break;
	case ClawLobbyUi::EClip::Broken:
		NetNotice = CT_UI("Der Einladungscode ist unvollst\u00E4ndig. Kopiere den ganzen Code und dr\u00FCcke noch einmal F8.", "The invitation code is incomplete. Copy the whole code and press F8 again.");
		break;
	case ClawLobbyUi::EClip::Several:
		NetNotice = CT_UI("In der Zwischenablage liegen mehrere Einladungen. Kopiere nur die aktuelle und dr\u00FCcke dann F8.", "There are several invitations on the clipboard. Copy only the current one, then press F8.");
		break;
	default:
		NetNotice = CT_UI("In der Zwischenablage liegt keine g\u00FCltige Einladung. Kopiere den Code vom Gastgeber und dr\u00FCcke dann F8.", "There is no valid invitation on the clipboard. Copy the code from the host, then press F8.");
		break;
	}
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Problem = NetNotice; }
}

void AClawController::StartOnline(bool bAsHost, const FString& Code)
{
	// The offline settings and the user's configuration stay untouched.
	bAskHost = bSetupOpen = false;
	Story = 0;
	Seed = -1;
	NoticeUntil = 0.;
	ClearNetNotice();
	Room = FClawNet();
	Room.State = FClawNet::Opening;
	Rematch = FClawRematch();
	NetWish = nullptr;
	Room.bHost = bAsHost;
	if (bAsHost) { Room.Players = Draft.Value[FClawSetup::Players]; }
	ClawLobbyUi::Memo = ClawLobbyUi::FRoomMemo();
	ClawLobbyUi::Observe(Room);
	bOnline = true;
	bHosting = bAsHost;
	bNetStart = bNetControl = false;
	LeaveBy = UpdateQuitAt = 0.;
	JoinCode = Code;
	Invitation.Empty();
	ShowRoom();
	StartGame();
}

void AClawController::LeaveOnline(FString Why, bool bFarewell)
{
	if (bFarewell) { SayFarewell(); }
	// Cleared first, so that a failure below takes the ordinary offline path.
	bOnline = bHosting = bAskHost = bNetStart = bNetControl = false;
	LeaveBy = UpdateQuitAt = 0.;
	Rematch = FClawRematch();
	NetWish = nullptr;
	JoinCode.Empty();
	Invitation.Empty();
	Room = FClawNet();
	ShowRoom();
	const FClawSetup Kept = Draft;
	StartGame();
	OpenSetup(true);
	Draft = Kept;
	Draft.Row = FClawSetup::Map;
	Draft.bFresh = true;
	NetNotice = MoveTemp(Why);
	if (auto* HUD = Cast<AClawHUD>(GetHUD()))
	{
		HUD->bSetup = true;
		HUD->bAskHost = false;
		HUD->Setup = Draft;
		if (HUD->Problem.IsEmpty()) { HUD->Problem = NetNotice; }
	}
}

void AClawController::WriteNet(FJsonObject& Packet, FJsonObject& Init)
{
	const auto Net = MakeShared<FJsonObject>();
	Net->SetStringField(TEXT("role"), bHosting ? TEXT("host") : TEXT("join"));
	if (!bHosting) { Net->SetStringField(TEXT("code"), JoinCode); }
	else if (const auto* HUD = Cast<AClawHUD>(GetHUD()); HUD && HUD->bHostKeep) { Net->SetBoolField(TEXT("keep"), true); }
	JoinCode.Empty();
	Packet.SetObjectField(TEXT("net"), Net);
	Init.SetStringField(TEXT("level"), Draft.LevelKey());
	Init.SetStringField(TEXT("scheme"), Draft.SchemeKey());
	Init.SetNumberField(TEXT("bots"), 0);
	Init.SetNumberField(TEXT("cratesPerRound"), Draft.Value[FClawSetup::Crates]);
	// "Die Zeche" is up to the host. The draft already leaves it out on every other map.
	if (bHosting && Draft.Tide != EClawTide::Map) { Init.SetStringField(TEXT("tideRule"), ClawTideKey(Draft.Tide)); }
	if (bHosting && Draft.HasTavernBill()) { Init.SetBoolField(TEXT("tavernBill"), true); }
	if (bHosting && Draft.SkipsRareCrates()) { Init.SetBoolField(TEXT("rareCrates"), false); }
}

bool AClawController::TakeNet(const TSharedPtr<FJsonObject>& Frame)
{
	TSharedPtr<FJsonObject> Net;
	const TSharedPtr<FJsonObject>* Found = nullptr;
	if (Frame->TryGetObjectField(TEXT("net"), Found) && Found) { Net = *Found; }
	// The HUD keeps the frame, so the invitation must not stay in it.
	Frame->RemoveField(TEXT("net"));

	FString Key, Text, Display;
	if (Net.IsValid())
	{
		Net->TryGetStringField(TEXT("state"), Key);
		Net->TryGetStringField(TEXT("message"), Text);
		if (ClawUi::English()) Net->TryGetStringField(TEXT("messageText"), Display);
		if (Text.Contains(TEXT("CLAW1.")) || Display.Contains(TEXT("CLAW1."))) Display.Reset();
		Display = Display.Left(ClawLobbyUi::LongestMessage);
		Text = Text.Contains(TEXT("CLAW1.")) ? FString(CT_UI("Online-Meldung ausgeblendet.", "Online message hidden.")) : Text.Left(ClawLobbyUi::LongestMessage);
	}
	if (Display.IsEmpty()) Display=Text;
	if (Key == TEXT("error"))
	{
		UE_LOG(LogTemp, Warning, TEXT("Clawtillery: the online session ended with an error"));
		const bool bStarted = Room.State == FClawNet::Play || Room.State == FClawNet::Hold;
		LeaveOnline(Text.IsEmpty() ? FString(CT_UI("Die Online-Verbindung wurde beendet.", "The online connection has ended.")) : Display + ClawLobbyUi::WithAdvice(Text, bStarted).Mid(Text.Len()));
		return false;
	}
	FClawNet::EState Next = FClawNet::Off;
	if (Key == TEXT("opening")) { Next = FClawNet::Opening; }
	else if (Key == TEXT("lobby")) { Next = FClawNet::Lobby; }
	else if (Key == TEXT("play")) { Next = FClawNet::Play; }
	else if (Key == TEXT("hold")) { Next = FClawNet::Hold; }
	if (Next == FClawNet::Off)
	{
		Fail(CT_UI("Der Online-Dienst liefert keine g\u00FCltigen Daten.", "The online service isn't sending valid data."));
		return false;
	}
	// Only a guest that is still joining can be offered another version.
	if (bHosting || Next != FClawNet::Opening) { Room.Update = FClawUpdate(); }
	else if (!Room.Update.Read(*Net, FPlatformTime::Seconds()))
	{
		LeaveOnline(CT_UI("Die Angaben zum Update waren ungültig. Der Beitritt wurde abgebrochen.", "The update details were invalid. Joining was canceled."));
		return false;
	}
	else if (Room.Update.Step == FClawUpdate::Restart)
	{
		// The helper already waits for the end of this process. From here on no key and no packet counts.
		Room.bAskLeave = false;
		Room.Flash.Empty();
		LeaveBy = 0.;
		UpdateQuitAt = FPlatformTime::Seconds() + ClawLobbyUi::UpdateQuitDelay;
	}

	const FClawNet::EState Before = Room.State;
	const bool bWasCut = ClawLobbyUi::LineCut(Room);
	// Only a rematch leads from a match back to the lobby.
	if (Next == FClawNet::Lobby && (Room.State == FClawNet::Play || Room.State == FClawNet::Hold)) { ReturnToLobby(); }
	Rematch = FClawRematch();
	Net->TryGetBoolField(TEXT("over"), Rematch.bOver);
	Net->TryGetBoolField(TEXT("open"), Rematch.bOpen);
	Net->TryGetBoolField(TEXT("kept"), Rematch.bKept);
	Net->TryGetBoolField(TEXT("asked"), Rematch.bAsked);
	Net->TryGetBoolField(TEXT("agree"), Rematch.bAgree);
	Net->TryGetNumberField(TEXT("rounds"), Rematch.Rounds);
	ClawLobbyUi::Memo.bTidePoints = false;
	Net->TryGetBoolField(TEXT("tidePoints"), ClawLobbyUi::Memo.bTidePoints);
	ClawLobbyUi::Memo.bTideByMap = false;
	Net->TryGetBoolField(TEXT("tideAuto"), ClawLobbyUi::Memo.bTideByMap);
	ClawLobbyUi::Memo.bTavernBill = false;
	Net->TryGetBoolField(TEXT("tavernBill"), ClawLobbyUi::Memo.bTavernBill);
	bool bRoomRareCrates = true;
	Net->TryGetBoolField(TEXT("rareCrates"), bRoomRareCrates);
	ClawLobbyUi::Memo.bPlainCrates = !bRoomRareCrates;
	Room.State = Next;
	Room.Message = Text;
	Room.MessageText = Display;
	Room.Link.Reset();
	Net->TryGetStringField(TEXT("link"), Room.Link);
	Room.Left = 0;
	Net->TryGetNumberField(TEXT("left"), Room.Left);
	Room.CompactSeats = 0;
	Net->TryGetNumberField(TEXT("compact"), Room.CompactSeats);
	Room.Seat = INDEX_NONE;
	Net->TryGetNumberField(TEXT("seat"), Room.Seat);
	int32 Total = 0;
	if (Net->TryGetNumberField(TEXT("players"), Total) && Total > 0) { Room.Players = FMath::Min(Total, ClawLobbyUi::MostSeats); }
	const bool bWasReady = Room.bReady;
	Room.bReady = Room.bMine = Room.bDelivering = Room.bSending = false;
	Net->TryGetBoolField(TEXT("delivering"), Room.bDelivering);
	Net->TryGetBoolField(TEXT("sending"), Room.bSending);
	Net->TryGetBoolField(TEXT("ready"), Room.bReady);
	if (Next == FClawNet::Lobby && Room.bReady != bWasReady) { Room.Flash.Empty(); }
	Net->TryGetBoolField(TEXT("mine"), Room.bMine);
	Room.bMine = Room.bMine && Next == FClawNet::Play;
	const TArray<FString> Earlier = MoveTemp(Room.Names);
	Room.Names.Reset();
	const TArray<TSharedPtr<FJsonValue>>* List = nullptr;
	if (Net->TryGetArrayField(TEXT("names"), List) && List)
	{
		for (const TSharedPtr<FJsonValue>& Value : *List)
		{
			if (Room.Names.Num() >= ClawLobbyUi::MostSeats) { break; }
			FString Given;
			if (Value.IsValid()) { Value->TryGetString(Given); }
			Room.Names.Add(Given.Left(ClawLobbyUi::LongestName));
		}
	}
	ClawLobbyUi::Observe(Room);
	if (Before == FClawNet::Lobby && Next == FClawNet::Lobby)
	{
		// After an interruption the room may have changed at several seats, so the own seat comes first.
		const FString News = bWasCut && !ClawLobbyUi::LineCut(Room)
			? CT_FMT("Verbindung wieder da. Du hast Platz %d.", "Connection restored. You're in seat %d.", Room.Seat + 1)
			: ClawLobbyUi::SeatNews(Earlier, Room);
		if (!News.IsEmpty()) { Flash(*News); }
	}
	else if (Before == FClawNet::Lobby) { Room.Flash.Empty(); }
	else if (Before == FClawNet::Hold && Next == FClawNet::Play) { Flash(CT_UI("Weiter geht es. Gehaltene Tasten bitte neu dr\u00FCcken.", "The match continues. Please press any held keys again.")); }
	Invitation.Empty();
	if (bHosting && Next == FClawNet::Lobby) { Net->TryGetStringField(TEXT("code"), Invitation); }
	// A start that was not sent yet is void once the room has changed.
	bNetStart = bNetStart && Next == FClawNet::Lobby && Room.bReady;
	return Next == FClawNet::Play;
}

void AClawController::ReleaseKeys()
{
	Events.Reset();
	Held.Reset();
	const auto Release = MakeShared<FJsonObject>();
	Release->SetBoolField(TEXT("clear"), true);
	Events.Add(MakeShared<FJsonValueObject>(Release));
}

// True while the only thing left to do is closing the game or leaving the room.
bool AClawController::TickUpdateExit()
{
	const double Now = FPlatformTime::Seconds();
	if (UpdateQuitAt > 0.)
	{
		ShowRoom();
		if (Now >= UpdateQuitAt)
		{
			// Once. EndPlay() says farewell to the own host process and cleans up as usual.
			UpdateQuitAt = TNumericLimits<double>::Max();
			UKismetSystemLibrary::QuitGame(this, this, EQuitPreference::Quit, false);
		}
		return true;
	}
	if (LeaveBy <= 0.) { return false; }
	// The missing answer has just arrived without a restart, or it takes too long.
	if (!bBusy || Now >= LeaveBy) { LeaveOnline(FString()); }
	else { ShowRoom(); }
	return true;
}

bool AClawController::TickRoomKeys()
{
	const bool bEnter = Pressed(EKeys::Enter);
	const bool bEscape = Pressed(EKeys::Escape);
	if (Room.bAskLeave)
	{
		if (bEscape) { Room.bAskLeave = false; }
		else if (bEnter && bBusy && Room.Update.Step == FClawUpdate::Ready && Room.Update.Ask == FClawUpdate::Sent)
		{
			// The answer on its way may already have started the installation, so it decides: see TickUpdateExit().
			Room.bAskLeave = false;
			LeaveBy = FPlatformTime::Seconds() + ClawLobbyUi::LeaveLimit;
			Flash(CT_UI("Der Beitritt wird beendet ...", "Canceling the join ..."));
		}
		else if (bEnter) { LeaveOnline(FString()); }
		return true;
	}
	int32& TrimAsk = ClawLobbyUi::Memo.TrimAsk;
	if (TrimAsk > 0 && Room.State == FClawNet::Lobby)
	{
		// The question stays when somebody comes or goes, so that its Enter never starts a match instead.
		if (bEnter && TrimAsk == Room.CompactSeats)
		{
			NetWish = TrimAsk == 2 ? TEXT("trim2") : TEXT("trim3");
			Flash(CT_UI("Plätze werden neu verteilt ...", "Reassigning seats ..."));
		}
		if (bEnter || bEscape) { TrimAsk = 0; }
		return true;
	}
	// On the own turn Escape still closes the arsenal and the overview first.
	const bool bInMenu = Room.bMine && (bMenuOpen || bMapOpen);
	if (Pressed(EKeys::F10) || Pressed(EKeys::End) || ((bEscape || Pressed(EKeys::MiddleMouseButton)) && !bInMenu))
	{
		Room.bAskLeave = true;
		Room.Update.Withdraw();
		if (bNetStart)
		{
			bNetStart = false;
			Room.Flash.Empty();
		}
		return true;
	}
	if (Room.Update.Step != FClawUpdate::None)
	{
		// The HUD still holds what the player last saw. An answer from this very tick is not on screen yet.
		const auto* HUD = Cast<AClawHUD>(GetHUD());
		if (HUD && Pressed(EKeys::U)) { Room.Update.Press(HUD->Room.Update, FPlatformTime::Seconds()); }
		return false;
	}
	TickRematch();
	if (Room.State != FClawNet::Lobby) { return false; }
	if (!bHosting)
	{
		if (bEnter) { Flash(CT_UI("Nur der Gastgeber kann das Match starten.", "Only the host can start the match.")); }
		else if (Pressed(EKeys::F9)) { Flash(CT_UI("Nur der Gastgeber kann die Einladung kopieren.", "Only the host can copy the invitation.")); }
		return false;
	}
	if (Pressed(EKeys::F9))
	{
		if (Invitation.IsEmpty()) { Flash(CT_UI("Die Einladung ist noch nicht bereit.", "The invitation isn't ready yet.")); }
		else
		{
			if (ClawLobbyUi::CopyInvitation(Invitation))
			{
				ClawLobbyUi::Memo.bCopied = true;
				Flash(CT_UI("Einladung kopiert. Gib sie nur an deine Mitspieler weiter.", "Invitation copied. Share it only with your fellow players."));
			}
			else
				Flash(CT_UI("Kopieren fehlgeschlagen. Bitte erneut versuchen, bevor du etwas einf\u00FCgst.", "Copy failed. Please try again before you paste anything."));
		}
	}
	else if (Pressed(EKeys::R) && (Room.CompactSeats == 2 || Room.CompactSeats == 3))
	{
		TrimAsk = Room.CompactSeats;
	}
	else if (bEnter)
	{
		bNetStart = Room.bReady;
		if (Room.bReady) { Flash(CT_UI("Das Match wird gestartet ...", "Starting the match ...")); }
		else { Flash(*ClawLobbyUi::StartLock(Room)); }
	}
	return false;
}

void AClawController::TickOnline(float DeltaSeconds)
{
	if (bBusy) { Receive(); }
	if (bOnline && TickUpdateExit()) { return; }
	// A failure or a confirmed exit has already returned to the offline setup.
	const bool bConsumed = bOnline && TickRoomKeys();
	if (!bOnline) { return; }
	if (bReady && Stage) { Stage->Glide(DeltaSeconds); }
	TickNotice();
	const double Now = FPlatformTime::Seconds();
	if (Now >= FlashUntil) { Room.Flash.Empty(); }

	const bool bPlay = Room.State == FClawNet::Play;
	bFocused = !FSlateApplication::IsInitialized() || FSlateApplication::Get().IsActive();
	const bool bControl = bPlay && Room.bMine && bFocused && !bConsumed && !Room.bAskLeave;
	if (bControl != bNetControl)
	{
		// Both directions start without held keys. The match itself is never paused from here.
		bNetControl = bControl;
		ReleaseKeys();
	}
	else if (bControl) { CaptureKeys(); }
	if (ClawLobbyUi::WatchWheel(Room, bFocused, bConsumed || bMouseKeys) && Events.Num() < 48)
	{
		// A wheel notch captured while watching must never become an arsenal or aiming input on a turn change.
		// Watch has a visible pointer. Its menu delivers wheel notches through Pressed() as well.
		const int32 Wheel = int32(Pressed(EKeys::MouseScrollUp)) - int32(Pressed(EKeys::MouseScrollDown));
		if (Wheel)
		{
			const auto Event = MakeShared<FJsonObject>();
			Event->SetNumberField(TEXT("watchWheel"), Wheel);
			Events.Add(MakeShared<FJsonValueObject>(Event));
		}
	}
	// During a reconnect Online.hearing still measures the current line.
	// No new dialogue is sent on hold. Let the line finish with its own deadline.
	ShowRoom();

	Accumulator = bPlay ? FMath::Min(Accumulator + double(DeltaSeconds), 8. / 60.) : 0.;
	if (bBusy) { return; }
	const int32 Steps = static_cast<int32>(FMath::FloorToInt(Accumulator * 60. + 1.e-6));
	const bool bPoll = !bPlay && Now - SentAt >= ClawLobbyUi::PollSeconds;
	if (Steps == 0 && Events.IsEmpty() && !bNetStart && !NetWish && !bPoll) { return; }
	Accumulator = FMath::Max(0., Accumulator - Steps / 60.);
	if (Stage) { Stage->Expect(Steps); }
	Send(Steps, false);
}

float AClawHUD::KeyChip(const FString& Key, const FString& Action, float X, float Y)
{
	using namespace ClawLobbyUi;
	const float Size = 26.f, KeyW = TextWidth(Key, Size) + 18.f;
	Fill(DeepTeal, X, Y, KeyW, 34.f);
	Label(Key, X + 9.f, Y + 4.f, Size, Gold);
	Label(Action, X + KeyW + 10.f, Y + 4.f, Size, Cream);
	return X + KeyW + TextWidth(Action, Size) + 44.f;
}

void AClawHUD::DrawInvite(float X, float Y, float W)
{
	using namespace ClawLobbyUi;
	const float Width=(W-12.f)*.5f;
	for (int32 i=0;i<2;++i)
	{
		const float L=X+i*(Width+12.f);
		const FLinearColor Highlight=i?Srgb(140,193,248):Teal;
		Fill(Srgb(17,34,58),L,Y,Width,104.f);
		Fill(Highlight,L,Y,Width,4.f);
		Badge(i ? EClawIcon::Invite : EClawIcon::Globe,L+48.f,Y+54.f,60.f);
		Label(i ? CT_UI("Beitreten", "Join") : CT_UI("Raum hosten", "Host a room"),L+88.f,Y+16.f,34.f,Cream,0.f,Width-176.f);
		Label(i ? FString(CT_UI("Code aus Zwischenablage", "Code from clipboard")) : CT_FMT("Online f\u00FCr %d Spieler", "Online for %d players", Setup.Value[FClawSetup::Players]),L+88.f,Y+59.f,26.f,Highlight,0.f,Width-104.f);
		Fill(Highlight,L+Width-73.f,Y+17.f,56.f,34.f);
		Label(i ? TEXT("F8") : TEXT("F7"),L+Width-45.f,Y+21.f,26.f,Solid,.5f);
		Button(i ? EKeys::F8 : EKeys::F7,L,Y,Width,104.f);
	}
}

void AClawHUD::DrawAskHost()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Host);
	const int32 Seats = Setup.Value[FClawSetup::Players];
	const FLinearColor Danger = Srgb(70, 20, 34);
	const float W = 1320.f, H = 876.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f, KeyY = Y + 790.f;
	const float L = X + 48.f, InW = W - 96.f, BodyX = L + 100.f, BodyW = InW - 128.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};
	const auto Tile = [this, Y](EClawIcon Icon, const FString& Words, float PX, float TileW)
	{
		Fill(Slot, PX, Y + 160.f, TileW, 68.f);
		Fill(Teal, PX, Y + 225.f, TileW, 3.f);
		Badge(Icon, PX + 40.f, Y + 192.f, 54.f);
		Label(Words, PX + 76.f, Y + 178.f, 27.f, Cream, 0.f, TileW - 90.f);
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 124.f);
	Fill(Gold, X + 8.f, Y + 132.f, W - 16.f, 4.f);
	Disc(X + 96.f, Y + 70.f, 50.f, Solid);
	Ring(X + 96.f, Y + 70.f, 50.f, Gold, 4.f);
	Badge(EClawIcon::Globe, X + 96.f, Y + 70.f, 72.f);
	Label(CT_UI("Online hosten?", "Host online?"), X + 168.f, Y + 38.f, 62.f, Gold, 0.f, W - 328.f);
	Kitty(0, 0, 0, 0, X + W - 88.f, Y + 70.f, 104.f);

	Tile(EClawIcon::Map, Setup.Text(FClawSetup::Map), L, 330.f);
	Tile(EClawIcon::Rules, Setup.Text(FClawSetup::Rules), L + 344.f, 330.f);
	Tile(EClawIcon::People, CT_FMT("%d Spieler", "%d players", Seats), L + 688.f, 232.f);
	Tile(EClawIcon::Cat, CatsText(Setup.Value[FClawSetup::Cats]), L + 934.f, 290.f);

	const FLinearColor StateColor = bHostChecking ? Gold : bHostReady ? Teal : Alarm;
	Fill(Slot,L,Y+246.f,InW,130.f);
	Fill(StateColor,L,Y+246.f,8.f,130.f);
	Badge(bHostChecking ? EClawIcon::Clock : bHostReady ? EClawIcon::Globe : EClawIcon::Warning,L+52.f,Y+311.f,64.f);
	Label(HostStatus,BodyX,Y+260.f,30.f,StateColor,0.f,BodyW);
	// The guard repairs the protection at every start of the simulation, see recoverShields in Host.cjs.
	Paragraph(bHostPending
		? CT_UI("Kurz nach dem Schlie\u00DFen ist das normal. Sonst Tailscale verbinden und ein Match oder das Spiel neu starten, dann pr\u00FCft Clawtillery den Schutz erneut.",
			"This is normal shortly after closing a room. Otherwise connect Tailscale and restart a match or the game, then Clawtillery checks the protection again.")
		: CT_UI("Nur der Host braucht Tailscale. Anmelden, HTTPS und Funnel f\u00FCr diesen PC freigeben. Danach Raum \u00F6ffnen und den Code privat teilen. G\u00E4ste kopieren ihn und klicken auf Beitreten.",
			"Only the host needs Tailscale. Sign in and allow HTTPS and Funnel for this PC. Then open the room and share the code privately. Guests copy it and click Join."),
		BodyX,Y+301.f,BodyW,25.f,Cream);

	Fill(Danger,L,Y+390.f,InW,136.f);
	Fill(Alarm,L,Y+390.f,8.f,136.f);
	Badge(EClawIcon::Shield,L+52.f,Y+457.f,64.f);
	Paragraph(CT_UI("Solange der Raum offen ist, wird Shields Up in Tailscale f\u00FCr den ganzen Computer ausgeschaltet. Ger\u00E4te in deinem Tailnet k\u00F6nnen dann auch andere Dienste dieses Computers erreichen.",
		"While the room is open, Shields Up in Tailscale is turned off for the whole computer. Devices in your tailnet can then reach other services on this computer too."),
		BodyX,Y+403.f,BodyW,27.f,Cream);

	Fill(Danger,L,Y+540.f,InW,136.f);
	Fill(Alarm,L,Y+540.f,8.f,136.f);
	Badge(EClawIcon::Warning,L+52.f,Y+608.f,64.f);
	Paragraph(CT_UI("Funnel ver\u00F6ffentlicht den Raum im Internet auf Port 8443. Zum Mitspielen ist der private Code n\u00F6tig. Beim Schlie\u00DFen beendet das Spiel die Freigabe und schaltet Shields Up wieder ein.",
		"Funnel publishes the room on the internet on port 8443. Joining requires the private code. When the room closes, the game stops sharing and turns Shields Up back on."),
		BodyX,Y+553.f,BodyW,27.f,Cream);

	// Off by default. Two minutes are KEEP in runtime/Room.cjs.
	const FLinearColor KeepTint = bHostKeep ? Gold : Muted;
	Fill(Slot,L,Y+690.f,InW,84.f);
	Fill(KeepTint,L,Y+690.f,8.f,84.f);
	Fill(KeepTint,L+32.f,Y+712.f,40.f,40.f);
	Fill(Solid,L+35.f,Y+715.f,34.f,34.f);
	if (bHostKeep) { Fill(Gold,L+42.f,Y+722.f,20.f,20.f); }
	KeyChip(TEXT("R"),CT_UI("Nach dem Match bis zu zwei Minuten f\u00FCr Revanche offen halten","Keep open up to two minutes after the match for a rematch"),BodyX,Y+697.f);
	Label(CT_UI("Nur f\u00FCr diesen Raum. So lange bleibt er \u00F6ffentlich erreichbar und Shields Up ausgeschaltet.","This room only. It stays publicly reachable that long, and Shields Up stays off."),BodyX,Y+738.f,23.f,Muted,0.f,BodyW-96.f);
	Label(bHostKeep ? CT_UI("An", "On") : CT_UI("Aus", "Off"),L+InW-28.f,Y+712.f,34.f,KeepTint,1.f);
	Button(EKeys::R,L,Y+690.f,InW,84.f);

	float NextX=L;
	if (bHostReady)
		NextX=Plate(EClawIcon::Play,EKeys::Enter,TEXT("Enter"),CT_UI("Raum \u00F6ffnen","Open room"),NextX,KeyY,Gold);
	else
	{
		Fill(Slot,L,KeyY,320.f,60.f);
		Badge(EClawIcon::Lock,L+36.f,KeyY+30.f,46.f);
		Label(CT_UI("Raum \u00F6ffnen","Open room"),L+70.f,KeyY+15.f,27.f,Muted);
		NextX=L+340.f;
	}
	if (!bHostChecking)
		NextX=Plate(EClawIcon::Restart,EKeys::F7,TEXT("F7"),CT_UI("Erneut pr\u00FCfen","Check again"),NextX,KeyY,Teal);
	Plate(EClawIcon::Back,EKeys::Escape,TEXT("Esc"),CT_UI("Abbrechen","Cancel"),L+InW-300.f,KeyY,Muted);
}

void AClawHUD::DrawAskLeave()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Leave);
	const bool bMatch = Room.State == FClawNet::Play || Room.State == FClawNet::Hold;
	const bool bDone = bMatch && bOver && Frame.IsValid();
	// The host confirms a smaller room in the same dialog. Its own layer keeps a double click from answering.
	const int32 Trim = Room.bAskLeave ? 0 : Memo.TrimAsk;
	const bool bTrimFits = Trim == Room.CompactSeats;
	// Any player who leaves a running match ends it for the whole room.
	const bool bEndsAll = Trim == 0 && !bDone && (Room.bHost || bMatch);
	FString Outcome;
	if (Trim > 0 && bTrimFits) { Outcome = CT_UI("Freie Plätze entfallen, Platz und Farbe können wechseln. Danach sagen alle Gäste mit F5 neu zu.", "Free seats are removed, seats and colors may change. All guests then confirm again with F5."); }
	else if (Trim > 0) { Outcome = CT_UI("Die Besetzung hat sich gerade geändert. Es wird nichts verkleinert.", "The players in the room have just changed. Nothing will be shrunk."); }
	else if (bDone && RematchOf(*this).bKept) { Outcome = CT_UI("Der Raum schließt dann sofort für alle. Eine Revanche mit diesem Code ist nicht mehr möglich.", "The room will close for everyone right away. A rematch with this code won't be possible anymore."); }
	else if (bDone && Room.bSending) { Outcome = CT_UI("Das Ergebnis wird noch an deine Mitspieler \u00FCbertragen. Warte am besten einen Moment.", "The result is still being sent to the other players. It's best to wait a moment."); }
	else if (bDone) { Outcome = CT_UI("Das Match ist vorbei. Du kommst zur\u00FCck ins Men\u00FC.", "The match is over. You'll return to the menu."); }
	else if (bMatch) { Outcome = CT_UI("Die laufende Partie endet dann f\u00FCr alle. Ein erneuter Beitritt ist nicht m\u00F6glich.", "The current match will end for everyone. You won't be able to rejoin."); }
	else if (Room.bHost) { Outcome = CT_UI("Du bist Gastgeber. Der Raum schlie\u00DFt dann f\u00FCr alle Mitspieler.", "You're the host. The room will close for all players."); }
	else if (Room.State == FClawNet::Lobby) { Outcome = CT_UI("Dein Platz wird frei. Mit derselben Einladung kannst du zur\u00FCckkommen, solange der Raum offen ist und ein Platz frei bleibt.", "Your seat will be freed. You can come back with the same invitation while the room is open and a seat is free."); }
	else if (Room.Update.Step == FClawUpdate::Ready && Room.Update.Ask == FClawUpdate::Sent)
	{
		Outcome = CT_UI("Die Installation ist schon angefordert. Hat sie bereits begonnen, schlie\u00DFt sich das Spiel trotzdem.", "The installation has already been requested. If it has started, the game will close anyway.");
	}
	else if (Room.Update.Step != FClawUpdate::None) { Outcome = CT_UI("Beitritt und Update werden abgebrochen. Du beh\u00E4ltst deine bisherige Version und kommst zur\u00FCck ins Men\u00FC.", "Joining and the update will be canceled. You keep your current version and return to the menu."); }
	else { Outcome = CT_UI("Der Beitritt wird abgebrochen. Du kommst zur\u00FCck ins Men\u00FC.", "Joining will be canceled. You'll return to the menu."); }
	const FLinearColor Accent = bEndsAll ? Alarm : Gold;
	const FLinearColor Banner = bEndsAll ? Srgb(104, 24, 40) : DeepTeal;
	const float W = 1080.f, H = 334.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Accent);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(Banner, X + 8.f, Y + 8.f, W - 16.f, 112.f);
	Fill(Accent, X + 8.f, Y + 120.f, W - 16.f, 4.f);
	Disc(X + 92.f, Y + 64.f, 46.f, Solid);
	Ring(X + 92.f, Y + 64.f, 46.f, Accent, 4.f);
	Badge(Trim > 0 ? EClawIcon::People : EClawIcon::Exit, X + 92.f, Y + 64.f, 68.f);
	Label(Trim > 0 ? CT_FMT("Auf %d Plätze verkleinern?", "Shrink to %d seats?", Trim) : FString(CT_UI("Raum verlassen?", "Leave room?")), X + 160.f, Y + 35.f, 56.f, Cream, 0.f, W - 312.f);
	Kitty(0, 0, 0, 0, X + W - 84.f, Y + 64.f, 94.f);

	Fill(bEndsAll ? Srgb(70, 20, 34) : Slot, L, Y + 144.f, InW, 80.f);
	Fill(Accent, L, Y + 144.f, 8.f, 80.f);
	Badge(bEndsAll ? EClawIcon::Warning : Trim > 0 ? EClawIcon::Teams : EClawIcon::Home, L + 48.f, Y + 184.f, 58.f);
	const float OutcomeW = InW - 112.f;
	Paragraph(Outcome, L + 88.f, Y + (TextWidth(Outcome, 28.f) <= OutcomeW ? 170.f : 151.f), OutcomeW, 28.f, Cream);

	float NextX = L;
	if (Trim == 0) { NextX = Plate(EClawIcon::Exit, EKeys::Enter, TEXT("Enter"), CT_UI("Verlassen", "Leave"), L, Y + 248.f, Accent); }
	else if (bTrimFits) { NextX = Plate(EClawIcon::People, EKeys::Enter, TEXT("Enter"), CT_UI("Verkleinern", "Shrink"), L, Y + 248.f, Accent); }
	Plate(EClawIcon::Back, EKeys::Escape, TEXT("Esc"), Trim > 0 ? CT_UI("Abbrechen", "Cancel") : CT_UI("Hierbleiben", "Stay here"), NextX, Y + 248.f, Teal);
}

void AClawHUD::DrawAskQuit()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Quit);
	const float W = 1080.f, H = 334.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 112.f);
	Fill(Gold, X + 8.f, Y + 120.f, W - 16.f, 4.f);
	Disc(X + 92.f, Y + 64.f, 46.f, Solid);
	Ring(X + 92.f, Y + 64.f, 46.f, Gold, 4.f);
	Badge(EClawIcon::Exit, X + 92.f, Y + 64.f, 68.f);
	Label(CT_UI("Spiel beenden?", "Quit game?"), X + 160.f, Y + 35.f, 56.f, Cream, 0.f, W - 312.f);
	Kitty(0, 0, 0, 0, X + W - 84.f, Y + 64.f, 94.f);

	Fill(Slot, L, Y + 144.f, InW, 80.f);
	Fill(Gold, L, Y + 144.f, 8.f, 80.f);
	Badge(EClawIcon::Warning, L + 48.f, Y + 184.f, 58.f);
	Label(CT_UI("Clawtillery wird geschlossen. Ein angehaltenes Match geht verloren.", "Clawtillery will close. A paused match will be lost."), L + 88.f, Y + 170.f, 28.f, Cream, 0.f, InW - 112.f);

	const float NextX = Plate(EClawIcon::Exit, EKeys::Enter, TEXT("Enter"), CT_UI("Spiel beenden", "Quit game"), L, Y + 248.f, Gold);
	Plate(EClawIcon::Back, EKeys::Escape, TEXT("Esc"), CT_UI("Abbrechen", "Cancel"), NextX, Y + 248.f, Teal);
}

// Replaces the room card while the versions differ. The backdrop comes from DrawLobby().
void AClawHUD::DrawUpdate()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Update);
	struct FStepText
	{
		const TCHAR* Title;
		const TCHAR* News; // only while the room sends no message
		EClawIcon Icon;
	};
	const FStepText Texts[] = { // in the order of FClawUpdate::EStep, not static because of the live language
		{TEXT(""), TEXT(""), EClawIcon::Globe},
		{CT_UI("Version wird geprüft", "Checking version"),
			CT_UI("Die passende Version wird gesucht ...", "Looking for the matching version ..."), EClawIcon::Globe},
		{CT_UI("Passende Version nötig", "Matching version needed"),
			CT_UI("Der Gastgeber spielt mit einer anderen Version. Zum Mitspielen brauchst du dieselbe.", "The host is playing a different version. You need the same one to join."), EClawIcon::Globe},
		{CT_UI("Version wird geladen", "Downloading version"),
			CT_UI("Du kannst jederzeit abbrechen. An deinem Spiel ändert sich dabei nichts.", "You can cancel at any time. Your game won't be changed."), EClawIcon::Clock},
		{CT_UI("Bereit zur Installation", "Ready to install"),
			CT_UI("Installiert wird erst, wenn du es bestätigst. Clawtillery schließt sich dann.", "Nothing is installed until you confirm. Clawtillery will then close."), EClawIcon::Save},
		{CT_UI("Clawtillery wird geschlossen", "Closing Clawtillery"),
			CT_UI("Die Installation läuft danach von selbst weiter. Bitte den Spielordner nicht verschieben.", "The installation then continues on its own. Please don't move the game folder."), EClawIcon::Restart}
	};
	static_assert(UE_ARRAY_COUNT(Texts) == FClawUpdate::Restart + 1, "One text per step");
	struct FPromise
	{
		EClawIcon Icon;
		const TCHAR* Words;
	};
	const FPromise Promises[] = {
		{EClawIcon::Shield, CT_UI("Dein Profil mit Teams und Einstellungen bleibt erhalten.", "Your profile with teams and settings is kept.")},
		{EClawIcon::Save, CT_UI("Die bisherige Version wird vorher gesichert.", "Your current version is backed up first.")},
		{EClawIcon::Invite, CT_UI("Nach dem Neustart mit derselben Einladung wieder beitreten: Code kopieren, dann F8.", "After the restart, rejoin with the same invitation: copy the code, then press F8.")}
	};

	const FClawUpdate& Offer = Room.Update;
	const FStepText& Shown = Texts[Offer.Step];
	const bool bLoading = Offer.Step == FClawUpdate::Loading, bClosing = Offer.Step == FClawUpdate::Restart;
	const bool bWhole = Offer.Step == FClawUpdate::Ready || bClosing;
	const float W = 1320.f, H = 766.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f, BodyX = L + 92.f, BodyW = InW - 116.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
	};
	const auto Version = [this, Y](const TCHAR* Whose, const FString& Release, const TCHAR* Note, float PX, float CardW, const FLinearColor& Rim)
	{
		Fill(Slot, PX, Y + 156.f, CardW, 112.f);
		Fill(Rim, PX, Y + 156.f, CardW, 4.f);
		Label(Whose, PX + 24.f, Y + 170.f, 24.f, Rim, 0.f, CardW - 48.f);
		Label(Release.IsEmpty() ? FString(CT_UI("Noch unbekannt", "Not known yet")) : Release, PX + 24.f, Y + 196.f, 36.f, Cream, 0.f, CardW - 48.f);
		if (Release.IsEmpty()) { return; }
		// Day first in German, year first in English, where 03.04. could be read either way.
		const FString Day = Release.Mid(6, 2), Month = Release.Mid(4, 2), Year = Release.Left(4);
		const bool bEnglish = ClawUi::English();
		Label(CT_FMT("Stand %s.%s.%s%s", "Build %s-%s-%s%s", bEnglish ? *Year : *Day, *Month, bEnglish ? *Day : *Year, Note),
			PX + 24.f, Y + 236.f, 22.f, Muted, 0.f, CardW - 48.f);
	};

	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 124.f);
	Fill(Gold, X + 8.f, Y + 132.f, W - 16.f, 4.f);
	Disc(X + 96.f, Y + 70.f, 50.f, Solid);
	Ring(X + 96.f, Y + 70.f, 50.f, Gold, 4.f);
	Badge(Shown.Icon, X + 96.f, Y + 70.f, 72.f);
	Label(Shown.Title, X + 168.f, Y + 38.f, 62.f, Gold, 0.f, W - 328.f);
	Kitty(0, 0, 0, 0, X + W - 88.f, Y + 70.f, 104.f);

	const float CardW = (InW - 88.f) * .5f;
	const bool bOlder = !Offer.Local.IsEmpty() && !Offer.Target.IsEmpty() && Offer.Target < Offer.Local;
	Version(CT_UI("Deine Version", "Your version"), Offer.Local, TEXT(""), L, CardW, Muted);
	Badge(EClawIcon::Play, L + InW * .5f, Y + 212.f, 56.f);
	Version(CT_UI("Version vom Gastgeber", "Host's version"), Offer.Target, bOlder ? CT_UI(" · älter als deine", " · older than yours") : TEXT(""), L + InW - CardW, CardW, Gold);

	FString Amount;
	if (bWhole) { Amount = Offer.Total > 0. ? FString(CT_UI("Vollständig geladen, ", "Fully downloaded, ")) + AboutMegabytes(Offer.Total) : FString(CT_UI("Vollständig geladen", "Fully downloaded")); }
	else if (Offer.Total <= 0.) { Amount = bLoading ? CT_UI("Wird geladen ...", "Downloading ...") : CT_UI("Die Größe wird ermittelt ...", "Checking the size ..."); }
	else if (bLoading) { Amount = CT_FMT("%s von %s geladen", "%s of %s downloaded", *Megabytes(Offer.Got), *AboutMegabytes(Offer.Total)); }
	else { Amount = TEXT("Download: ") + AboutMegabytes(Offer.Total); }
	const float Share = bWhole ? 1.f : Offer.Total > 0. ? static_cast<float>(Offer.Got / Offer.Total) : 0.f;
	Fill(Slot, L, Y + 284.f, InW, 108.f);
	Fill(Teal, L, Y + 284.f, 6.f, 108.f);
	Badge(EClawIcon::Crate, L + 48.f, Y + 338.f, 60.f);
	Label(Amount, BodyX, Y + 300.f, 30.f, Cream, 0.f, BodyW - 110.f);
	// The last percent belongs to the check of the finished download.
	if (bLoading && Offer.Total > 0.) { Label(FString::Printf(TEXT("%d %%"), FMath::Min(99, FMath::FloorToInt32(Share * 100.f))), BodyX + BodyW, Y + 300.f, 30.f, Teal, 1.f); }
	Fill(Solid, BodyX, Y + 350.f, BodyW, 20.f);
	if (Offer.Step == FClawUpdate::Check || (bLoading && Offer.Total <= 0.))
	{
		const float Sweep = .5f - .5f * static_cast<float>(FMath::Cos(FMath::Fmod(FPlatformTime::Seconds() * 1.6, 6.283185307179586)));
		Fill(Teal, BodyX + BodyW * .8f * Sweep, Y + 350.f, BodyW * .2f, 20.f);
	}
	else { Fill(Teal, BodyX, Y + 350.f, BodyW * Share, 20.f); }

	const FString News = !Room.Flash.IsEmpty() ? Room.Flash : !Room.MessageText.IsEmpty() ? Room.MessageText : FString(Shown.News);
	Fill(Slot, L, Y + 408.f, InW, 92.f);
	Fill(Gold, L, Y + 408.f, 6.f, 92.f);
	Badge(EClawIcon::Book, L + 48.f, Y + 454.f, 60.f);
	Paragraph(News, BodyX, Y + (TextWidth(News, 28.f) <= BodyW ? 439.f : 418.f), BodyW, 28.f, Cream);

	float LineY = Y + 518.f;
	for (const FPromise& Promise : Promises)
	{
		Badge(Promise.Icon, L + 48.f, LineY + 20.f, 42.f);
		Label(Promise.Words, BodyX, LineY + 5.f, 27.f, Cream, 0.f, BodyW);
		LineY += 48.f;
	}

	const float KeyY = Y + 682.f;
	const bool bChoice = Offer.Step == FClawUpdate::Offer || Offer.Step == FClawUpdate::Ready;
	if (bChoice && Offer.Ask == FClawUpdate::Idle)
	{
		if (bWhole) { Plate(EClawIcon::Restart, EKeys::U, TEXT("U"), CT_UI("Installieren und schließen", "Install and close"), L, KeyY, Gold); }
		else { Plate(EClawIcon::Crate, EKeys::U, TEXT("U"), CT_UI("Version laden", "Download version"), L, KeyY, Gold); }
	}
	else if (bChoice)
	{
		const FString Wait(CT_UI("Wird angefordert ...", "Requesting ..."));
		Fill(Slot, L, KeyY, TextWidth(Wait, 26.f) + 92.f, 60.f);
		Badge(EClawIcon::Clock, L + 36.f, KeyY + 30.f, 46.f);
		Label(Wait, L + 68.f, KeyY + 17.f, 26.f, Muted);
	}
	if (!bClosing)
	{
		// Always in the same place, so a click never lands on a button that has just moved there.
		const FString Key(TEXT("Esc")), Words(CT_UI("Abbrechen", "Cancel"));
		Plate(EClawIcon::Back, EKeys::Escape, Key, Words, L + InW - TextWidth(Key, 26.f) - TextWidth(Words, 26.f) - 120.f, KeyY, Muted);
	}
	if (Room.bAskLeave) { DrawAskLeave(); }
}

void AClawHUD::DrawLobby()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Lobby);
	static const FLinearColor FarSea = Srgb(10, 50, 72);
	const bool bLobby = Room.State == FClawNet::Lobby, bOpening = Room.State == FClawNet::Opening, bCut = LineCut(Room);
	const bool bUnproven = bLobby && Room.bHost && Room.Link == TEXT("shared"), bNoName = bOpening && Room.Link == TEXT("dns");
	// All four seats are shown as soon as the size of the room is known.
	const int32 Seats = FMath::Clamp(Room.Players, 0, MostSeats), Free = FreeSeats(Room);
	const int32 Cards = Seats > 0 ? MostSeats : 0, Decks = (Cards + 1) / 2;
	const FClawRematch Revenge = RematchOf(*this);
	const bool bNextMap = bLobby && Room.bHost && Revenge.Rounds > 0;
	const float W = 1560.f, H = 512.f + 168.f * Decks, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, EdgeR = X + W - 48.f, InW = W - 96.f;
	const float CardW = (InW - 20.f) * .5f, CardH = 148.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};
	const auto Tile = [this, Y](EClawIcon Icon, const FString& Words, float PX, float TileW)
	{
		Fill(Slot, PX, Y + 160.f, TileW, 64.f);
		Fill(Teal, PX, Y + 221.f, TileW, 3.f);
		Badge(Icon, PX + 40.f, Y + 191.f, 52.f);
		Label(Words, PX + 76.f, Y + 177.f, 28.f, Cream, 0.f, TileW - 92.f);
	};

	Fill(Night, 0.f, 0.f, ViewW, ViewH);
	const int32 Pennants = FMath::CeilToInt(ViewW / 96.f);
	const float PennantX = (ViewW - 96.f * Pennants) * .5f;
	Fill(Muted, 0.f, 20.f, ViewW, 4.f);
	for (int32 i = 0; i < Pennants; ++i)
	{
		const FLinearColor Cloth = FMath::Lerp(Solid, SeatTint[i % MostSeats], .55f);
		for (int32 Fold = 0; Fold < 6; ++Fold)
		{
			Fill(Cloth, PennantX + 96.f * i + 20.f + 4.5f * Fold, 24.f + 8.f * Fold, 56.f - 9.f * Fold, 8.f);
		}
	}
	const float Drift = static_cast<float>(FMath::Fmod(FPlatformTime::Seconds() * .35, 6.283185307179586));
	for (float SeaX = 0.f; SeaX < ViewW; SeaX += 32.f)
	{
		const float FarTop = ViewH - 104.f + 14.f * FMath::Sin(SeaX * .011f + Drift);
		const float NearTop = ViewH - 60.f + 10.f * FMath::Sin(SeaX * .017f - Drift);
		Fill(FarSea, SeaX, FarTop, 32.f, ViewH - FarTop);
		Fill(DeepTeal, SeaX, NearTop, 32.f, ViewH - NearTop);
	}
	if (Room.Update.Step != FClawUpdate::None)
	{
		DrawUpdate();
		return;
	}

	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 132.f);
	Fill(Gold, X + 8.f, Y + 140.f, W - 16.f, 6.f);
	for (int32 i = 0; i < Seats; ++i)
	{
		const float StripeW = (W - 16.f) / Seats;
		Fill(SeatTint[i], X + 8.f + StripeW * i, Y + 140.f, StripeW, 6.f);
	}
	Crest(X + 100.f, Y + 76.f, 44.f);

	FString Link(CT_UI("Match l\u00E4dt ...", "Loading match ..."));
	if (bCut) { Link = CT_UI("Verbindung verloren", "Connection lost"); }
	else if (bLobby) { Link = Room.bHost ? HostLink(Room) : FString(CT_UI("Verbunden", "Connected")); }
	else if (bOpening) { Link = FString::Printf(TEXT("%s %d s"), Room.bHost ? CT_UI("\u00D6ffnet ...", "Opening ...") : bNoName ? CT_UI("Sucht Adresse ...", "Finding address ...") : CT_UI("Verbindet ...", "Connecting ..."), Elapsed()); }
	const FLinearColor LinkTint = bCut || (bLobby && Room.Link == TEXT("lost")) ? Alarm : bLobby && !bUnproven ? Teal : Gold;
	const float PillW = TextWidth(Link, 26.f) + 104.f, PillX = EdgeR - PillW;
	Fill(LinkTint, PillX, Y + 46.f, PillW, 56.f);
	Fill(Solid, PillX + 3.f, Y + 49.f, PillW - 6.f, 50.f);
	Badge(EClawIcon::Globe, PillX + 34.f, Y + 74.f, 44.f);
	Label(Link, PillX + 66.f, Y + 61.f, 26.f, Cream);
	Disc(EdgeR - 20.f, Y + 74.f, 6.f, LinkTint);
	Label(Room.bHost ? CT_UI("Dein Online-Raum", "Your online room") : CT_UI("Online-Raum", "Online room"), X + 184.f, Y + 43.f, 62.f, Cream, 0.f, PillX - X - 208.f);

	const float TileW = (InW - 48.f) / 4.f, WideW = InW - TileW - 16.f;
	if (Room.bHost)
	{
		Tile(EClawIcon::Map, Setup.Text(FClawSetup::Map), L, TileW);
		Tile(EClawIcon::Rules, Setup.Text(FClawSetup::Rules) + (Memo.bTidePoints || (Memo.bTideByMap && Setup.ScoresTide()) ? CT_UI(" · Flutpunkte", " · tide points") : TEXT("")), L + TileW + 16.f, TileW);
		Tile(EClawIcon::Cat, CatsText(Setup.Value[FClawSetup::Cats]), L + 2.f * (TileW + 16.f), TileW);
		if (bNextMap)
		{
			// As in the setup: the tile goes forward, the left arrow goes back.
			const float ArrowX = L + TileW - 96.f;
			Button(EKeys::Right, L, Y + 160.f, TileW, 64.f);
			Button(EKeys::Left, ArrowX, Y + 160.f, 48.f, 64.f);
			Label(TEXT("<"), ArrowX + 24.f, Y + 173.f, 34.f, Gold, .5f);
			Label(TEXT(">"), ArrowX + 72.f, Y + 173.f, 34.f, Gold, .5f);
		}
	}
	else if (Seats > 0)
	{
		// The map of a rematch is still open while everybody waits here, so the text names the condition.
		const float RuleW = Memo.bTavernBill ? WideW * .44f : 0.f;
		Tile(EClawIcon::Lock, Memo.bTidePoints ? CT_UI("Letzte Flut entscheidet nach Katzen, dann LP.", "Final tide: most cats wins, then most HP.") : Memo.bTideByMap ? CT_UI("Flutwertung nur in der Schaumschlacht.", "Tide points only in Foam Fight.") : CT_UI("Letzte Flut für alle ergibt Remis.", "If the final tide takes all, it's a draw."), L, RuleW > 0.f ? WideW - RuleW - 16.f : WideW);
		if (RuleW > 0.f) { Tile(EClawIcon::Rules, CT_UI("Die Zeche ist an, nur Hafenkneipe", "The Tab is on, Harbor Pub only"), L + WideW - RuleW, RuleW); }
	}
	else { Tile(EClawIcon::Lock, CT_UI("Beim Beitritt werden Einladung, Spielversion und freie Pl\u00E4tze gepr\u00FCft.", "Joining checks the invitation, game version and free seats."), L, InW); }
	if (Seats > 0) { Tile(EClawIcon::People, CT_FMT("%d von %d da", "%d of %d here", Seats - Free, Seats), L + WideW + 16.f, TileW); }

	FString News = Room.MessageText;
	if (News.IsEmpty())
	{
		if (bLobby) { News = CT_UI("Willkommen im Warteraum.", "Welcome to the waiting room."); }
		else if (Room.State != FClawNet::Opening) { News = CT_UI("Das Match wird vorbereitet ...", "Preparing the match ..."); }
		else if (Room.bHost) { News = CT_UI("Der Raum wird ge\u00F6ffnet ...", "Opening the room ..."); }
		else { News = CT_UI("Die Verbindung zum Raum wird aufgebaut ...", "Connecting to the room ..."); }
	}
	if (bUnproven) { News += CT_UI(" Die Freigabe ist gestartet. Ob sie von außen erreichbar ist, zeigt erst der erste Gast.", " Sharing has started. Only the first guest will prove that it can be reached from outside."); }
	if (!Room.bHost && Memo.bTavernBill && !bCut) { News += CT_UI(" Die Zeche: Wer ein Kr\u00FCgerl sprengt, zahlt danach mit LP.", " The Tab: blow up a mug and you'll pay for it in HP."); }
	if (!Room.bHost && Memo.bPlainCrates && !bCut) { News += CT_UI(" Seltene Kisten sind aus.", " Rare crates are off."); }
	const float NewsW = InW - 116.f;
	const bool bOneLine = TextWidth(News, 28.f) <= NewsW;
	Fill(Slot, L, Y + 240.f, InW, 92.f);
	Fill(Gold, L, Y + 240.f, 6.f, 92.f);
	Badge(EClawIcon::Book, L + 48.f, Y + 286.f, 60.f);
	Paragraph(News, L + 92.f, Y + (bOneLine ? 271.f : 250.f), NewsW, 28.f, Cream);

	for (int32 i = 0; i < Cards; ++i)
	{
		const float CX = L + (CardW + 20.f) * (i % 2), CY = Y + 354.f + 168.f * (i / 2);
		const float TextX = CX + 172.f, TextW = CardW - 196.f;
		const bool bOpen = i < Seats, bTaken = bOpen && IsTaken(Room, i), bSelf = bOpen && i == Room.Seat;
		const float Rim = bSelf ? 5.f : 3.f;

		FString Title, Detail;
		EClawIcon DetailIcon = EClawIcon::Flag;
		FLinearColor DetailTint = Muted;
		if (bTaken) { Title = Room.Names[i]; }
		else { Title = bOpen ? CT_UI("Wartet auf Mitspieler ...", "Waiting for a player ...") : CT_UI("Nicht im Spiel", "Not in play"); }
		if (!bOpen)
		{
			Detail = CT_FMT("Raum f\u00FCr %d Spieler", "Room for %d players", Seats);
			DetailIcon = EClawIcon::Lock;
		}
		else if (bSelf)
		{
			// The host refuses another simulation version before it assigns a seat.
			if (bCut) { Detail = CT_UI("Du \u00B7 Verbindung unterbrochen", "You \u00B7 connection interrupted"); }
			else { Detail = i == 0 ? CT_UI("Du \u00B7 Gastgeber", "You \u00B7 host") : CT_UI("Du \u00B7 gleiche Spielversion", "You \u00B7 same game version"); }
			DetailIcon = bCut ? EClawIcon::Warning : EClawIcon::Star;
			DetailTint = bCut ? Alarm : Gold;
		}
		else if (!bTaken)
		{
			Detail = Memo.Gone[i].IsEmpty() ? FString(CT_UI("Frei", "Free")) : CT_FMT("Frei \u00B7 zuletzt %s", "Free \u00B7 previously %s", *Memo.Gone[i]);
			DetailIcon = EClawIcon::Clock;
		}
		else if (bCut) { Detail = CT_UI("Zuletzt dabei", "Last seen here"); }
		else
		{
			if (!bLobby) { Detail = CT_UI("Dabei", "Joined"); }
			else { Detail = i == 0 ? CT_UI("Gastgeber \u00B7 verbunden", "Host \u00B7 connected") : CT_UI("Verbunden \u00B7 gleiche Spielversion", "Connected \u00B7 same game version"); }
			DetailTint = Teal;
		}

		Fill(bSelf ? DetailTint : bTaken ? SeatTint[i] : Slot, CX - Rim, CY - Rim, CardW + Rim * 2.f, CardH + Rim * 2.f);
		Fill(bSelf ? DeepTeal : bTaken ? Slot : Solid, CX, CY, CardW, CardH);
		Fill(FMath::Lerp(Solid, SeatTint[i], bTaken ? 1.f : bOpen ? .14f : .04f), CX, CY, 148.f, CardH);
		Disc(CX + 74.f, CY + 74.f, 63.f, FMath::Lerp(Solid, SeatTint[i], bTaken ? .22f : .04f));
		Ring(CX + 74.f, CY + 74.f, 63.f, bTaken ? Cream : bOpen ? Muted : Slot, bTaken ? 5.f : 3.f);
		if (bTaken) { Badge(EClawIcon::Teams, CX + 74.f, CY + 74.f, 104.f); }
		else { Badge(bOpen ? EClawIcon::People : EClawIcon::Lock, CX + 74.f, CY + 74.f, 66.f, .45f); }
		Label(CT_FMT("Platz %d \u00B7 %s", "Seat %d \u00B7 %s", i + 1, SeatColour(i)), TextX, CY + 10.f, 22.f, bTaken ? Cream : Muted, 0.f, TextW);
		Label(Title, TextX, CY + 35.f, 36.f, bTaken ? Cream : Muted, 0.f, TextW);
		Fill(bTaken ? SeatTint[i] : Slot, TextX, CY + 80.f, TextW, 4.f);
		Badge(DetailIcon, TextX + 21.f, CY + 114.f, 42.f, bTaken ? 1.f : .6f);
		Label(Detail, TextX + 54.f, CY + 100.f, 28.f, DetailTint, 0.f, TextW - 54.f);
	}

	FString Status = Room.Flash;
	EClawIcon StatusIcon = EClawIcon::Bolt;
	if (bCut)
	{
		Status = CT_UI("Lass das Spiel offen. Es versucht automatisch, dich wieder zu verbinden.", "Keep the game open. It will try to reconnect automatically.");
		StatusIcon = EClawIcon::Warning;
	}
	else if (Status.IsEmpty())
	{
		StatusIcon = EClawIcon::Clock;
		if (bOpening)
		{
			const int32 Rest = Room.Left > 0 ? Room.Left : Room.bHost ? OpenLimit : JoinLimit;
			Status = Room.bHost
				? CT_FMT("Das kann noch bis zu %d Sekunden dauern. Danach bekommst du die Einladung.", "This can take up to %d more seconds. Then you'll get the invitation.", Rest)
				: bNoName ? CT_FMT("Neue Räume brauchen im DNS manchmal etwas länger. Gesucht wird noch bis zu %d Sekunden.", "New rooms sometimes take a little longer to appear in DNS. Searching for up to %d more seconds.", Rest)
				: CT_FMT("Der Raum wird noch bis zu %d Sekunden lang gesucht.", "Searching for the room for up to %d more seconds.", Rest);
		}
		else if (!bLobby) { Status = CT_UI("Das kann einen Moment dauern.", "This may take a moment."); }
		else if (Revenge.bAgree)
		{
			Status = CT_UI("Mit F5 oder einem Klick bist du dabei.", "Press F5 or click to join the rematch.");
			StatusIcon = EClawIcon::Restart;
		}
		else if (Room.bHost && !Room.bReady && Free == 0)
		{
			Status = StartLock(Room);
			StatusIcon = EClawIcon::Clock;
		}
		else if (!Room.bHost)
		{
			// A guest does not learn who else has agreed, so a rematch promises nothing about the start.
			if (Free > 0) { Status = CT_FMT("Noch %d frei. Der Gastgeber kann einladen oder den Raum verkleinern.", "%d still free. The host can invite players or shrink the room.", Free); }
			else if (Revenge.Rounds > 0) { Status = CT_UI("Du bist dabei. Gestartet wird, sobald alle zugesagt haben.", "You're in. The match can start once everyone has confirmed."); }
			else { Status = CT_UI("Alle Pl\u00E4tze sind besetzt. Der Gastgeber startet, sobald alle bereit sind.", "All seats are taken. The host starts once everyone is ready."); }
		}
		else if (Room.bReady)
		{
			Status = CT_UI("Alle Pl\u00E4tze sind besetzt. Klicke auf \u201EMatch starten\u201C oder dr\u00FCcke Enter.", "All seats are taken. Click \u201CStart match\u201D or press Enter.");
			StatusIcon = EClawIcon::Play;
		}
		else
		{
			Status = Memo.bCopied
				? CT_FMT("Noch %d frei. Dieselbe Einladung gilt f\u00FCr alle G\u00E4ste, F9 kopiert sie noch einmal.", "%d still free. The same invitation works for all guests, F9 copies it again.", Free)
				: CT_FMT("Noch %d frei. Einladung kopieren und den Code privat teilen. G\u00E4ste brauchen kein Tailscale.", "%d still free. Copy the invitation and share the code privately. Guests don't need Tailscale.", Free);
			StatusIcon = EClawIcon::Invite;
		}
	}
	const FLinearColor StatusTint = bCut ? Alarm : Room.Flash.IsEmpty() ? Teal : Gold;
	const float StatusY = Y + 354.f + 168.f * Decks, KeyY = StatusY + 74.f;
	Fill(Slot, L, StatusY, InW, 56.f);
	Fill(StatusTint, L, StatusY, 6.f, 56.f);
	Badge(StatusIcon, L + 40.f, StatusY + 28.f, 44.f);
	if (bLobby && !bCut && Room.Left > 0) { Status = CT_FMT("Noch %d s · %s", "%d s left · %s", Room.Left, *Status); }
	Label(Status, L + 76.f, StatusY + 14.f, 28.f, StatusTint, 0.f, InW - 100.f);

	float NextX = L;
	if (bLobby && Room.bHost)
	{
		NextX = Plate(EClawIcon::Invite, EKeys::F9, TEXT("F9"), CT_UI("Einladung kopieren", "Copy invitation"), NextX, KeyY, Room.bReady ? Teal : Gold);
		if (Room.bReady) { NextX = Plate(EClawIcon::Play, EKeys::Enter, TEXT("Enter"), CT_UI("Match starten", "Start match"), NextX, KeyY, Gold); }
		else if (Room.CompactSeats == 2 || Room.CompactSeats == 3)
		{
			NextX = Plate(EClawIcon::People, EKeys::R, TEXT("R"), Room.CompactSeats == 2 ? CT_UI("Auf 2 verkleinern", "Shrink to 2") : CT_UI("Auf 3 verkleinern", "Shrink to 3"), NextX, KeyY, Gold);
		}
		else
		{
			// A click explains the lock, exactly like Enter does.
			const FString Locked = Free > 0 ? CT_FMT("Match starten \u00B7 noch %d frei", "Start match \u00B7 %d still free", Free)
				: FString(MissesConsent(Room) ? CT_UI("Match starten \u00B7 Zusage fehlt", "Start match \u00B7 not all confirmed") : CT_UI("Match starten \u00B7 bitte warten", "Start match \u00B7 please wait"));
			const float LockedW = TextWidth(Locked, 26.f) + 92.f;
			Fill(Slot, NextX, KeyY, LockedW, 60.f);
			Badge(EClawIcon::Lock, NextX + 36.f, KeyY + 30.f, 46.f);
			Label(Locked, NextX + 68.f, KeyY + 17.f, 26.f, Muted);
			Button(EKeys::Enter, NextX, KeyY, LockedW, 60.f);
			NextX += LockedW + 20.f;
		}
	}
	if (bNextMap) { NextX = Plate(EClawIcon::Map, EKeys::Right, CT_UI("Pfeile", "Arrows"), CT_UI("Karte", "Map"), NextX, KeyY, Teal); }
	if (bLobby && Revenge.bAgree) { NextX = Plate(EClawIcon::Restart, EKeys::F5, TEXT("F5"), CT_UI("Bin dabei", "I'm in"), NextX, KeyY, Gold); }
	Plate(EClawIcon::Exit, EKeys::F10, TEXT("F10"), bOpening ? CT_UI("Abbrechen", "Cancel") : CT_UI("Verlassen", "Leave"), NextX, KeyY, Muted);
	if (Room.bAskLeave || Memo.TrimAsk > 0) { DrawAskLeave(); }
}

void AClawHUD::DrawOnline()
{
	using namespace ClawLobbyUi;
	if (Room.State == FClawNet::Play && (bOver || !bArsenal))
	{
		const float X = 24.f, Y = 20.f, W = FClawMission::PanelW;
		const bool bTurn = Room.bMine && !bOver;
		Panel(X, Y, W, 68.f, bTurn ? Gold : Teal);
		Badge(bOver ? EClawIcon::FlagEnd : bTurn ? EClawIcon::Target : EClawIcon::Eye, X + 38.f, Y + 34.f, 48.f);
		Label(bOver ? CT_UI("Online \u00B7 Match beendet", "Online \u00B7 Match over") : bTurn ? CT_UI("Online \u00B7 Du bist am Zug", "Online \u00B7 Your turn") : CT_UI("Online \u00B7 Du schaust zu", "Online \u00B7 You're watching"),
			X + 70.f, Y + 8.f, 26.f, bTurn ? Gold : Cream, 0.f, W - 84.f);
		if (Teams.IsValidIndex(Room.Seat))
		{
			Fill(Teams[Room.Seat].Color, X + 5.f, Y + 12.f, 6.f, 44.f);
			const bool bSending = bOver && Room.bSending;
			Label(bSending ? FString(CT_UI("Ergebnis wird noch \u00FCbertragen ...", "Still sending the result ...")) : CT_FMT("Dein Team: %s", "Your team: %s", *Teams[Room.Seat].Name),
				X + 70.f, Y + 38.f, 22.f, bSending ? Gold : Muted, 0.f, W - 84.f);
		}
		if (Problem.IsEmpty() && !Room.Flash.IsEmpty()) { Toast(Room.Flash, 178.f, Teal); }
		// One line below. During the match it ends where the space reserved for this corner ends.
		const FClawRematch Revenge = RematchOf(*this);
		const bool bKey = Room.bHost && (!bOver || (Revenge.bOpen && !Revenge.bAsked));
		const TCHAR* Offer = nullptr;
		if (bKey && !Revenge.bKept) { Offer = CT_UI("Revanche? Raum offen halten", "Rematch? Keep room open"); }
		else if (bKey) { Offer = bOver ? CT_UI("Revanche: alle in die Lobby holen", "Rematch: bring all to the lobby") : CT_UI("Revanche geplant, Raum bleibt offen", "Rematch planned, room stays open"); }
		else if (Room.bHost) { Offer = Revenge.bOpen ? CT_UI("Revanche wird vorbereitet ...", "Preparing the rematch ...") : CT_UI("Raum geschlossen. Keine Revanche mehr.", "Room closed. No more rematches."); }
		else if (bOver) { Offer = Revenge.bOpen ? CT_UI("Eine Revanche startet der Gastgeber.", "The host can start a rematch.") : CT_UI("Der Raum ist geschlossen.", "The room is closed."); }
		if (Offer)
		{
			const float LineY = Y + 70.f, LineH = bOver ? 48.f : 34.f, TextX = bKey ? X + 56.f : X + 14.f;
			Fill(Night, X, LineY, W, LineH);
			Fill(Revenge.bKept ? Gold : Teal, X, LineY, 4.f, LineH);
			if (bKey)
			{
				Fill(DeepTeal, X + 10.f, LineY + (LineH - 26.f) * .5f, 38.f, 26.f);
				Label(TEXT("F5"), X + 29.f, LineY + LineH * .5f - 11.f, 20.f, Gold, .5f);
				// On the own turn the mouse belongs to the cat, the key works all the same.
				if (!bTurn) { Button(EKeys::F5, X, LineY, W, LineH); }
			}
			const bool bCanClose = bOver && bKey && Revenge.bKept;
			const FString Action = bCanClose ? CT_FMT("Zur Lobby · noch %d s", "To the lobby · %d s left", Room.Left) : FString(Offer);
			Label(Action, TextX, LineY + LineH * .5f - 12.f, 22.f, bKey ? Cream : Muted, 0.f, X + W - TextX - 12.f);
			if (bCanClose)
			{
				Fill(Night, X, LineY + LineH + 2.f, W, 40.f);
				Label(CT_UI("Entf · Raum schließen", "Del · Close room"), TextX, LineY + LineH + 10.f, 22.f, Muted);
				Button(EKeys::Delete, X, LineY + LineH + 2.f, W, 40.f);
			}
		}
	}
	if (Room.bAskLeave)
	{
		DrawAskLeave();
		return;
	}
	if (Room.State != FClawNet::Hold) { return; }
	BlockMenu(EClawLayer::Hold);
	const bool bCut = LineCut(Room);
	const FLinearColor Accent = bCut ? Alarm : Gold;
	const float HoldW = 1080.f, HoldH = 468.f, HoldX = (ViewW - HoldW) * .5f, HoldY = (ViewH - HoldH) * .5f;
	const float HoldL = HoldX + 48.f, HoldIn = HoldW - 96.f, LeaveY = HoldY + 384.f;
	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(HoldX, HoldY, HoldW, HoldH, Accent);
	Fill(Solid, HoldX + 8.f, HoldY + 8.f, HoldW - 16.f, HoldH - 16.f);
	Fill(DeepTeal, HoldX + 8.f, HoldY + 8.f, HoldW - 16.f, 112.f);
	Fill(Accent, HoldX + 8.f, HoldY + 120.f, HoldW - 16.f, 4.f);
	Disc(HoldX + 92.f, HoldY + 64.f, 46.f, Solid);
	Ring(HoldX + 92.f, HoldY + 64.f, 46.f, Accent, 4.f);
	Badge(bCut ? EClawIcon::Warning : EClawIcon::Pause, HoldX + 92.f, HoldY + 64.f, 68.f);
	Label(bCut ? CT_UI("Verbindung unterbrochen", "Connection interrupted") : CT_UI("Match angehalten", "Match paused"), HoldX + 160.f, HoldY + 35.f, 56.f, Cream, 0.f, HoldW - 312.f);
	Kitty(0, 0, 0, 0, HoldX + HoldW - 84.f, HoldY + 64.f, 94.f);

	// The room does not say whether the other side is still loading, slow or gone.
	FString Reason = Room.MessageText.IsEmpty() ? FString(CT_UI("Das Match geht weiter, sobald die Verbindung wieder steht.", "The match continues as soon as the connection is back.")) : Room.MessageText;
	if (bCut) { Reason += CT_UI(" Bitte das Spiel offen lassen. Dein Platz in dieser Partie wird nicht neu vergeben.", " Please keep the game open. Your seat in this match won't be given away."); }
	else { Reason += CT_FMT(" Das kann am Laden oder an der Verbindung liegen. Nach einem Abbruch bleiben %d Sekunden f\u00FCr die R\u00FCckkehr, sonst endet die Partie.", " Loading or the connection may be the cause. After a disconnect there are %d seconds to return, otherwise the match ends.", RejoinLimit); }
	Fill(Slot, HoldL, HoldY + 144.f, HoldIn, 124.f);
	Fill(Accent, HoldL, HoldY + 144.f, 8.f, 124.f);
	Badge(EClawIcon::Clock, HoldL + 48.f, HoldY + 206.f, 58.f);
	Paragraph(Reason, HoldL + 88.f, HoldY + 154.f, HoldIn - 112.f, 28.f, Cream);

	const int32 Chips = FMath::Min(Room.Names.Num(), MostSeats);
	const float ChipW = (HoldIn - 12.f * (Chips - 1)) / FMath::Max(1, Chips), ChipY = HoldY + 286.f;
	for (int32 i = 0; i < Chips; ++i)
	{
		const float ChipX = HoldL + (ChipW + 12.f) * i;
		const bool bSelf = i == Room.Seat, bMissing = bCut ? bSelf : IsAwaited(Room, i);
		FString Detail = CT_FMT("Platz %d", "Seat %d", i + 1);
		if (bMissing) { Detail = bSelf ? CT_UI("Du \u00B7 getrennt", "You \u00B7 disconnected") : CT_UI("Wird erwartet", "Waiting for them"); }
		else if (bSelf) { Detail = CT_UI("Du", "You"); }
		else if (i == 0) { Detail = CT_UI("Gastgeber", "Host"); }
		if (bMissing) { Fill(Accent, ChipX - 3.f, ChipY - 3.f, ChipW + 6.f, 70.f); }
		Fill(Slot, ChipX, ChipY, ChipW, 64.f);
		Fill(SeatTint[i], ChipX, ChipY, 8.f, 64.f);
		Label(Room.Names[i], ChipX + 20.f, ChipY + 5.f, 27.f, Cream, 0.f, ChipW - 30.f);
		Label(Detail, ChipX + 20.f, ChipY + 36.f, 21.f, bMissing ? Accent : Muted, 0.f, ChipW - 30.f);
	}

	const int32 Waited = Elapsed();
	const FString Timer = bCut ? CT_FMT("Noch etwa %d s", "About %d s left", FMath::Max(0, RejoinLimit - Waited))
		: CT_FMT("Angehalten seit %d:%02d", "Paused for %d:%02d", Waited / 60, Waited % 60);
	Label(Timer, HoldL + HoldIn, LeaveY + 14.f, 30.f, Accent, 1.f);

	const FString LeaveKey(TEXT("F10")), LeaveText(CT_UI("Verlassen", "Leave"));
	const float LeaveW = TextWidth(LeaveKey, 26.f) + TextWidth(LeaveText, 26.f) + 120.f;
	Fill(Muted, HoldL, LeaveY, LeaveW, 60.f);
	Fill(Slot, HoldL + 3.f, LeaveY + 3.f, LeaveW - 6.f, 54.f);
	Badge(EClawIcon::Exit, HoldL + 36.f, LeaveY + 30.f, 48.f);
	KeyChip(LeaveKey, LeaveText, HoldL + 68.f, LeaveY + 13.f);
	Button(EKeys::F10, HoldL, LeaveY, LeaveW, 60.f);
}
