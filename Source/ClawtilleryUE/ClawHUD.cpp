#include "ClawHUD.h"
#include "ClawUi.h"
#include "Misc/ScopeExit.h"
#include "Misc/ConfigCacheIni.h"
#include "ClawLines.h"

#include "Dom/JsonValue.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "HAL/PlatformTime.h"
#include "Misc/FileHelper.h"
#include "Misc/Base64.h"
#include "Misc/Paths.h"
#include "UObject/Package.h"
#include "ClawProfile.h"
#include "Misc/Guid.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

namespace
{
	// A second game under the same Windows account sees the host's pending
	// recovery marker. Suppress only the HUD notice for that exact live room.
	bool HasLocalRoomSignal(const FString& Marker)
	{
#if PLATFORM_WINDOWS
		FString Nonce;
		FGuid RoomGuid;
		if (IFileManager::Get().FileSize(*Marker) != 32 ||
			!FFileHelper::LoadFileToString(Nonce, *Marker) ||
			!FGuid::ParseExact(Nonce, EGuidFormats::Digits, RoomGuid)) return false;
		const FString Name = TEXT("Local\\Clawtillery.Internet.Hosting.v1.") + Nonce;
		HANDLE Active = ::OpenEventW(SYNCHRONIZE, false, *Name);
		if (!Active) return false;
		const bool bActive = ::WaitForSingleObject(Active, 0) == 0;
		::CloseHandle(Active);
		return bActive;
#else
		return false;
#endif
	}
}

void AClawHUD::TakeRoster(const FClawProfile& Committed)
{
	SetupRoster.Reset();
	if (!Committed.HasTeamList()) { return; }
	for (const FClawProfile::FTeam& Side : Committed.Teams)
	{
		FClawTeamView& View = SetupRoster.AddDefaulted_GetRef();
		View.Name = Side.Name;
		View.Color = FLinearColor::FromSRGBColor(Side.Color);
		View.Color.A = 1.f;
		for (int32 i = 0; i < 4; ++i) { View.Portrait[i] = Side.Cats[0].Look[i]; }
		View.bLook = true;
	}
}

namespace ClawHudUtil
{
	using FObj = TSharedPtr<FJsonObject>;
	using FVal = TSharedPtr<FJsonValue>;

	static FLinearColor Srgb(uint8 R, uint8 G, uint8 B, float A = 1.f)
	{
		FLinearColor Result = FLinearColor::FromSRGBColor(FColor(R, G, B));
		Result.A = A;
		return Result;
	}

	static const FLinearColor Ink = Srgb(9, 13, 30, .9f);
	static const FLinearColor Solid = Srgb(9, 13, 30);
	static const FLinearColor Dim = Srgb(4, 6, 16, .62f);
	static const FLinearColor Slot = Srgb(25, 36, 66);
	static const FLinearColor Gold = Srgb(242, 190, 84);
	static const FLinearColor Teal = Srgb(46, 205, 196);
	static const FLinearColor DeepTeal = Srgb(14, 84, 96);
	static const FLinearColor Cream = Srgb(255, 246, 220);
	static const FLinearColor Muted = Srgb(154, 168, 194);
	static const FLinearColor Alarm = Srgb(255, 84, 84);

	constexpr float Tau = 6.2831853f;
	constexpr float WorldSize = 1600.f; // simulation units, for a match that does not name its field
	constexpr float TagLift = 34.f;     // simulation units above the cat position
	constexpr float NameLight = .32f;  // least luminance of a name in its team colour, Tools/TeamRead70.test.cjs checks it
	constexpr float TagInset = 8.f;     // layout units kept free between a cat tag and the screen edge
	constexpr float TagGap = 4.f;       // layout units between a tag and the next tag or head
	constexpr float TagGrip = 12.f;     // a tag that moves aside still reaches this far past the middle of its own cat
	// Head with ears in simulation units, for any heading: half width, half height and its centre above the cat position.
	constexpr float HeadW = 15.f, HeadH = 11.f, HeadLift = 9.f;
	constexpr float PawsH = 21.f;       // from the same point of the head down to the paws
	constexpr float HeadLeast = 10.f, HeadMost = 52.f; // layout units, limits of the half width that is kept free
	constexpr float HeadNear = 44.f;    // Unreal units, any closer to the lens the cat itself is not drawn
	constexpr float Margin = 24.f;
	constexpr float TopY = 20.f, TopW = 700.f, TopH = 92.f;
	constexpr float TeamRow = 36.f;
	// Call for the next player: how long it stays, how long the previous player may still finish a move, and the mouse
	// travel that counts as looking around. The host turns .004 radians per unit, so this is about six degrees.
	constexpr double CallShort = 2.8, CallLong = 6.0, CallRest = .35;
	constexpr float CallLook = 26.f;
	constexpr float ToastMax = 1400.f, BoldSize = 44.f;
	constexpr float CardW = 340.f, CardH = 124.f, MapSize = 240.f, MapGap = 14.f;
	constexpr float PitchGap = 52.f, PitchW = 80.f, PitchH = 38.f;
	constexpr float PitchMax = 1.5f, PitchMin = -1.4f, PitchSlack = .005f;
	// Around the crosshair: the charge ring ends at 43. Below it the row from 46 to 82 holds the power, the shots or the
	// paw, a weapon never needs two of them. Warnings follow underneath, the wind sits left and the pitch right.
	constexpr float DriftGap = 84.f, DriftR = 22.f, DriftW = 60.f, WarnTop = 84.f, WarnH = 38.f;
	constexpr float PowerTop = 48.f, PowerW = 84.f, PowerH = 32.f;
	static_assert(PowerTop + PowerH <= WarnTop && DriftGap - DriftW * .5f >= PowerW * .5f, "Power, wind and warning stay apart");
	// Water: paws below the cat position, the height above the water that counts as close, and the seconds a rise is news.
	constexpr float PawDrop = 12.f, TideNear = 26.f, TideNews = 4.f, TideH = 38.f;
	constexpr float SafeW = 2580.f; // 21:9 in layout units, the corner panels never drift further apart
	constexpr float FleeW = 500.f, FleeH = 78.f;
	constexpr float PawReach = 30.f; // simulation units, keep in step with pawSwipe in sim.js
	constexpr int32 PawHurt = 1;
	// The bill of the pub. NewsY is the row of the notices, HighY the next free row for a wide toast.
	constexpr float BillW = 440.f, BillH = 92.f, BillGap = 8.f, NewsY = 126.f, HighY = 230.f;
	static_assert(Margin + BillW + 16.f <= (1920.f - TopW) * .5f, "The bill has to stay clear of the top bar");
	static_assert(TopY + BillH <= NewsY, "Without a side panel the bill ends above the notices");
	static_assert(TopY + static_cast<float>(FClawMission::PanelH) + BillGap + BillH <= HighY,
		"Below the side panel the bill ends above the widest toast");

	// A toast keeps 24 units free on both sides of its line. ToastMark is the team symbol with its gap.
	constexpr float ToastPad = 48.f, ToastMark = 32.f;

	// SideEnd: lower end of the panels in the top left corner, 0 if there are none.
	static float ToastLimit(float Width, float Y, float SideEnd)
	{
		if (Y >= SideEnd) { return ToastMax; }
		const float Side = Margin + static_cast<float>(FClawMission::PanelW) + 16.f;
		return FMath::Clamp(Width - 2.f * Side - 48.f, 480.f, ToastMax);
	}

	static float GetNum(const FObj& Obj, const TCHAR* Key, float Default = 0.f)
	{
		double Value = 0.0;
		if (!Obj.IsValid() || !Obj->TryGetNumberField(Key, Value) || !FMath::IsFinite(Value)) { return Default; }
		return static_cast<float>(Value);
	}

	static FString GetStr(const FObj& Obj, const TCHAR* Key)
	{
		FString Value;
		if (Obj.IsValid() && !Obj->TryGetStringField(Key, Value))
		{
			double N=0;
			if (Obj->TryGetNumberField(Key,N)) Value=FString::FromInt(FMath::RoundToInt(N));
		}
		return Value;
	}

	static bool GetFlag(const FObj& Obj, const TCHAR* Key, bool bDefault)
	{
		bool bValue = false;
		return Obj.IsValid() && Obj->TryGetBoolField(Key, bValue) ? bValue : bDefault;
	}

	static const TArray<FVal>* GetList(const FObj& Obj, const TCHAR* Key)
	{
		const TArray<FVal>* Found = nullptr;
		return Obj.IsValid() && Obj->TryGetArrayField(Key, Found) ? Found : nullptr;
	}

	static FObj AsObject(const FVal& Value)
	{
		const FObj* Found = nullptr;
		if (Value.IsValid() && Value->TryGetObject(Found) && Found) { return *Found; }
		return FObj();
	}

	static FLinearColor ReadColor(const FObj& Team)
	{
		FColor Parsed = FColor::White;
		FVal Value;
		if (Team.IsValid()) { Value = Team->TryGetField(TEXT("color")); }
		FString Hex;
		if (Value.IsValid() && Value->Type == EJson::Number)
		{
			const uint32 Rgb = static_cast<uint32>(FMath::Clamp(Value->AsNumber(), 0.0, 16777215.0));
			Parsed = FColor(static_cast<uint8>(Rgb >> 16), static_cast<uint8>(Rgb >> 8), static_cast<uint8>(Rgb));
		}
		else if (Value.IsValid() && Value->TryGetString(Hex) && Hex.Len() >= 3) { Parsed = FColor::FromHex(Hex); }
		Parsed.A = 255;
		return FLinearColor::FromSRGBColor(Parsed);
	}

	static FLinearColor Legible(const FLinearColor& Color, float Least = .2f)
	{
		const float Light = .2126f * Color.R + .7152f * Color.G + .0722f * Color.B;
		if (Light >= Least) { return Color; }
		FLinearColor Result = Color + (FLinearColor::White - Color) * ((Least - Light) / (1.f - Light));
		Result.A = Color.A;
		return Result;
	}

	static UFont* RuntimeFace()
	{
		static UFont* Face = nullptr;
		static bool bTried = false;
		if (bTried) { return Face; }
		bTried = true;
		UFont* Source = nullptr;
		UFont* const Loaded[] = {UEngine::GetSmallFont(), UEngine::GetMediumFont(), UEngine::GetLargeFont(), UEngine::GetSubtitleFont()};
		for (UFont* Candidate : Loaded)
		{
			if (Candidate && Candidate->FontCacheType == EFontCacheType::Runtime)
			{
				Source = Candidate;
				break;
			}
		}
		if (!Source) { Source = LoadObject<UFont>(nullptr, TEXT("/Engine/EngineFonts/Roboto.Roboto")); }
		if (!Source || Source->FontCacheType != EFontCacheType::Runtime) { return nullptr; }
		Face = DuplicateObject<UFont>(Source, GetTransientPackage());
		if (Face) { Face->AddToRoot(); }
		return Face;
	}

	static FString StockText(int32 Ammo, bool bEnabled)
	{
		if (Ammo == 0) { return FString(CT_UI("Kein Vorrat", "None left")); }
		if (!bEnabled) { return FString(CT_UI("Noch gesperrt", "Still locked")); }
		return Ammo < 0 ? FString(CT_UI("Unbegrenzt", "Unlimited")) : CT_FMT("Vorrat %d", "Stock %d", Ammo);
	}

	// Shots per turn as in sim.js. Weapons with a single attack return 0.
	static int32 Magazine(const FString& Id)
	{
		if (Id == TEXT("clawShotgun")) { return 2; }
		return Id == TEXT("alleySMG") ? 10 : 0;
	}

	/** Mouse sensitivity as the team editor writes it. */
	static FString SpeedText(double Speed)
	{
		const FString Number = FString::Printf(TEXT("%.2f"), Speed);
		return ClawUi::English() ? Number : Number.Replace(TEXT("."), TEXT(","));
	}

	static FString PawText()
	{
		return CT_FMT("Reichweite %d \u00B7 %d LP", "Range %d \u00B7 %d HP", FMath::RoundToInt(PawReach), PawHurt);
	}

	// Warning from the simulation, see muzzleWarning in Host.cjs. Cover is a prop kind of levels.js,
	// empty if several could go off. Kinds without one clear look on every map stay unnamed too.
	static FString WarnText(const FString& Warn, const FString& Cover)
	{
		if (Warn.IsEmpty()) { return FString(); }
		if (Warn == TEXT("blocked")) { return FString(CT_UI("M\u00FCndung blockiert", "Muzzle blocked")); }
		struct FProp { const TCHAR* Key; const TCHAR* Name; };
		const FProp Known[] = {{TEXT("stein"), CT_UI("Krug", "Mug")}, {TEXT("bottle"), CT_UI("Flasche", "Bottle")}, {TEXT("barrel"), CT_UI("Fass", "Barrel")},
			{TEXT("shelf"), CT_UI("Regal", "Shelf")}, {TEXT("glass"), CT_UI("Glas", "Glass")}, {TEXT("vase"), TEXT("Vase")}, {TEXT("ball"), TEXT("Ball")},
			{TEXT("tree"), CT_UI("Baum", "Tree")}, {TEXT("duck"), CT_UI("Ente", "Duck")}};
		const TCHAR* What = CT_UI("Explosive Deckung", "Explosive cover");
		for (const FProp& Prop : Known)
		{
			if (Cover == Prop.Key) { What = Prop.Name; }
		}
		const TCHAR* const Whom = Warn == TEXT("both") ? CT_UI("dich und dein Team", "you and your team")
			: Warn == TEXT("team") ? CT_UI("dein Team", "your team") : CT_UI("dich", "you");
		return CT_FMT("%s gef\u00E4hrdet %s", "%s endangers %s", What, Whom);
	}

	// Negative seconds stand for a fuse the player can set.
	static FString FuseText(int32 Seconds)
	{
		return Seconds < 0 ? FString(CT_UI("Z\u00FCnder 1\u20135 s", "Fuse 1\u20135 s")) : CT_FMT("Z\u00FCnder %d s", "Fuse %d s", Seconds);
	}

	// Shots: what is left of a started magazine, otherwise 0.
	static FString PhaseText(const FString& Id, bool bCharge, bool bMap, int32 Shots, const FObj& Mark)
	{
		if (bCharge) { return FString(CT_UI("Schuss l\u00E4dt", "Charging")); }
		if (bMap) { return FString(CT_UI("\u00DCbersicht", "Overview")); }
		if (Id == TEXT("aim") && Shots > 0) { return CT_FMT("Noch %d Schuss", "Shots left: %d", Shots); }
		if (Id == TEXT("aim") && Mark.IsValid()) { return FString(GetFlag(Mark, TEXT("aim"), false) ? CT_UI("Zielen", "Aiming") : CT_UI("Am Zug", "Taking turn")); }
		if (Id == TEXT("retreat")) { return FString(CT_UI("R\u00FCckzug", "Retreat")); }
		if (Id == TEXT("start")) { return FString(CT_UI("Bereit machen", "Get ready")); }
		if (Id == TEXT("settle")) { return FString(CT_UI("Zugwechsel", "Turn change")); }
		return FString(CT_UI("Zug l\u00E4uft", "Turn underway"));
	}

	// Places for the cat tags, in layout units. Tools/TavernRead70.test.cjs runs these functions against the real host,
	// so they keep to plain numbers, boxes and loops.
	struct FTagHead
	{
		int32 Cat;
		FBox2D Box;
	};

	struct FTagSpace
	{
		TArray<FBox2D, TInlineAllocator<40>> Used; // panels, crosshair and the tags placed so far
		TArray<FTagHead, TInlineAllocator<32>> Heads;
	};

	struct FTagWish
	{
		int32 Cat = INDEX_NONE;
		int32 Rows = 4;     // places to try besides the usual one
		float U = 0.f;      // middle of the cat
		float Foot = 0.f;   // usual lower edge of the tag
		float Crown = 0.f;  // top of the own head
		float Paws = 0.f;   // lower edge of the cat
		float Full = 0.f;   // width with the name
		float Short = 0.f;  // width with symbol, health and receipt only
		float H = 0.f;
	};

	/** Only a head that is free in the picture claims space. A gap between the tags would give a hidden cat away. */
	static bool ShowsHead(const FClawCatView& Cat, float U, float V, float ScreenW, float ScreenH)
	{
		return !Cat.bCovered && U >= 0.f && U <= ScreenW && V >= 0.f && V <= ScreenH;
	}

	/** Space of one head around its centre. A distant cat keeps a few real pixels, a close one just its face. */
	static FBox2D HeadBox(float U, float V, float Wide)
	{
		const float W = FMath::Clamp(Wide, HeadLeast, HeadMost), H = W * HeadH / HeadW;
		return FBox2D(FVector2D(U - W, V - H), FVector2D(U + W, V + H));
	}

	static bool HidesHead(const FTagSpace& Space, int32 Cat, float X, float Y, float W, float H)
	{
		const FBox2D Area(FVector2D(X, Y), FVector2D(X + W, Y + H));
		for (const FTagHead& Head : Space.Heads)
		{
			if (Head.Cat != Cat && Head.Box.Intersect(Area)) { return true; }
		}
		return false;
	}

	static bool HitsPanel(const FTagSpace& Space, float X, float Y, float W, float H)
	{
		const FBox2D Area(FVector2D(X, Y), FVector2D(X + W, Y + H));
		for (const FBox2D& Other : Space.Used)
		{
			if (Other.Intersect(Area)) { return true; }
		}
		return false;
	}

	/** Place for one tag, invalid if there is none. Where it would hide the head of another cat it moves aside, but stays
	 *  above its own cat, or it sinks to its own ears. It never climbs past another head, where it would seem to belong.
	 *  Only the name tells the teams apart, so a tag without any place tries again, now also beside panels and other tags. */
	static FBox2D SeatTag(const FTagSpace& Space, const FTagWish& Wish, float ScreenW)
	{
		for (int32 Pass = 0; Pass < 4; ++Pass)
		{
			// In a crowd, symbol and health still fit where the whole name does not.
			const bool bTight = Pass > 1, bShort = Pass % 2 == 1;
			const float W = bShort ? Wish.Short : Wish.Full, H = Wish.H;
			if (bShort && W >= Wish.Full) { continue; }
			if (bTight && Wish.Rows < 2) { break; }
			const float Last = ScreenW - TagInset - W;
			const float Home = FMath::Clamp(Wish.U - W * .5f, TagInset, Last);
			const bool bCrowded = bTight || HidesHead(Space, Wish.Cat, Home, Wish.Foot - H, W, H);
			for (int32 Row = 0; Row <= Wish.Rows; ++Row)
			{
				// Row 0 is the usual place, row 1 lies right above the own ears, the others climb.
				if (Row == 1 && (!bCrowded || Wish.Crown <= Wish.Foot)) { continue; }
				const float Lower = Row == 0 ? Wish.Foot : Row == 1 ? Wish.Crown : Wish.Foot - (H + TagGap) * (Row - 1);
				const float Y = Lower - H;
				if (Y < TagInset) { continue; }
				// Heads count along the whole way up from the usual place.
				const float Way = FMath::Max(Lower, Wish.Foot) - Y;
				const bool bHead = HidesHead(Space, Wish.Cat, Home, Y, W, Way);
				float X = Home, Shift = bHead || HitsPanel(Space, Home, Y, W, H) ? W : 0.f;
				for (const FTagHead& Head : Space.Heads)
				{
					if (!bHead || Head.Cat == Wish.Cat) { continue; }
					for (int32 Side = 0; Side < 2; ++Side)
					{
						const float Next = static_cast<float>(Side == 0 ? Head.Box.Max.X + TagGap : Head.Box.Min.X - TagGap - W);
						if (Next < TagInset || Next > Last || Next > Wish.U - TagGrip || Next + W < Wish.U + TagGrip) { continue; }
						if (FMath::Abs(Next - Home) >= Shift) { continue; }
						if (HidesHead(Space, Wish.Cat, Next, Y, W, Way) || HitsPanel(Space, Next, Y, W, H)) { continue; }
						X = Next;
						Shift = FMath::Abs(Next - Home);
					}
				}
				for (const FBox2D& Panel : Space.Used)
				{
					if (!bTight) { break; }
					for (int32 Side = 0; Side < 2; ++Side)
					{
						const float Next = static_cast<float>(Side == 0 ? Panel.Max.X + TagGap : Panel.Min.X - TagGap - W);
						if (Next < TagInset || Next > Last || Next > Wish.U - TagGrip || Next + W < Wish.U + TagGrip) { continue; }
						if (FMath::Abs(Next - Home) >= Shift) { continue; }
						if (HidesHead(Space, Wish.Cat, Next, Y, W, Way) || HitsPanel(Space, Next, Y, W, H)) { continue; }
						X = Next;
						Shift = FMath::Abs(Next - Home);
					}
				}
				if (Shift < W) { return FBox2D(FVector2D(X, Y), FVector2D(X + W, Y + H)); }
			}
			// Below the paws, but never right above another head, where it would seem to belong as well.
			const float Under = Wish.Paws + TagGap;
			if (bTight && !HidesHead(Space, Wish.Cat, Home, Under, W, H * 2.f) && !HitsPanel(Space, Home, Under, W, H))
			{
				return FBox2D(FVector2D(Home, Under), FVector2D(Home + W, Under + H));
			}
		}
		return FBox2D(ForceInit);
	}
}

namespace ClawSetupData
{
	struct FChoice
	{
		const TCHAR* Key;
		const TCHAR* Name;
	};

	static const FChoice MapTable[] = {
		{TEXT("random"), TEXT("Zufallskarte")},
		{TEXT("backyard"), TEXT("Gartenkeilerei")},
		{TEXT("kitchen"), TEXT("K\u00FCchenchaos")},
		{TEXT("rooftops"), TEXT("D\u00E4cher im Mondlicht")},
		{TEXT("harbor"), TEXT("Fischhafen")},
		{TEXT("lounge"), TEXT("Kissenk\u00F6nigreich")},
		{TEXT("market"), TEXT("Mitternachtsmarkt")},
		{TEXT("bath"), TEXT("Schaumschlacht")},
		{TEXT("aquarium"), TEXT("Rettung am Riff")},
		{TEXT("winter"), TEXT("Stille Nachtschicht")},
		{TEXT("orbit"), TEXT("Au\u00DFenposten im All")},
		{TEXT("pirates"), TEXT("Pfotenbucht")},
		{TEXT("tavern"), TEXT("Hafenkneipe")},
		{TEXT("abbey"), TEXT("Katzendrale")},
		{TEXT("hirnsdorf"), TEXT("Hirnsdorf")},
		{TEXT("graz"), TEXT("Graz")},
		{TEXT("schloss"), TEXT("Schloss")},
		{TEXT("weedshop"), TEXT("Weed Shop")},
		{TEXT("casa"), TEXT("Casa")},
		{TEXT("hdorf"), TEXT("Hdorf")},
		{TEXT("b54"), TEXT("B54 Hirnsdorf")},
		{TEXT("tankstelle"), TEXT("Tankstelle Feistritztal")}
	};
	// English names in the order of MapTable. The keys stay the same in both languages.
	static const TCHAR* const MapEnglish[] = {
		TEXT("Random Map"),
		TEXT("Backyard Brawl"),
		TEXT("Kitchen Chaos"),
		TEXT("Moonlit Rooftops"),
		TEXT("Fishing Harbor"),
		TEXT("Pillow Kingdom"),
		TEXT("Midnight Market"),
		TEXT("Bubble Battle"),
		TEXT("Reef Rescue"),
		TEXT("Silent Night Shift"),
		TEXT("Space Outpost"),
		TEXT("Paw Cove"),
		TEXT("Harbor Pub"),
		TEXT("Cat-hedral"),
		TEXT("Hirnsdorf"),
		TEXT("Graz"),
		TEXT("Castle"),
		TEXT("Weed Shop"),
		TEXT("Casa"),
		TEXT("Hdorf"),
		TEXT("B54 Hirnsdorf"),
		TEXT("Feistritztal Gas Station")
	};
	static_assert(UE_ARRAY_COUNT(MapEnglish) == UE_ARRAY_COUNT(MapTable), "Every map needs an English name");
	static const FChoice RuleTable[] = {
		{TEXT("standard"), TEXT("Standard")},
		{TEXT("mayhem"), TEXT("Totales Chaos")},
		{TEXT("artillery"), TEXT("Artillerie")},
		{TEXT("brawl"), TEXT("Hinterhofpr\u00FCgelei")},
		{TEXT("builders"), TEXT("Festungsbau")},
		{TEXT("quick"), TEXT("Schnelle Runde")},
		{TEXT("cratechaos"), TEXT("Kistenchaos")},
		{TEXT("cratecraze"), TEXT("Kistenwahn")}
	};
	static const TCHAR* const RuleEnglish[] = {
		TEXT("Standard"),
		TEXT("Total Mayhem"),
		TEXT("Artillery"),
		TEXT("Alley Brawl"),
		TEXT("Fort Builders"),
		TEXT("Quick Round"),
		TEXT("Crate Chaos"),
		TEXT("Crate Craze")
	};
	static_assert(UE_ARRAY_COUNT(RuleEnglish) == UE_ARRAY_COUNT(RuleTable), "Every rule set needs an English name");
	static const TCHAR* const MapNotes[] = {
		TEXT("Die Zufallskarte wird bei jedem Start neu ausgelost."),
		TEXT("Revierkampf im Garten hinter dem Haus."),
		TEXT("Hier wird hei\u00DF gekocht und scharf geschossen."),
		TEXT("Nachts geh\u00F6ren die D\u00E4cher den Katzen."),
		TEXT("Frischer Fisch und dicke Luft an der Hafenkante."),
		TEXT("Weiche Kissen, harte Krallen."),
		TEXT("Um Mitternacht wird hier nicht mehr gefeilscht."),
		TEXT("Auch wasserscheue Katzen m\u00FCssen hier durch."),
		TEXT("Ein Einsatz am Riff, mitten unter Fischen."),
		TEXT("Winterdienst auf leisen Pfoten."),
		TEXT("Samtpfoten auf Au\u00DFeneinsatz, fern der Erde."),
		TEXT("Die Bucht der Piratenkatzen kennt keine Gnade."),
		TEXT("Zwischen Flaschen und F\u00E4ssern geht noch eine Runde."),
		TEXT("Ehrw\u00FCrdige Hallen, unheilige Krallen."),
		TEXT("Schweinestall und Heuboden. Die Futtergasse geht zuerst baden."),
		TEXT("Vom Schlossberg auf die Murinsel oder hoch zu den roten D\u00E4chern."),
		TEXT("Spreng die Zugbr\u00FCcken und halte den inneren Burghof."),
		TEXT("Von der Pflanzbank zur Kasse. Achtung, die T\u00F6pfe explodieren!"),
		TEXT("Vom Holzbalkon durch die Garagenb\u00F6gen in den Obstgarten."),
		TEXT("Vom Hoftor durch die Lauben bis zu den Solard\u00E4chern."),
		TEXT("Quer durch Hirnsdorf: Stadel, R\u00FCsthaus und Kan\u00E4le unter der Stra\u00DFe."),
		TEXT("Oben das gro\u00DFe Flugdach, unten der Tankkeller. Bitte nicht rauchen!")
	};
	static_assert(UE_ARRAY_COUNT(MapNotes) == UE_ARRAY_COUNT(MapTable), "Every map needs one note");
	static const TCHAR* const MapNotesEnglish[] = {
		TEXT("The random map is drawn anew at every start."),
		TEXT("A turf war in the garden behind the house."),
		TEXT("Hot stoves and live fire."),
		TEXT("At night, the rooftops belong to the cats."),
		TEXT("Fresh fish and trouble brewing on the waterfront."),
		TEXT("Soft pillows, sharp claws."),
		TEXT("At midnight, the haggling is over."),
		TEXT("Even cats that hate water have to get through this."),
		TEXT("A mission on the reef, right among the fish."),
		TEXT("Winter duty on quiet paws."),
		TEXT("Velvet paws on an away mission, far from Earth."),
		TEXT("The pirate cats' cove knows no mercy."),
		TEXT("One more round among bottles and barrels."),
		TEXT("Hallowed halls, unholy claws."),
		TEXT("Pigsty and hayloft. The feed alley floods first."),
		TEXT("From the Schlossberg to the Murinsel or up to the red rooftops."),
		TEXT("Blow up the drawbridges and hold the inner courtyard."),
		TEXT("From the potting bench to the till. Watch out, the pots explode!"),
		TEXT("Flank the balcony through the carport or take cover in the orchard."),
		TEXT("Cross the courtyard under the arches or take the solar roofs."),
		TEXT("Right across Hirnsdorf: barns, fire station and drains under the road."),
		TEXT("A huge canopy above, a tank cellar below. No smoking, please!")
	};
	static_assert(UE_ARRAY_COUNT(MapNotesEnglish) == UE_ARRAY_COUNT(MapTable), "Every map needs one English note");
	// The same words as SCHEMES in sim.js, except for the crates: a number chosen here overrides that rule set.
	static const TCHAR* const RuleNotes[] = {
		TEXT("7 Waffen und 4 Hilfsmittel zum Start. Spezialwaffen gibt’s in Kisten."),
		TEXT("Alle Waffen ab Runde eins, mehr Kisten und Vorräte. Schutz und Rettung sind begrenzt."),
		TEXT("Raketen, Granaten und Luftangriffe für Distanzduelle."),
		TEXT("Nahkampf. Nach zwei ruhigen Runden gibt es wieder Schlafteleporter."),
		TEXT("Volles Arsenal, dazu mehr Bretter und Tunnel für deine Festung."),
		TEXT("60 LP pro Katze und 30 Sekunden pro Zug. Flut ab Runde 7."),
		TEXT("Automatisch vier Kisten mit Spezialwaffen, eigene Zahl geht vor."),
		TEXT("Du startest mit Wollrakete und Pfotenhieb. Weitere Waffen findest du in Kisten.")
	};
	static_assert(UE_ARRAY_COUNT(RuleNotes) == UE_ARRAY_COUNT(RuleTable), "Every rule set needs one note");
	static const TCHAR* const RuleNotesEnglish[] = {
		TEXT("Start with 7 weapons and 4 tools. Special weapons come in crates."),
		TEXT("All weapons from round one, more crates and stock. Protection and rescue are limited."),
		TEXT("Rockets, grenades and airstrikes for long-range duels."),
		TEXT("Close combat. After two quiet rounds, nap teleporters are back."),
		TEXT("Full arsenal, plus more planks and tunnels for your fortress."),
		TEXT("60 HP per cat and 30 seconds per turn. Flood from round 7."),
		TEXT("Four special-weapon crates by default, your own number wins."),
		TEXT("Start with the Yarn Rocket and Paw Nudge. Find more weapons in crates.")
	};
	static_assert(UE_ARRAY_COUNT(RuleNotesEnglish) == UE_ARRAY_COUNT(RuleTable), "Every rule set needs one English note");
	static const TCHAR* const Grades[] = {TEXT("Leicht"), TEXT("Mittel"), TEXT("Schwer")};
	static const TCHAR* const GradesEnglish[] = {TEXT("Easy"), TEXT("Medium"), TEXT("Hard")};
	static_assert(UE_ARRAY_COUNT(GradesEnglish) == UE_ARRAY_COUNT(Grades), "Every grade needs an English name");
	constexpr int32 MapCount = static_cast<int32>(UE_ARRAY_COUNT(MapTable));
	constexpr int32 RuleCount = static_cast<int32>(UE_ARRAY_COUNT(RuleTable));
	constexpr int32 QuickHp = 60, QuickSeconds = 30; // SCHEMES.quick in sim.js
	constexpr int32 ChapterCount = 4;
	constexpr int32 TrophySlot = MapCount;
	constexpr int32 ArtCount = TrophySlot + 1 + ChapterCount;

	static int32 FindKey(const FChoice* Table, int32 Count, const FString& Wanted)
	{
		for (int32 i = 0; i < Count; ++i)
		{
			if (Wanted == Table[i].Key) { return i; }
		}
		return 0;
	}
}

void FClawSetup::Load(const FString& InLevel, const FString& InScheme, int32 InPlayers, int32 InCats, int32 InBots, int32 InSkill, int32 InCrates, bool bInTavernBill, bool bInRareCrates)
{
	Value[Map] = ClawSetupData::FindKey(ClawSetupData::MapTable, ClawSetupData::MapCount, InLevel);
	Value[Rules] = ClawSetupData::FindKey(ClawSetupData::RuleTable, ClawSetupData::RuleCount, InScheme);
	Value[Bill] = bInTavernBill ? 1 : 0;
	Value[Players] = InPlayers;
	Value[Cats] = InCats;
	Value[Bots] = InBots;
	Value[Skill] = InSkill;
	Value[Crates] = InCrates;
	Value[Rare] = bInRareCrates ? 1 : 0;
	for (int32 Id = 0; Id < Start; ++Id) { Value[Id] = FMath::Clamp(Value[Id], Lowest(Id), Highest(Id)); }
}

void FClawSetup::Move(int32 Step)
{
	bTideHelp=false;
	const int32 Count = RowCount;
	do { Row = (Row + Step + Count) % Count; } while (!IsEnabled(Row));
}

void FClawSetup::Change(int32 Step)
{
	bTideHelp=false;
	if (Row < 0 || Row >= Start || !IsEnabled(Row)) { return; }
	const int32 Low = Lowest(Row), Count = Highest(Row) - Low + 1;
	Value[Row] = Low + ((Value[Row] - Low + Step) % Count + Count) % Count;
	Value[Bots] = FMath::Min(Value[Bots], Value[Players]);
}

bool FClawSetup::IsEnabled(int32 Id) const
{
	if (Id == Bill) { return LevelKey() == TEXT("tavern"); }
	if (Id == Rare) { return SchemeKey() == TEXT("cratecraze") && Value[Crates] != 0; }
	return Id != Skill || Value[Bots] > 0;
}

bool FClawSetup::ScoresTide() const
{
	return Tide == EClawTide::Points || (Tide == EClawTide::Map && LevelKey() == TEXT("bath"));
}

void FClawSetup::ToggleTide()
{
	const bool bWanted = !ScoresTide();
	Tide = EClawTide::Map;
	if (ScoresTide() != bWanted) { Tide = bWanted ? EClawTide::Points : EClawTide::Draw; }
}

bool FClawSetup::IsQuick() const
{
	return SchemeKey() == TEXT("quick");
}

void FClawSetup::ToggleQuick()
{
	const bool bBack = IsQuick();
	if (!bBack) { RulesBefore = Value[Rules]; }
	Value[Rules] = bBack ? RulesBefore : ClawSetupData::FindKey(ClawSetupData::RuleTable, ClawSetupData::RuleCount, TEXT("quick"));
	Row = Rules; // the hint below the list now explains the choice
}

int32 FClawSetup::Lowest(int32 Id)
{
	switch (Id)
	{
	case Players: return 2;
	case Cats:
	case Skill: return 1;
	case Crates: return -1;
	default: return 0;
	}
}

int32 FClawSetup::Highest(int32 Id) const
{
	switch (Id)
	{
	case Map: return ClawSetupData::MapCount - 1;
	case Rules: return ClawSetupData::RuleCount - 1;
	case Bill:
	case Rare: return 1;
	case Players: return 4;
	case Cats: return 4;
	case Bots: return Value[Players];
	case Skill: return 3;
	case Crates: return 4;
	default: return 0;
	}
}

FString FClawSetup::Text(int32 Id) const
{
	if (Id < 0 || Id >= Start) { return FString(); }
	const int32 Number = Value[Id];
	switch (Id)
	{
	case Map: return FString(ClawUi::English() ? ClawSetupData::MapEnglish[Number] : ClawSetupData::MapTable[Number].Name);
	case Rules: return FString(ClawUi::English() ? ClawSetupData::RuleEnglish[Number] : ClawSetupData::RuleTable[Number].Name);
	case Bill: return Number == 0 ? FString(CT_UI("Aus", "Off")) : CT_FMT("An · %d LP", "On · %d HP", BillHp);
	case Rare: return FString(Number == 0 ? CT_UI("Aus", "Off") : CT_UI("An", "On"));
	case Skill: return FString(ClawUi::English() ? ClawSetupData::GradesEnglish[Number - 1] : ClawSetupData::Grades[Number - 1]);
	case Bots:
		if (Number == 0) { return FString(CT_UI("Keine", "None")); }
		return Number == Value[Players] ? FString(CT_UI("Alle Teams", "All teams")) : FString::FromInt(Number);
	case Crates:
		if (Number < 0) { return FString(CT_UI("Automatisch", "Automatic")); }
		return Number == 0 ? FString(CT_UI("Keine", "None")) : FString::FromInt(Number);
	default: return FString::FromInt(Number);
	}
}

FString FClawSetup::Hint() const
{
	switch (Row)
	{
	case Map: return FString(ClawUi::English() ? ClawSetupData::MapNotesEnglish[Value[Map]] : ClawSetupData::MapNotes[Value[Map]]);
	case Rules:
		if (bTideHelp && IsTideOpen()) return CT_UI("Die Karte entscheidet: In der Schaumschlacht zählen Katzen und LP, auf allen anderen Karten bleibt es remis.",
			"The map decides: in Bubble Battle, cats and HP count. On every other map it's a draw.");
		if (bTideHelp) return ScoresTide() ? CT_UI("Würde die Flut alle holen, zählen zuerst die Katzen, dann die LP. Bei Gleichstand bleibt es remis.",
				"If the flood would take everyone, cats count first, then HP. If those are tied, it's a draw.")
			: CT_UI("Klassisch. Holt die Flut alle Teams zugleich, endet die Partie unentschieden.",
				"Classic. If the flood takes all teams at once, the match ends in a draw.");
		return FString(ClawUi::English() ? ClawSetupData::RuleNotesEnglish[Value[Rules]] : ClawSetupData::RuleNotes[Value[Rules]]);
	case Bill:
		return CT_FMT("Wer ein Kr\u00FCgerl sprengt, zahlt %d LP am Ende seines n\u00E4chsten Zugs. Pfote und Bierdeckel reichen sie auch ans eigene Team weiter.",
			"Blow up a mug and you pay %d HP at the end of your next turn. Paw and coaster can pass the tab on, even to your own team.", BillHp);
	case Players: return FString(CT_UI("Zwei bis vier Teams spielen reihum.", "Two to four teams take turns."));
	case Cats: return FString(CT_UI("Eine bis vier Katzen pro Team.", "One to four cats per team."));
	case Bots:
		return Value[Bots] == Value[Players]
			? FString(CT_UI("Alle Teams spielen von selbst, du schaust zu.", "All teams play on their own while you watch."))
			: FString(CT_UI("Bots \u00FCbernehmen immer die letzten Pl\u00E4tze.", "Bots always take the last slots."));
	case Skill: return FString(CT_UI("Die St\u00E4rke gilt f\u00FCr alle Bots.", "This skill level applies to all bots."));
	case Crates: return FString(CT_UI("Automatisch nutzt die Spielvorgabe, sonst null bis vier Kisten.", "Automatic follows the rule set, otherwise zero to four crates."));
	case Rare: return FString(CT_UI("Selten fällt eine Glückskatzen-Kiste mit besonders gutem Fund.", "Now and then a Lucky Cat Crate drops with an extra good find."));
	default:
		return bFresh
			? FString(CT_UI("Enter startet das Match mit diesen Einstellungen.", "Press Enter to start the match with these settings."))
			: FString(CT_UI("Enter ersetzt das aktuelle Match durch das neue.", "Press Enter to replace the current match with the new one."));
	}
}

FString FClawSetup::LevelKey() const
{
	return FString(ClawSetupData::MapTable[Value[Map]].Key);
}

FString FClawSetup::SchemeKey() const
{
	return FString(ClawSetupData::RuleTable[Value[Rules]].Key);
}

void AClawHUD::DrawHUD()
{
	using namespace ClawHudUtil;
	Super::DrawHUD();
	BlockMenu();
	ON_SCOPE_EXIT { FinishMenu(); };
	if (!Canvas || Canvas->ClipX < 64.f || Canvas->ClipY < 64.f) { return; }

	Unit = FMath::Min(Canvas->ClipX / 1920.f, Canvas->ClipY / 1080.f);
	ViewW = Canvas->ClipX / Unit;
	ViewH = Canvas->ClipY / Unit;
	EdgeX = Margin + FMath::Max(0.f, (ViewW - SafeW) * .5f);
	Fonts[0] = UEngine::GetSmallFont();
	Fonts[1] = UEngine::GetMediumFont();
	Fonts[2] = UEngine::GetLargeFont();
	for (int32 i = 0; i < 3; ++i)
	{
		float Unused = 0.f;
		FontH[i] = 0.f;
		if (Fonts[i]) { GetTextSize(FString(TEXT("Ag")), Unused, FontH[i], Fonts[i], 1.f); }
	}
	Crisp = RuntimeFace();
	CrispH = 0.f;
	if (Crisp)
	{
		constexpr int32 Probe = 48;
		float ProbeW = 0.f, ProbeH = 0.f;
		Crisp->LegacyFontSize = Probe;
		GetTextSize(FString(TEXT("Ag")), ProbeW, ProbeH, Crisp, 1.f);
		CrispH = ProbeH / Probe;
	}

	if (!Frame.IsValid())
	{
		PeakHp.Reset();
		Hurts.Reset();
		LastCatId.Reset();
		SimTime = 0.f;
		RoundNo = 1;
		Bill = FClawBillView();
		BillNote.Reset();
		Tide = FClawTide();
	}
	// Also watch the durable recovery marker in the menu and on the scoreboard.
	// An online error can arrive after the host process has already exited.
	const double ShieldNow = FPlatformTime::Seconds();
	if (ShieldNow >= NextShieldPoll)
	{
		NextShieldPoll = ShieldNow + 1.;
		const bool Hosting = Room.bHost && Room.State != FClawNet::Off && !(Room.State == FClawNet::Play && bOver && !Room.bDelivering);
		const FString Local = FPlatformMisc::GetEnvironmentVariable(TEXT("LOCALAPPDATA"));
		const FString Marker = Local/TEXT("Clawtillery/shields-pending-v1");
		const bool Pending = !Hosting && !Local.IsEmpty() && IFileManager::Get().FileExists(*Marker)
			&& !HasLocalRoomSignal(Marker);
		if (!Pending) ShieldPendingSince = -1.;
		else if (ShieldPendingSince < 0.) ShieldPendingSince = ShieldNow;
	}
	bShieldWarning = ShieldPendingSince >= 0. && ShieldNow - ShieldPendingSince > 12.;
	bShieldInSetup = false;
	ON_SCOPE_EXIT {
		if (bShieldWarning && !bShieldInSetup)
			Toast(CT_UI("Shields Up nicht best\u00E4tigt. Wenn kein Raum mehr offen ist, bitte Tailscale pr\u00FCfen.",
				"Shields Up not confirmed. If no room is open anymore, please check Tailscale."),230.f,Alarm);
	};
	// Lies on top of whatever screen is drawn below and takes over all of its buttons.
	ON_SCOPE_EXIT { if (bMouse) { DrawMouse(); } };
	if (DrawTeamEditor()) { return; }
	if (bStory)
	{
		DrawStory();
		return;
	}
	if (Room.State != FClawNet::Off && (!Frame.IsValid() || (Room.State != FClawNet::Play && Room.State != FClawNet::Hold)))
	{
		DrawLobby();
		return;
	}
	if (bAskQuit)
	{
		if (bSetup) { DrawSetup(); }
		DrawAskQuit();
		return;
	}
	if (bSetup && bAskHost)
	{
		DrawSetup();
		DrawAskHost();
		return;
	}
	if (bSetup)
	{
		DrawSetup();
		return;
	}

	if (!Frame.IsValid())
	{
		const bool bFailed = !Problem.IsEmpty();
		Toast(bFailed ? Problem : FString(CT_UI("Clawtillery wird geladen ...", "Loading Clawtillery ...")), ViewH * .5f - 22.f, bFailed ? Alarm : Teal);
		return;
	}

	ReadFrame();
    if (!bOver && Room.State == FClawNet::Off && Frame->HasField(TEXT("passTo")) && !GetFlag(Frame,TEXT("paused"),false))
    {
        BlockMenu(EClawLayer::Handover);
        const float W=FMath::Min(ViewW-100.f,808.f), X=(ViewW-W)*.5f, Y=ViewH*.5f-154.f;
        const FLinearColor Border=Teams.IsValidIndex(ActiveTeam)?Legible(TeamTint(ActiveTeam)):Gold;
        Fill(FLinearColor(.006f,.014f,.024f,.72f),0.f,0.f,ViewW,ViewH);
        Panel(X,Y,W,308.f,Border);
        if (Cats.IsValidIndex(ActiveCat)) CatFace(Cats[ActiveCat].Portrait,Cats[ActiveCat].bLook,X+86.f,Y+90.f,116.f);
        Label(Teams.IsValidIndex(ActiveTeam)?Teams[ActiveTeam].Name:FString(CT_UI("Wechsel","Next team")),X+166.f,Y+29.f,54.f,Border,0.f,W-192.f);
        Label(Cats.IsValidIndex(ActiveCat)?Cats[ActiveCat].Name:FString(CT_UI("Nächste Katze","Next cat")),X+168.f,Y+95.f,36.f,Cream,0.f,W-200.f);
        Label(CT_UI("Die Zugzeit wartet auf dich.","The turn clock is waiting for you."),X+W*.5f,Y+157.f,28.f,Cream,.5f,W-60.f);
        Fill(Gold,X+32.f,Y+207.f,W-64.f,75.f);
        Label(CT_UI("Team übernehmen    Enter","Take over team    Enter"),X+W*.5f,Y+220.f,42.f,Solid,.5f,W-98.f);
        Button(EKeys::Enter,X+32.f,Y+207.f,W-64.f,75.f);
        return;
    }
	const bool bRange = Frame->HasField(TEXT("range"));
	if (bOver)
	{
		if (!bRange) { DrawTeams(); DrawWinner(); }
	}
	else if (bArsenal) { DrawArsenal(); }
	else
	{
		if (bOverview) { DrawMapCrates(); }
		DrawCatTags();
		DrawGoal();
		if (!bOverview) { DrawReticle(); }
		DrawTopBar();
		DrawWind();
		DrawTeams();
		DrawMinimap();
		DrawWeapon();
		DrawBill();
		if (bFlee) { DrawRetreat(); }
		if (!Notice.IsEmpty()) { Toast(Notice, NewsY, Gold); }
		else if (!BillNote.IsEmpty()) { Toast(BillNote, NewsY, Gold, BillNoteTeam); }
	}
	if (bRange && (bOver || !bArsenal)) { DrawRange(); }
	else { DrawGuide(); }
	if (bOver || !bArsenal) { DrawMission(); }
	if (bOverview && !bOver && !bArsenal) { DrawReticle(); }
	if (bShowSubtitles && !bArsenal && !bOverview && VoiceChannel.IsValid() && VoiceChannel->HasDialogue()
		&& !VoiceChannel->CurrentSubtitle.IsEmpty())
	{
		const FString TalkerId=FString::FromInt(VoiceChannel->CurrentSpeaker());
		const FClawCatView* Who=Cats.FindByPredicate([&TalkerId](const FClawCatView& V){return V.Id==TalkerId;});
		const FString Words=Who?Who->Name+TEXT("   ")+VoiceChannel->CurrentSubtitle:VoiceChannel->CurrentSubtitle;
		const float W=FMath::Min(ViewW*.65f,TextWidth(Words,32.f)+72.f);
		// The result panel fills the lower part, so the winner speaks from the free row at the top.
		const float X=(ViewW-W)*.5f,Y=bOver?NewsY:ViewH*.75f;
		Fill(FLinearColor(.007f,.016f,.024f,.91f),X,Y,W,54.f);
		Fill(Who?TeamTint(Who->Team):Gold,X,Y,7.f,54.f);
		Label(Words,ViewW*.5f,Y+8.f,32.f,Cream,.5f,W-42.f);
	}
	if (!Problem.IsEmpty()) { Toast(Problem, 178.f, Alarm); }
	if (Room.State != FClawNet::Off)
	{
		// An online match has no local pause and therefore no pause overlay.
		DrawOnline();
		return;
	}

	const UWorld* CurrentWorld = GetWorld();
	if (!bMouse && (GetFlag(Frame,TEXT("paused"),false) || (CurrentWorld && CurrentWorld->IsPaused())))
	{
		BlockMenu(EClawLayer::Pause);
		static const FKey Actions[]={EKeys::Escape,EKeys::F2,EKeys::F3,EKeys::F4,EKeys::F5,EKeys::F6,EKeys::End,EKeys::O};
		Fill(Dim, 0.f, 0.f, ViewW, ViewH);
		const float X=ViewW*.5f-498.f, Y=ViewH*.5f-295.f;
		Panel(X,Y,996.f,590.f,Gold);
		Badge(EClawIcon::Pause,X+68.f,Y+62.f,76.f);
		Label(CT_UI("Pause","Paused"),X+126.f,Y+24.f,64.f,Cream);
		Label(CT_FMT("Runde %d","Round %d",RoundNo),X+960.f,Y+43.f,32.f,Gold,1.f);
		Fill(Slot,X+30.f,Y+116.f,936.f,2.f);
		if (bMusicAvailable)
		{
			Fill(Slot,X+390.f,Y+32.f,230.f,60.f);
			Badge(EClawIcon::Music,X+426.f,Y+62.f,44.f);
			Label(bMusicOn ? CT_UI("Musik an","Music on") : CT_UI("Musik aus","Music off"),X+458.f,Y+45.f,28.f,Cream);
			Button(EKeys::M,X+390.f,Y+32.f,230.f,60.f);
		}
		struct FAction { EClawIcon Pic; const TCHAR* Key; const TCHAR* Words; };
		const FAction Keys[]={
			{EClawIcon::Play,TEXT("Esc"),CT_UI("Weiterspielen","Resume")},
			{EClawIcon::Map,TEXT("F2"),CT_UI("Spiel erstellen","Create Game")},
			{EClawIcon::Book,TEXT("F3"),CT_UI("Kampagne","Campaign")},
			{EClawIcon::Cat,TEXT("F4"),CT_UI("Portr\u00E4t","Portrait")},
			{EClawIcon::Restart,TEXT("F5"),CT_UI("Neustart","Restart")},
			{EClawIcon::Dice,TEXT("F6"),CT_UI("Zufallskarte","Random Map")},
			{EClawIcon::Home,CT_UI("Ende","End"),CT_UI("Zum Men\u00FC","To Menu")},
			{EClawIcon::Mouse,TEXT("O"),CT_UI("Maus, Ton und Kamera","Mouse, Sound and Camera")}
		};
		constexpr int32 SpeedRow=static_cast<int32>(UE_ARRAY_COUNT(Keys))-1;
		// Behind a won mission F5 leads on, exactly as on the result itself.
		const bool bLeadsOn=bOver && MissionNo>0 && Winner==0;
		const TCHAR* const NextWords=MissionNo==FClawMission::Count ? CT_UI("Kapitelübersicht","Chapter Overview") : CT_UI("Nächste Mission","Next Mission");
		for (int32 i=0;i<UE_ARRAY_COUNT(Keys);++i)
		{
			const int32 N=FMath::Max(0,i-1);
			const float L=X+30.f+(N%2)*476.f,T=Y+134.f+(i?86.f:0.f)+float(N/2)*86.f;
			static_assert(UE_ARRAY_COUNT(Actions)==UE_ARRAY_COUNT(Keys));
			const float Span=i && i!=SpeedRow?460.f:936.f;
			// A tied or completed cup can restart. Between wins only the
			// losing side's two map buttons may advance the series.
			if (Cup.Chooser() >= 0 && Actions[i]==EKeys::F5) continue;
			Button(Actions[i],L,T,Span,72.f);
			Fill(i?Slot:DeepTeal,L,T,Span,72.f);
			Badge(Keys[i].Pic,L+42.f,T+36.f,54.f);
			if (i==3)
			{
				Label(Keys[i].Words,L+86.f,T+3.f,31.f,Cream,0.f,Span-208.f);
				Label(CT_UI("Rechtsklick zur\u00FCck","Right-click to go back"),L+86.f,T+40.f,21.f,Muted,0.f,Span-208.f);
			}
			else Label(bLeadsOn && Actions[i]==EKeys::F5 ? NextWords : Keys[i].Words,L+86.f,T+16.f,34.f,Cream,0.f,Span-208.f);
			if (i==SpeedRow) Label(SpeedText(MouseSpeed),L+Span-130.f,T+16.f,34.f,Gold,1.f);
			Fill(i?Solid:Gold,L+Span-106.f,T+16.f,90.f,40.f);
			Label(Keys[i].Key,L+Span-61.f,T+19.f,29.f,i?Gold:Solid,.5f);
		}
	}
}

void AClawHUD::ReadFrame()
{
	using namespace ClawHudUtil;
	const FObj* TurnPtr = nullptr;
	FObj Turn;
	if (Frame->TryGetObjectField(TEXT("turn"), TurnPtr) && TurnPtr) { Turn = *TurnPtr; }

	// A clock or round that runs backwards means a new match.
	const float NewTime = GetNum(Frame, TEXT("time"));
	const int32 NewRound = FMath::Max(1, FMath::RoundToInt(GetNum(Turn, TEXT("round"), 1.f)));
	if (NewTime + .5f < SimTime || NewRound < RoundNo)
	{
		PeakHp.Reset();
		Hurts.Reset();
		LastCatId.Reset();
		Tide = FClawTide();
	}
	SimTime = NewTime;
	RoundNo = NewRound;

	CatId = GetStr(Turn, TEXT("catId"));
	WeaponId = GetStr(Turn, TEXT("weapon"));
	const bool bWasRetreat = Phase == TEXT("retreat");
	Phase = GetStr(Turn, TEXT("phase"));
	Notice = GetStr(Frame, TEXT("notice"));
	ActiveTeam = FMath::RoundToInt(GetNum(Turn, TEXT("team"), -1.f));
	Winner = FMath::RoundToInt(GetNum(Turn, TEXT("winner"), -1.f));
	const bool bRetreat = Phase == TEXT("retreat");
	TimeLeft = FMath::Max(0.f, GetNum(Turn, bRetreat ? TEXT("retreat") : TEXT("timer")));
	if (!bRetreat) { ClockSpan = FMath::Max(1.f,GetNum(Frame,TEXT("turnLimit"),45.f)); }
	else if (!bWasRetreat || TimeLeft>ClockSpan) { ClockSpan = FMath::Max(1.f,FMath::CeilToFloat(TimeLeft)); }
	Power = FMath::Clamp(GetNum(Turn, TEXT("power")), 0.f, 1.f);
	bOver = Phase == TEXT("over");
	bCharging = !bOver && GetFlag(Turn, TEXT("charging"), Power > 0.f);
	ShotsMax = Magazine(WeaponId);
	ShotsLeft = FMath::Clamp(ShotsMax - FMath::RoundToInt(GetNum(Turn, TEXT("shots"))), 0, ShotsMax);
	FuseSeconds = FMath::RoundToInt(GetNum(Turn, TEXT("fuse"), 3.f));

	WindX = WindZ = 0.f;
	const TArray<FVal>* WindList = GetList(Frame, TEXT("wind"));
	if (WindList && WindList->Num() >= 2 && (*WindList)[0].IsValid() && (*WindList)[1].IsValid())
	{
		double X = 0.0, Z = 0.0;
		if ((*WindList)[0]->TryGetNumber(X) && (*WindList)[1]->TryGetNumber(Z))
		{
			WindX = static_cast<float>(X);
			WindZ = static_cast<float>(Z);
		}
	}

	Teams.Reset();
	if (const TArray<FVal>* List = GetList(Frame, TEXT("teams")))
	{
		for (const FVal& Value : *List)
		{
			const FObj Obj = AsObject(Value);
			FClawTeamView& Team = Teams.AddDefaulted_GetRef();
			Team.Name = GetStr(Obj, TEXT("name"));
			if (Team.Name.IsEmpty()) { Team.Name = FString::Printf(TEXT("Team %d"), Teams.Num()); }
			Team.Color = ReadColor(Obj);
			const TArray<FVal>* Crew = GetList(Obj, TEXT("catIds"));
			Team.Size = Crew ? Crew->Num() : 0;
			Team.bBot = GetNum(Obj, TEXT("cpu")) > 0.f && GetStr(Obj, TEXT("owner")).IsEmpty();
		}
	}

	Cats.Reset();
	ActiveCat = INDEX_NONE;
	if (const TArray<FVal>* List = GetList(Frame, TEXT("cats")))
	{
		for (const FVal& Value : *List)
		{
			const FObj Obj = AsObject(Value);
			const float Health = GetNum(Obj, TEXT("hp"));
			if (Health <= 0.f || !GetFlag(Obj, TEXT("alive"), true)) { continue; }
			FClawCatView& Cat = Cats.AddDefaulted_GetRef();
			Cat.Id = GetStr(Obj, TEXT("id"));
			Cat.Name = GetStr(Obj, TEXT("name"));
			Cat.Team = FMath::RoundToInt(GetNum(Obj, TEXT("team"), -1.f));
			Cat.Pos = FVector(GetNum(Obj, TEXT("x")), GetNum(Obj, TEXT("y")), GetNum(Obj, TEXT("z")));
			Cat.Hp = Health;
			const FObj* Look = nullptr;
			if (Obj.IsValid() && (Obj->TryGetObjectField(TEXT("portrait"), Look) || Obj->TryGetObjectField(TEXT("look"), Look)) && Look && (*Look)->Values.Num()>0)
			{
				static const TCHAR* Keys[] = { TEXT("breed"), TEXT("fur"), TEXT("eyes"), TEXT("hat") };
				for (int32 k=0; k<4; ++k) { Cat.Portrait[k] = FMath::RoundToInt(GetNum(*Look,Keys[k])); }
				Cat.bLook = true;
			}
			Cat.Pitch = GetNum(Obj, TEXT("pitch"));
			Cat.bCovered = GetFlag(Obj,TEXT("covered"),false);
			Cat.bBoxed = GetFlag(Obj, TEXT("box"), false);
			FClawHurt* Memo = Hurts.Find(Cat.Id);
			if (!Memo)
			{
				Memo = &Hurts.Add(Cat.Id);
				Memo->Hp = Health;
			}
			const float Step = Health - Memo->Hp;
			if (FMath::Abs(Step) >= .5f)
			{
				// The hits of one burst add up while their number is still on screen.
				const bool bSameWay = SimTime < Memo->Until && (Memo->Change > 0.f) == (Step > 0.f);
				Memo->Change = bSameWay ? Memo->Change + Step : Step;
				Memo->Until = SimTime + 1.8f;
				Memo->Hp = Health;
			}
			Cat.Change = SimTime < Memo->Until ? Memo->Change : 0.f;
			if (!CatId.IsEmpty() && Cat.Id == CatId) { ActiveCat = Cats.Num() - 1; }
			if (Teams.IsValidIndex(Cat.Team))
			{
				FClawTeamView& Side = Teams[Cat.Team];
				Side.Hp += Health;
				++Side.Alive;
				if (Cat.bLook && !Side.bLook)
				{
					for (int32 k = 0; k < 4; ++k) { Side.Portrait[k] = Cat.Portrait[k]; }
					Side.bLook = true;
				}
			}
		}
	}
	ReadTide(Turn);

	// State and news of the bill come ready-made from the simulation. Nothing is counted or remembered here,
	// so a new connection shows the same as everybody else sees.
	Bill = FClawBillView();
	const FObj* TabPtr = nullptr;
	if (!bOver && Frame->TryGetObjectField(TEXT("bill"), TabPtr) && TabPtr)
	{
		const FString DebtorId = GetStr(*TabPtr, TEXT("owner"));
		Bill.Cat = Cats.IndexOfByPredicate([&DebtorId](const FClawCatView& Cat) { return !DebtorId.IsEmpty() && Cat.Id == DebtorId; });
		Bill.Amount = FMath::RoundToInt(GetNum(*TabPtr, TEXT("amount")));
		Bill.Due = GetStr(*TabPtr, TEXT("due"));
		Bill.Tip = GetStr(*TabPtr, TEXT("tip"));
		Bill.bDueNow = GetNum(*TabPtr, TEXT("turns"), 1.f) < .5f;
		Bill.bHand = GetFlag(*TabPtr, TEXT("hand"), false);
		Bill.bSeen = GetFlag(*TabPtr, TEXT("seen"), false);
	}
	BillNote.Reset();
	const FObj* NewsPtr = nullptr;
	// While the match waits for the network the last frame stays on screen, but its news are over.
	if (Room.State != FClawNet::Hold && Frame->TryGetObjectField(TEXT("billNote"), NewsPtr) && NewsPtr)
	{
		BillNote = GetStr(*NewsPtr, TEXT("text"));
		BillNoteTeam = FMath::RoundToInt(GetNum(*NewsPtr, TEXT("team"), -1.f));
	}

	PeakHp.SetNumZeroed(Teams.Num());
	for (int32 i = 0; i < Teams.Num(); ++i) { PeakHp[i] = FMath::Max(PeakHp[i], Teams[i].Hp); }
	TeamNameW = 96.f;
	for (const FClawTeamView& Team : Teams) { TeamNameW = FMath::Max(TeamNameW, FMath::Min(TextWidth(Team.Name, 25.f) + 2.f, 210.f)); }
	TeamPanelW = TeamNameW + 252.f;

	// The equipped slot rarely changes, so test the last one before searching.
	const TArray<FVal>* Arsenal = GetList(Frame, TEXT("arsenal"));
	if (!Arsenal) { WeaponSlot = INDEX_NONE; }
	else if (!Arsenal->IsValidIndex(WeaponSlot) || GetStr(AsObject((*Arsenal)[WeaponSlot]), TEXT("id")) != WeaponId)
	{
		WeaponSlot = Arsenal->IndexOfByPredicate([this](const FVal& Value)
		{
			return GetStr(AsObject(Value), TEXT("id")) == WeaponId;
		});
	}

	if (PlayerOwner) { PlayerOwner->GetPlayerViewPoint(ViewLoc, ViewRot); }
	const UWorld* CurrentWorld = GetWorld();
	const double Now = CurrentWorld ? static_cast<double>(CurrentWorld->GetRealTimeSeconds()) : 0.0;
	const FObj* MarkPtr = nullptr;
	FObj Mark;
	if (Frame->TryGetObjectField(TEXT("reticle"), MarkPtr) && MarkPtr) { Mark = *MarkPtr; }
	const bool bAimNow = !bOver && !bOverview && GetFlag(Mark, TEXT("aim"), false);
	const bool bAimPhase = Phase == TEXT("start") || Phase == TEXT("aim");
	if (bAimPhase && !CatId.IsEmpty() && (CatId != LastCatId || RoundNo != LastRound))
	{
		bTeamChanged = !LastCatId.IsEmpty() && LastTeam != ActiveTeam;
		LastCatId = CatId;
		LastRound = RoundNo;
		LastTeam = ActiveTeam;
		// Passing the mouse on takes longer than a glance. The first real input ends the call earlier.
		HandoffUntil = Now + (bTeamChanged && IsMyTurn() ? CallLong : CallShort);
		HandoffFrom = Now;
		HandoffLook = 0.f;
	}
	if (!bAimPhase || bAimNow || bCharging || bArsenal || bOverview || (Now < HandoffUntil && TakesOver(Now))) { HandoffUntil = 0.0; }
	bHandoff = !bOver && Now < HandoffUntil;
	HandoffLeft = bHandoff ? static_cast<float>(HandoffUntil - Now) : 0.f;
	bFlee = bRetreat && TimeLeft > 0.f && IsMyTurn();

	bPitch = bAimNow && !bArsenal && WeaponId != TEXT("sniper") && Cats.IsValidIndex(ActiveCat);

	// Online the simulation also reports the sight of the other players. Only the own turn gets help.
	const bool bHelp = !bOver && !bOverview && !bArsenal && Phase == TEXT("aim") && IsMyTurn()
		&& !GetFlag(Frame, TEXT("paused"), false);
	const FString Warn = bHelp ? GetStr(Mark, TEXT("warn")) : FString();
	AimPress = bHelp ? GetStr(Mark, TEXT("press")) : FString();
	bDrift = bHelp && GetFlag(Mark, TEXT("drift"), false);
	bAimDanger = !Warn.IsEmpty() && Warn != TEXT("blocked");
	AimWarn = WarnText(Warn, GetStr(Mark, TEXT("cover")));
	AimWarnW = AimWarn.IsEmpty() ? 0.f : TextWidth(AimWarn, 26.f) + 60.f;

	// What a stroke would meet right now, see pawMeets in Host.cjs. The simulation minds direction, cover and the
	// loose card, and it never mentions a cat that this screen does not see. Distances alone would mislead.
	const FString Meets = bHelp && WeaponId == TEXT("pawSwipe") ? GetStr(Mark, TEXT("paw")) : FString();
	PawCue = Meets == TEXT("rival") ? 1 : Meets == TEXT("friend") ? 2 : Meets == TEXT("card") ? 3 : 0;
}

bool AClawHUD::TakesOver(double Now)
{
	using namespace ClawHudUtil;
	// The same conditions as for keys that reach the match, see CaptureKeys in ClawGameMode.cpp.
	if (!PlayerOwner || !IsMyTurn() || PlayerOwner->bShowMouseCursor || GetFlag(Frame, TEXT("paused"), false)) { return false; }
	if (Now - HandoffFrom < CallRest) { return false; }
	float DX = 0.f, DY = 0.f;
	PlayerOwner->GetInputMouseDelta(DX, DY);
	HandoffLook += FMath::Abs(DX) + FMath::Abs(DY);
	if (HandoffLook >= CallLook) { return true; }
	static const FKey Keys[] = {EKeys::W, EKeys::A, EKeys::S, EKeys::D, EKeys::Q, EKeys::E, EKeys::Tab, EKeys::SpaceBar,
		EKeys::Left, EKeys::Right, EKeys::Up, EKeys::Down, EKeys::LeftMouseButton, EKeys::RightMouseButton, EKeys::BackSpace};
	for (const FKey& Key : Keys)
	{
		if (PlayerOwner->IsInputKeyDown(Key)) { return true; }
	}
	return false;
}

void AClawHUD::ReadTide(const TSharedPtr<FJsonObject>& Turn)
{
	using namespace ClawHudUtil;
	// Both fields are optional. Without them there is simply no notice.
	Tide.First = FMath::RoundToInt(GetNum(Frame, TEXT("tideRound")));
	const float Water = GetNum(Turn, TEXT("waterLevel"), FClawTide::Unknown);
	if (Water > Tide.Level + .5f)
	{
		// The first level of a match, or of a late connection, is no news.
		if (Tide.Level > FClawTide::Unknown)
		{
			Tide.Until = SimTime + TideNews;
			Tide.bRisen = true;
		}
		Tide.Level = Water;
	}
	else if (Water < Tide.Level - .5f) { Tide.Level = Water; }

	const bool bKnown = Tide.Level > FClawTide::Unknown;
	const bool bFlood = bKnown && (Tide.bRisen || (Tide.First > 0 && RoundNo + 1 >= Tide.First));
	const int32 Own = Room.State != FClawNet::Off ? Room.Seat : ActiveTeam;
	int32 Wet = 0;
	for (FClawCatView& Cat : Cats)
	{
		Cat.bLow = bFlood && static_cast<float>(Cat.Pos.Y) - PawDrop - Tide.Level < TideNear;
		if (Cat.bLow && Cat.Team == Own) { ++Wet; }
	}

	const bool bRising = SimTime < Tide.Until;
	bTideAlarm = !bOver && (bRising || Wet > 0);
	TideNote.Reset();
	if (bOver) { return; }
	const FString Whom = Wet == 1 ? FString(CT_UI("1 Katze am Wasser", "1 cat near water")) : CT_FMT("%d Katzen am Wasser", "%d cats near water", Wet);
	if (bRising) { TideNote = Wet > 0 ? FString(CT_UI("Flut! ", "Flood! ")) + Whom : FString(CT_UI("Das Wasser steigt!", "The water is rising!")); }
	else if (Wet > 0) { TideNote = Whom; }
	else if (Tide.First > 0 && RoundNo + 1 == Tide.First) { TideNote = CT_UI("Flut ab nächster Runde", "Flood from next round"); }
	else if (Tide.First > 0 && RoundNo + 2 == Tide.First) { TideNote = CT_FMT("Flut ab Runde %d", "Flood from round %d", Tide.First); }
}

void AClawHUD::DrawTopBar()
{
	using namespace ClawHudUtil;
	const float X = (ViewW - TopW) * .5f, MidY = TopY + TopH * .5f;
	const float ColL = X + 104.f, ColR = X + TopW - 104.f, ColW = ColR - ColL;
	const float HeadX = X + 52.f, DialX = X + TopW - 52.f;
	const bool bHasCat = Cats.IsValidIndex(ActiveCat), bHasTeam = Teams.IsValidIndex(ActiveTeam);
	const FLinearColor Tint = bHasTeam ? TeamTint(ActiveTeam) : Slot;
	const FLinearColor Wash = bHasTeam ? FLinearColor(Tint.R * .1f, Tint.G * .1f, Tint.B * .1f, 1.f) : Slot;
	const bool bCall = bHandoff && bHasCat;

	// The frame carries the colour of the team on turn. Gold would read as the yellow team.
	Panel(X, TopY, TopW, TopH, bHasTeam ? Legible(Tint) : Gold);
	Disc(HeadX, MidY, 38.f, Tint);
	Ring(HeadX, MidY, 39.f, Cream, 3.f);
	if (bHasCat) { CatFace(Cats[ActiveCat].Portrait, Cats[ActiveCat].bLook, HeadX, MidY, 78.f); }
	if (bCall) { DrawHandoff(ColL, ColW); }
	else if (bHasCat)
	{
		const FClawCatView& Cat = Cats[ActiveCat];
		const bool bWeak = Cat.Hp <= 25.f;
		const FString Health = CT_FMT("%d LP", "%d HP", FMath::RoundToInt(Cat.Hp));
		const float HealthW = FMath::Min(TextWidth(Health, 30.f) + 2.f, 120.f);
		const float ChipW = HealthW + 54.f, ChipX = ColR - ChipW;
		Fill(Slot, ChipX, TopY + 8.f, ChipW, 36.f);
		Fill(bWeak ? Alarm : Gold, ChipX, TopY + 42.f, ChipW, 2.f);
		Badge(EClawIcon::Heart, ChipX + 21.f, TopY + 26.f, 36.f);
		Label(Health, ColR - 10.f, TopY + 11.f, 30.f, bWeak ? Alarm : Cream, 1.f, HealthW);
		Label(Cat.Name, ColL, TopY + 7.f, 38.f, Cream, 0.f, ColW - ChipW - 14.f);
	}
	else
	{
		Badge(EClawIcon::Cat, HeadX, MidY, 64.f, .55f);
		Label(CT_UI("Warten auf den n\u00E4chsten Zug", "Waiting for the next turn"), ColL, TopY + 9.f, 34.f, Cream, 0.f, ColW);
	}
	if (bHasTeam) { TeamMark(ActiveTeam, HeadX + 30.f, MidY + 27.f, 14.f, Legible(Tint), Solid); }

	const FObj* MarkPtr = nullptr;
	FObj Mark;
	if (Frame.IsValid() && Frame->TryGetObjectField(TEXT("reticle"), MarkPtr) && MarkPtr) { Mark = *MarkPtr; }
	EClawIcon PhaseIcon = EClawIcon::Clock;
	if (bCharging) { PhaseIcon = EClawIcon::Bolt; }
	else if (bOverview) { PhaseIcon = EClawIcon::Map; }
	else if (Phase == TEXT("aim") && Mark.IsValid()) { PhaseIcon = GetFlag(Mark, TEXT("aim"), false) ? EClawIcon::Target : EClawIcon::Play; }
	else if (Phase == TEXT("retreat")) { PhaseIcon = EClawIcon::Shield; }

	const int32 Started = ShotsLeft < ShotsMax ? ShotsLeft : 0;
	FString Activity = PhaseText(Phase, bCharging, bOverview, Started, Mark);
	if (Phase == TEXT("aim") && !bCharging)
	{
		const FString Action = GetStr(Frame, TEXT("botAction"));
		if (GetNum(Frame, TEXT("jetMax")) > 0.f) { Activity = CT_UI("Im Flug", "In flight"); }
		else if (Action == TEXT("prep") || Action == TEXT("shot2")) { Activity = CT_UI("Legt an", "Taking aim"); }
		else if (Action == TEXT("move")) { Activity = CT_UI("In Bewegung", "Moving"); }
		else if (Action == TEXT("think") || Action == TEXT("rescue")) { Activity = CT_UI("Plant den Zug", "Planning"); }
	}
	const FString Status = CT_FMT("Runde %d \u00B7 %s", "Round %d \u00B7 %s", RoundNo, *Activity);
	const float StatusW = FMath::Min(TextWidth(Status, 24.f) + 2.f, 250.f);
	const float StripY = TopY + 49.f, StripH = 35.f;
	if (!bCall)
	{
		Fill(Wash, ColL, StripY, ColW, StripH);
		if (bHasTeam)
		{
			Fill(Tint, ColL, StripY, 6.f, StripH);
			Fill(Tint, ColL, StripY + StripH - 3.f, ColW, 3.f);
			Label(Teams[ActiveTeam].Name, ColL + 16.f, StripY + 3.f, 26.f, FMath::Lerp(Legible(Tint),Cream,.37f), 0.f, ColW - 76.f - StatusW);
		}
		Badge(PhaseIcon, ColR - 33.f - StatusW, StripY + 17.f, 34.f);
		Label(Status, ColR - 10.f, StripY + 4.f, 24.f, Cream, 1.f, StatusW);
	}

	// A retreat only lasts a few seconds. It turns red at the very end, not from its first moment.
	const bool bWaiting = Phase == TEXT("settle"), bRetreat = Phase == TEXT("retreat");
	const bool bUrgent = !bWaiting && TimeLeft <= (bRetreat ? 2.f : 10.f);
	const float Beat = bUrgent ? FMath::Frac(TimeLeft) : 0.f;
	const float DialShare = bWaiting ? 0.f : FMath::Min(TimeLeft / ClockSpan, 1.f);
	Disc(DialX, MidY, 38.f, bUrgent ? Srgb(82, 16, 30) : Solid);
	Ring(DialX, MidY, 34.f, Slot, 5.f);
	if (DialShare > 0.f) { Ring(DialX, MidY, 34.f, bUrgent ? Alarm : bRetreat ? Gold : Teal, 5.f, DialShare); }
	Ring(DialX, MidY, 39.f, bUrgent ? Alarm : Gold, 4.f + 2.f * Beat);
	if (bWaiting) { Badge(EClawIcon::Clock,DialX,MidY,52.f); }
	else { Label(FString::FromInt(FMath::CeilToInt(TimeLeft)), DialX, MidY - 22.f, 44.f, Cream, .5f, 50.f); }
}

void AClawHUD::DrawWind()
{
	using namespace ClawHudUtil;
	const TCHAR* const Names[8] = {TEXT("N"), CT_UI("NO", "NE"), CT_UI("O", "E"), CT_UI("SO", "SE"), TEXT("S"), TEXT("SW"), TEXT("W"), TEXT("NW")};
	const float X = ViewW - EdgeX - 80.f, Y = 74.f;
	const float Yaw = FMath::DegreesToRadians(static_cast<float>(ViewRot.Yaw));
	const float C = FMath::Cos(Yaw), S = FMath::Sin(Yaw);
	const float Length = FMath::Sqrt(WindX * WindX + WindZ * WindZ);
	const int32 Percent = FMath::RoundToInt(100.f * Length / FMath::Max(FullWind, .0001f));
	const float Strength = FMath::Clamp(Percent / 100.f, 0.f, 1.f);
	const FLinearColor Accent = Percent >= 67 ? Alarm : Percent >= 34 ? Gold : Teal;

	Disc(X, Y, 48.f, DeepTeal);
	Disc(X, Y, 28.f, Solid);
	Ring(X, Y, 48.f, Gold, 3.f);
	for (int32 i = 1; i < 8; ++i)
	{
		const bool bMinor = (i & 1) != 0;
		const float Angle = Tau * i / 8.f;
		const float A = FMath::Cos(Angle), B = FMath::Sin(Angle);
		const float TX = -C * A - S * B, TY = S * A - C * B;
		const float From = bMinor ? 40.f : 35.f;
		Stroke(X + TX * From, Y + TY * From, X + TX * 45.f, Y + TY * 45.f, bMinor ? Muted : Cream, bMinor ? 2.f : 3.f);
	}
	Fill(Cream, X - 2.5f, Y - 53.f, 5.f, 7.f);
	Label(TEXT("N"), X - C * 38.f, Y + S * 38.f - 10.5f, 21.f, Gold, .5f);

	FString Caption(CT_UI("Windstill", "No wind"));
	if (Percent > 0)
	{
		const float DX = (WindZ * C - WindX * S) / Length, DY = -(WindX * C + WindZ * S) / Length;
		Stroke(X - DX * 22.f, Y - DY * 22.f, X + DX * 11.f, Y + DY * 11.f, Accent, 5.f + 4.f * Strength);
		for (int32 i = 0; i < 8; ++i)
		{
			const float Along = 25.f - 2.f * i, Half = 1.6f * (i + .5f);
			Stroke(X + DX * Along - DY * Half, Y + DY * Along + DX * Half,
				X + DX * Along + DY * Half, Y + DY * Along - DX * Half, Accent, 2.6f);
		}
		const int32 Sector = (FMath::RoundToInt(FMath::Atan2(WindX, -WindZ) / Tau * 8.f) + 8) % 8;
		Caption = CT_FMT("%d %% nach %s", "%d%% to %s", Percent, Names[Sector]);
	}
	else { Disc(X, Y, 6.f, Muted); }

	Fill(Ink, X - 92.f, Y + 55.f, 184.f, 36.f);
	Fill(Gold, X - 92.f, Y + 55.f, 184.f, 2.f);
	Badge(EClawIcon::Wind, X - 73.f, Y + 74.f, 34.f, Percent > 0 ? 1.f : .55f);
	Label(Caption, X + 18.f, Y + 58.f, 23.f, Cream, .5f, 134.f);
	const int32 Lit = Percent > 0 ? FMath::Clamp(FMath::CeilToInt(Percent / 20.f), 1, 5) : 0;
	for (int32 i = 0; i < 5; ++i) { Fill(i < Lit ? Accent : Slot, X - 49.f + 27.6f * i, Y + 83.f, 23.6f, 5.f); }
}

void AClawHUD::DrawTeams()
{
	using namespace ClawHudUtil;
	if (Teams.Num() == 0) { return; }
	const float H = 20.f + TeamRow * Teams.Num(), Top = ViewH - Margin - H;
	const float NameX = EdgeX + 52.f, BarW = TeamNameW + 20.f;
	const float CountX = EdgeX + TeamNameW + 101.f;
	if (Cup.bActive && !bOver)
	{
		Fill(DeepTeal, EdgeX, Top - 54.f, TeamPanelW, 48.f);
		Badge(EClawIcon::Trophy, EdgeX + 26.f, Top - 30.f, 34.f);
		Label(CT_FMT("Hofmeisterschaft   %d : %d   ·   2 Siege", "Courtyard Cup   %d : %d   ·   First to two", Cup.Wins[0], Cup.Wins[1]),
			EdgeX + 51.f, Top - 45.f, 25.f, Cream, 0.f, TeamPanelW - 62.f);
	}
	Panel(EdgeX, Top, TeamPanelW, H, Gold);
	for (int32 i = 0; i < Teams.Num(); ++i)
	{
		const FClawTeamView& Team = Teams[i];
		// The highlighted row is the team on turn, and the winner once the match is over.
		const bool bTurnRow = i == (bOver ? Winner : ActiveTeam), bStanding = Team.Alive > 0;
		const float Y = Top + 10.f + TeamRow * i;
		const float HpShare = FMath::Clamp(Team.Hp / FMath::Max(PeakHp[i], 1.f), 0.f, 1.f);
		if (bTurnRow)
		{
			// In the colour of that team, with neutral lines. Teal and gold looked like two other teams.
			Fill(FMath::Lerp(Solid, Legible(Team.Color), .13f), EdgeX + 8.f, Y, TeamPanelW - 16.f, TeamRow);
			Fill(Cream, EdgeX + 8.f, Y, TeamPanelW - 16.f, 2.f);
			Fill(Cream, EdgeX + 8.f, Y + TeamRow - 2.f, TeamPanelW - 16.f, 2.f);
		}
		else if (i > 0) { Fill(Slot, EdgeX + 14.f, Y, TeamPanelW - 28.f, 1.f); }

		if (bTurnRow) { Badge(bOver ? EClawIcon::Trophy : EClawIcon::Play, EdgeX + 12.f, Y + 18.f, 20.f); }
		else { Fill(Team.Color, EdgeX + 8.f, Y + 3.f, 6.f, TeamRow - 6.f); }
		TeamMark(i, EdgeX + 33.f, Y + 18.f, 11.f, bStanding ? Legible(Team.Color) : Slot, bTurnRow ? Cream : Solid);

		Label(Team.Name, NameX, Y + 1.f, 24.f, bStanding ? Cream : Muted, 0.f, BarW);
		Fill(bTurnRow ? Solid : Slot, NameX - 1.f, Y + 25.f, BarW + 2.f, 8.f);
		Fill(Legible(Team.Color), NameX, Y + 26.f, BarW * HpShare, 6.f);

		if (bStanding && Team.bLook) { CatFace(Team.Portrait, true, CountX, Y + 18.f, 34.f); }
		else { Badge(EClawIcon::Cat, CountX, Y + 18.f, 34.f, bStanding ? 1.f : .35f); }
		Label(FString::FromInt(Team.Alive), CountX + 21.f, Y + 5.f, 25.f, bStanding ? Cream : Muted, 0.f, 32.f);
		const FLinearColor HpTint = !bStanding ? Muted : HpShare <= .25f ? Alarm : Cream;
		Label(CT_FMT("%d LP", "%d HP", FMath::RoundToInt(Team.Hp)), EdgeX + TeamPanelW - 12.f, Y + 5.f, 25.f, HpTint, 1.f, 78.f);
	}
}

void AClawHUD::TakeChart(const TSharedPtr<FJsonObject>& Next)
{
	// An update can arrive while a different menu is open or multiple replies
	// are read in one tick. Consume it before the HUD chooses its visible panels.
	constexpr int32 N=112;
	FString Image;
	if (!Next.IsValid() || !Next->TryGetStringField(TEXT("chart"),Image)) { return; }
	TArray<uint8> Bytes;
	if (Image.Len()!=((N*N*4+2)/3)*4 || !FBase64::Decode(Image,Bytes) || Bytes.Num()!=N*N*4) { return; }
	if (!RadarSurface || !RadarSurface->GetResource())
	{
		RadarSurface=UTexture2D::CreateTransient(N,N,PF_B8G8R8A8,NAME_None,TConstArrayView64<uint8>(Bytes.GetData(),Bytes.Num()));
		if (RadarSurface && !RadarSurface->GetResource()) { RadarSurface->UpdateResource(); }
		return;
	}
	// Reuse a single texture for craters and tides. Retain the pixels until the render command completes.
	auto Upload=MakeShared<TArray<uint8>,ESPMode::ThreadSafe>(MoveTemp(Bytes));
	static FUpdateTextureRegion2D Entire(0,0,0,0,N,N);
	RadarSurface->UpdateTextureRegions(0,1,&Entire,N*4,4,Upload->GetData(),
		[Upload](uint8*,const FUpdateTextureRegion2D*){ (void)Upload; });
}

void AClawHUD::DrawMapCrates()
{
	using namespace ClawHudUtil;
	const TArray<FVal>* Crates = GetList(Frame, TEXT("crates"));
	if (!Crates) { return; }
	for (int32 i = 0; i + 3 < Crates->Num(); i += 4)
	{
		// The middle of the box, in the units of Unreal like the tags of the cats.
		const FVector Place((*Crates)[i]->AsNumber() * 2., (*Crates)[i + 2]->AsNumber() * 2., ((*Crates)[i + 1]->AsNumber() + 10.) * 2.);
		const FVector Screen = Project(Place);
		if (Screen.Z <= 0.) { continue; }
		const float X = static_cast<float>(Screen.X) / Unit, Y = static_cast<float>(Screen.Y) / Unit;
		if (X < 20.f || X > ViewW - 20.f || Y < 20.f || Y > ViewH - 20.f) { continue; }
		const float New = FMath::Clamp(static_cast<float>((*Crates)[i + 3]->AsNumber()), 0.f, 1.f);
		Disc(X, Y, 22.f, Solid);
		Ring(X, Y, 22.f, New > 0.f ? Gold : Cream, New > 0.f ? 4.f : 2.f);
		if (New > 0.f)
		{
			const float Beat = FMath::Frac(SimTime * 1.1f);
			Ring(X, Y, 24.f + 22.f * Beat, Gold.CopyWithNewOpacity(FMath::Min(1.f, New * 3.f) * (1.f - Beat)), 4.f);
		}
		Badge(EClawIcon::Crate, X, Y, 38.f);
	}
}

void AClawHUD::DrawMinimap()
{
	using namespace ClawHudUtil;
	const float Left = ViewW - EdgeX - MapSize, Top = ViewH - Margin - CardH - MapGap - MapSize;
	const float Pad = 14.f, Inner = MapSize - Pad * 2.f;
	Panel(Left, Top, MapSize, MapSize, Gold);
	Fill(DeepTeal, Left + Pad, Top + Pad, Inner, Inner);
	if (RadarSurface && RadarSurface->GetResource())
	{
		DrawTexture(RadarSurface.Get(),(Left+Pad)*Unit,(Top+Pad)*Unit,Inner*Unit,Inner*Unit,0.f,0.f,1.f,1.f,FLinearColor::White);
	}
	const FLinearColor Grid = Srgb(209,244,246,.15f);
	for (int32 i = 1; i < 4; ++i)
	{
		Fill(Grid, Left + Pad + Inner * i * .25f, Top + Pad, 1.f, Inner);
		Fill(Grid, Left + Pad, Top + Pad + Inner * i * .25f, Inner, 1.f);
	}
	// Maps differ in size, see chart() in Host.cjs. The picture always covers the whole field.
	float FieldW = WorldSize, FieldD = WorldSize;
	if (const TArray<FVal>* Field = GetList(Frame, TEXT("field")); Field && Field->Num() == 2)
	{
		FieldW = FMath::Max(1.f, static_cast<float>((*Field)[0]->AsNumber()));
		FieldD = FMath::Max(1.f, static_cast<float>((*Field)[1]->AsNumber()));
	}
	auto MapX = [=](double Value) { return Left + Pad + Inner * FMath::Clamp(static_cast<float>(Value) / FieldW, 0.f, 1.f); };
	auto MapY = [=](double Value) { return Top + Pad + Inner * FMath::Clamp(static_cast<float>(Value) / FieldD, 0.f, 1.f); };
	// x, y, z and how new it is, see chart() in Host.cjs. The rings lie below all crate symbols.
	if (const TArray<FVal>* Crates=GetList(Frame,TEXT("crates")))
	{
		for (int32 i=0;i+3<Crates->Num();i+=4)
		{
			const float New=FMath::Clamp(static_cast<float>((*Crates)[i+3]->AsNumber()),0.f,1.f);
			if (New<=0.f) { continue; }
			const float Beat=FMath::Frac(SimTime*1.1f);
			Ring(MapX((*Crates)[i]->AsNumber()),MapY((*Crates)[i+2]->AsNumber()),12.f+9.f*Beat,Gold.CopyWithNewOpacity(FMath::Min(1.f,New*3.f)*(1.f-Beat)),3.f);
		}
	}
	if (const TArray<FVal>* Crates=GetList(Frame,TEXT("crates")))
	{
		for (int32 i=0;i+3<Crates->Num();i+=4)
		{
			Badge(EClawIcon::Crate,MapX((*Crates)[i]->AsNumber()),MapY((*Crates)[i+2]->AsNumber()),25.f);
		}
	}
	for (int32 i = 0; i < Cats.Num(); ++i)
	{
		if (i == ActiveCat) { continue; }
		const float CatX = MapX(Cats[i].Pos.X), CatY = MapY(Cats[i].Pos.Z);
		TeamMark(Cats[i].Team, CatX, CatY, 9.f, Legible(TeamTint(Cats[i].Team)), Solid);
		if (Cats[i].bLow)
		{
			// A red waterline below the symbol, so shape and colour of the team stay readable.
			Fill(Solid, CatX - 10.f, CatY + 9.f, 20.f, 6.f);
			Fill(Alarm, CatX - 9.f, CatY + 10.f, 18.f, 4.f);
		}
	}
	if (Cats.IsValidIndex(ActiveCat))
	{
		const float X = MapX(Cats[ActiveCat].Pos.X), Y = MapY(Cats[ActiveCat].Pos.Z);
		const float Yaw = FMath::DegreesToRadians(static_cast<float>(ViewRot.Yaw));
		for (int32 Side = -1; Side <= 1 && !bOverview; Side += 2)
		{
			const float Angle = Yaw + .42f * Side;
			Stroke(X, Y, FMath::Clamp(X + 34.f * FMath::Cos(Angle), Left + Pad, Left + Pad + Inner),
				FMath::Clamp(Y + 34.f * FMath::Sin(Angle), Top + Pad, Top + Pad + Inner), Cream, 2.f);
		}
		Disc(X, Y, 15.f, Solid);
		Ring(X, Y, 15.f, Cats[ActiveCat].bLow ? Alarm : Gold, 2.5f);
		TeamMark(Cats[ActiveCat].Team, X, Y, 11.f, Legible(TeamTint(Cats[ActiveCat].Team)), Cream);
	}
	if (bMissionGoal) { Ring(MapX(MissionGoal.X), MapY(MissionGoal.Z), 9.f, Gold, 3.f); }
	Label(TEXT("N"), Left + MapSize * .5f, Top + Pad + 1.f, 20.f, Gold, .5f);
	DrawTide(Left + MapSize, Top - 8.f);
}

void AClawHUD::DrawTide(float Right, float Bottom)
{
	using namespace ClawHudUtil;
	if (TideNote.IsEmpty()) { return; }
	const float W = FMath::Clamp(TextWidth(TideNote, 26.f) + 62.f, MapSize, CardW), X = Right - W, Y = Bottom - TideH;
	Fill(Ink, X, Y, W, TideH);
	Fill(bTideAlarm ? Alarm : Gold, X, Y + TideH - 3.f, W, 3.f);
	Badge(bTideAlarm ? EClawIcon::Warning : EClawIcon::Clock, X + 24.f, Y + 17.f, 30.f);
	Label(TideNote, X + 46.f, Y + 4.f, 26.f, Cream, 0.f, W - 58.f);
}

void AClawHUD::DrawWeapon()
{
	using namespace ClawHudUtil;
	const TArray<FVal>* Arsenal = GetList(Frame, TEXT("arsenal"));
	const FObj Item = Arsenal && Arsenal->IsValidIndex(WeaponSlot) ? AsObject((*Arsenal)[WeaponSlot]) : FObj();
	const float X = ViewW - EdgeX - CardW, Y = ViewH - Margin - CardH;
	// A piloted weapon stays live while the retreat clock runs. Everything else is done by then.
	const bool bSettled = Phase == TEXT("settle"), bPiloted = WeaponId == TEXT("tomcatAce") || WeaponId == TEXT("roboVac");
	const bool bSpent = bSettled || (Phase == TEXT("retreat") && !bPiloted);
	Panel(X, Y, CardW, CardH, bCharging ? Teal : bSpent ? Muted : Gold);
	Fill(Slot,X+9.f,Y+9.f,86.f,77.f);
	Fill(bCharging?Teal:bSpent?Muted:Gold,X+9.f,Y+9.f,4.f,77.f);
	const bool bArt = Item.IsValid() && WeaponIcon(WeaponSlot, X + 54.f, Y + 47.f, 82.f, bSpent ? .45f : 1.f);
	const float Left = bArt ? 108.f : 18.f;
	Label(Item.IsValid() ? GetStr(Item, TEXT("name")) : FString(CT_UI("Keine Waffe", "No weapon")), X + Left, Y + 10.f, 34.f, Cream, 0.f, CardW - Left - 15.f);
	const float StockW = CardW - Left - 15.f - (bCharging ? 108.f : 0.f);
	const float JetMax = GetNum(Frame, TEXT("jetMax"));
	const float JetFuel = FMath::Clamp(GetNum(Frame, TEXT("jetFuel")), 0.f, JetMax);
	if (JetMax > 0.f)
	{
		const float W = CardW - 36.f;
		const FLinearColor FuelColor = JetFuel <= 2.f ? Alarm : Teal;
		const FString Thrust = CT_FMT("Schub %.1f s", "Thrust %.1f s", JetFuel);
		Label(ClawUi::English() ? Thrust : Thrust.Replace(TEXT("."), TEXT(",")), X + Left, Y + 50.f, 26.f, FuelColor, 0.f, StockW);
		Fill(Slot, X + 18.f, Y + 98.f, W, 10.f);
		Fill(FuelColor, X + 18.f, Y + 98.f, W * JetFuel / JetMax, 10.f);
		return;
	}
	if (Item.IsValid()) { Label(StockText(FMath::RoundToInt(GetNum(Item, TEXT("ammo"))), true), X + Left, Y + 50.f, 26.f, Gold, 0.f, StockW); }
	if (bCharging) { Label(CT_FMT("Kraft %d %%", "Power %d%%", FMath::RoundToInt(Power * 100.f)), X + CardW - 15.f, Y + 50.f, 26.f, Cream, 1.f, 102.f); }

	// The bottom strip answers the next question: what is left, how long, how far or how strong.
	const float StripX = X + 18.f, StripR = X + CardW - 15.f, TextY = Y + 87.f;
	if (Item.IsValid() && !bCharging)
	{
		if (bSpent)
		{
			Label(bSettled ? CT_UI("Zug beendet", "Turn over") : CT_UI("Angriff beendet", "Attack over"), StripX, TextY, 24.f, Muted, 0.f, CardW - 36.f);
			return;
		}
		if (ShotsMax > 0)
		{
			DrawShots(StripX, Y + 94.f, ShotsMax > 4 ? 150.f : 84.f, 13.f);
			Label(CT_FMT("Noch %d Schuss", "Shots left: %d", ShotsLeft), StripR, TextY, 24.f, ShotsLeft < ShotsMax ? Gold : Cream, 1.f, 145.f);
			return;
		}
		if (WeaponId == TEXT("hairball") || WeaponId == TEXT("catnipCluster"))
		{
			Badge(EClawIcon::Clock, StripX + 12.f, Y + 101.f, 28.f);
			Label(FuseText(FuseSeconds), StripX + 32.f, TextY, 24.f, Cream, 0.f, 150.f);
			if (IsMyTurn()) { Label(CT_UI("Tasten 1 bis 5", "Keys 1 to 5"), StripR, TextY + 2.f, 21.f, Muted, 1.f, 120.f); }
			return;
		}
		if (WeaponId == TEXT("jetpack") && IsMyTurn() && GetNum(Item, TEXT("ammo")) != 0.f)
		{
			const FString Trigger = GetStr(Frame, TEXT("trigger"));
			const TCHAR* JetTip = Trigger == TEXT("thrust")
				? (AimPress.IsEmpty() ? CT_UI("Start · W, S oder Leertaste", "Launch · W, S or Space") : CT_UI("Start · Leertaste", "Launch · Space"))
				: Trigger == TEXT("launch") ? CT_UI("Linksklick · Jet starten", "Left click · Launch jet")
				: CT_UI("Linksklick · Jet anlegen", "Left click · Ready jet");
			Label(JetTip, StripX, TextY, 24.f, Cream, 0.f, CardW - 36.f);
			return;
		}
		if (WeaponId == TEXT("pawSwipe"))
		{
			Label(PawText(), StripX, TextY, 24.f, Cream, 0.f, CardW - 36.f);
			return;
		}
	}
	Fill(Slot, X + 18.f, Y + 92.f, CardW - 36.f, 12.f);
	if (bCharging && Power > 0.f) { Fill(Power > .85f ? Alarm : Teal, X + 18.f, Y + 92.f, (CardW - 36.f) * Power, 12.f); }
	for (int32 i=1;i<10;++i) { Fill(Solid,X+18.f+(CardW-36.f)*float(i)*.1f,Y+92.f,2.f,12.f); }
	if (MissionPower > 0.f && Phase == TEXT("aim"))
	{
		const float At = X + 18.f + (CardW - 36.f) * MissionPower;
		Fill(Solid, At - 4.f, Y + 86.f, 8.f, 24.f);
		Fill(FLinearColor::White, At - 2.f, Y + 87.f, 4.f, 22.f);
	}
}

FVector2D AClawHUD::MapCursor() const
{
	using namespace ClawHudUtil;
	double U = .5, V = .5;
	const TArray<FVal>* Cursor = GetList(Frame, TEXT("cursor"));
	if (!Cursor || Cursor->Num() != 2 || !(*Cursor)[0].IsValid() || !(*Cursor)[1].IsValid()
		|| !(*Cursor)[0]->TryGetNumber(U) || !(*Cursor)[1]->TryGetNumber(V))
	{
		U = V = .5;
	}
	return FVector2D(ViewW * U, ViewH * V);
}

void AClawHUD::DrawReticle()
{
	using namespace ClawHudUtil;
	float X = ViewW * .5f, Y = ViewH * .5f;
	const FObj* MarkPtr = nullptr;
	FObj Mark;
	if (Frame->TryGetObjectField(TEXT("reticle"), MarkPtr) && MarkPtr) { Mark = *MarkPtr; }
	const bool bPower = GetFlag(Mark, TEXT("charge"), false);
    if (!bOverview && !GetFlag(Mark, TEXT("aim"), false))
    {
        const TArray<FVal>* Bearing = GetList(Frame, TEXT("bearing"));
        double U=0., V=0., Edge=0.;
        if (Bearing && Bearing->Num()==3 && (*Bearing)[0]->TryGetNumber(U) && (*Bearing)[1]->TryGetNumber(V)
            && (*Bearing)[2]->TryGetNumber(Edge) && U>0. && U<1. && V>0. && V<1.)
        {
            X=ViewW*float(U); Y=ViewH*float(V);
            if (Edge>0. && (bPower || GetFlag(Mark,TEXT("dot"),false)))
            {
                const float CueY=Y+(V<.5?48.f:-76.f);
                Fill(Ink,X-21.f,CueY-4.f,42.f,38.f);
                Label(TEXT("Q"),X,CueY,27.f,Gold,.5f);
            }
        }
    }
	if (bOverview)
	{
		if (!GetFlag(Mark, TEXT("target"), true)) { return; }
		const FVector2D Cursor = MapCursor();
		X = static_cast<float>(Cursor.X);
		Y = static_cast<float>(Cursor.Y);
	}
	else if (!bPower && !GetFlag(Mark, TEXT("aim"), false))
	{
		const bool bLocalTurn = Room.State == FClawNet::Off || Room.bMine;
		if (bLocalTurn && !bHandoff && GetFlag(Mark, TEXT("dot"), false))
		{
			Fill(FLinearColor(0.f, 0.f, 0.f, .3f), X - 3.f, Y - 3.f, 6.f, 6.f);
			Fill(FLinearColor(Cream.R, Cream.G, Cream.B, .6f), X - 2.f, Y - 2.f, 4.f, 4.f);
		}
		DrawAimCue(X, Y, false);
		return;
	}
	for (int32 Pass = 0; Pass < 2; ++Pass)
	{
		const FLinearColor& Color = Pass == 0 ? Solid : Cream;
		const float Width = Pass == 0 ? 6.f : 2.5f;
		Ring(X, Y, 16.f, Color, Width);
		Stroke(X - 27.f, Y, X - 10.f, Y, Color, Width);
		Stroke(X + 10.f, Y, X + 27.f, Y, Color, Width);
		Stroke(X, Y - 27.f, X, Y - 10.f, Color, Width);
		Stroke(X, Y + 10.f, X, Y + 27.f, Color, Width);
	}
	Fill(Gold, X - 2.f, Y - 2.f, 4.f, 4.f);
	if (bPower && Power > 0.f)
	{
		Ring(X, Y, 38.f, Solid, 10.f);
		Ring(X, Y, 38.f, Power > .85f ? Alarm : Gold, 6.f, Power);
		if (MissionPower > 0.f)
		{
			// Match the card's high-contrast tick to the clockwise charge ring.
			const float DX = FMath::Sin(Tau * MissionPower), DY = -FMath::Cos(Tau * MissionPower);
			Stroke(X + DX * 30.f, Y + DY * 30.f, X + DX * 46.f, Y + DY * 46.f, Solid, 8.f);
			Stroke(X + DX * 30.f, Y + DY * 30.f, X + DX * 46.f, Y + DY * 46.f, FLinearColor::White, 4.f);
		}
		if (!bOverview)
		{
			// The same figure as on the weapon card, where the eyes are during the charge.
			const float Left = X - PowerW * .5f, Top = Y + PowerTop;
			Fill(Ink, Left, Top, PowerW, PowerH);
			Fill(Power > .85f ? Alarm : Gold, Left, Top + PowerH - 3.f, PowerW, 3.f);
			Label(CT_FMT("%d %%", "%d%%", FMath::RoundToInt(Power * 100.f)), X, Top + 2.f, 26.f, Cream, .5f, PowerW - 8.f);
		}
	}
	if (bPitch) { DrawPitch(X, Y); }
	DrawAimCue(X, Y, true);
}

void AClawHUD::DrawAimCue(float X, float Y, bool bAiming)
{
	using namespace ClawHudUtil;
	if (bOverview || Phase != TEXT("aim") || !IsMyTurn()) { return; }
	if (ShotsMax > 0 && (bAiming || ShotsLeft < ShotsMax))
	{
		const float Wide = ShotsMax > 4 ? 120.f : 56.f;
		DrawShots(X - Wide * .5f, Y + 52.f, Wide, 11.f);
	}
	if (bDrift && bAiming) { DrawDrift(X - DriftGap, Y); }
	// No text for a clear muzzle. The simulation only looks a short way ahead and promises no hit.
	if (!AimWarn.IsEmpty())
	{
		const float WarnX = X - AimWarnW * .5f, WarnY = Y + WarnTop;
		Fill(Ink, WarnX, WarnY, AimWarnW, WarnH);
		Fill(bAimDanger ? Alarm : Gold, WarnX, WarnY + WarnH - 3.f, AimWarnW, 3.f);
		Badge(EClawIcon::Warning, WarnX + 24.f, WarnY + 17.f, 30.f);
		Label(AimWarn, WarnX + 46.f, WarnY + 3.f, 26.f, Cream);
	}
	if (WeaponId != TEXT("pawSwipe") || (!bAiming && PawCue == 0)) { return; }
	const FString Words(PawCue == 1 ? CT_UI("In Reichweite", "In range") : PawCue == 2 ? CT_UI("Eigene Katze nah", "Teammate close")
		: PawCue == 3 ? CT_UI("Bierdeckel", "Coaster") : CT_UI("Zu weit weg", "Too far away"));
	const FLinearColor Edge = PawCue == 1 ? Teal : PawCue == 2 ? Alarm : PawCue == 3 ? Gold : Muted;
	const float W = TextWidth(Words, 26.f) + 28.f, Left = X - W * .5f, Top = Y + 46.f;
	Fill(Ink, Left, Top, W, 36.f);
	Fill(Edge, Left, Top + 33.f, W, 3.f);
	Label(Words, X, Top + 2.f, 26.f, PawCue == 0 ? Muted : Cream, .5f);
}

void AClawHUD::DrawDrift(float X, float Y)
{
	using namespace ClawHudUtil;
	const float Length = FMath::Sqrt(WindX * WindX + WindZ * WindZ);
	const int32 Percent = FMath::RoundToInt(100.f * Length / FMath::Max(FullWind, .0001f));
	if (Percent <= 0) { return; }
	// Up on the screen is straight ahead, as in DrawWind.
	const float Yaw = FMath::DegreesToRadians(static_cast<float>(ViewRot.Yaw));
	const float C = FMath::Cos(Yaw), S = FMath::Sin(Yaw);
	const float DX = (WindZ * C - WindX * S) / Length, DY = -(WindX * C + WindZ * S) / Length;
	const float Reach = DriftR * (.5f + .5f * FMath::Min(Percent / 100.f, 1.f));
	const float TipX = X + DX * Reach, TipY = Y + DY * Reach;
	for (int32 Pass = 0; Pass < 2; ++Pass)
	{
		const FLinearColor& Color = Pass == 0 ? Solid : Percent >= 67 ? Alarm : Percent >= 34 ? Gold : Teal;
		const float Width = Pass == 0 ? 8.f : 4.f;
		Stroke(X - DX * Reach, Y - DY * Reach, TipX, TipY, Color, Width);
		for (int32 Side = -1; Side <= 1; Side += 2)
		{
			Stroke(TipX, TipY, TipX - DX * 9.f - DY * 7.f * Side, TipY - DY * 9.f + DX * 7.f * Side, Color, Width);
		}
	}
	Fill(Ink, X - DriftW * .5f, Y + DriftR + 5.f, DriftW, 22.f);
	Label(CT_FMT("%d %%", "%d%%", Percent), X, Y + DriftR + 6.f, 20.f, Cream, .5f, DriftW - 6.f);
}

void AClawHUD::DrawShots(float X, float Y, float W, float H)
{
	using namespace ClawHudUtil;
	constexpr float Gap = 5.f;
	const float Each = (W - Gap * (ShotsMax - 1)) / FMath::Max(1, ShotsMax);
	for (int32 i = 0; i < ShotsMax; ++i)
	{
		const float Left = X + (Each + Gap) * i;
		Fill(Solid, Left - 2.f, Y - 2.f, Each + 4.f, H + 4.f);
		// A spent round keeps a hollow outline, so the count never depends on colour alone.
		Fill(i < ShotsLeft ? Gold : Muted, Left, Y, Each, H);
		if (i >= ShotsLeft) { Fill(Solid, Left + 1.5f, Y + 1.5f, Each - 3.f, H - 3.f); }
	}
}

void AClawHUD::DrawPitch(float X, float Y)
{
	using namespace ClawHudUtil;
	if (!Cats.IsValidIndex(ActiveCat)) { return; }
	const float Angle = Cats[ActiveCat].Pitch;
	const float Left = X + PitchGap, Top = Y - PitchH * .5f;
	const int32 Degrees = FMath::RoundToInt(FMath::RadiansToDegrees(Angle));
	const bool bHigh = Angle >= PitchMax - PitchSlack;
	const bool bLow = Angle <= PitchMin + PitchSlack;
	const bool bLimit = bHigh || bLow;
	Fill(Ink, Left, Top, PitchW, PitchH);
	Fill(bLimit ? Alarm : Teal, Left, Top, 3.f, PitchH);
	if (bLimit) { Fill(Alarm, Left, bHigh ? Top : Top + PitchH - 4.f, PitchW, 4.f); }
	const TCHAR* const Sign = Degrees > 0 ? TEXT("+") : TEXT("");
	Label(FString::Printf(TEXT("%s%d\u00B0"), Sign, Degrees), Left + PitchW - 10.f, Top + 3.f, 32.f, bLimit ? Alarm : Cream, 1.f, PitchW - 18.f);
}

void AClawHUD::DrawCatTags()
{
	using namespace ClawHudUtil;
	struct FTag { int32 Cat; float Dist; float U; float Foot; float Crown; float Paws; };
	TArray<FTag, TInlineAllocator<32>> Found;
	FTagSpace Space;
	const FVector Ahead = ViewRot.Vector(), Aside = ViewRot.RotateVector(FVector(0.f, HeadW * 2.f, 0.f));
	const FObj* AimPtr = nullptr;
	const bool bHideOwnTag = !bOverview && Frame.IsValid() && Frame->TryGetObjectField(TEXT("reticle"), AimPtr) && AimPtr
		&& GetFlag(*AimPtr, TEXT("aim"), false);
	for (int32 i = 0; i < Cats.Num(); ++i)
	{
		if (Cats[i].bCovered && !bOverview) continue;
		const FVector Top(Cats[i].Pos.X * 2.f, Cats[i].Pos.Z * 2.f, (Cats[i].Pos.Y + TagLift) * 2.f);
		const FVector Face = Top - FVector(0.f, 0.f, (TagLift - HeadLift) * 2.f);
		const FVector FaceRay = Face - ViewLoc, FaceAt = Project(Face);
		const bool bFaceAhead = FaceAt.Z > 0.f && FVector::DotProduct(FaceRay, Ahead) > 10.f;
		const float FaceU = static_cast<float>(FaceAt.X) / Unit, FaceV = static_cast<float>(FaceAt.Y) / Unit;
		const float Wide = bFaceAhead ? FMath::Abs(static_cast<float>(Project(Face + Aside).X) / Unit - FaceU) : 0.f;
		// Every head in the picture counts, also that of the active cat and of cats whose own tag finds no place.
		if (bFaceAhead && FaceRay.Size() > HeadNear && ShowsHead(Cats[i], FaceU, FaceV, ViewW, ViewH))
		{
			Space.Heads.Add(FTagHead{i, HeadBox(FaceU, FaceV, Wide)});
		}

		// In the over-the-shoulder view the active cat fills the foreground. Its
		// duplicate nameplate floats over distant cover and looks like a target.
		// Keep the top bar, changes in health and the overview's map label.
		const bool bFollowing = !bOverview && (Phase == TEXT("aim") || Phase == TEXT("start"))
			&& IsMyTurn() && FMath::IsNearlyZero(Cats[i].Change);
		if (i == ActiveCat && (bHideOwnTag || bFollowing)) { continue; }
		const FVector Ray = Top - ViewLoc;
		if (FVector::DotProduct(Ray, Ahead) <= 10.f) { continue; }
		const FVector Screen = Project(Top);
		const float U = static_cast<float>(Screen.X) / Unit, V = static_cast<float>(Screen.Y) / Unit;
		if (Screen.Z <= 0.f || U < 20.f || U > ViewW - 20.f || V > ViewH) { continue; }
		// At the upper edge the head may still be in the picture while the place above it is not.
		if (V < 20.f && (!bFaceAhead || FaceV < 20.f)) { continue; }
		// Seen from above, the point over the cat falls onto the cat. The tag then starts at the ears.
		const float Crown = bFaceAhead ? FaceV - Wide * HeadH / HeadW : V;
		Found.Add(FTag{i, i == ActiveCat ? -1.f : static_cast<float>(Ray.Size()), U, FMath::Min(V, Crown), Crown,
			bFaceAhead ? FaceV + Wide * PawsH / HeadW : V});
	}
	Found.Sort([](const FTag& A, const FTag& B) { return A.Dist < B.Dist; });

	// Fixed panels and the reticle are occupied before any tag is placed.
	auto Reserve = [&Space](float X, float Y, float W, float H) { Space.Used.Add(FBox2D(FVector2D(X, Y), FVector2D(X + W, Y + H))); };
	const float TeamH = 20.f + TeamRow * Teams.Num(), SideH = CardH + MapGap + MapSize;
	Reserve((ViewW - TopW) * .5f, TopY, TopW, TopH);
	Reserve(ViewW - EdgeX - 176.f, 20.f, 200.f, 146.f);
	Reserve(0.f, ViewH + 1.f, ViewW, 100.f); // a tag below the paws stays on the screen
	if (MissionNo > 0 || Room.State != FClawNet::Off || Frame->HasField(TEXT("range"))) { Reserve(Margin, TopY, FClawMission::PanelW, FClawMission::PanelH); }
	Reserve(EdgeX, ViewH - Margin - TeamH, TeamPanelW, TeamH);
	Reserve(ViewW - EdgeX - CardW, ViewH - Margin - SideH, CardW, SideH);
	Reserve(ViewW * .5f - 580.f, ViewH - 66.f, 1160.f, 66.f);
	if (!TideNote.IsEmpty()) { Reserve(ViewW - EdgeX - CardW, ViewH - Margin - SideH - 8.f - TideH, CardW, TideH); }
	if (bFlee) { Reserve((ViewW - FleeW) * .5f, ViewH * .22f, FleeW, FleeH); }
	if (Cats.IsValidIndex(Bill.Cat)) { Reserve(static_cast<float>(BillSeat().X), static_cast<float>(BillSeat().Y), BillW, BillH); }
	auto ReserveToast = [this, &Reserve](const FString& Message, float ToastY, int32 Team = INDEX_NONE)
	{
		if (Message.IsEmpty()) { return; }
		const float ToastW = ToastWidth(Message, ToastY, Team);
		Reserve((ViewW - ToastW) * .5f, ToastY, ToastW, 44.f);
	};
	if (Notice.IsEmpty()) { ReserveToast(BillNote, NewsY, BillNoteTeam); }
	else { ReserveToast(Notice, NewsY); }
	ReserveToast(Problem, 178.f);
	if (bShieldWarning) ReserveToast(CT_UI("Shields Up nicht best\u00E4tigt. Wenn kein Raum mehr offen ist, bitte Tailscale pr\u00FCfen.",
		"Shields Up not confirmed. If no room is open anymore, please check Tailscale."), 230.f);
	if (!bOverview) { Reserve(ViewW * .5f - 46.f, ViewH * .5f - 46.f, 92.f, 92.f); }
	else if (GetFlag(Frame, TEXT("mapMark"), false))
	{
		// The click counts right under the crosshair, so no tag may hide that spot.
		const FVector2D Cursor = MapCursor();
		Reserve(static_cast<float>(Cursor.X) - 40.f, static_cast<float>(Cursor.Y) - 40.f, 80.f, 80.f);
	}
	if (bPitch) { Reserve(ViewW * .5f + PitchGap, ViewH * .5f - PitchH * .5f, PitchW, PitchH); }
	const bool bCue = bCharging || (ShotsMax > 0 && (bHideOwnTag || ShotsLeft < ShotsMax))
		|| (WeaponId == TEXT("pawSwipe") && (bHideOwnTag || PawCue != 0));
	if (bCue && !bOverview && Phase == TEXT("aim") && IsMyTurn()) { Reserve(ViewW * .5f - 120.f, ViewH * .5f + 46.f, 240.f, 42.f); }
	if (bDrift) { Reserve(ViewW * .5f - DriftGap - DriftW * .5f, ViewH * .5f - DriftR - 4.f, DriftW, DriftR * 2.f + 31.f); }
	if (!AimWarn.IsEmpty()) { Reserve((ViewW - AimWarnW) * .5f, ViewH * .5f + WarnTop, AimWarnW, WarnH); }

	// Below roughly 860 x 480 pixels the tags grow, because the rest of the layout has shrunk so far.
	const float Px = Unit < .45f ? 30.f : 24.f, H = Px + 10.f, NameMax = Px * 7.f;
	const float MarkR = FMath::Max(9.f, 4.f / Unit), MarkW = MarkR * 2.f + 13.f;
	for (const FTag& Tag : Found)
	{
		const FClawCatView& Cat = Cats[Tag.Cat];
		// The cardboard fort promises to hide name and health. Only the team stays visible.
		const FString Health = Cat.bBoxed ? FString(CT_UI("Karton", "Box")) : FString::FromInt(FMath::RoundToInt(Cat.Hp));
		const int32 Delta = Cat.bBoxed ? 0 : FMath::RoundToInt(Cat.Change);
		const TCHAR* const Sign = Delta > 0 ? TEXT("+") : TEXT("");
		const FString Change = Delta != 0 ? FString::Printf(TEXT("%s%d"), Sign, Delta) : FString();
		const bool bRoof = bOverview && Cat.bCovered; // cover from above, only where the map shows the cat anyway
		// The receipt follows the clear line of this camera, never the map, so it cannot give a hidden cat away.
		const bool bOwes = Bill.bSeen && Tag.Cat == Bill.Cat;
		const float HealthW = TextWidth(Health, Px), ChangeW = Delta != 0 ? TextWidth(Change, Px) + 9.f : 0.f;
		const float Fixed = MarkW + HealthW + ChangeW + (bRoof ? 30.f : 0.f) + (bOwes ? 26.f : 0.f) + 9.f;
		// In the first lesson identify both sides even with custom team colours.
		const bool bTeach = MissionNo == 1 && RoundNo == 1 && Phase == TEXT("aim") && IsMyTurn() && !bOverview;
		const FString Title = bTeach ? FString(Cat.Team == 0 ? CT_UI("Eigenes Team", "Ally") : CT_UI("Gegner", "Rival")) : Cat.Name;
		const bool bCompact = !bTeach && !bOverview && Found.Num() >= 4 && Tag.Cat != ActiveCat
			&& !bOwes && Delta == 0 && FMath::Abs(Tag.U - ViewW * .5f) > ViewW * .14f;
		float NameW = !Cat.bBoxed && !bCompact ? FMath::Min(TextWidth(Title, Px), NameMax) + 10.f : 0.f;
		FTagWish Wish;
		Wish.Cat = Tag.Cat;
		Wish.U = Tag.U;
		Wish.Foot = Tag.Foot;
		Wish.Crown = Tag.Crown;
		Wish.Paws = Tag.Paws;
		Wish.Full = Fixed + NameW;
		Wish.Short = Fixed;
		Wish.H = H;
		if (Tag.Cat == ActiveCat)
		{
			// Already named in the top bar, so it neither climbs nor gets a shorter form.
			Wish.Rows = 1;
			Wish.Short = Wish.Full;
		}
		const FBox2D Place = SeatTag(Space, Wish, ViewW);
		if (!Place.bIsValid) { continue; }
		Space.Used.Add(Place);
		const float X = static_cast<float>(Place.Min.X), Y = static_cast<float>(Place.Min.Y);
		const float W = static_cast<float>(Place.Max.X - Place.Min.X);
		if (W < Wish.Full - 1.f) { NameW = 0.f; }
		const FLinearColor Tint = TeamTint(Cat.Team);
		Fill(Ink, X, Y, W, H);
		Fill(Tint, X, Y + H - 4.f, W, 4.f);
		// A solid block behind the symbol, so the team still reads when the symbol is only a few pixels wide.
		Fill(Tint, X, Y, MarkW - 2.f, H);
		TeamMark(Cat.Team, X + MarkR + 6.f, Y + (H - 4.f) * .5f, MarkR, Legible(Tint), Solid);
		float TextX = X + MarkW;
		if (NameW > 0.f)
		{
			// The name alone tells the team, there is no mark on the cat or below it.
			Label(Title, TextX, Y + 3.f, Px, Legible(Tint, NameLight), 0.f, NameMax);
			TextX += NameW;
		}
		Label(Health, TextX, Y + 3.f, Px, Cat.bBoxed ? Muted : Cat.Hp <= 25.f ? Alarm : Gold);
		TextX += HealthW;
		if (Delta != 0)
		{
			Label(Change, TextX + 9.f, Y + 3.f, Px, Delta > 0 ? Teal : Alarm);
			TextX += ChangeW;
		}
		if (bOwes)
		{
			BillMark(TextX + 17.f, Y + (H - 4.f) * .5f, 24.f);
			TextX += 26.f;
		}
		if (bRoof) { Badge(EClawIcon::Shield, TextX + 18.f, Y + (H - 4.f) * .5f, 28.f); }
	}
}

bool AClawHUD::HasSidePanel() const
{
	return MissionNo > 0 || Room.State == FClawNet::Play || Room.State == FClawNet::Hold;
}

FVector2D AClawHUD::BillSeat() const
{
	using namespace ClawHudUtil;
	return HasSidePanel() ? FVector2D(Margin, TopY + static_cast<float>(FClawMission::PanelH) + BillGap) : FVector2D(EdgeX, TopY);
}

float AClawHUD::SideEnd() const
{
	using namespace ClawHudUtil;
	if (!HasSidePanel()) { return 0.f; }
	return Cats.IsValidIndex(Bill.Cat) ? static_cast<float>(BillSeat().Y) + BillH : TopY + static_cast<float>(FClawMission::PanelH);
}

void AClawHUD::BillMark(float X, float Y, float H)
{
	using namespace ClawHudUtil;
	const float W = H * .7f, L = X - W * .5f, T = Y - H * .5f, Tooth = W * .2f, Row = H * .08f;
	Fill(Solid, L - 2.f, T - 2.f, W + 4.f, H + 4.f);
	Fill(Cream, L, T, W, H * .88f);
	for (int32 i = 0; i < 5; i += 2) { Fill(Cream, L + Tooth * i, T + H * .88f, Tooth, H * .12f); }
	Fill(Solid, L + W * .18f, T + H * .18f, W * .64f, Row);
	Fill(Solid, L + W * .18f, T + H * .36f, W * .4f, Row);
	Fill(Alarm, L + W * .18f, T + H * .6f, W * .64f, Row * 1.6f);
}

void AClawHUD::DrawBill()
{
	using namespace ClawHudUtil;
	if (!Cats.IsValidIndex(Bill.Cat)) { return; }
	const FClawCatView& Debtor = Cats[Bill.Cat];
	const float X = static_cast<float>(BillSeat().X), Y = static_cast<float>(BillSeat().Y);
	const float TextX = X + 68.f, TextR = X + BillW - 14.f, TextW = TextR - TextX;
	const FLinearColor Tint = TeamTint(Debtor.Team);
	Panel(X, Y, BillW, BillH, Bill.bDueNow ? Alarm : Gold);
	BillMark(X + 36.f, Y + BillH * .5f, 62.f);

	const FString Sum = CT_FMT("%d LP", "%d HP", Bill.Amount);
	const float SumW = FMath::Min(TextWidth(Sum, 30.f) + 2.f, 110.f);
	TeamMark(Debtor.Team, TextX + 11.f, Y + 22.f, 11.f, Legible(Tint), Cream);
	Label(Debtor.Name, TextX + 30.f, Y + 6.f, 28.f, Cream, 0.f, TextW - 30.f - SumW - 12.f);
	Label(Sum, TextR, Y + 5.f, 30.f, Gold, 1.f, SumW);
	Label(Bill.Due, TextX, Y + 37.f, 24.f, Bill.bDueNow ? Alarm : Cream, 0.f, TextW);
	// A paw marks the moment to act, so it never depends on the colour alone.
	const float TipX = Bill.bHand ? TextX + 26.f : TextX;
	if (Bill.bHand) { Paw(TextX + 10.f, Y + 75.f, 10.f, Teal); }
	Label(Bill.Tip, TipX, Y + 63.f, 22.f, Bill.bHand ? Teal : Muted, 0.f, TextR - TipX);
}

void AClawHUD::DescribeWeapon(const FString& Text, float X, float Y, float W, float H)
{
	TArray<FString> Words;
	Text.ParseIntoArrayWS(Words);
	TArray<FString> Lines;
	float Size = 30.f;
	for (;;)
	{
		Lines.Reset();
		FString Line;
		for (const FString& Word : Words)
		{
			const FString Next = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
			if (!Line.IsEmpty() && TextWidth(Next, Size) > W)
			{
				Lines.Add(Line);
				Line = Word;
			}
			else { Line = Next; }
		}
		if (!Line.IsEmpty()) { Lines.Add(Line); }
		if (Lines.Num() * Size * 1.18f <= H || Size <= 22.f) { break; }
		Size -= 2.f;
	}
	for (const FString& Line : Lines)
	{
		Label(Line, X, Y, Size, ClawHudUtil::Cream, 0.f, W);
		Y += Size * 1.18f;
	}
}

void AClawHUD::DrawArsenal()
{
	using namespace ClawHudUtil;
	bArsenalFilter = false;
	const TArray<FVal>* Arsenal = GetList(Frame, TEXT("arsenal"));
	const TArray<FVal>* Groups = GetList(Frame, TEXT("arsenalRows"));
	// The panel scales with the shorter screen axis. Up to seven rows fit.
	constexpr float W = 1780.f, H = 908.f, PitchX = 124.f, PitchY = 111.f;
	constexpr float DetailsW = 486.f;
	const float X = (ViewW - W) * .5f, Y = (ViewH - H - 56.f) * .5f;
	const float GridX = X + 247.f, GridY = Y + 108.f;
	const float Right = X + W - 24.f, Card = Right - DetailsW;
	const float Centre = Card + DetailsW * .5f;
	static const FLinearColor Tints[] = {
		Srgb(255,195,86), Srgb(255,129,91), Srgb(85,221,227), Srgb(252,140,174),
		Srgb(172,155,255), Srgb(107,212,151), Srgb(122,184,255)
	};
	constexpr int32 Rows = UE_ARRAY_COUNT(Tints);
	Fill(Dim, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Paw(X + 55.f, Y + 52.f, 24.f, Gold);
	Label(TEXT("Arsenal"), X + 94.f, Y + 17.f, 62.f, Cream);
	Label(CT_FMT("Runde %d", "Round %d", RoundNo), Right - 182.f, Y + 36.f, 29.f, Muted, 1.f);
	const FLinearColor Clock = TimeLeft <= 10.f ? Alarm : Gold;
	Ring(Right - 134.f, Y + 52.f, 15.f, Clock, 3.f);
	Stroke(Right - 134.f, Y + 43.f, Right - 134.f, Y + 52.f, Clock, 3.f);
	Stroke(Right - 134.f, Y + 52.f, Right - 126.f, Y + 56.f, Clock, 3.f);
	Label(FString::Printf(TEXT("%d s"), FMath::CeilToInt(TimeLeft)), Right, Y + 28.f, 44.f, Clock, 1.f, 104.f);
	Fill(Slot, X + 24.f, Y + 89.f, W - 48.f, 2.f);
	if (!Arsenal || !Arsenal->IsValidIndex(Choice) || !Groups || Groups->Num() != Rows)
	{
		Label(CT_UI("Kein Arsenal verf\u00FCgbar", "No arsenal available"), ViewW * .5f, Y + H * .5f, 34.f, Muted, .5f);
		return;
	}

	const FObj Pick = AsObject((*Arsenal)[Choice]);
	const int32 SelectedRow = FMath::Clamp(FMath::RoundToInt(GetNum(Pick, TEXT("row"))), 0, Rows - 1);
	const FLinearColor Accent = Tints[SelectedRow];

	// The host decides what is on screen: every weapon in its fixed place, or only the usable ones packed to the left.
	// Both lists follow the order of the arsenal. A frame without this block shows everything, as before.
	const FObj* FilterPtr = nullptr;
	FObj Filter;
	if (Frame->TryGetObjectField(TEXT("arsenalView"), FilterPtr) && FilterPtr) { Filter = *FilterPtr; }
	const bool bAll = GetFlag(Filter, TEXT("all"), true);
	const TArray<FVal>* Packed = bAll ? nullptr : GetList(Filter, TEXT("slots"));
	// Keep the fixed group numbers for colours and network cursors. Only their screen rows move.
	const TArray<FVal>* Lines = Packed ? GetList(Filter, TEXT("lines")) : nullptr;
	int32 LineOf[Rows];
	for (int32 Row = 0; Row < Rows; ++Row) { LineOf[Row] = Lines ? INDEX_NONE : Row; }
	if (Lines)
	{
		for (int32 i = 0; i < Lines->Num() && i < Rows; ++i)
		{
			double Group;
			if (!(*Lines)[i].IsValid() || !(*Lines)[i]->TryGetNumber(Group) || Group < 0. || Group >= Rows) { continue; }
			LineOf[static_cast<int32>(Group)] = i;
		}
	}
	const float StepY = Lines ? PitchY * Rows / FMath::Clamp(Lines->Num(), 5, Rows) : PitchY;
	const float CellH = StepY - 8.f, PadY = (StepY - PitchY) * .5f;
	const TArray<FVal>* Reasons = bAll ? GetList(Filter, TEXT("why")) : nullptr;
	bArsenalFilter = GetFlag(Filter, TEXT("toggle"), false);

	// The standard loadout only needs three columns. Use the extra room for
	// readable names. Pointer positions still refer to the same logical cells.
	constexpr int32 MostColumns = 9;
	int32 Columns = Packed ? 3 : 8;
	if (!Packed)
	{
		// A full group may hold one weapon more. All tiles then get a little narrower.
		for (const FVal& Value : *Arsenal)
		{
			Columns = FMath::Clamp(FMath::RoundToInt(GetNum(AsObject(Value), TEXT("col")))+1, Columns, MostColumns);
		}
	}
	if (Packed)
	{
		for (const FVal& Value : *Packed)
		{
			double Column;
			if (Value.IsValid() && Value->TryGetNumber(Column))
			{
				Columns = FMath::Max(Columns, FMath::Clamp(FMath::RoundToInt(Column)+1, 3, MostColumns));
			}
		}
	}
	const float StepX = 8.f*PitchX / Columns;
	const float TileW = StepX - 8.f;
	const bool bNames = Columns <= 4;
	int32 Ready[Rows] = {}, Counts[Rows] = {};
	int32 Total = 0;
	for (int32 i = 0; i < Arsenal->Num(); ++i)
	{
		const FObj Item = AsObject((*Arsenal)[i]);
		const int32 Row = FMath::RoundToInt(GetNum(Item, TEXT("row"), -1.f));
		if (Row < 0 || Row >= Rows) { continue; }
		const int32 Ammo = FMath::RoundToInt(GetNum(Item, TEXT("ammo")));
		const bool bReady = Ammo != 0 && GetFlag(Item, TEXT("enabled"), true);
		const bool bPick = i == Choice, bEquipped = i == WeaponSlot;
		++Counts[Row];
		if (bReady) { ++Ready[Row]; ++Total; }
		double Place = GetNum(Item, TEXT("col"), -1.f);
		if (Packed && !(Packed->IsValidIndex(i) && (*Packed)[i].IsValid() && (*Packed)[i]->TryGetNumber(Place))) { continue; }
		const int32 Col = static_cast<int32>(FMath::RoundToDouble(Place));
		if (Col < 0 || Col >= Columns || LineOf[Row] == INDEX_NONE) { continue; }
		const float CX = GridX + Col * StepX, CY = GridY + LineOf[Row] * StepY;
		const float IconX = CX + (bNames ? 57.f : TileW*.5f);
		if (bPick) { Fill(Gold,CX-3.f,CY-3.f,TileW+6.f,CellH+6.f); }
		Fill(bPick ? Srgb(62,58,66) : bReady ? Slot : Srgb(17,24,44), CX, CY, TileW, CellH);
		if (bNames)
		{
			Label(GetStr(Item,TEXT("name")),CX+111.f,CY+PadY+24.f,28.f,bPick ? Gold : Cream,0.f,TileW-123.f);
			Fill(Tints[Row],CX+111.f,CY+PadY+65.f,32.f,3.f);
		}
		if (!WeaponIcon(i, IconX, CY + CellH * .45f, FMath::Min(bPick ? 98.f : 92.f, TileW - 8.f), bReady || bPick ? 1.f : .50f) && !bNames)
		{
			Label(GetStr(Item, TEXT("name")), CX + TileW * .5f, CY + PadY + 30.f, 22.f, Cream, .5f, TileW - 8.f);
		}
		if (bEquipped)
		{
			Fill(Teal, CX, CY, 27.f, 24.f);
			Stroke(CX+6.f,CY+11.f,CX+11.f,CY+17.f,Solid,3.f);
			Stroke(CX+11.f,CY+17.f,CX+21.f,CY+6.f,Solid,3.f);
		}
		if (bReady)
		{
			const float BadgeX = CX + TileW - 18.f, BadgeY = CY + CellH - 14.f;
			Fill(Solid, BadgeX - 18.f, BadgeY - 14.f, 36.f, 28.f);
			if (Ammo < 0)
			{
				// Draw infinity without relying on glyph coverage in the fallback font.
				for (const float Sign : {-1.f,1.f}) { Ring(BadgeX + Sign*5.7f,BadgeY,5.7f,Teal,2.4f); }
			}
			else { Label(FString::FromInt(Ammo), BadgeX, BadgeY-13.f, 25.f, Cream, .5f, 32.f); }
		}
		else
		{
			// One word says why, the card on the right explains it.
			if (Reasons && Reasons->IsValidIndex(i) && (*Reasons)[i].IsValid())
			{
				Fill(Solid, CX, CY + CellH - 26.f, TileW, 26.f);
				Label((*Reasons)[i]->AsString(), CX + 7.f, CY + CellH - 24.f, 20.f, Muted, 0.f, TileW - (Ammo > 0 ? 40.f : 14.f));
			}
			if (Ammo > 0) { Label(FString::FromInt(Ammo),CX+TileW-15.f,CY+CellH-27.f,23.f,Muted,.5f); }
		}
	}
	for (int32 Row = 0; Row < Rows; ++Row)
	{
		if (LineOf[Row] == INDEX_NONE) { continue; }
		const float CY = GridY + StepY * LineOf[Row];
		const bool bHere = Row == SelectedRow;
		if (bHere) { Fill(Slot, X+24.f, CY, 213.f, CellH); }
		Fill(Tints[Row], X+24.f, CY + (bHere ? 0.f : 17.f), bHere ? 7.f : 4.f, bHere ? CellH : CellH-34.f);
		Label((*Groups)[Row]->AsString(), X+46.f, CY+PadY+18.f, 31.f, Tints[Row], 0.f, 185.f);
		Label(CT_FMT("%d / %d bereit", "%d / %d ready", Ready[Row], Counts[Row]), X+46.f, CY+PadY+57.f, 22.f, Ready[Row] ? Cream : Muted);
	}
	// The switch sits right above the grid, where the pointer leaves it upwards. See MENU_LIFT in Host.cjs.
	constexpr float TabW = 128.f, TabH = 46.f;
	const float TabX = X + 352.f, TabY = Y + 24.f;
	const bool bOnTab = bArsenalFilter && GetFlag(Filter, TEXT("point"), false);
	if (bArsenalFilter)
	{
		if (bOnTab) { Fill(Gold, TabX - 3.f, TabY - 3.f, TabW * 2.f + 6.f, TabH + 6.f); }
		for (int32 k = 0; k < 2; ++k)
		{
			const bool bOn = bAll == (k == 1);
			const float TX = TabX + TabW * k;
			Fill(bOn ? DeepTeal : Slot, TX, TabY, TabW, TabH);
			if (bOn) { Fill(Teal, TX, TabY + TabH - 4.f, TabW, 4.f); }
			Label(FString::Printf(TEXT("%s %d"), k == 0 ? CT_UI("Bereit", "Ready") : CT_UI("Alle", "All"), k == 0 ? Total : Arsenal->Num()),
				TX + TabW * .5f, TabY + 7.f, 26.f, bOn ? Cream : Muted, .5f, TabW - 12.f);
		}
		const float KeyW = FMath::Clamp(TextWidth(ArsenalFilterKey, 24.f) + 16.f, 30.f, 64.f), KeyX = TabX + TabW * 2.f + 10.f;
		Fill(DeepTeal, KeyX, TabY + 8.f, KeyW, 30.f);
		Label(ArsenalFilterKey, KeyX + KeyW * .5f, TabY + 9.f, 24.f, Gold, .5f, KeyW - 8.f);
	}
	else { Label(CT_FMT("%d von %d bereit", "%d of %d ready", Total, Arsenal->Num()), X+355.f, Y+36.f, 30.f, Teal); }
	if (Arsenal->IsValidIndex(WeaponSlot))
	{
		const FObj Held = AsObject((*Arsenal)[WeaponSlot]);
		Label(CT_FMT("Ausger\u00FCstet   %s", "Equipped   %s", *GetStr(Held,TEXT("name"))),Card-36.f,Y+36.f,29.f,Cream,1.f,545.f);
	}

	// Keep the virtual pointer in cell coordinates across local and remote resolutions.
	auto DrawPointer = [this](float PX, float PY)
	{
		Ring(PX,PY,10.f,Solid,5.f);
		Ring(PX,PY,10.f,Cream,2.4f);
		Disc(PX,PY,3.f,Gold);
	};
	const TArray<FVal>* Mouse = GetList(Frame,TEXT("menuPoint"));
	if (bOnTab) { DrawPointer(TabX + TabW, TabY + TabH - 8.f); }
	else if (Mouse && Mouse->Num()==2 && (*Mouse)[0].IsValid() && (*Mouse)[1].IsValid())
	{
		double MX, MY;
		if ((*Mouse)[0]->TryGetNumber(MX) && (*Mouse)[1]->TryGetNumber(MY)
			&& MX>=0. && MX<Columns && MY>=0. && MY<Rows)
		{
			const int32 Row = static_cast<int32>(MY);
			if (LineOf[Row] != INDEX_NONE)
			{
				DrawPointer(GridX+float(MX)*StepX-4.f, GridY+(LineOf[Row]+float(MY)-Row)*StepY-4.f);
			}
		}
	}

	// Selected weapon, including locked items, stays identifiable at full brightness.
	const float Inner = Card + 28.f, TextW = DetailsW - 56.f;
	Fill(Srgb(18,28,51),Card,GridY,DetailsW,PitchY*Rows-8.f);
	Fill(Accent,Card,GridY,DetailsW,4.f);
	Label((*Groups)[SelectedRow]->AsString().ToUpper(),Inner,GridY+22.f,25.f,Accent,0.f,TextW-184.f);
	if (Choice == WeaponSlot) { Label(CT_UI("Ausger\u00FCstet", "Equipped"),Right-28.f,GridY+20.f,27.f,Teal,1.f,172.f); }
	const float BadgeY = GridY+204.f;
	Disc(Centre,BadgeY,128.f,Srgb(31,46,76));
	Ring(Centre,BadgeY,132.f,Srgb(55,74,107),2.f);
	for (int32 k=0;k<12;++k)
	{
		const float A = Tau * k / 12.f;
		const float DX = FMath::Cos(A), DY = FMath::Sin(A);
		Stroke(Centre+DX*138.f,BadgeY+DY*138.f,Centre+DX*(k%3 ? 144.f : 152.f),BadgeY+DY*(k%3 ? 144.f : 152.f),k%3 ? Muted : Accent,3.f);
	}
	WeaponIcon(Choice,Centre,BadgeY,240.f);
	Label(GetStr(Pick,TEXT("name")),Inner,GridY+376.f,48.f,Cream,0.f,TextW);
	const int32 Stock = FMath::RoundToInt(GetNum(Pick,TEXT("ammo")));
	const bool bUsable = Stock != 0 && GetFlag(Pick,TEXT("enabled"),true);
	const int32 Unlock = FMath::RoundToInt(GetNum(Frame,TEXT("weaponMinRound"),1.f));
	const int32 Fuse = FMath::RoundToInt(GetNum(Frame,TEXT("weaponFuse")));
	// With a reason right below it, this line only names the stock.
	const FString Why = bUsable ? FString() : GetStr(Frame,TEXT("weaponWhy"));
	FString State = StockText(Stock,bUsable || !Why.IsEmpty());
	if (Why.IsEmpty() && Stock != 0 && !bUsable && RoundNo < Unlock) { State=CT_FMT("Ab Runde %d", "From round %d", Unlock); }
	Label(State,Inner,GridY+438.f,30.f,bUsable ? Teal : Gold,0.f,TextW-188.f);
	if (Fuse != 0) { Label(FuseText(Fuse),Right-28.f,GridY+438.f,28.f,Accent,1.f,180.f); }
	else
	{
		const FString PickId = GetStr(Pick,TEXT("id"));
		const int32 Rounds = Magazine(PickId);
		if (Rounds > 0) { Label(CT_FMT("%d Schuss", "%d shots", Rounds),Right-28.f,GridY+438.f,28.f,Accent,1.f,180.f); }
		else if (PickId == TEXT("pawSwipe")) { Label(PawText(),Right-28.f,GridY+439.f,26.f,Accent,1.f,250.f); }
	}
	Label(Why,Inner,GridY+476.f,25.f,Cream,0.f,TextW);
	const float Line = GridY + (Why.IsEmpty() ? 490.f : 516.f);
	Fill(Srgb(57,74,105),Inner,Line,TextW,2.f);

	// What one attack can do at most: bolt for the damage, target for the radius. Tools of movement have neither.
	const FString Hurt = GetStr(Frame,TEXT("weaponHurt"));
	const int32 Radius = FMath::RoundToInt(GetNum(Frame,TEXT("weaponRadius")));
	float StatX = Inner;
	if (!Hurt.IsEmpty())
	{
		Badge(EClawIcon::Bolt,StatX+17.f,Line+30.f,34.f);
		Label(Hurt+CT_UI(" LP", " HP"),StatX+42.f,Line+15.f,26.f,Gold,0.f,190.f);
		StatX += 245.f;
	}
	if (Radius > 0)
	{
		Badge(EClawIcon::Target,StatX+17.f,Line+30.f,34.f);
		Label(FString::Printf(TEXT("Radius %d"),Radius),StatX+42.f,Line+15.f,26.f,Cream,0.f,143.f);
	}
	const float HintY = Line + (Hurt.IsEmpty() && Radius <= 0 ? 26.f : 58.f);
	DescribeWeapon(GetStr(Frame,TEXT("weaponHint")),Inner,HintY,TextW,GridY+PitchY*Rows-16.f-HintY);
}

void AClawHUD::DrawHandoff(float X, float W)
{
	using namespace ClawHudUtil;
	if (!Cats.IsValidIndex(ActiveCat)) { return; }
	const FClawCatView& Next = Cats[ActiveCat];
	const bool bHasTeam = Teams.IsValidIndex(ActiveTeam), bBot = bHasTeam && Teams[ActiveTeam].bBot;
	const bool bMine = Room.State != FClawNet::Off && Room.bMine;
	const FString TeamName = bHasTeam ? Teams[ActiveTeam].Name : FString();
	FString Above = bTeamChanged ? CT_FMT("\u00DCbergabe an %s", "Over to %s", *TeamName) : TeamName;
	if (bMine) { Above = FString::Printf(TEXT("%s \u00B7 %s"), *TeamName, *Next.Name); }
	else if (bBot) { Above += TEXT(" \u00B7 Bot"); }
	const FString Shout = bMine ? FString(CT_UI("Du bist dran!", "Your turn!")) : CT_FMT("%s ist dran!", "%s is up!", *Next.Name);
	const FLinearColor Tint = Legible(TeamTint(ActiveTeam));

	// The screen edge repeats the team colour for everyone who is not looking at the panel.
	FLinearColor Glow = Tint;
	Glow.A = .9f * FMath::Clamp(HandoffLeft / .6f, 0.f, 1.f);
	Fill(Glow, 0.f, 0.f, ViewW, 9.f);
	Fill(Glow, 0.f, ViewH - 9.f, ViewW, 9.f);
	// Portrait, team symbol and clock of the top bar stay. Only name, health and status make room.
	const float Top = TopY + 8.f, H = TopH - 16.f, TextX = X + 16.f, TextW = W - 82.f;
	Fill(FMath::Lerp(Solid, Tint, .13f), X, Top, W, H);
	Fill(Tint, X, Top, 6.f, H);
	Fill(Tint, X, Top + H - 4.f, W, 4.f);
	Label(Above, TextX, Top + 2.f, 25.f, FMath::Lerp(Tint, Cream, .37f), 0.f, TextW);
	Label(Shout, TextX, Top + 26.f, BoldSize, Cream, 0.f, TextW);
	Badge(bBot ? EClawIcon::Bot : bTeamChanged ? EClawIcon::Flag : EClawIcon::Play, X + W - 34.f, Top + H * .5f - 2.f, 52.f);
}

void AClawHUD::DrawRetreat()
{
	using namespace ClawHudUtil;
	const float X = (ViewW - FleeW) * .5f, Y = ViewH * .22f, BarY = Y + FleeH - 16.f;
	const bool bFlight = WeaponId == TEXT("tomcatAce");
	const FLinearColor Edge = TimeLeft <= 2.f ? Alarm : Gold;
	Panel(X, Y, FleeW, FleeH, Edge);
	Badge(bFlight ? EClawIcon::Bolt : EClawIcon::Shield, X + 44.f, Y + 32.f, 52.f);
	Label(bFlight ? CT_UI("Kater-Ass im Flug", "Tomcat Ace flying") : CT_UI("Ab in Deckung!", "Take cover!"), X + 80.f, Y + 7.f, 44.f, Cream, 0.f, FleeW - 200.f);
	Label(FString::Printf(TEXT("%d s"), FMath::CeilToInt(TimeLeft)), X + FleeW - 20.f, Y + 7.f, 44.f, Edge, 1.f, 96.f);
	Fill(Slot, X + 20.f, BarY, FleeW - 40.f, 8.f);
	Fill(Edge, X + 20.f, BarY, (FleeW - 40.f) * FMath::Clamp(TimeLeft / ClockSpan, 0.f, 1.f), 8.f);
}

void AClawHUD::DrawRange()
{
	using namespace ClawHudUtil;
	const FObj* Data = nullptr;
	if (!Frame->TryGetObjectField(TEXT("range"), Data) || !Data) { return; }
	const bool bWeekly = GetStr(*Data, TEXT("kind")) == TEXT("weekly");
	const FString Title = bWeekly ? CT_FMT("Wochenwurf  %s", "Weekly Shot  %s", *GetStr(*Data, TEXT("code")))
		: FString(CT_UI("Schießstand", "Shooting Range"));
	const int32 Score = FMath::RoundToInt(GetNum(*Data, TEXT("score")));
	const int32 Best = FMath::RoundToInt(GetNum(*Data, TEXT("best")));
	const int32 Tries = FMath::RoundToInt(GetNum(*Data, TEXT("tries")));
	const FObj* Shot = nullptr;
	const bool bShot = (*Data)->TryGetObjectField(bOver ? TEXT("shot") : TEXT("last"), Shot) && Shot;
	const FString Stats = CT_FMT("Versuche %d   ·   Rekord %d/50", "Shots %d   ·   Best %d/50", Tries, Best);
	const FString Values = bShot ? CT_FMT("%d %% Kraft   ·   %d°", "%d%% power   ·   %d°",
		FMath::RoundToInt(100.f * GetNum(*Shot, TEXT("power"))),
		FMath::RoundToInt(FMath::RadiansToDegrees(GetNum(*Shot, TEXT("pitch"))))) : FString();
	if (bOver)
	{
		BlockMenu(EClawLayer::Result);
		const float X = ViewW * .5f - 380.f, Y = ViewH * .5f - 150.f;
		Panel(X, Y, 760.f, 300.f, Gold);
		Badge(Score == 50 ? EClawIcon::Trophy : EClawIcon::Target, X + 67.f, Y + 69.f, 78.f);
		Label(Title, X + 126.f, Y + 17.f, 32.f, Gold, 0.f, 605.f);
		Label(bShot ? CT_FMT("%d von 50 Punkten", "%d out of 50 points", Score) : FString(CT_UI("Zeit abgelaufen", "Time’s up")),
			X + 126.f, Y + 55.f, 52.f, Cream, 0.f, 605.f);
		Label(Stats, X + 30.f, Y + 131.f, 28.f, Teal, 0.f, 382.f);
		Label(Values, X + 730.f, Y + 131.f, 28.f, Cream, 1.f, 304.f);
		Fill(Gold, X + 30.f, Y + 195.f, 416.f, 74.f);
		Label(CT_UI("F5   Noch einmal", "F5   Try again"), X + 238.f, Y + 210.f, 35.f, Solid, .5f, 388.f);
		Button(EKeys::F5, X + 30.f, Y + 195.f, 416.f, 74.f);
		Fill(Slot, X + 462.f, Y + 195.f, 268.f, 74.f);
		Label(CT_UI("F2   Menü", "F2   Menu"), X + 596.f, Y + 211.f, 33.f, Cream, .5f, 244.f);
		Button(EKeys::F2, X + 462.f, Y + 195.f, 268.f, 74.f);
		return;
	}

	const float X = Margin, Y = TopY, W = FClawMission::PanelW;
	Panel(X, Y, W, FClawMission::PanelH, Teal);
	Label(Title, X + 14.f, Y + 5.f, 27.f, Gold, 0.f, W - 146.f);
	Label(CT_UI("F5   Neu", "F5   Retry"), X + W - 14.f, Y + 7.f, 23.f, Cream, 1.f, 108.f);
	Label(bShot ? CT_FMT("Zuletzt   %s", "Last shot   %s", *Values) : FString(CT_UI("Q zielen   ·   Linksklick halten", "Q to aim   ·   Hold left click")),
		X + 14.f, Y + 38.f, 23.f, Cream, 0.f, W - 28.f);
	Label(Stats, X + 14.f, Y + 67.f, 23.f, Teal, 0.f, W - 28.f);
	if (!bShot) { return; }

	// Mark the old impact on the restored terrain, never a prediction of the new shot.
	const TArray<FVal>* Hit = GetList(*Shot, TEXT("landing"));
	if (!Hit || Hit->Num() != 3) { return; }
	const FVector At((*Hit)[0]->AsNumber() * 2., (*Hit)[2]->AsNumber() * 2., (*Hit)[1]->AsNumber() * 2.);
	const FVector Screen = Project(At);
	const float U = float(Screen.X) / Unit, V = float(Screen.Y) / Unit;
	if (Screen.Z > 0. && FVector::DotProduct(At - ViewLoc, ViewRot.Vector()) > 10. &&
		U > 18.f && U < ViewW - 18.f && V > 130.f && V < ViewH - 160.f)
	{
		Ring(U, V, 13.f, Solid, 6.f);
		Ring(U, V, 13.f, Teal, 3.f);
	}
}

void AClawHUD::DrawWinner()
{
	using namespace ClawHudUtil;
	struct FStat { EClawIcon Icon; FString Figure; FString Caption; };
	constexpr int32 MaxHeroes = 8, NotchSteps = 13, RayCount = 16;
	constexpr float FlagW = 212.f, Notch = 26.f, Gap = 10.f, NoteTop = 90.f;
	constexpr float TitleMax = 64.f, NoteSize = 26.f, NoteStep = 30.f, NoteIndent = 62.f;
	constexpr float TileH = 78.f, FaceW = 88.f, CellH = 46.f;
	const bool bWon = Teams.IsValidIndex(Winner);
	// A lost mission names the rivals, but trophy, stars and medals are for the player.
	const bool bFeast = bWon && (MissionNo <= 0 || Winner == 0);
	// The rival of a race is only the clock. It has no cats which could win or be counted.
	const bool bClock = bWon && !bFeast && !MissionLost.IsEmpty();
	const FLinearColor Tint = bWon ? Legible(Teams[Winner].Color) : Gold;
	const FLinearColor Cloth = bWon ? Tint : Teal;
	const float W = FMath::Min(1100.f, ViewW - 2.f * (EdgeX + TeamPanelW + 24.f));
	const float X = (ViewW - W) * .5f, L = X + FlagW + 42.f, InW = W - FlagW - 64.f;
	Fill(Cloth, 0.f, 0.f, ViewW, 9.f);
	Fill(Gold, 0.f, 9.f, ViewW, 3.f);

	FString Message = Notice;
	if (Message.IsEmpty())
	{
		const int32 Rest = bWon ? Teams[Winner].Alive : Cats.Num(), Crew = bWon ? Teams[Winner].Size : 0;
		Message = CT_UI("Das Match ist vorbei.", "The match is over.");
		if (!bWon)
		{
			Message = Rest > 0 ? CT_UI("Niemand konnte sich durchsetzen.", "Nobody came out on top.")
				: CT_UI("Keine Katze steht mehr. Das ruft nach Revanche.", "No cat left standing. That calls for a rematch.");
		}
		else if (MissionNo > 0 && Winner != 0 && !MissionWhy.IsEmpty()) { Message = MissionWhy + CT_UI(" Gleich noch einmal?", " Try again?"); }
		else if (MissionNo > 0)
		{
			Message = Winner == 0 ? CT_UI("Mission geschafft!", "Mission complete!")
				: CT_UI("Mission gescheitert. Gleich noch einmal?", "Mission failed. Try again?");
		}
		else if (Room.State != FClawNet::Off && Teams.IsValidIndex(Room.Seat))
		{
			Message = Room.Seat == Winner ? CT_UI("Dein Team hat gewonnen!", "Your team won!")
				: CT_UI("Diesmal war ein anderes Team besser.", "Another team was better this time.");
		}
		else if (Crew > 1 && Rest == Crew) { Message = CT_UI("Makellos! Keine einzige Katze verloren.", "Flawless! Not a single cat lost."); }
		else if (Crew > 1 && Rest == 1)
		{
			const FClawCatView* Lone = Cats.FindByPredicate([this](const FClawCatView& Cat) { return Cat.Team == Winner; });
			if (Lone) { Message = CT_FMT("Nur %s hat durchgehalten.", "Only %s made it through.", *Lone->Name); }
		}
	}
	if (MissionNo <= 0 && Frame.IsValid())
	{
		const FString Report = GetStr(Frame, TEXT("roundReport"));
		if (!Report.IsEmpty()) Message = Report;
	}
	const float NoteW = InW - NoteIndent;
	FString Head, Tail;
	if (TextWidth(Message, NoteSize) <= NoteW) { Head = Message; }
	else
	{
		TArray<FString> Words;
		Message.ParseIntoArrayWS(Words);
		for (const FString& Word : Words)
		{
			const FString Longer = Head.IsEmpty() ? Word : Head + TEXT(" ") + Word;
			if (Tail.IsEmpty() && (Head.IsEmpty() || TextWidth(Longer, NoteSize) <= NoteW)) { Head = Longer; }
			else
			{
				if (!Tail.IsEmpty()) { Tail += TEXT(" "); }
				Tail += Word;
			}
		}
	}

	TArray<int32, TInlineAllocator<MaxHeroes>> Heroes;
	for (int32 i = 0; i < Cats.Num() && Heroes.Num() < MaxHeroes; ++i)
	{
		if (Cats[i].Hp > 0.f && (!bWon || Cats[i].Team == Winner)) { Heroes.Add(i); }
	}

	const float NoteH = Tail.IsEmpty() ? 48.f : 60.f;
	const float TileTop = NoteTop + NoteH + Gap;
	const float CellTop = TileTop + (Heroes.Num() > 0 ? TileH + Gap : 0.f);
	const float BoxH = CellTop + CellH + 14.f;
	const float Y = ViewH - 74.f - BoxH;
	if (bFeast) { Panel(X - 5.f, Y - 5.f, W + 10.f, BoxH + 10.f, Gold); }
	Panel(X, Y, W, BoxH, Tint);

	const float EmblemX = X + 18.f + FlagW * .5f;
	const float FlagT = Y - 26.f, Seam = Y + BoxH - 20.f - Notch;
	const auto Drape = [&](const FLinearColor& Fabric, float Grow)
	{
		const float Half = FlagW * .5f + Grow, Low = Seam + Grow * 1.5f, StepH = Notch / NotchSteps;
		Fill(Fabric, EmblemX - Half, FlagT, Half * 2.f, Low - FlagT);
		for (int32 i = 0; i < NotchSteps; ++i)
		{
			const float Leg = Half * (1.f - (i + .5f) / NotchSteps);
			Fill(Fabric, EmblemX - Half, Low + StepH * i, Leg, StepH);
			Fill(Fabric, EmblemX + Half - Leg, Low + StepH * i, Leg, StepH);
		}
	};
	Drape(Solid, 7.f);
	Drape(Gold, 4.f);
	Drape(FMath::Lerp(Solid, Cloth, .16f), 0.f);
	const FLinearColor Thread = FMath::Lerp(Solid, Cloth, .46f);
	Fill(Thread, EmblemX - FlagW * .5f + 8.f, FlagT, 3.f, Seam - FlagT);
	Fill(Thread, EmblemX + FlagW * .5f - 11.f, FlagT, 3.f, Seam - FlagT);

	const float ArtT = FlagT + (bFeast ? 62.f : 14.f), ArtRoom = FMath::Max(1.f, Seam - ArtT);
	const float ArtY = ArtT + ArtRoom * .5f, ArtSize = FMath::Min(bFeast ? 228.f : 184.f, ArtRoom);
	if (bFeast)
	{
		const FLinearColor Beam = FMath::Lerp(Solid, Cloth, .3f);
		for (int32 i = 0; i < RayCount; ++i)
		{
			const float Angle = Tau * i / RayCount;
			const float RayX = FMath::Sin(Angle), RayY = -FMath::Cos(Angle);
			const float Reach = FMath::Min((FlagW * .5f - 20.f) / FMath::Max(FMath::Abs(RayX), .01f),
				(ArtRoom * .5f - 6.f) / FMath::Max(FMath::Abs(RayY), .01f));
			Stroke(EmblemX + RayX * 34.f, ArtY + RayY * 34.f, EmblemX + RayX * Reach, ArtY + RayY * Reach, Beam, (i & 1) ? 5.f : 9.f);
		}
	}
	Fill(Solid, EmblemX - 125.f, FlagT - 9.f, 250.f, 14.f);
	for (int32 Side = -1; Side <= 1; Side += 2) { Disc(EmblemX + 122.f * Side, FlagT - 2.f, 11.f, Solid); }
	Fill(Gold, EmblemX - 122.f, FlagT - 6.f, 244.f, 8.f);
	for (int32 Side = -1; Side <= 1; Side += 2) { Disc(EmblemX + 122.f * Side, FlagT - 2.f, 8.f, Gold); }

	UTexture2D* const Trophy = bFeast ? FindSetupArt(ClawSetupData::TrophySlot) : nullptr;
	if (Trophy)
	{
		const float PixelSide = FMath::Max(1.f, FMath::RoundToFloat(ArtSize * Unit));
		DrawTexture(Trophy, FMath::RoundToFloat(EmblemX * Unit - PixelSide * .5f), FMath::RoundToFloat(ArtY * Unit - PixelSide * .5f),
			PixelSide, PixelSide, 0.f, 0.f, 1.f, 1.f);
	}
	else if (!DrawCrestArt(EmblemX, ArtY, ArtSize)) { Crest(EmblemX, ArtY, ArtSize * .38f); }
	if (bFeast)
	{
		Badge(EClawIcon::Star, EmblemX - 56.f, FlagT + 40.f, 40.f);
		Badge(EClawIcon::Star, EmblemX + 56.f, FlagT + 40.f, 40.f);
		Badge(EClawIcon::Star, EmblemX, FlagT + 33.f, 52.f);
	}

	if (bClock) { Label(MissionLost, L, Y + 12.f, TitleMax, Tint, 0.f, InW); }
	else if (bWon)
	{
		const FString& TeamName = Teams[Winner].Name;
		// Team names can be plural ("Verandapfoten"), so no verb has to agree with them.
		const FString Verb(CT_UI("\u00B7 Sieg!", "\u00B7 Victory!"));
		const float TitleX = L + 56.f, TitleW = InW - 56.f;
		TeamMark(Winner, L + 22.f, Y + 45.f, 21.f, Tint, Cream);
		float TitleSize = TitleMax;
		const float Whole = TextWidth(TeamName, TitleSize) + TextWidth(Verb, TitleSize) + 16.f;
		if (Whole > TitleW) { TitleSize = FMath::Max(BoldSize, TitleSize * .98f * TitleW / Whole); }
		const float TitleY = Y + 12.f + (TitleMax - TitleSize) * .5f;
		const float NameMax = TitleW - TextWidth(Verb, TitleSize) - 16.f;
		const float NameW = FMath::Min(TextWidth(TeamName, TitleSize), NameMax);
		Label(TeamName, TitleX, TitleY, TitleSize, Tint, 0.f, NameMax);
		Label(Verb, TitleX + NameW + 16.f, TitleY, TitleSize, Cream);
	}
	else { Label(CT_UI("Unentschieden!", "Draw!"), L, Y + 12.f, TitleMax, Tint, 0.f, InW); }
	Fill(Slot, L, Y + 80.f, InW, 3.f);
	Fill(Tint, L, Y + 80.f, 132.f, 3.f);

	const float NoteMid = Y + NoteTop + NoteH * .5f;
	const float NoteY = NoteMid - (Tail.IsEmpty() ? NoteStep * .5f : NoteStep);
	Badge(EClawIcon::FlagEnd, L + 24.f, NoteMid, 48.f);
	Label(Head, L + NoteIndent, NoteY, NoteSize, Cream, 0.f, NoteW);
	Label(Tail, L + NoteIndent, NoteY + NoteStep, NoteSize, Cream, 0.f, NoteW);

	const int32 HeroCount = Heroes.Num();
	const float TileW = (InW - Gap * FMath::Max(0, HeroCount - 1)) / FMath::Max(1, HeroCount);
	const bool bWide = TileW >= 230.f, bTrail = TileW >= 480.f, bLife = !bWon || HeroCount > 1;
	// Three tiles in a row are tight. A narrower face leaves the names more room.
	const float FaceSpan = TileW < 300.f ? 68.f : FaceW;
	const float HeroW = TileW - FaceSpan - 22.f - (bTrail ? 200.f : 0.f);
	// All names share one size. It follows the longest one, so nobody is cut off next to a bigger name.
	const float NameMost = HeroCount == 1 ? 40.f : 30.f;
	float NameSize = NameMost;
	for (const int32 Index : Heroes)
	{
		const float Wide = TextWidth(Cats[Index].Name, NameMost);
		if (Wide > HeroW) { NameSize = FMath::Min(NameSize, FMath::Max(20.f, NameMost * .97f * HeroW / Wide)); }
	}
	for (int32 i = 0; i < HeroCount; ++i)
	{
		const FClawCatView& Hero = Cats[Heroes[i]];
		const FLinearColor Shade = bWon ? Tint : Legible(TeamTint(Hero.Team));
		const float TileX = L + (TileW + Gap) * i, TileY = Y + TileTop;
		const float FaceX = TileX + (bWide ? FaceSpan : TileW) * .5f;
		Fill(FMath::Lerp(Solid, Shade, .07f), TileX, TileY, TileW, TileH);
		if (bWide) { Fill(FMath::Lerp(Solid, Shade, .22f), TileX, TileY, FaceSpan, TileH); }
		Fill(Shade, TileX, TileY + TileH - 4.f, TileW, 4.f);
		CatFace(Hero.Portrait, Hero.bLook, FaceX, TileY + (bWide ? 37.f : 28.f), bWide ? FMath::Min(72.f, FaceSpan) : 54.f);
		if (!bWide)
		{
			Label(Hero.Name, FaceX, TileY + 53.f, 20.f, Cream, .5f, TileW - 8.f);
			continue;
		}
		if (bFeast) { Badge(EClawIcon::Medal, TileX + FaceSpan - 6.f, TileY + TileH - 23.f, 36.f); }
		const float HeroX = TileX + FaceSpan + 16.f;
		Label(Hero.Name, HeroX, TileY + (bLife ? 46.f - NameSize : 17.f + (NameMost - NameSize) * .5f), NameSize, Cream, 0.f, HeroW);
		if (bLife)
		{
			Label(CT_FMT("%d LP", "%d HP", FMath::Max(1, FMath::RoundToInt(Hero.Hp))), HeroX, TileY + 48.f, 22.f, Gold, 0.f, HeroW);
		}
		if (bTrail)
		{
			const FLinearColor Print = FMath::Lerp(Solid, Shade, .2f);
			for (int32 Pace = 0; Pace < 3; ++Pace)
			{
				Paw(TileX + TileW - 150.f + 54.f * Pace, TileY + ((Pace & 1) ? 25.f : 48.f), 15.f, Print);
			}
		}
	}

	TArray<FStat, TInlineAllocator<3>> Stats;
	const int32 Living = bWon ? Teams[Winner].Alive : Cats.Num();
	if (bClock) { Stats.Add(FStat{EClawIcon::Flag, MissionStatus, FString()}); }
	else { Stats.Add(FStat{EClawIcon::Cat, FString::FromInt(Living), FString(Living == 1 ? CT_UI("Katze \u00FCbrig", "cat left") : CT_UI("Katzen \u00FCbrig", "cats left"))}); }
	if (bWon && !bClock) { Stats.Add(FStat{EClawIcon::Heart, FString::FromInt(FMath::RoundToInt(Teams[Winner].Hp)), FString(CT_UI("LP", "HP"))}); }
	const FObj* TurnPtr = nullptr;
	const int32 EndRound = Frame->TryGetObjectField(TEXT("turn"), TurnPtr) && TurnPtr
		? FMath::RoundToInt(GetNum(*TurnPtr, TEXT("round"))) : 0;
	if (EndRound > 0 && !bClock) { Stats.Add(FStat{EClawIcon::Clock, CT_FMT("%d.", "%d", EndRound), FString(EndRound == 1 ? CT_UI("Runde", "round") : CT_UI("Runde", "rounds"))}); }

	const float CellW = (InW - Gap * (Stats.Num() - 1)) / Stats.Num(), CellY = Y + CellTop;
	for (int32 i = 0; i < Stats.Num(); ++i)
	{
		const float CellX = L + (CellW + Gap) * i;
		const float FigureW = TextWidth(Stats[i].Figure, 32.f), CaptionW = TextWidth(Stats[i].Caption, 24.f);
		const float IconX = CellX + FMath::Max(10.f, (CellW - FigureW - CaptionW - 58.f) * .5f);
		const float FigureX = IconX + 50.f, CaptionX = FigureX + FigureW + 8.f;
		Fill(Slot, CellX, CellY, CellW, CellH);
		Fill(Tint, CellX, CellY, 4.f, CellH);
		Badge(Stats[i].Icon, IconX + 20.f, CellY + CellH * .5f, 40.f);
		Label(Stats[i].Figure, FigureX, CellY + 6.f, 32.f, Gold);
		Label(Stats[i].Caption, CaptionX, CellY + 11.f, 24.f, Cream, 0.f, FMath::Max(1.f, CellX + CellW - 6.f - CaptionX));
	}
	if (Cup.bActive && Room.State == FClawNet::Off && Teams.Num() == 2)
	{
		BlockMenu(EClawLayer::Result);
		const float Top = Y - 208.f, Mid = X + W * .5f;
		Panel(X, Top, W, 168.f, Gold);
		Label(Teams[0].Name, Mid - 82.f, Top + 12.f, 34.f, Legible(Teams[0].Color), 1.f, W * .5f - 106.f);
		Label(Teams[1].Name, Mid + 82.f, Top + 12.f, 34.f, Legible(Teams[1].Color), 0.f, W * .5f - 106.f);
		Label(FString::Printf(TEXT("%d : %d"), Cup.Wins[0], Cup.Wins[1]), Mid, Top + 8.f, 40.f, Gold, .5f, 144.f);
		const int32 Pick = Cup.Chooser();
		const FString Prompt = Cup.Complete()
			? CT_FMT("Hofmeisterschaft gewonnen · %s", "Courtyard Cup champions · %s", *Teams[Cup.Result].Name)
			: Pick >= 0 ? CT_FMT("%s wählt die nächste Karte", "%s chooses the next map", *Teams[Pick].Name)
			: FString(CT_UI("Remis · dieselbe Karte noch einmal", "Draw · replay the same map"));
		Label(Prompt, Mid, Top + 55.f, 28.f, Cream, .5f, W - 44.f);
		const auto Option = [&](const FKey& Key, const TCHAR* Text, float Left, float Span, bool bPrimary)
		{
			Fill(bPrimary ? Gold : DeepTeal, Left, Top + 99.f, Span, 54.f);
			Label(Text, Left + Span * .5f, Top + 108.f, 30.f, bPrimary ? Solid : Cream, .5f, Span - 18.f);
			Button(Key, Left, Top + 99.f, Span, 54.f);
		};
		const float Third = (W - 52.f) / 3.f;
		if (Pick >= 0)
		{
			Option(EKeys::One, TEXT("1   Casa"), X + 16.f, Third, true);
			Option(EKeys::Two, TEXT("2   Graz"), X + 26.f + Third, Third, true);
		}
		else Option(EKeys::F5, Cup.Complete() ? CT_UI("F5   Neue Hofmeisterschaft", "F5   New Courtyard Cup") : CT_UI("F5   Wiederholen", "F5   Replay"), X + 16.f, Third * 2.f + 10.f, true);
		Option(EKeys::F2, CT_UI("F2   Menü", "F2   Menu"), X + W - 16.f - Third, Third, false);
	}
    else if (MissionNo > 0 && Room.State == FClawNet::Off)
    {
        const bool bStoryWin = Winner == 0;
        const TCHAR* Action = bStoryWin ? (MissionNo == FClawMission::Count ? CT_UI("Kapitelübersicht", "Chapter Overview") : CT_UI("Nächste Mission", "Next Mission")) :
            bWon ? CT_UI("Noch mal", "Try Again") : CT_UI("Wiederholen", "Retry");
        const float NextX = X + W - 374.f, NextY = Y - 78.f;
        Fill(Gold, NextX, NextY, 374.f, 64.f);
        Badge(EClawIcon::Play, NextX + 34.f, NextY + 32.f, 42.f);
        Label(FString::Printf(TEXT("%s   F5"), Action), NextX + 64.f, NextY + 14.f, 33.f, Solid, 0.f, 295.f);
        Button(EKeys::F5, NextX, NextY, 374.f, 64.f);
    }
}

void AClawHUD::DrawHome(float X, float Y)
{
	using namespace ClawHudUtil;
	const int32 Page = FMath::Clamp(ResumePage, 1, FClawMission::Count);
	const FString MissionTitle = Book.IsValidIndex(Page - 1) ? Book[Page - 1].Title : FString();
	const FString Subtitle = FString::Printf(TEXT("Mission %02d   ·   %s"), Page, *MissionTitle);
	const float Left = X + 36.f, Right = Left + 962.f;
	Label(CT_UI("Spielen", "Play"), X + 138.f, Y + 58.f, 68.f, Cream);
	auto Tile = [this](const FKey& Key, const TCHAR* Shortcut, EClawIcon Pic, const TCHAR* Caption,
		float L, float T, float W, float Height)
	{
		const float Mid = T + Height * .5f;
		Panel(L, T, W, Height, Srgb(19, 38, 63, .97f));
		Badge(Pic, L + 48.f, Mid, 54.f);
		Label(Caption, L + 94.f, Mid - 19.f, 34.f, Cream, 0.f, W - 184.f);
		Fill(DeepTeal, L + W - 74.f, Mid - 22.f, 56.f, 44.f);
		Label(Shortcut, L + W - 46.f, Mid - 16.f, 28.f, Teal, .5f);
		Button(Key, L, T, W, Height);
	};
	Tile(EKeys::F1, TEXT("F1"), EClawIcon::Teams, CT_UI("Teams & Sprache", "Teams & Language"), X + 680.f, Y + 30.f, 460.f, 84.f);
	Tile(EKeys::O, TEXT("O"), EClawIcon::Mouse, CT_UI("Optionen", "Options"), X + 1156.f, Y + 30.f, 304.f, 84.f);
	Tile(EKeys::End, CT_UI("Ende", "End"), EClawIcon::Exit, CT_UI("Beenden", "Quit"), X + 1476.f, Y + 30.f, 300.f, 84.f);
	if (bShieldWarning || !Problem.IsEmpty())
	{
		Panel(Left, Y + 155.f, 1704.f, 82.f, Alarm);
		Badge(EClawIcon::Warning, Left + 46.f, Y + 196.f, 52.f);
		if (bShieldWarning)
			Label(CT_UI("Shields Up nicht bestätigt. Bitte Tailscale prüfen.", "Shields Up not confirmed. Please check Tailscale."),
				Left + 92.f, Y + 164.f, 28.f, Cream);
		Label(Problem, Left + 92.f, Y + (bShieldWarning ? 199.f : 178.f), 28.f, Cream, 0.f, 1590.f);
	}
	else
	{
		Label(CT_UI("Allein spielen", "Solo"), Left, Y + 183.f, 40.f, Cream);
		Label(CT_UI("Zusammen spielen", "Play together"), Right, Y + 183.f, 40.f, Cream);
	}
	Panel(Left, Y + 250.f, 920.f, 406.f, DeepTeal);
	if (!DrawChapterArt((Page - 1) / FClawMission::PerChapter, Left + 8.f, Y + 258.f, 904.f, 226.f))
		Crest(Left + 460.f, Y + 371.f, 100.f);
	Fill(Gold, Left + 8.f, Y + 484.f, 904.f, 164.f);
	Badge(EClawIcon::Play, Left + 86.f, Y + 566.f, 90.f);
	Label(ResumePage > 0 ? CT_UI("Fortsetzen", "Continue") : CT_UI("Erste Partie", "First match"),
		Left + 156.f, Y + 501.f, 64.f, Solid, 0.f, 550.f);
	Label(Subtitle, Left + 160.f, Y + 580.f, 32.f, Solid, 0.f, 564.f);
	Label(TEXT("P / Enter"), Left + 888.f, Y + 549.f, 28.f, Solid, 1.f);
	Button(EKeys::P, Left, Y + 250.f, 920.f, 406.f);
	Tile(EKeys::F3, TEXT("F3"), EClawIcon::Book, CT_UI("Kampagne", "Campaign"), Left, Y + 676.f, 920.f, 102.f);
	Tile(EKeys::G, TEXT("G"), EClawIcon::Target, CT_UI("Schießstand", "Practice range"), Left, Y + 798.f, 450.f, 102.f);
	Tile(EKeys::J, TEXT("J"), EClawIcon::Clock, CT_UI("Wochenwurf", "Weekly shot"), Left + 470.f, Y + 798.f, 450.f, 102.f);
	Tile(EKeys::F2, TEXT("F2"), EClawIcon::Map, CT_UI("Freies Spiel einrichten", "Custom match"), Right, Y + 250.f, 742.f, 118.f);
	Tile(EKeys::L, TEXT("L"), EClawIcon::Rules, CT_UI("Lokalrunde in der Hafenkneipe", "Harbor pub round"), Right, Y + 388.f, 742.f, 118.f);
	Tile(EKeys::H, TEXT("H"), EClawIcon::Trophy, CT_UI("Hofmeisterschaft", "Courtyard Cup"), Right, Y + 526.f, 742.f, 118.f);
	Label(CT_UI("Online mit Einladung", "Online by invitation"), Right, Y + 684.f, 40.f, Cream);
	Tile(EKeys::F7, TEXT("F7"), EClawIcon::Globe, CT_UI("Hosten", "Host"), Right, Y + 798.f, 361.f, 102.f);
	Tile(EKeys::F8, TEXT("F8"), EClawIcon::Invite, CT_UI("Beitreten", "Join"), Right + 381.f, Y + 798.f, 361.f, 102.f);
	Fill(DeepTeal, Left, Y + 946.f, 1704.f, 3.f);
	Label(CT_UI("Esc   ·   Zum geladenen Match", "Esc   ·   Play loaded match"), Left, Y + 988.f, 28.f, Cream);
	Button(EKeys::Escape, Left, Y + 966.f, 486.f, 76.f);
	Tile(EKeys::R, TEXT("R"), EClawIcon::Bolt, CT_UI("Kurz · 60 LP / 30 s", "Quick · 60 HP / 30 s"), Left + 504.f, Y + 966.f, 416.f, 76.f);
	if (bMusicAvailable) Tile(EKeys::M, TEXT("M"), EClawIcon::Music, bMusicOn ? CT_UI("Musik an", "Music on") : CT_UI("Musik aus", "Music off"), Right, Y + 966.f, 361.f, 76.f);
	Tile(EKeys::U, TEXT("U"), EClawIcon::Save, bUpdaterOpen ? TEXT("Alt+Tab") : TEXT("Updates"), Right + 381.f, Y + 966.f, 361.f, 76.f);
}

void AClawHUD::DrawSetup()
{
	BlockMenu(EClawLayer::Setup);
	using namespace ClawHudUtil;
	constexpr float ColW = 872.f, ColGap = 32.f, FullW = ColW * 2.f + ColGap;
	const float X = (ViewW - FullW) * .5f, RX = X + ColW + ColGap;
	const float Base = (ViewH - 1080.f) * .5f, Top = Base + 156.f;
	static const FLinearColor Quiet = Srgb(25, 36, 66, .62f);
	static const FLinearColor Faint = Srgb(154, 168, 194, .36f);
	auto Plate = [this](const FLinearColor& Tint, float L, float T, float Wide, float High)
	{
		constexpr float Step = 8.f;
		Fill(Tint, L + Step, T, Wide - Step * 2.f, Step);
		Fill(Tint, L, T + Step, Wide, High - Step * 2.f);
		Fill(Tint, L + Step, T + High - Step, Wide - Step * 2.f, Step);
	};

	Fill(Srgb(4, 6, 16, .68f), 0.f, 0.f, ViewW, ViewH);
	Fill(Srgb(9, 13, 30, .8f), 0.f, 0.f, ViewW, Base + 138.f);
	Fill(Gold, 0.f, Base + 138.f, ViewW, 3.f);
	Fill(DeepTeal, 0.f, Base + 141.f, ViewW, 3.f);
	if (!DrawCrestArt(X + 60.f, Base + 70.f, 124.f)) { Crest(X + 60.f, Base + 70.f, 50.f); }
	const float BrandX = X + 140.f, BrandEnd = BrandX + TextWidth(TEXT("Clawtillery"), 44.f);
	Label(TEXT("Clawtillery"), BrandX, Base + 16.f, 44.f, Gold);
	Fill(Faint, BrandEnd + 18.f, Base + 28.f, 2.f, 26.f);
	// Match the exact update ID, even in a renamed portable directory. The editor has no release manifest.
	static const FString Version = []()
	{
		FString Value;
		GConfig->GetString(TEXT("/Script/EngineSettings.GeneralProjectSettings"), TEXT("ProjectVersion"), Value, GGameIni);
		return Value.IsEmpty() ? FString() : FString(TEXT("v")) + Value;
	}();
	const FString Edition = LocalRelease.IsEmpty() ? Version : (Version.IsEmpty() ? LocalRelease : Version + TEXT("  ·  ") + LocalRelease);
	Label(Edition, BrandEnd + 34.f, Base + 29.f, 26.f, Cream, 0.f, X + 588.f - BrandEnd - 34.f);
	if (Setup.bHome)
	{
		bShieldInSetup = bShieldWarning;
		DrawHome(X, Base);
		return;
	}
	Label(CT_UI("Spiel erstellen", "Create Game"), BrandX - 2.f, Base + 58.f, 65.f, Cream, 0.f, 405.f);
	Badge(EClawIcon::Home, X + 570.f, Base + 89.f, 54.f);
	Button(EKeys::Home, X + 536.f, Base + 54.f, 68.f, 70.f);

	bShieldInSetup = bShieldWarning;
	// Give solo play one unambiguous entry without overwriting the free match underneath. It stays beside a warning.
	const float SoloX = X + 610.f;
	Plate(Srgb(126, 74, 26), SoloX, Base + 24.f, 318.f, 92.f);
	Plate(Gold, SoloX, Base + 22.f, 318.f, 88.f);
	Badge(EClawIcon::Play, SoloX + 40.f, Base + 66.f, 54.f);
	Label(ResumePage > 0 ? CT_UI("Fortsetzen", "Continue") : CT_UI("Erste Partie", "First Match"), SoloX + 75.f, Base + 30.f, 34.f, Solid, 0.f, 228.f);
	Label(ResumePage > 0 ? FString::Printf(TEXT("Mission %d · P"), ResumePage) : FString(CT_UI("Solo · 2 gegen 2 · P", "Solo · 2 vs 2 · P")), SoloX + 75.f, Base + 70.f, 23.f, Solid, 0.f, 228.f);
	Button(EKeys::P, SoloX, Base + 22.f, 318.f, 90.f);
	if (Problem.IsEmpty() && !bShieldInSetup)
	{
		// Keep the most used destinations above the fold, including at 720p.
		auto Shortcut = [this,Base](const FKey& Key, EClawIcon Pic, const TCHAR* Words, float L, float Size)
		{
			Panel(L, Base + 38.f, Size, 64.f, DeepTeal);
			Badge(Pic, L + 34.f, Base + 70.f, 44.f);
			Label(Words, L + 66.f, Base + 54.f, 27.f, Cream, 0.f, Size - 82.f);
			Button(Key, L, Base + 38.f, Size, 64.f);
		};
		Shortcut(EKeys::F3, EClawIcon::Book, CT_UI("Kampagne", "Campaign"), X + 946.f, 215.f);
		if (bMusicAvailable) Shortcut(EKeys::M, EClawIcon::Music, bMusicOn ? CT_UI("Musik an", "Music on") : CT_UI("Musik aus", "Music off"), X + 1392.f, 184.f);
		Shortcut(EKeys::End, EClawIcon::Exit, CT_UI("Beenden", "Quit"), X + 1590.f, 186.f);
		// A preset only. Confirmation and room creation remain separate actions.
		Shortcut(EKeys::L, EClawIcon::Rules, CT_UI("Lokalrunde", "Pub Round"), X + 1174.f, 204.f);
	}
	else
	{
		const float AlertL = X + 946.f, AlertBox = RX + ColW - AlertL, AlertX = AlertL + 92.f, AlertW = AlertBox - 116.f;
		FString LineA = bShieldInSetup ? FString(CT_UI("Shields Up nicht best\u00E4tigt. Bitte Tailscale pr\u00FCfen.", "Shields Up not confirmed. Please check Tailscale.")) : Problem;
		int32 Space = INDEX_NONE;
		while (!bShieldInSetup && TextWidth(LineA, 26.f) > AlertW && LineA.FindLastChar(TEXT(' '), Space) && Space > 0)
		{
			LineA = Problem.Left(Space);
		}
		const FString LineB = bShieldInSetup ? Problem : Problem.Mid(LineA.Len()).TrimStart();
		const float LineY = Base + (LineB.IsEmpty() ? 57.f : 41.f);
		Panel(AlertL, Base + 24.f, AlertBox, 92.f, Alarm);
		Badge(EClawIcon::Warning, AlertL + 50.f, Base + 70.f, 60.f);
		Label(LineA, AlertX, LineY, 26.f, Cream, 0.f, AlertW);
		Label(LineB, AlertX, LineY + 32.f, 26.f, Cream, 0.f, AlertW);
	}

	const TCHAR* const RowNames[] = {CT_UI("Karte", "Map"), CT_UI("Regelwerk", "Rule Set"), CT_UI("Die Zeche", "The Tab"), TEXT("Teams"), CT_UI("Katzen pro Team", "Cats per Team"),
		TEXT("Bots"), CT_UI("Bot-St\u00E4rke", "Bot Skill"), CT_UI("Kisten pro Runde", "Crates per Round"), CT_UI("Seltene Kisten", "Rare Crates")};
	static const EClawIcon RowIcons[] = {EClawIcon::Map, EClawIcon::Rules, EClawIcon::Tag, EClawIcon::Teams, EClawIcon::Cat,
		EClawIcon::Bot, EClawIcon::Skill, EClawIcon::Crate, EClawIcon::Crate};
	static_assert(static_cast<int32>(UE_ARRAY_COUNT(RowNames)) == static_cast<int32>(FClawSetup::Start)
		&& static_cast<int32>(UE_ARRAY_COUNT(RowIcons)) == static_cast<int32>(FClawSetup::Start), "Every setup row needs a name and an icon");
	const TCHAR* const GroupNames[] = {CT_UI("Schauplatz", "Location"), CT_UI("Besetzung", "Roster"), CT_UI("Nachschub", "Supplies")};
	const int32 RowNum = FClawSetup::Start;
	constexpr float ListH = 642.f, RowH = 57.f, GroupH = 35.f;
	const float RowL = X + 14.f, RowW = ColW - 28.f;
	const float ValueL = RowL + 392.f, ValueR = RowL + RowW - 14.f, ValueX = (ValueL + ValueR) * .5f;
	Panel(X, Top, ColW, ListH, Gold);
	float RowY = Top + 13.f;
	for (int32 i = 0; i < RowNum; ++i)
	{
		const int32 GroupNo = i == FClawSetup::Map ? 0 : i == FClawSetup::Players ? 1 : i == FClawSetup::Crates ? 2 : -1;
		if (GroupNo >= 0)
		{
			const float RuleX = RowL + 10.f + TextWidth(GroupNames[GroupNo], 24.f) + 16.f;
			Label(GroupNames[GroupNo], RowL + 10.f, RowY + 5.f, 24.f, Teal);
			Fill(Slot, RuleX, RowY + 17.f, RowL + RowW - 10.f - RuleX, 2.f);
			RowY += GroupH;
		}
		const bool bPick = Setup.Row == i, bLive = Setup.IsEnabled(i);
		const float MidY = RowY + RowH * .5f;
		if (bPick)
		{
			Plate(Gold, RowL, RowY + 1.f, RowW, RowH - 2.f);
			Plate(DeepTeal, RowL + 3.f, RowY + 4.f, RowW - 6.f, RowH - 8.f);
			Fill(Gold, RowL + 3.f, RowY + 12.f, 5.f, RowH - 24.f);
		}
		else { Plate(Quiet, RowL, RowY + 3.f, RowW, RowH - 6.f); }
		Badge(RowIcons[i], RowL + 48.f, MidY, bPick ? 56.f : 50.f, bLive ? 1.f : .38f);
		Label(RowNames[i], RowL + 94.f, MidY - 17.f, 34.f, bPick ? Cream : Muted, 0.f, ValueL - RowL - 110.f);
		Fill(Dim, ValueL, MidY - 25.f, ValueR - ValueL, 50.f);
		if (bPick)
		{
			const int32 Low = FClawSetup::Lowest(i), Stops = Setup.Highest(i) - Low + 1;
			const float StopW = FMath::Min(28.f, 260.f / FMath::Max(1, Stops));
			for (int32 Stop = 0; Stops > 1 && Stop < Stops; ++Stop)
			{
				Fill(Stop == Setup.Value[i] - Low ? Gold : Faint, ValueX - StopW * Stops * .5f + StopW * Stop + 2.f, MidY + 16.f, StopW - 4.f, 4.f);
			}
		}
		if (bLive)
		{
			Hot(EClawTap::SetupRow, RowL, RowY, ValueL - RowL, RowH, i);
			Hot(EClawTap::SetupRow, ValueL, RowY, ValueX - ValueL, RowH, i, -1);
			Hot(EClawTap::SetupRow, ValueX, RowY, RowL + RowW - ValueX, RowH, i, 1);
			for (int32 Side = -1; Side <= 1; Side += 2)
			{
				const float Tip = Side < 0 ? ValueL + 18.f : ValueR - 18.f;
				Stroke(Tip - 12.f * Side, MidY - 12.f, Tip, MidY, bPick ? Gold : Muted, 4.f);
				Stroke(Tip, MidY, Tip - 12.f * Side, MidY + 12.f, bPick ? Gold : Muted, 4.f);
			}
		}
		else { Badge(EClawIcon::Lock, ValueL + 26.f, MidY, 32.f, .7f); }
		const TCHAR* const Idle = i == FClawSetup::Bill ? CT_UI("Nur in der Hafenkneipe", "Harbor Pub only")
			: i != FClawSetup::Rare ? CT_UI("Ohne Bots", "No bots")
			: Setup.SchemeKey() == TEXT("cratecraze") ? CT_UI("Ohne Kisten", "No crates") : CT_UI("Nur in Kistenwahn", "Crate Craze only");
		Label(bLive ? Setup.Text(i) : FString(Idle), ValueX, MidY - (bPick ? 22.f : 17.f), 34.f,
			!bLive ? Muted : bPick ? Gold : Cream, .5f, ValueR - ValueL - 92.f);
		RowY += RowH;
	}

	const float HintY = Top + 656.f, HintMid = HintY + 38.f;
	Plate(Ink, X, HintY, ColW, 76.f);
	Fill(Teal, X, HintY + 8.f, 6.f, 60.f);
	Badge(Setup.Row >= 0 && Setup.Row < RowNum ? RowIcons[Setup.Row] : EClawIcon::Play, X + 52.f, HintMid, 54.f);
	// A house rule and the verdict of the last tide need two lines, everything else fits into one.
	if (Setup.Row == FClawSetup::Bill || (Setup.Row == FClawSetup::Rules && Setup.bTideHelp)) { Paragraph(Setup.Hint(), X + 96.f, HintMid - 29.f, ColW - 120.f, 25.f, Cream); }
	else if (Setup.Row == FClawSetup::Map && !Setup.IsEnabled(FClawSetup::Bill))
	{
		// The locked row cannot be selected, so the row that unlocks it explains the lock.
		Label(Setup.Hint(), X + 96.f, HintMid - 32.f, 28.f, Cream, 0.f, ColW - 120.f);
		Label(Setup.Value[FClawSetup::Bill] > 0 ? CT_UI("„Die Zeche“ bleibt vorgemerkt, gilt aber nur auf der Karte Hafenkneipe.",
				"“The Tab” stays selected but only applies on the Harbor Pub map.")
			: CT_UI("„Die Zeche“ lässt sich nur auf der Karte Hafenkneipe einschalten.", "“The Tab” can only be turned on for the Harbor Pub map."),
			X + 96.f, HintMid + 4.f, 23.f, Muted, 0.f, ColW - 120.f);
	}
	else { Label(Setup.Hint(), X + 96.f, HintMid - 14.f, 28.f, Cream, 0.f, ColW - 120.f); }

	const bool bGo = Setup.Row == FClawSetup::Start;
	const float GoY = Top + 746.f, GoH = 104.f, GoMid = GoY + (bGo ? 48.f : 52.f);
	constexpr float SpeedW = 228.f, GoW = ColW - SpeedW - 12.f;
	Hot(EClawTap::Start, X, GoY, GoW, GoH);
	if (bGo)
	{
		Plate(Srgb(158, 98, 32), X, GoY, GoW, GoH);
		Plate(Gold, X, GoY, GoW, GoH - 8.f);
		Fill(Srgb(255, 226, 150), X + 8.f, GoY, GoW - 16.f, 4.f);
	}
	else { Panel(X, GoY, GoW, GoH, Gold); }
	Badge(EClawIcon::Play, X + 66.f, GoMid, 72.f);
	Label(CT_UI("Freies Spiel", "Free Play"), X + GoW * .5f - (bGo ? 14.f : 0.f), GoMid - 28.f, 56.f, bGo ? Solid : Gold, .5f, GoW - 316.f);
	if (bGo)
	{
		Fill(Solid, X + GoW - 138.f, GoMid - 21.f, 114.f, 42.f);
		Label(TEXT("Enter"), X + GoW - 81.f, GoMid - 13.f, 26.f, Gold, .5f, 98.f);
	}
	// The mouse sensitivity is no rule of the match, so it stands beside the list, in the style of the room cards.
	const float SpeedX = X + ColW - SpeedW;
	Fill(Srgb(17, 34, 58), SpeedX, GoY, SpeedW, GoH);
	Fill(Gold, SpeedX, GoY, SpeedW, 4.f);
	Label(CT_UI("Maus · English", "Mouse · Deutsch"), SpeedX + 16.f, GoY + 15.f, 23.f, Muted, 0.f, SpeedW - 32.f);
	Badge(EClawIcon::Mouse, SpeedX + 40.f, GoY + 70.f, 50.f);
	Label(SpeedText(MouseSpeed), SpeedX + 74.f, GoY + 51.f, 38.f, Cream, 0.f, 88.f);
	Fill(Gold, SpeedX + SpeedW - 52.f, GoY + 53.f, 36.f, 34.f);
	Label(TEXT("O"), SpeedX + SpeedW - 34.f, GoY + 57.f, 26.f, Solid, .5f);
	Button(EKeys::O, SpeedX, GoY, SpeedW, GoH);

	constexpr float ArtH = 296.f, MapPanelH = 360.f;
	const int32 MapNo = Setup.Value[FClawSetup::Map];
	const float InL = RX + 32.f, InW = ColW - 64.f, KickX = RX + 98.f;
	const FString MapName = Setup.Text(FClawSetup::Map);
	const FString Kicker = MapNo > 0
		? CT_FMT("Karte %d von %d", "Map %d of %d", MapNo, Setup.Highest(FClawSetup::Map))
		: FString(CT_UI("Karte wird ausgelost", "Map drawn at random"));
	FString NameTop, NameLow;
	if (!MapName.Split(TEXT(" "), &NameTop, &NameLow)) { NameLow = MapName; }
	const float NameW = FMath::Max(TextWidth(NameLow, 56.f), NameTop.IsEmpty() ? 0.f : TextWidth(NameTop, 56.f));
	const float TextEnd = FMath::Min(InL + InW, FMath::Max(InL + NameW, KickX + TextWidth(Kicker, 26.f)));
	Panel(RX, Top, ColW, MapPanelH, Gold);
	if (!DrawMapArt(MapNo, RX, Top, ColW, ArtH, TextEnd))
	{
		const FLinearColor Sea = Srgb(12, 48, 64), Chart = Srgb(120, 190, 200, .16f);
		Fill(Sea, RX + 10.f, Top + 2.f, ColW - 20.f, 8.f);
		Fill(Sea, RX + 2.f, Top + 10.f, ColW - 4.f, ArtH - 10.f);
		for (int32 Line = 1; Line < 9; ++Line) { Fill(Chart, RX + ColW * Line / 9.f, Top + 10.f, 2.f, ArtH - 10.f); }
		for (int32 Line = 1; Line < 4; ++Line) { Fill(Chart, RX + 2.f, Top + ArtH * Line / 4.f, ColW - 4.f, 2.f); }
		const float RoseX = RX + ColW - 210.f, RoseY = Top + ArtH * .5f;
		for (int32 Point = 0; Point < 8; ++Point)
		{
			const float Angle = Tau * Point / 8.f, DirX = FMath::Sin(Angle), DirY = -FMath::Cos(Angle);
			const bool bMain = (Point & 1) == 0;
			const float Reach = bMain ? 126.f : 94.f;
			Stroke(RoseX + DirX * 54.f, RoseY + DirY * 54.f, RoseX + DirX * Reach, RoseY + DirY * Reach, bMain ? Gold : Muted, bMain ? 5.f : 3.f);
		}
		Ring(RoseX, RoseY, 106.f, Gold, 3.f);
		Disc(RoseX, RoseY, 56.f, DeepTeal);
		Ring(RoseX, RoseY, 56.f, Gold, 3.f);
		Badge(MapNo > 0 ? EClawIcon::Map : EClawIcon::Dice, RoseX, RoseY, 72.f);
	}
	Badge(MapNo > 0 ? EClawIcon::Pin : EClawIcon::Dice, RX + 58.f, Top + 48.f, 54.f);
	Label(Kicker, KickX, Top + 35.f, 26.f, Teal, 0.f, 320.f);
	const float NameY = Top + ArtH - 78.f;
	if (!NameTop.IsEmpty())
	{
		Label(NameTop, InL + 3.f, NameY - 55.f, 56.f, Solid, 0.f, InW);
		Label(NameTop, InL, NameY - 58.f, 56.f, Cream, 0.f, InW);
	}
	Label(NameLow, InL + 3.f, NameY + 3.f, 56.f, Solid, 0.f, InW);
	Label(NameLow, InL, NameY, 56.f, Cream, 0.f, InW);
	Fill(Gold, RX + 2.f, Top + ArtH, ColW - 4.f, 2.f);
	// Full preview cycles forward. The two visible arrows also support reverse.
	Hot(EClawTap::SetupRow, RX, Top, ColW, ArtH, FClawSetup::Map, 1);
	for (int32 Side = -1; Side <= 1; Side += 2)
	{
		const float MX = RX + ColW - 87.f + 33.f * Side, MY = Top + 49.f;
		Disc(MX, MY, 27.f, Ink);
		Ring(MX, MY, 26.f, Gold, 2.f);
		Stroke(MX - 5.f * Side, MY - 10.f, MX + 5.f * Side, MY, Cream, 4.f);
		Stroke(MX + 5.f * Side, MY, MX - 5.f * Side, MY + 10.f, Cream, 4.f);
		Hot(EClawTap::SetupRow, MX - 31.f, MY - 31.f, 62.f, 62.f, FClawSetup::Map, Side);
	}
	const float FactMid = Top + ArtH + 32.f;
	auto Fact = [&](EClawIcon Icon, const TCHAR* Caption, const FString& Words, float FactX, float FactW)
	{
		Badge(Icon, FactX + 24.f, FactMid, 48.f);
		Label(Caption, FactX + 60.f, FactMid - 25.f, 20.f, Muted, 0.f, FactW);
		Label(Words, FactX + 60.f, FactMid - 4.f, 28.f, Cream, 0.f, FactW);
	};
	Fact(EClawIcon::Rules, CT_UI("Regelwerk", "Rule Set"), Setup.Text(FClawSetup::Rules), RX + 22.f, 222.f);
	Fill(Slot, RX + 312.f, FactMid - 20.f, 2.f, 40.f);
	const bool bTideScored = Setup.ScoresTide();
	Plate(bTideScored ? DeepTeal : Slot, RX + 318.f, FactMid - 26.f, 250.f, 52.f);
	Fact(EClawIcon::FlagEnd, CT_UI("T · Letzte Flut", "T · Final Flood"), bTideScored ? CT_UI("Katzen, LP", "Cats, HP")
		: Setup.IsTideOpen() ? CT_UI("Je nach Karte", "Map decides") : CT_UI("Remis", "Draw"), RX + 322.f, 180.f);
	Button(EKeys::T, RX + 318.f, FactMid - 26.f, 250.f, 52.f);
	// The short match is always one key or click away, wherever it stands in the list of rule sets.
	const bool bQuick = Setup.IsQuick();
	const float QuickX = RX + 578.f, QuickY = FactMid - 26.f, QuickW = 282.f, QuickH = 52.f;
	Plate(bQuick ? Gold : Teal, QuickX, QuickY, QuickW, QuickH);
	Plate(bQuick ? DeepTeal : Slot, QuickX + 2.f, QuickY + 2.f, QuickW - 4.f, QuickH - 4.f);
	Fill(bQuick ? Gold : Teal, QuickX + 12.f, FactMid - 15.f, 32.f, 30.f);
	Label(TEXT("R"), QuickX + 28.f, FactMid - 13.f, 26.f, Solid, .5f);
	// The second line names what the click does, the arrow marks a switch and not a fact like the two on the left.
	Label(CT_UI("Schnelle Runde", "Quick Round"), QuickX + 56.f, FactMid - 23.f, 26.f, bQuick ? Gold : Cream, 0.f, QuickW - 90.f);
	Label(bQuick ? FString(CT_UI("Aktiv · zurück mit R", "Active · R to undo"))
		: CT_FMT("Wählen · %d s · %d LP", "Select · %d s · %d HP", ClawSetupData::QuickSeconds, ClawSetupData::QuickHp),
		QuickX + 56.f, FactMid + 2.f, 21.f, Cream, 0.f, QuickW - 90.f);
	const float TipX = QuickX + (bQuick ? QuickW - 28.f : QuickW - 16.f), TailX = QuickX + (bQuick ? QuickW - 18.f : QuickW - 26.f);
	Stroke(TailX, FactMid - 10.f, TipX, FactMid, bQuick ? Gold : Teal, 4.f);
	Stroke(TipX, FactMid, TailX, FactMid + 10.f, bQuick ? Gold : Teal, 4.f);
	Button(EKeys::R, QuickX, QuickY, QuickW, QuickH);

	static const FLinearColor SeatTint[] = {Srgb(237, 69, 64), Srgb(64, 133, 242), Srgb(77, 204, 107), Srgb(250, 204, 64)};
	// Both languages stay at hand, because the running match may still carry the house names of the other one.
	static const TCHAR* const SeatNames[] = {TEXT("Rot"), TEXT("Blau"), TEXT("Gr\u00FCn"), TEXT("Gelb")};
	static const TCHAR* const SeatEnglish[] = {TEXT("Red"), TEXT("Blue"), TEXT("Green"), TEXT("Yellow")};
	static_assert(UE_ARRAY_COUNT(SeatEnglish) == UE_ARRAY_COUNT(SeatNames), "Every seat needs an English name");
	const int32 Seated = Setup.Value[FClawSetup::Players];
	const int32 Robots = FMath::Min(Setup.Value[FClawSetup::Bots], Seated);
	const int32 Humans = Seated - Robots;
	const int32 PerTeam = Setup.Value[FClawSetup::Cats];
	constexpr float RosterH = 268.f, CellGapX = 12.f, CellGapY = 10.f;
	const float RosterY = Top + MapPanelH + 14.f, HeadMid = RosterY + 32.f;
	Panel(RX, RosterY, ColW, RosterH, Gold);
	Badge(EClawIcon::Teams, RX + 40.f, HeadMid, 44.f);
	Label(CT_UI("Aufstellung", "Lineup"), RX + 72.f, HeadMid - 16.f, 32.f, Cream, 0.f, 220.f);
	float TallyR = RX + ColW - 24.f;
	auto Tally = [&](EClawIcon Icon, const FString& Words)
	{
		TallyR -= TextWidth(Words, 24.f);
		Label(Words, TallyR, HeadMid - 12.f, 24.f, Cream);
		TallyR -= 24.f;
		Badge(Icon, TallyR, HeadMid, 34.f);
		TallyR -= 41.f;
	};
	Tally(EClawIcon::Cat, CT_FMT("%d Katzen", "%d cats", Seated * PerTeam));
	if (Robots > 0) { Tally(EClawIcon::Bot, Robots == 1 ? FString(CT_UI("1 Bot", "1 bot")) : CT_FMT("%d Bots", "%d bots", Robots)); }
	if (Humans > 0) { Tally(EClawIcon::People, Humans == 1 ? FString(CT_UI("1 Mensch", "1 human")) : CT_FMT("%d Menschen", "%d humans", Humans)); }

	const TArray<FVal>* Known = GetList(Frame, TEXT("teams"));
	const TArray<FVal>* Seen = SetupRoster.Num() < Seated ? GetList(Frame, TEXT("cats")) : nullptr;
	const float GridX = RX + 14.f, GridY = RosterY + 58.f, GridW = ColW - 28.f, GridH = RosterH - 70.f;
	const float HalfW = (GridW - CellGapX) * .5f, CellH = Seated > 2 ? (GridH - CellGapY) * .5f : GridH;
	const float Band = (ColW - 16.f) / FMath::Max(1, Seated);
	const float FaceS = FMath::Min(CellH - 14.f, 124.f);
	bool bHouse = true;
	for (int32 i = 0; i < Seated; ++i)
	{
		const bool bBot = i >= Humans;
		FString SeatName(ClawUi::English() ? SeatEnglish[i] : SeatNames[i]);
		FLinearColor SeatColor = SeatTint[i];
		int32 Look[4] = {};
		bool bLook = false;
		if (SetupRoster.IsValidIndex(i))
		{
			bLook = SetupRoster[i].bLook;
			if (!SetupRoster[i].Name.IsEmpty()) { SeatName = SetupRoster[i].Name; }
			SeatColor = Legible(SetupRoster[i].Color);
			for (int32 Part = 0; Part < 4; ++Part) { Look[Part] = SetupRoster[i].Portrait[Part]; }
		}
		else if (Known && Known->IsValidIndex(i))
		{
			const FObj Team = AsObject((*Known)[i]);
			const FString Given = GetStr(Team, TEXT("name"));
			if (!Given.IsEmpty())
			{
				bHouse = bHouse && (Given == SeatNames[i] || Given == SeatEnglish[i]);
				SeatName = Given;
			}
			if (Team.IsValid() && Team->HasField(TEXT("color"))) { SeatColor = Legible(ReadColor(Team)); }
			// Name, colour and face come from the same team. A cat without a reported look keeps the plain emblem.
			for (int32 n = 0; Seen && n < Seen->Num() && !bLook; ++n)
			{
				const FObj Cat = AsObject((*Seen)[n]);
				const FObj* Worn = nullptr;
				if (!Cat.IsValid() || FMath::RoundToInt(GetNum(Cat, TEXT("team"), -1.f)) != i
					|| !Cat->TryGetObjectField(TEXT("look"), Worn) || !Worn) { continue; }
				static const TCHAR* const Parts[] = {TEXT("breed"), TEXT("fur"), TEXT("eyes"), TEXT("hat")};
				for (int32 Part = 0; Part < 4; ++Part) { Look[Part] = FMath::RoundToInt(GetNum(*Worn, Parts[Part])); }
				bLook = true;
			}
		}
		else if (!bHouse) { SeatName = FString::Printf(TEXT("Team %d"), i + 1); }

		const float CellX = GridX + (i % 2) * (HalfW + CellGapX), CellY = GridY + (i / 2) * (CellH + CellGapY);
		const float CellW = Seated == 3 && i == 2 ? GridW : HalfW;
		const float SeatMid = CellY + CellH * .5f, FaceX = CellX + 16.f + FaceS * .5f;
		const float TextL = FaceX + FaceS * .5f + 16.f, TextR = CellX + CellW - 18.f;
		FLinearColor Wash = SeatColor, Shadow = SeatColor * .4f;
		Wash.A = .16f;
		Shadow.A = 1.f;
		Fill(SeatColor, RX + 8.f + Band * i, RosterY, Band, 5.f);
		Hot(EClawTap::Team, CellX, CellY, CellW, CellH, i);
		Plate(Quiet, CellX, CellY, CellW, CellH);
		Plate(Wash, CellX, CellY, CellW, CellH);
		Fill(SeatColor, CellX, CellY + 8.f, 6.f, CellH - 16.f);
		Disc(FaceX, SeatMid, FaceS * .5f, Shadow);
		Ring(FaceX, SeatMid, FaceS * .5f, SeatColor, 3.f);
		CatFace(Look, bLook, FaceX, SeatMid, FaceS - 4.f);
		// The same symbol as on tags and minimap, so the shape of a team is known before the match starts.
		TeamMark(i, FaceX + FaceS * .36f, SeatMid + FaceS * .34f, 13.f, SeatColor, Solid);
		Label(SeatName, TextL, SeatMid - 38.f, 32.f, Cream, 0.f, TextR - TextL);

		const FString CountText = FString::FromInt(PerTeam);
		const float CountX = TextR - TextWidth(CountText, 28.f) - 24.f, RoleX = TextL + 42.f;
		Badge(bBot ? EClawIcon::Bot : EClawIcon::People, TextL + 17.f, SeatMid + 21.f, 34.f);
		Label(bBot ? FString::Printf(TEXT("Bot \u00B7 %s"), *Setup.Text(FClawSetup::Skill)) : FString(CT_UI("Mensch", "Human")),
			RoleX, SeatMid + 9.f, 24.f, bBot ? Teal : Cream, 0.f, CountX - 25.f - RoleX);
		Badge(EClawIcon::Cat, CountX, SeatMid + 21.f, 34.f);
		Label(CountText, TextR, SeatMid + 7.f, 28.f, Cream, 1.f);
	}

	// Updates belong to no match and no room. The card stays in place while a message covers the shortcuts at the top.
	constexpr float UpdateW = 268.f, CrewW = ColW - UpdateW - 12.f;
	DrawTeamHint(RX, HintY, CrewW);
	Button(EKeys::F1, RX, HintY, CrewW, 76.f);
	const float UpdateX = RX + ColW - UpdateW;
	Fill(Srgb(17, 34, 58), UpdateX, HintY, UpdateW, 76.f);
	Fill(Teal, UpdateX, HintY, UpdateW, 4.f);
	Badge(EClawIcon::Restart, UpdateX + 38.f, HintY + 40.f, 50.f);
	Label(TEXT("Updates"), UpdateX + 72.f, HintY + 10.f, 32.f, Cream, 0.f, UpdateW - 136.f);
	Label(bUpdaterOpen ? CT_UI("Offen · Alt+Tab", "Open · Alt+Tab") : CT_UI("Neue Version suchen", "Check for updates"), UpdateX + 72.f, HintY + 46.f, 21.f,
		bUpdaterOpen ? Teal : Muted, 0.f, UpdateW - 84.f);
	Fill(Teal, UpdateX + UpdateW - 52.f, HintY + 10.f, 36.f, 32.f);
	Label(TEXT("U"), UpdateX + UpdateW - 34.f, HintY + 13.f, 26.f, Solid, .5f);
	Button(EKeys::U, UpdateX, HintY, UpdateW, 76.f);
	DrawInvite(RX, GoY, ColW);
	DrawGuide();
}

void AClawHUD::DrawGuide()
{
	using namespace ClawHudUtil;
	if (Cup.bActive && bOver && !bSetup && Room.State == FClawNet::Off) return; // DrawWinner owns these buttons.
	struct FHint { const TCHAR* Key; const TCHAR* Action; };
	const FString FireMode = GetStr(Frame, TEXT("trigger"));
	const bool bHold = FireMode == TEXT("hold"), bMark = FireMode == TEXT("mark"), bJetReady = FireMode == TEXT("thrust");
	const FHint Fire = {bHold ? CT_UI("Maus links halten", "Hold left mouse") : CT_UI("Maus links", "Left mouse"),
		bHold ? CT_UI("Kraft aufbauen", "Build power") : bMark ? CT_UI("Ziel setzen", "Set target")
		: FireMode == TEXT("arm") ? CT_UI("Jet anlegen", "Ready jet") : FireMode == TEXT("launch") ? CT_UI("Jet starten", "Launch jet")
		: CT_UI("Auslösen", "Use")};
	const FHint Play[] = {{TEXT("WASD"), CT_UI("Bewegen", "Move")}, Fire, {TEXT("Q"), CT_UI("Zielen", "Aim")},
		{TEXT("E"), CT_UI("\u00DCbersicht", "Overview")}, {TEXT("Tab"), TEXT("Arsenal")}, {TEXT("Esc / M3"), TEXT("Pause")}, {CT_UI("F2 / Ende", "F2 / End"), CT_UI("Men\u00FC", "Menu")}};
	// The last hint only counts where the switch exists, see MenuCount.
	const FHint Menu[] = {{CT_UI("Hoch / Runter", "Up / Down"), CT_UI("Gruppe", "Group")}, {CT_UI("Links / Rechts", "Left / Right"), CT_UI("Waffe", "Weapon")}, {CT_UI("Mausrad", "Mouse wheel"), CT_UI("Bl\u00E4ttern", "Browse")},
		{CT_UI("Enter / Klick", "Enter / Click"), CT_UI("Ausr\u00FCsten", "Equip")}, {TEXT("Tab"), CT_UI("Schlie\u00DFen", "Close")}, {*ArsenalFilterKey, CT_UI("Bereit / Alle", "Ready / All")}};
	const SIZE_T MenuCount = UE_ARRAY_COUNT(Menu) - (bArsenalFilter ? 0u : 1u);
	const FHint Finish[] = {{TEXT("F2"), CT_UI("Neues Match", "New match")}, {TEXT("F3"), CT_UI("Kampagne", "Campaign")},
		{TEXT("F5"), MissionNo > 0 ? (Winner == 0 ? (MissionNo == FClawMission::Count ? CT_UI("Kapitel", "Chapters") : CT_UI("Weiter", "Continue")) : CT_UI("Wiederholen", "Retry")) : CT_UI("Revanche", "Rematch")},
		{TEXT("Esc"), TEXT("Pause")}, {CT_UI("Ende", "End"), CT_UI("Men\u00FC", "Menu")}};
	const FHint Config[] = {{CT_UI("Pfeiltasten", "Arrow keys"), CT_UI("W\u00E4hlen und \u00E4ndern", "Select and change")},
		{TEXT("Enter"), Setup.Row == FClawSetup::Start ? CT_UI("Match starten", "Start match") : CT_UI("Zum Start", "Go to start")},
		{TEXT("Esc"), Setup.bFresh ? CT_UI("Geladenes Match spielen", "Play loaded match") : CT_UI("Zur\u00FCck zum Match", "Back to match")}, {TEXT("F3"), CT_UI("Kampagne", "Campaign")},
		{TEXT("F1"), CT_UI("Team anpassen", "Customize team")}, {TEXT("O"), CT_UI("Optionen", "Settings")}, {TEXT("F7"), CT_UI("Online hosten", "Host online")},
		{TEXT("F8"), CT_UI("Online beitreten", "Join online")}, {CT_UI("Ende", "End"), CT_UI("Spiel beenden", "Quit game")}};
	const FHint NetPlay[] = {{TEXT("WASD"), CT_UI("Bewegen", "Move")}, Fire, {TEXT("Q"), CT_UI("Zielen", "Aim")},
		{TEXT("E"), CT_UI("\u00DCbersicht", "Overview")}, {TEXT("Tab"), TEXT("Arsenal")}, {TEXT("F10"), CT_UI("Verlassen", "Leave")}};
	const FHint NetWatch[] = {{CT_UI("Mausrad", "Mouse wheel"), CT_UI("Zoomen", "Zoom")}, {TEXT("O"), CT_UI("Einstellungen", "Settings")}, {TEXT("F10"), CT_UI("Raum verlassen", "Leave room")}};
	// After the attack only these keys still matter. Piloted weapons have rows of their own below.
	const FHint Flee[] = {{TEXT("WASD"), CT_UI("Bewegen", "Move")}, {CT_UI("Leertaste", "Space"), CT_UI("Springen", "Jump")}, {CT_UI("R\u00FCcktaste", "Backspace"), CT_UI("Zug beenden", "End turn")},
		{TEXT("E"), CT_UI("\u00DCbersicht", "Overview")}, {TEXT("Esc / M3"), TEXT("Pause")}};
	const FHint NetFlee[] = {{TEXT("WASD"), CT_UI("Bewegen", "Move")}, {CT_UI("Leertaste", "Space"), CT_UI("Springen", "Jump")}, {CT_UI("R\u00FCcktaste", "Backspace"), CT_UI("Zug beenden", "End turn")},
		{TEXT("E"), CT_UI("\u00DCbersicht", "Overview")}, {TEXT("F10"), CT_UI("Verlassen", "Leave")}};
	static_assert(UE_ARRAY_COUNT(Flee) == UE_ARRAY_COUNT(NetFlee), "Both rows share one count");
	const bool bNet = Room.State != FClawNet::Off, bWatch = bNet && (bOver || !Room.bMine);
	// The plane takes every key. The vacuum drives by itself and can be set off until it is gone, see _back in Match.cjs.
	const bool bPlay = !bWatch && !bSetup && !bOver && !bArsenal && !bOverview && IsMyTurn() && !GetFlag(Frame, TEXT("paused"), false);
	const bool bAce = bPlay && bFlee && WeaponId == TEXT("tomcatAce");
	const bool bVac = bPlay && GetFlag(Frame, TEXT("vacuum"), false);
	const bool bRun = bFlee && !bWatch && !bSetup && !bOver && !bArsenal && !bAce && !bVac;
	// Before the attack the row follows the hands: walking, aiming or holding a charge.
	const bool bOwn = !bWatch && !bRun && !bSetup && !bOver && !bArsenal && !bOverview && IsMyTurn()
		&& (Phase == TEXT("start") || Phase == TEXT("aim")) && !GetFlag(Frame, TEXT("paused"), false);
	// On the map WASD pans and a click only counts for weapons with a target, see _fireDown in Match.cjs.
	const bool bMap = bOverview && !bWatch && !bSetup && !bOver && !bArsenal && IsMyTurn()
		&& Phase != TEXT("settle") && !GetFlag(Frame, TEXT("paused"), false);
	// The jet takes every key, see _held in Match.cjs. Only a cat in flight reports its fuel.
	const bool bJet = bOwn && GetNum(Frame, TEXT("jetMax")) > 0.f;
	// Between two turns there is nothing left to steer.
	const bool bSettle = !bWatch && !bSetup && !bOver && !bArsenal && !bVac && Phase == TEXT("settle");
	const bool bSight = !AimPress.IsEmpty(), bLoad = bCharging;
	const FHint Leave = bNet ? FHint{TEXT("F10"), CT_UI("Verlassen", "Leave")} : FHint{TEXT("Esc / M3"), TEXT("Pause")};
	const FHint Walk[] = {{TEXT("WASD"), CT_UI("Bewegen", "Move")}, {CT_UI("Leertaste", "Space"), CT_UI("Springen", "Jump")}, Fire,
		{TEXT("Q"), CT_UI("Zielen", "Aim")}, {TEXT("E"), CT_UI("\u00DCbersicht", "Overview")}, {TEXT("Tab"), TEXT("Arsenal")}, Leave};
	const FHint Sight[] = {{CT_UI("Maus", "Mouse"), CT_UI("Zielen", "Aim")}, {CT_UI("Umschalt", "Shift"), CT_UI("Fein zielen", "Fine aim")},
		Fire,
		{CT_UI("Leertaste", "Space"), CT_UI("Springen", "Jump")}, {CT_UI("Q loslassen", "Release Q"), CT_UI("Umsehen", "Look around")}, Leave};
	// A full charge goes off by itself, see _control in sim.js.
	const FHint Load[] = {{CT_UI("Maus links loslassen", "Release left mouse"), CT_UI("Feuern", "Fire")}, {CT_UI("Volle Kraft", "Full power"), CT_UI("Feuert von selbst", "Fires by itself")},
		{CT_UI("R\u00FCcktaste", "Backspace"), CT_UI("Abbrechen", "Cancel")}, Leave};
	const FHint Fly[] = {{TEXT("W / S"), CT_UI("Schub", "Thrust")}, {TEXT("A / D"), CT_UI("Drehen", "Turn")}, {CT_UI("Leertaste", "Space"), CT_UI("Steigen", "Ascend")}, Leave};
	const FHint Launch[] = {{CT_UI("Leertaste", "Space"), CT_UI("Abheben", "Take off")},
		{bSight ? CT_UI("Q loslassen", "Release Q") : TEXT("W / S"), bSight ? CT_UI("Umsehen", "Look around") : CT_UI("Schub", "Thrust")},
		{CT_UI("Rücktaste", "Backspace"), CT_UI("Jet ablegen", "Remove jet")}, Leave};
	// On the yarn the same keys climb, swing and let go. The hook only moves on while free throws are left.
	const FHint Rope[] = {{TEXT("W / S"), CT_UI("Klettern", "Climb")}, {TEXT("A / D"), CT_UI("Schwingen", "Swing")}, {CT_UI("Leertaste", "Space"), CT_UI("Loslassen", "Let go")}, Leave,
		{CT_UI("Maus links", "Left mouse"), CT_UI("Umh\u00E4ngen", "Re-hook")}};
	const bool bRope = bPlay && !bLoad && GetFlag(Frame, TEXT("roped"), false);
	const SIZE_T RopeCount = UE_ARRAY_COUNT(Rope) - (GetNum(Frame, TEXT("hooks")) > 0.f ? 0u : 1u);
	const FHint* const Own = bJet ? Fly : bJetReady ? Launch : bLoad ? Load : bSight ? Sight : Walk;
	const SIZE_T OwnCount = bJet ? UE_ARRAY_COUNT(Fly) : bJetReady ? UE_ARRAY_COUNT(Launch) : bLoad ? UE_ARRAY_COUNT(Load) : bSight ? UE_ARRAY_COUNT(Sight) : UE_ARRAY_COUNT(Walk);
	// Without a target weapon the first hint is left out.
	const FHint Survey[] = {{CT_UI("Maus links", "Left mouse"), CT_UI("Ziel setzen", "Set target")}, {TEXT("WASD"), CT_UI("Karte verschieben", "Pan map")},
		{CT_UI("Mausrad", "Mouse wheel"), CT_UI("Zoomen", "Zoom")}, {TEXT("T"), CT_UI("Karte schlie\u00DFen", "Close map")}};
	const SIZE_T SurveySkip = GetFlag(Frame, TEXT("mapMark"), false) ? 0u : 1u;
	const FHint Pass[] = {Leave};
	const FHint Pilot[] = {{TEXT("WASD"), CT_UI("Lenken", "Steer")}, {CT_UI("Maus links", "Left mouse"), CT_UI("Abheben / Z\u00FCnden", "Take off / Detonate")}, Leave};
	// Once the control has ended, only the trigger in front is left.
	const FHint Remote[] = {{CT_UI("R\u00FCcktaste", "Backspace"), CT_UI("Saugroboter z\u00FCnden", "Detonate robot vacuum")}, {TEXT("WASD"), CT_UI("Bewegen", "Move")}, {CT_UI("Leertaste", "Space"), CT_UI("Springen", "Jump")}, Leave};
	const bool bBotTurn = !bNet && !bSetup && !bOver && !bArsenal && Teams.IsValidIndex(ActiveTeam) && Teams[ActiveTeam].bBot;
	const FHint Spectate[] = {{CT_UI("Bot am Zug", "Bot's turn"), CT_UI("Zuschauen", "Watch")}, {TEXT("Esc"), TEXT("Pause")}, {TEXT("F2"), CT_UI("Menü", "Menu")}};
	const FHint* Hints = bBotTurn ? Spectate : bWatch ? NetWatch : bMap ? Survey + SurveySkip : bAce ? Pilot : bVac ? Remote : bSettle ? Pass : bRope ? Rope : bRun ? (bNet ? NetFlee : Flee) : bOwn ? Own : bNet && !bArsenal ? NetPlay : bSetup ? Config : bOver ? Finish : bArsenal ? Menu : Play;
	const int32 Count = bBotTurn ? UE_ARRAY_COUNT(Spectate) : bWatch ? UE_ARRAY_COUNT(NetWatch) : bMap ? UE_ARRAY_COUNT(Survey) - SurveySkip : bAce ? UE_ARRAY_COUNT(Pilot) : bVac ? (bFlee ? UE_ARRAY_COUNT(Remote) : 1u) : bSettle ? UE_ARRAY_COUNT(Pass) : bRope ? RopeCount : bRun ? UE_ARRAY_COUNT(Flee) : bOwn ? OwnCount : bNet && !bArsenal ? UE_ARRAY_COUNT(NetPlay) : bSetup ? UE_ARRAY_COUNT(Config) : bOver ? UE_ARRAY_COUNT(Finish) : bArsenal ? MenuCount : UE_ARRAY_COUNT(Play);

	// During a match the row of keys only belongs to the first mission. The manual explains the rest.
	if (!bSetup && !bOver && !bArsenal && Hints != NetWatch && MissionNo != 1) { return; }
	if (Hints == Finish) BlockMenu(EClawLayer::Result);
	if (Hints == NetWatch) BlockMenu(EClawLayer::Watch);
	const bool bDocked = !bSetup && !bArsenal;
	const float Left = bDocked ? EdgeX + TeamPanelW + 16.f : Margin;
	const float Right = ViewW - (bDocked ? EdgeX + CardW + 16.f : Margin);
	const float Y = ViewH - 58.f;
	float Size = 22.f, Total = 0.f, KeyW[UE_ARRAY_COUNT(Config)] = {}, ActionW[UE_ARRAY_COUNT(Config)] = {}; // the longest row
	for (int32 Try = 22; Try >= 18; --Try)
	{
		Size = static_cast<float>(Try);
		Total = 16.f;
		for (int32 i = 0; i < Count; ++i)
		{
			KeyW[i] = TextWidth(Hints[i].Key, Size) + 14.f;
			ActionW[i] = TextWidth(Hints[i].Action, Size);
			Total += KeyW[i] + ActionW[i] + 24.f;
		}
		if (Total <= Right - Left) { break; }
	}
	int32 First = 0, Last = Count;
	// A 4:3 window is too narrow for the long row of the setup. Its last keys are buttons of the menu as well.
	while (Total > Right - Left && Last - First > 1)
	{
		const int32 Skipped = bNet && bDocked ? First++ : --Last;
		Total -= KeyW[Skipped] + ActionW[Skipped] + 24.f;
	}
	// The key for the mouse sensitivity only takes spare room. It never shrinks the row or pushes another key out.
	const FHint Speed = {TEXT("O"), CT_UI("Optionen", "Settings")};
	const float SpeedKeyW = TextWidth(Speed.Key, Size) + 14.f, SpeedW = SpeedKeyW + TextWidth(Speed.Action, Size) + 24.f;
	const bool bSpeed = bDocked && !bOver && !bWatch && !bRun && !bSight && Last - First == Count && Total + SpeedW <= Right - Left;
	if (bSpeed) { Total += SpeedW; }
	float X = FMath::Clamp((ViewW - Total) * .5f, Left, FMath::Max(Left, Right - Total));
	Fill(Ink, X, Y, Total, 38.f);
	X += 12.f;
	for (int32 i = First; i < Last; ++i)
	{
		Fill(DeepTeal, X, Y + 5.f, KeyW[i], 28.f);
		Label(Hints[i].Key, X + 7.f, Y + 8.f, Size, Gold);
		Label(Hints[i].Action, X + KeyW[i] + 7.f, Y + 8.f, Size, Cream);
		static const FKey ConfigKeys[] = {EKeys::Down,EKeys::Enter,EKeys::Escape,EKeys::F3,EKeys::F1,EKeys::O,EKeys::F7,EKeys::F8,EKeys::End};
		static const FKey FinishKeys[] = {EKeys::F2,EKeys::F3,EKeys::F5,EKeys::Escape,EKeys::End};
		static const FKey WatchKeys[] = {EKeys::MouseScrollDown,EKeys::O,EKeys::F10};
		static_assert(UE_ARRAY_COUNT(ConfigKeys)==UE_ARRAY_COUNT(Config) && UE_ARRAY_COUNT(FinishKeys)==UE_ARRAY_COUNT(Finish)
			&& UE_ARRAY_COUNT(WatchKeys)==UE_ARRAY_COUNT(NetWatch));
		if (Hints == Config || Hints == Finish || Hints == NetWatch)
		{
			const FKey& Trigger = Hints == Config ? ConfigKeys[i] : Hints == Finish ? FinishKeys[i] : WatchKeys[i];
			Button(Trigger, X - 8.f, Y, KeyW[i] + ActionW[i] + 22.f, 38.f);
		}
		X += KeyW[i] + ActionW[i] + 24.f;
	}
	if (bSpeed)
	{
		Fill(DeepTeal, X, Y + 5.f, SpeedKeyW, 28.f);
		Label(Speed.Key, X + 7.f, Y + 8.f, Size, Gold);
		Label(Speed.Action, X + SpeedKeyW + 7.f, Y + 8.f, Size, Cream);
	}
}

void AClawHUD::DrawMouse()
{
	using namespace ClawHudUtil;
	BlockMenu(EClawLayer::Mouse);
	constexpr float W = 1080.f, H = 814.f, ButtonW = 132.f, ButtonH = 100.f, TrackH = 60.f;
	constexpr int32 Lowest = 2, Highest = 60, Usual = 10; // tenths, the same limits as in the profile
	constexpr int32 Stops = Highest - Lowest + 1;
	const float X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f, L = X + 48.f, InW = W - 96.f, Mid = X + W * .5f;
	Fill(Srgb(4, 6, 16, .72f), 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 112.f);
	Fill(Gold, X + 8.f, Y + 120.f, W - 16.f, 4.f);
	Disc(X + 92.f, Y + 64.f, 46.f, Solid);
	Ring(X + 92.f, Y + 64.f, 46.f, Gold, 4.f);
	Badge(EClawIcon::Mouse, X + 92.f, Y + 64.f, 68.f);
	Label(CT_UI("Einstellungen", "Settings"), X + 160.f, Y + 15.f, 52.f, Cream, 0.f, W - 550.f);
	Label(CT_UI("Hauptmenü   ·   F1 Stimmensprache   ·   2× F1 Grafik", "Main menu   ·   F1 Voice language   ·   F1 twice for graphics"),
		X + 160.f, Y + 77.f, 24.f, Gold, 0.f, W - 550.f);
	// The next language is always readable, even when the current UI is unfamiliar.
	const float LangX=X+W-366.f, LangY=Y+25.f;
	Fill(Gold, LangX, LangY, 326.f, 78.f);
	Fill(Slot, LangX+3.f, LangY+3.f, 320.f, 72.f);
	Badge(EClawIcon::Globe, LangX+40.f, LangY+39.f, 49.f);
	Label(CT_UI("L   English", "L   Deutsch"), LangX+80.f, LangY+18.f, 34.f, Cream, 0.f, 232.f);
	Hot(EClawTap::Mouse, LangX, LangY, 326.f, 78.f, 106, 1);

	// Minus, value and plus. A button at its limit stays in place, but turns pale.
	const float RowY = Y + 144.f, RowMid = RowY + ButtonH * .5f;
	Fill(Slot, L + ButtonW + 12.f, RowY, InW - (ButtonW + 12.f) * 2.f, ButtonH);
	Label(CT_UI("Maustempo", "Mouse speed"), Mid - 187.f, RowY+28.f, 30.f, Cream, .5f, 190.f);
	Label(SpeedText(MouseSpeed), Mid, RowY + 3.f, 66.f, Gold, .5f);
	Label(FMath::IsNearlyEqual(MouseSpeed, Usual * .1, 1.e-6) ? CT_UI("Standard", "Default") : CT_UI("Standard ist 1,00", "Default is 1.00"), Mid, RowY + 69.f, 23.f, Muted, .5f);
	for (int32 Side = -1; Side <= 1; Side += 2)
	{
		const bool bLimit = Side < 0 ? MouseSpeed <= Lowest * .1 + 1.e-6 : MouseSpeed >= Highest * .1 - 1.e-6;
		const float BX = Side < 0 ? L : L + InW - ButtonW, SignX = BX + ButtonW * .5f;
		const FLinearColor Tone = bLimit ? Muted : Gold;
		Fill(Tone, BX, RowY, ButtonW, ButtonH);
		Fill(Slot, BX + 3.f, RowY + 3.f, ButtonW - 6.f, ButtonH - 6.f);
		Fill(Tone, SignX - 21.f, RowMid - 4.f, 42.f, 8.f);
		if (Side > 0) { Fill(Tone, SignX - 4.f, RowMid - 21.f, 8.f, 42.f); }
		Hot(EClawTap::Mouse, BX, RowY, ButtonW, ButtonH, 0, Side);
	}

	// One field for every notch. The handle stands in the middle of its field, a value in between keeps its true place.
	const float TrackY = Y + 258.f, TrackMid = TrackY + TrackH * .5f, StopW = InW / Stops;
	const float TrackL = L + StopW * .5f, TrackW = InW - StopW;
	const float Share = FMath::Clamp(static_cast<float>((MouseSpeed * 10. - Lowest) / (Highest - Lowest)), 0.f, 1.f);
	Fill(Slot, TrackL, TrackMid - 8.f, TrackW, 16.f);
	Fill(Teal, TrackL, TrackMid - 8.f, TrackW * Share, 16.f);
	Fill(Muted, TrackL + StopW * (Usual - Lowest) - 2.f, TrackMid - 19.f, 4.f, 38.f);
	Disc(TrackL + TrackW * Share, TrackMid, 19.f, Solid);
	Disc(TrackL + TrackW * Share, TrackMid, 16.f, Gold);
	for (int32 i = 0; i < Stops; ++i) { Hot(EClawTap::Mouse, L + StopW * i, TrackY, StopW, TrackH, Lowest + i); }
	Label(CT_UI("0,20 langsam", "0.20 slow"), L, TrackY + 61.f, 23.f, Muted);
	Label(CT_UI("Klicken, ziehen, Mausrad oder Pfeiltasten", "Click, drag, mouse wheel or arrow keys"), Mid, TrackY + 61.f, 23.f, Cream, .5f);
	Label(CT_UI("6,00 schnell", "6.00 fast"), L + InW, TrackY + 61.f, 23.f, Muted, 1.f);

	const TCHAR* const Options[]={CT_UI("K  Ruhige Kamera","K  Calm camera"),CT_UI("U  Untertitel","U  Subtitles"),CT_UI("Stimmen","Voices"),
		CT_UI("Effekte","Effects"),CT_UI("Musik","Music"),CT_UI("Umgebung","Ambience")};
	const float Half=(InW-16.f)*.5f;
	for (int32 I=0;I<6;++I)
	{
		const float QX=L+float(I%2)*(Half+16.f), QY=Y+362.f+float(I/2)*80.f;
		Fill(Slot,QX,QY,Half,68.f);
		Label(Options[I],QX+16.f,QY+16.f,30.f,Cream,0.f,I<2?Half-156.f:Half-228.f);
		if (I<2)
		{
			Fill(QuickValues[I]?DeepTeal:Solid,QX+Half-114.f,QY+6.f,108.f,56.f);
			Label(QuickValues[I]?CT_UI("An","On"):CT_UI("Aus","Off"),QX+Half-60.f,QY+16.f,30.f,Gold,.5f);
			Hot(EClawTap::Mouse,QX,QY,Half,68.f,100+I,1);
		}
		else
		{
			Label(CT_FMT("%d %%","%d%%",QuickValues[I]),QX+Half-114.f,QY+17.f,27.f,Gold,.5f);
			for (int32 Side=-1;Side<=1;Side+=2)
			{
				const float SX=QX+Half-144.f+Side*78.f;
				Fill(DeepTeal,SX,QY+4.f,60.f,60.f);
				Label(Side<0?TEXT("-"):TEXT("+"),SX+30.f,QY+12.f,38.f,Cream,.5f);
				Hot(EClawTap::Mouse,SX,QY,60.f,68.f,100+I,Side);
			}
		}
	}
	const float NoteY = Y + 608.f;
	Fill(Slot, L, NoteY, InW, 100.f);
	Fill(bMouseFailed ? Alarm : Teal, L, NoteY, 8.f, 100.f);
	Badge(bMouseFailed ? EClawIcon::Warning : MouseNote.IsEmpty() ? EClawIcon::Mouse : EClawIcon::Save, L + 50.f, NoteY + 50.f, 58.f);
	if (bMouseFailed)
	{
		Label(CT_UI("Gilt nur bis zum Beenden, Speichern ging nicht", "Only lasts until you quit, saving failed"), L + 92.f, NoteY + 8.f, 27.f, Alarm, 0.f, InW - 112.f);
		Paragraph(MouseNote, L + 92.f, NoteY + 40.f, InW - 112.f, 22.f, Cream);
	}
	else
	{
		const bool bRoom = Room.State != FClawNet::Off;
		Label(MouseNote.IsEmpty() ? FString(CT_UI("Jede Änderung gilt sofort und wird gespeichert.", "Every change applies at once and is saved."))
				: MouseNote + CT_UI(" Die Änderung gilt schon.", " The change is already active."),
			L + 92.f, NoteY + 16.f, 29.f, Cream, 0.f, InW - 112.f);
		Label(bRoom ? CT_UI("Online läuft das Spiel währenddessen weiter.", "Online, the match keeps running meanwhile.")
			: bSetup ? CT_UI("Zielen und Umsehen, in jedem Match.", "For aiming and looking around, in every match.")
			: CT_UI("Das Match wartet so lange.", "The match waits for you."), L + 92.f, NoteY + 54.f, 25.f, Muted, 0.f, InW - 112.f);
	}

	const auto Plate = [this, Y](EClawIcon Icon, const FKey& Trigger, const TCHAR* Key, const TCHAR* Words, float PX, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f, PY = Y + 730.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};
	const float NextX = Plate(EClawIcon::Back, EKeys::Enter, TEXT("Enter"), CT_UI("Fertig", "Done"), L, Gold);
	Plate(EClawIcon::Restart, EKeys::X, TEXT("X"), CT_UI("Maustempo zurücksetzen", "Reset mouse speed"), NextX, Teal);
}

void AClawHUD::Fill(const FLinearColor& Color, float X, float Y, float W, float H)
{
	if (W <= 0.f || H <= 0.f) { return; }
	const float L = FMath::RoundToFloat(X * Unit), T = FMath::RoundToFloat(Y * Unit);
	const float R = FMath::RoundToFloat((X + W) * Unit), B = FMath::RoundToFloat((Y + H) * Unit);
	DrawRect(Color, L, T, FMath::Max(1.f, R - L), FMath::Max(1.f, B - T));
}

void AClawHUD::Panel(float X, float Y, float W, float H, const FLinearColor& Edge)
{
	const float C = 8.f, T = 2.f; // stepped corner and edge thickness
	Fill(ClawHudUtil::Ink, X, Y + C, W, H - C * 2.f);
	Fill(ClawHudUtil::Ink, X + C, Y, W - C * 2.f, C);
	Fill(ClawHudUtil::Ink, X + C, Y + H - C, W - C * 2.f, C);
	Fill(Edge, X + C, Y, W - C * 2.f, T);
	Fill(Edge, X + C, Y + H - T, W - C * 2.f, T);
	Fill(Edge, X, Y + C, T, H - C * 2.f);
	Fill(Edge, X + W - T, Y + C, T, H - C * 2.f);
	for (int32 i = 0; i < 4; ++i)
	{
		const bool bRight = (i & 1) != 0, bLow = (i & 2) != 0;
		Fill(Edge, bRight ? X + W - C : X, bLow ? Y + H - C - T : Y + C, C, T);
		Fill(Edge, bRight ? X + W - C - T : X + C, bLow ? Y + H - C : Y, T, C);
	}
}

void AClawHUD::Stroke(float X0, float Y0, float X1, float Y1, const FLinearColor& Color, float Width)
{
	DrawLine(X0 * Unit, Y0 * Unit, X1 * Unit, Y1 * Unit, Color, FMath::Max(1.f, Width * Unit));
}

void AClawHUD::Ring(float X, float Y, float Radius, const FLinearColor& Color, float Width, float Fraction)
{
	const int32 Count = FMath::Max(1, FMath::CeilToInt(FMath::Clamp(Radius * Unit, 32.f, 96.f) * Fraction));
	float PX = X, PY = Y - Radius;
	for (int32 i = 1; i <= Count; ++i)
	{
		const float Angle = ClawHudUtil::Tau * Fraction * i / Count;
		const float QX = X + Radius * FMath::Sin(Angle), QY = Y - Radius * FMath::Cos(Angle);
		Stroke(PX, PY, QX, QY, Color, Width);
		PX = QX;
		PY = QY;
	}
}

void AClawHUD::Disc(float X, float Y, float Radius, const FLinearColor& Color)
{
	const float R = Radius * Unit;
	const int32 Rows = FMath::Clamp(FMath::CeilToInt(R * 2.f), 3, 160);
	const float Step = R * 2.f / Rows;
	for (int32 i = 0; i < Rows; ++i)
	{
		const float V = (i + .5f) * Step - R;
		const float Half = FMath::Sqrt(FMath::Max(0.f, R * R - V * V));
		DrawRect(Color, X * Unit - Half, Y * Unit - R + i * Step, Half * 2.f, Step);
	}
}

void AClawHUD::TeamMark(int32 Index, float X, float Y, float R, const FLinearColor& Color, const FLinearColor& Rim)
{
	// How much of each shape the colour fills, so all four keep a rim of similar width.
	static constexpr float Core[4] = {.72f, .72f, .56f, .62f};
	const int32 Shape = FMath::Max(0, Index) % 4;
	const float Span = FMath::Max(R, 4.f / Unit); // a shape needs a few real pixels in small windows
	for (int32 Pass = 0; Pass < 2; ++Pass)
	{
		const FLinearColor& Tone = Pass == 0 ? Rim : Color;
		const float Reach = Pass == 0 ? Span : Span * Core[Shape];
		if (Shape == 0)
		{
			Disc(X, Y, Reach, Tone);
			continue;
		}
		if (Shape == 1)
		{
			Fill(Tone, X - Reach * .88f, Y - Reach * .88f, Reach * 1.76f, Reach * 1.76f);
			continue;
		}
		const bool bTriangle = Shape == 2;
		const float Tall = Reach * (bTriangle ? 1.72f : 2.f) * Unit, Top = (Y - Reach) * Unit;
		const int32 Rows = FMath::Clamp(FMath::CeilToInt(Tall), 4, 96);
		for (int32 i = 0; i < Rows; ++i)
		{
			const float T = (i + .5f) / Rows;
			const float Half = Reach * 1.04f * Unit * (bTriangle ? T : 1.f - FMath::Abs(2.f * T - 1.f));
			DrawRect(Tone, X * Unit - Half, Top + Tall * i / Rows, Half * 2.f, Tall / Rows);
		}
	}
}

void AClawHUD::Label(const FString& Text, float X, float Y, float Size, const FLinearColor& Color, float Align, float MaxW)
{
	if (Text.IsEmpty()) { return; }
	const bool bBold = Size >= ClawHudUtil::BoldSize;
	float Scale = 1.f, Drop = 0.f, W = 0.f, H = 0.f;
	UFont* Face = PickFont(Size, Scale, bBold);
	if (!Face) { return; }
	FString Shown = Text;
	if (Align > 0.f || MaxW > 0.f) { GetTextSize(Shown, W, H, Face, Scale); }
	const float Limit = MaxW * Unit;
	if (MaxW > 0.f && W > Limit)
	{
		const float FullH = H, Least = Size * .72f;
		float Fit = Size;
		while (W > Limit && Fit > Least)
		{
			Fit = FMath::Max(Least, FMath::Min(Fit * .97f, Fit * Limit / W));
			Face = PickFont(Fit, Scale, bBold);
			GetTextSize(Shown, W, H, Face, Scale);
		}
		int32 Keep = Text.Len();
		while (W > Limit && Keep > 1)
		{
			Keep = FMath::Clamp(FMath::FloorToInt(Keep * Limit / W), 1, Keep - 1);
			if ((Text[Keep - 1] & 0xFC00) == 0xD800) --Keep;
			Shown = Text.Left(Keep).TrimEnd() + TEXT("...");
			GetTextSize(Shown, W, H, Face, Scale);
		}
		Drop = (FullH - H) * .5f;
	}
	DrawText(Shown, Color, FMath::RoundToFloat(X * Unit - Align * W), FMath::RoundToFloat(Y * Unit + Drop), Face, Scale);
}

void AClawHUD::Paw(float X, float Y, float R, const FLinearColor& Color)
{
	Disc(X, Y + R * .34f, R * .52f, Color);
	for (int32 Side = -1; Side <= 1; Side += 2)
	{
		Disc(X + R * .3f * Side, Y - R * .56f, R * .26f, Color);
		Disc(X + R * .72f * Side, Y - R * .08f, R * .24f, Color);
	}
}

namespace ClawSetupArt
{
	constexpr int32 CrestSide = 512;
	constexpr int32 BannerW = 1024;
	constexpr int32 BannerH = 256;
	static_assert(ClawSetupData::ArtCount <= 32, "Setup art keeps one bit per slot");

	static bool ReadPixels(const TCHAR* Name, int32 Width, int32 Height, TArray<uint8>& Out)
	{
		const FString Path = FPaths::Combine(FPaths::ProjectDir(), TEXT("runtime"), TEXT("Showcase"), FString(Name) + TEXT(".bgra"));
		const int64 Wanted = static_cast<int64>(Width) * Height * 4;
		if (IFileManager::Get().FileSize(*Path) == Wanted
			&& FFileHelper::LoadFileToArray(Out, *Path, FILEREAD_Silent) && Out.Num() == Wanted)
		{
			return true;
		}
		UE_LOG(LogTemp, Warning, TEXT("Clawtillery setup art is missing or has the wrong size: %s"), *Path);
		return false;
	}

	static void HalveCrest(TArray<uint8>& Bytes)
	{
		constexpr int32 Half = CrestSide / 2;
		TArray<uint8> Small;
		Small.SetNumUninitialized(Half * Half * 4);
		const FColor* const Source = reinterpret_cast<const FColor*>(Bytes.GetData());
		FColor* const Target = reinterpret_cast<FColor*>(Small.GetData());
		for (int32 Row = 0; Row < Half; ++Row)
		{
			for (int32 Col = 0; Col < Half; ++Col)
			{
				FLinearColor Sum(0.f, 0.f, 0.f, 0.f);
				for (int32 Part = 0; Part < 4; ++Part)
				{
					const FLinearColor Texel = FLinearColor::FromSRGBColor(Source[(Row * 2 + Part / 2) * CrestSide + Col * 2 + Part % 2]);
					Sum += FLinearColor(Texel.R * Texel.A, Texel.G * Texel.A, Texel.B * Texel.A, Texel.A);
				}
				const float Cover = FMath::Max(Sum.A, .0001f);
				Target[Row * Half + Col] = FLinearColor(Sum.R / Cover, Sum.G / Cover, Sum.B / Cover, Sum.A * .25f).ToFColor(true);
			}
		}
		Bytes = MoveTemp(Small);
	}
}

UTexture2D* AClawHUD::FindSetupArt(int32 Index)
{
	if (Index < 0 || Index >= ClawSetupData::ArtCount) { return nullptr; }
	if (SetupArt.Num() != ClawSetupData::ArtCount) { SetupArt.SetNum(ClawSetupData::ArtCount); }
	UTexture2D* Image = SetupArt[Index].Get();
	if (IsValid(Image) && Image->GetResource() != nullptr) { return Image; }

	const uint32 Bit = 1u << Index;
	if ((SetupArtTried & Bit) != 0) { return nullptr; }
	SetupArtTried |= Bit;

	const bool bSquare = Index == 0 || Index == ClawSetupData::TrophySlot;
	int32 PixelW = bSquare ? ClawSetupArt::CrestSide : ClawSetupArt::BannerW;
	int32 PixelH = bSquare ? ClawSetupArt::CrestSide : ClawSetupArt::BannerH;
	FString FileName(TEXT("crest"));
	if (Index == ClawSetupData::TrophySlot) { FileName = TEXT("trophy"); }
	else if (Index > ClawSetupData::TrophySlot) { FileName = FString::Printf(TEXT("chapter%d"), Index - ClawSetupData::TrophySlot); }
	else if (Index > 0) { FileName = ClawSetupData::MapTable[Index].Key; }
	TArray<uint8> Bytes;
	if (!ClawSetupArt::ReadPixels(*FileName, PixelW, PixelH, Bytes)) { return nullptr; }
	if (bSquare)
	{
		ClawSetupArt::HalveCrest(Bytes);
		PixelW /= 2;
		PixelH /= 2;
	}
	Image = UTexture2D::CreateTransient(PixelW, PixelH, PF_B8G8R8A8, NAME_None,
		TConstArrayView64<uint8>(Bytes.GetData(), Bytes.Num()));
	if (!Image) { return nullptr; }
	if (Image->GetResource() == nullptr) { Image->UpdateResource(); }
	if (Image->GetResource() == nullptr) { return nullptr; }
	SetupArt[Index] = Image;
	return Image;
}

// WeaponAtlas.cjs bakes the game's canvas art in the simulation's stable slot order.
// Never change the network choice index when a weapon moves to another menu row.
bool AClawHUD::WeaponIcon(int32 Index, float CentreX, float CentreY, float Size, float Opacity)
{
	constexpr int32 Side = 2048, Tall = 2304;
	if (Index < 0 || Index >= 57) { return false; }
	if (!bTriedWeaponAtlas)
	{
		bTriedWeaponAtlas = true;
		TArray<uint8> Bytes;
		if (ClawSetupArt::ReadPixels(TEXT("arsenal"), Side, Tall, Bytes))
		{
			WeaponAtlas = UTexture2D::CreateTransient(Side, Tall, PF_B8G8R8A8, NAME_None,
				TConstArrayView64<uint8>(Bytes.GetData(), Bytes.Num()));
			if (WeaponAtlas && !WeaponAtlas->GetResource()) { WeaponAtlas->UpdateResource(); }
		}
	}
	if (!WeaponAtlas || !WeaponAtlas->GetResource()) { return false; }

	const float Span = FMath::Max(1.f, FMath::RoundToFloat(Size * Unit));
	const bool bSmall = Span <= 112.f;
	const int32 N = bSmall ? 25 : 8;
	const float Pixel = bSmall ? 80.f : 256.f;
	const float U = (Index % N) * Pixel, V = (Index / N) * Pixel + (bSmall ? 2048.f : 0.f);
	DrawTexture(WeaponAtlas.Get(), FMath::RoundToFloat(CentreX * Unit - Span * .5f),
		FMath::RoundToFloat(CentreY * Unit - Span * .5f), Span, Span,
		U / Side, V / Tall, Pixel / Side, Pixel / Tall, FLinearColor(1.f, 1.f, 1.f, Opacity));
	return true;
}

// HelmAtlas.cjs stores 46 emblems, 64 coat/breed combinations, six eye overlays and eleven hats.
void AClawHUD::PortraitLayer(int32 SlotId, float X, float Y, float Size, float Opacity)
{
	if (!bTriedMenuAtlas)
	{
		bTriedMenuAtlas = true;
		TArray<uint8> Bytes;
		if (ClawSetupArt::ReadPixels(TEXT("helm"),2048,1024,Bytes))
		{
			MenuAtlas=UTexture2D::CreateTransient(2048,1024,PF_B8G8R8A8,NAME_None,TConstArrayView64<uint8>(Bytes.GetData(),Bytes.Num()));
			if (MenuAtlas && !MenuAtlas->GetResource()) { MenuAtlas->UpdateResource(); }
		}
	}
	if (!MenuAtlas || !MenuAtlas->GetResource() || SlotId<0 || SlotId>=127 || Size<=0.f) { return; }
	const float Span=FMath::Max(1.f,FMath::RoundToFloat(Size*Unit));
	DrawTexture(MenuAtlas.Get(),FMath::RoundToFloat(X*Unit-Span*.5f),FMath::RoundToFloat(Y*Unit-Span*.5f),
		Span,Span,(SlotId%16)/16.f,(SlotId/16)/8.f,1.f/16.f,1.f/8.f,FLinearColor(1.f,1.f,1.f,Opacity));
}

void AClawHUD::Badge(EClawIcon Id, float X, float Y, float Size, float Opacity)
{
	static_assert(static_cast<int32>(EClawIcon::Home)==45);
	PortraitLayer(static_cast<int32>(Id),X,Y,Size,Opacity);
}

void AClawHUD::Kitty(int32 Breed, int32 Fur, int32 Eye, int32 Hat, float X, float Y, float Size)
{
	static const int32 NaturalEyes[]={0,3,4,2,3,2,2,1};
	const int32 Type=FMath::Clamp(Breed,0,7);
	PortraitLayer(46+8*Type+FMath::Clamp(Fur,0,7),X,Y,Size,1.f);
	PortraitLayer(110+(Eye>0 ? FMath::Min(Eye,5) : NaturalEyes[Type]),X,Y,Size,1.f);
	if (Hat>0 && Hat<=11) { PortraitLayer(115+Hat,X,Y,Size,1.f); }
}

void AClawHUD::CatFace(const int32 (&Look)[4], bool bKnown, float X, float Y, float Size)
{
	if (bKnown) { Kitty(Look[0], Look[1], Look[2], Look[3], X, Y, Size); }
	else { Badge(EClawIcon::Cat, X, Y, Size * .86f); }
}

bool AClawHUD::DrawCrestArt(float X, float Y, float Size)
{
	UTexture2D* const Image = FindSetupArt(0);
	if (!Image) { return false; }
	const float Side = FMath::Max(1.f, FMath::RoundToFloat(Size * Unit));
	DrawTexture(Image, FMath::RoundToFloat(X * Unit - Side * .5f), FMath::RoundToFloat(Y * Unit - Side * .5f),
		Side, Side, 0.f, 0.f, 1.f, 1.f);
	return true;
}

bool AClawHUD::DrawChapterArt(int32 Part, float X, float Y, float W, float H)
{
	if (Part < 0 || Part >= ClawSetupData::ChapterCount || W <= 0.f || H <= 0.f) { return false; }
	UTexture2D* const Image = FindSetupArt(ClawSetupData::TrophySlot + 1 + Part);
	if (!Image) { return false; }
	constexpr float HalfU = .5f / ClawSetupArt::BannerW, HalfV = .5f / ClawSetupArt::BannerH;
	const float PL = FMath::RoundToFloat(X * Unit), PT = FMath::RoundToFloat(Y * Unit);
	const float PR = FMath::RoundToFloat((X + W) * Unit), PB = FMath::RoundToFloat((Y + H) * Unit);
	DrawTexture(Image, PL, PT, FMath::Max(1.f, PR - PL), FMath::Max(1.f, PB - PT),
		HalfU, HalfV, 1.f - 2.f * HalfU, 1.f - 2.f * HalfV);
	return true;
}

bool AClawHUD::DrawMapArt(int32 Index, float X, float Y, float W, float H, float TextEnd)
{
	using namespace ClawHudUtil;
	UTexture2D* const Image = Index > 0 ? FindSetupArt(Index) : nullptr;
	if (!Image) { return false; }

	constexpr float Border = 2.f, Notch = 8.f;
	const float Left = X + Border, Right = X + W - Border, Top = Y + Border, Bottom = Y + H;
	const float HalfU = .5f / ClawSetupArt::BannerW, HalfV = .5f / ClawSetupArt::BannerH;
	const float ShareU = FMath::Min(1.f, (Right - Left) * ClawSetupArt::BannerH / ((Bottom - Top) * ClawSetupArt::BannerW));
	const float ScaleU = ShareU / ((Right - Left) * Unit), ScaleV = 1.f / ((Bottom - Top) * Unit);
	auto Slice = [&](float L, float T, float R, float B)
	{
		const float PL = FMath::RoundToFloat(L * Unit), PT = FMath::RoundToFloat(T * Unit);
		const float PR = FMath::RoundToFloat(R * Unit), PB = FMath::RoundToFloat(B * Unit);
		const float U0 = FMath::Clamp(1.f - ShareU + (PL - Left * Unit) * ScaleU, HalfU, 1.f - HalfU);
		const float U1 = FMath::Clamp(1.f - ShareU + (PR - Left * Unit) * ScaleU, HalfU, 1.f - HalfU);
		const float V0 = FMath::Clamp((PT - Top * Unit) * ScaleV, HalfV, 1.f - HalfV);
		const float V1 = FMath::Clamp((PB - Top * Unit) * ScaleV, HalfV, 1.f - HalfV);
		DrawTexture(Image, PL, PT, PR - PL, PB - PT, U0, V0, U1 - U0, V1 - V0);
	};
	Slice(Left + Notch, Top, Right - Notch, Top + Notch);
	Slice(Left, Top + Notch, Right, Bottom);

	auto Veil = [&](float From, float To, float Alpha)
	{
		FLinearColor Navy = Solid;
		Navy.A = Alpha;
		Fill(Navy, From, Top + Notch, To - From, Bottom - Top - Notch);
		const float InnerL = FMath::Max(From, Left + Notch), InnerR = FMath::Min(To, Right - Notch);
		if (InnerR > InnerL) { Fill(Navy, InnerL, Top, InnerR - InnerL, Notch); }
	};
	constexpr int32 VeilSteps = 48;
	constexpr float VeilAlpha = .94f;
	const float VeilL = FMath::Max(TextEnd - 60.f, Left + (Right - Left) * .3f);
	const float VeilR = FMath::Clamp(TextEnd + 110.f, Left + (Right - Left) * .6f, Right);
	const float VeilW = (VeilR - VeilL) / VeilSteps;
	Veil(Left, VeilL, VeilAlpha);
	for (int32 i = 0; i < VeilSteps; ++i)
	{
		const float T = (i + .5f) / VeilSteps;
		Veil(VeilL + VeilW * i, VeilL + VeilW * (i + 1), VeilAlpha * (1.f - T * T * (3.f - 2.f * T)));
	}
	return true;
}

void AClawHUD::Crest(float X, float Y, float R)
{
	using namespace ClawHudUtil;
	auto Ear = [this, X, Y, R](float Side, float Inset, const FLinearColor& Color)
	{
		const float TipX = X + Side * R * .8f, TipY = Y - R * (1.34f - Inset), BaseY = Y - R * .3f;
		const float InnerX = X + Side * R * (.14f + Inset * .6f), OuterX = X + Side * R * (.97f - Inset * .5f);
		const int32 Rows = FMath::Clamp(FMath::CeilToInt((BaseY - TipY) * Unit), 8, 160);
		const float Step = (BaseY - TipY) / Rows;
		for (int32 i = 0; i < Rows; ++i)
		{
			const float T = (i + .5f) / Rows;
			const float A = FMath::Lerp(TipX, InnerX, T), B = FMath::Lerp(TipX, OuterX, T);
			Fill(Color, FMath::Min(A, B), TipY + Step * i, FMath::Abs(B - A), Step);
		}
	};
	auto Line = [this, X, Y, R](float X0, float Y0, float X1, float Y1, const FLinearColor& Color, float Width)
	{
		Stroke(X + R * X0, Y + R * Y0, X + R * X1, Y + R * Y1, Color, R * Width);
	};

	for (int32 i = -1; i <= 1; i += 2)
	{
		const float Side = static_cast<float>(i);
		Ear(Side, 0.f, Gold);
		Ear(Side, .22f, DeepTeal);
	}
	Disc(X, Y, R * .96f, Solid);
	Ring(X, Y, R * .96f, Gold, R * .08f);
	Ring(X, Y, R * .84f, DeepTeal, R * .035f);

	Ring(X, Y - R * .5f, R * .11f, Cream, R * .06f);
	Line(0.f, -.39f, 0.f, .54f, Cream, .09f);
	Line(-.24f, -.22f, .24f, -.22f, Cream, .08f);
	const int32 Bends = 14;
	for (int32 i = 0; i < Bends; ++i)
	{
		const float A = Tau * (.05f + .4f * i / Bends), B = Tau * (.05f + .4f * (i + 1) / Bends);
		Line(.46f * FMath::Cos(A), .08f + .46f * FMath::Sin(A), .46f * FMath::Cos(B), .08f + .46f * FMath::Sin(B), Cream, .08f);
	}
	for (int32 i = -1; i <= 1; i += 2)
	{
		const float Side = static_cast<float>(i);
		Line(.49f * Side, .08f, .32f * Side, .2f, Cream, .07f);
		Line(.49f * Side, .08f, .55f * Side, .24f, Cream, .07f);
		Disc(X + R * .46f * Side, Y - R * .16f, R * .085f, Gold);
		Line(.72f * Side, .24f, 1.22f * Side, .14f, Cream, .035f);
		Line(.72f * Side, .38f, 1.2f * Side, .42f, Cream, .035f);
	}
}

float AClawHUD::ToastWidth(const FString& Text, float Y, int32 Team)
{
	using namespace ClawHudUtil;
	const float Mark = Teams.IsValidIndex(Team) ? ToastMark : 0.f;
	return FMath::Min(TextWidth(Text, 28.f) + Mark, ToastLimit(ViewW, Y, SideEnd())) + ToastPad;
}

void AClawHUD::Toast(const FString& Text, float Y, const FLinearColor& Edge, int32 Team)
{
	using namespace ClawHudUtil;
	const float Mark = Teams.IsValidIndex(Team) ? ToastMark : 0.f;
	const float W = ToastWidth(Text, Y, Team), X = (ViewW - W) * .5f;
	Panel(X, Y, W, 44.f, Edge);
	if (Mark > 0.f) { TeamMark(Team, X + 36.f, Y + 22.f, 12.f, Legible(TeamTint(Team)), Cream); }
	// The symbol takes its share of the limit, so a long name never makes the line wider than before.
	Label(Text, (ViewW + Mark) * .5f, Y + 8.f, 28.f, Cream, .5f, ToastLimit(ViewW, Y, SideEnd()) - Mark);
}

float AClawHUD::TextWidth(const FString& Text, float Size)
{
	float Scale = 1.f, W = 0.f, H = 0.f;
	UFont* Face = PickFont(Size, Scale, Size >= ClawHudUtil::BoldSize);
	if (Face) { GetTextSize(Text, W, H, Face, Scale); }
	return W / Unit;
}

UFont* AClawHUD::PickFont(float Size, float& OutScale, bool bBold) const
{
	// Small screens get slightly larger text. Prefer shrinking a font to enlarging one.
	const float Px = FMath::Max(Size * Unit, FMath::Min(12.f, Size * Unit * 1.25f));
	if (Crisp && CrispH > 0.f)
	{
		static const FName Regular(TEXT("Regular")), Bold(TEXT("Bold"));
		const int32 Points = FMath::Max(6, FMath::RoundToInt(Px / CrispH));
		Crisp->LegacyFontName = bBold ? Bold : Regular;
		Crisp->LegacyFontSize = Points - Points % (Points < 24 ? 1 : Points < 48 ? 2 : 4);
		OutScale = 1.f;
		return Crisp;
	}
	int32 Best = INDEX_NONE;
	for (int32 i = 0; i < 3; ++i)
	{
		if (!Fonts[i] || FontH[i] <= 0.f) { continue; }
		if (Best == INDEX_NONE) { Best = i; continue; }
		const bool bFits = FontH[i] >= Px, bBestFits = FontH[Best] >= Px;
		const bool bBetter = bFits != bBestFits ? bFits : bFits == (FontH[i] < FontH[Best]);
		if (bBetter) { Best = i; }
	}
	OutScale = Best == INDEX_NONE ? 1.f : Px / FontH[Best];
	return Best == INDEX_NONE ? nullptr : Fonts[Best];
}

FLinearColor AClawHUD::TeamTint(int32 Index) const
{
	return Teams.IsValidIndex(Index) ? Teams[Index].Color : ClawHudUtil::Gold;
}

bool AClawHUD::IsMyTurn() const
{
	if (Room.State != FClawNet::Off) { return Room.bMine; }
	return Teams.IsValidIndex(ActiveTeam) && !Teams[ActiveTeam].bBot;
}
