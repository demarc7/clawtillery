#include "ClawStory.h"
#include "ClawUi.h"

#include "ClawGameMode.h"
#include "Dom/JsonValue.h"
#include "InputCoreTypes.h"

namespace ClawStoryUi
{
	static FLinearColor Srgb(uint8 R, uint8 G, uint8 B, float A = 1.f)
	{
		FLinearColor Result = FLinearColor::FromSRGBColor(FColor(R, G, B));
		Result.A = A;
		return Result;
	}

	static const FLinearColor Shade = Srgb(4, 6, 16, .62f);
	static const FLinearColor Solid = Srgb(9, 13, 30);
	static const FLinearColor Slot = Srgb(25, 36, 66);
	static const FLinearColor Gold = Srgb(242, 190, 84);
	static const FLinearColor Teal = Srgb(46, 205, 196);
	static const FLinearColor DeepTeal = Srgb(14, 84, 96);
	static const FLinearColor Cream = Srgb(255, 246, 220);
	static const FLinearColor Muted = Srgb(154, 168, 194);
	static const FLinearColor Alarm = Srgb(255, 84, 84);
}

void AClawController::HoldStory(bool bHold)
{
	HoldMatch(bHold);
}

bool AClawController::TickStory()
{
	auto* HUD = Cast<AClawHUD>(GetHUD());
	const bool bWasOpen = bStoryOpen;
	const bool bToggle = Pressed(EKeys::F3);
	if (!bStoryOpen)
	{
		// The mission book arrives with the first frame.
		if (bToggle && !bProbe && HUD && !HUD->Book.IsEmpty())
		{
			bStoryOpen = true;
			bStoryWasPaused = bPausedLocal;
			if (Story > 0) { StoryPick = Story - 1; }
            else if (Profile.ChapterResume > 0) { StoryPick = Profile.ChapterResume - 1; }
		}
	}
	else if (bToggle || Pressed(EKeys::Escape))
	{
		// An open setup underneath keeps the match paused and resumes it by itself.
		bStoryOpen = false;
		if (bPausedLocal && !bStoryWasPaused && !bSetupOpen)
		{
			HoldStory(false);
			if (HUD && HUD->Frame.IsValid()) { HUD->Frame->SetBoolField(TEXT("paused"), false); }
		}
	}
	else if (!Process.IsValid() && WasInputKeyJustPressed(EKeys::F5))
	{
		bStoryOpen = bSetupOpen = false;
		if (HUD) { HUD->bSetup = false; }
		StartGame();
	}
	else if (!bProbe && Pressed(EKeys::End))
	{
		bStoryOpen = false;
		if (!bSetupOpen)
		{
			OpenSetup(false);
			bSetupWasPaused = bStoryWasPaused;
			if (HUD) { HUD->bSetup = true; HUD->Setup = Draft; }
		}
	}
	else if (Pressed(EKeys::B) && Profile.HasTeamList() && Profile.CrewMask)
    {
        Profile.ChooseCrew(!Profile.bBringCrew);
        NoticeUntil=0.;
    }
    else if (Pressed(EKeys::Enter))
	{
		Story = StoryPick + 1;
        bPersonalRun = !bProbe;
        if (bPersonalRun) { Profile.RecordChapter(Story,false); NoticeUntil=0.; }
		bStoryOpen = bSetupOpen = false;
		if (HUD) { HUD->bSetup = false; }
		StartGame();
	}
	else
	{
		const int32 Total = HUD ? HUD->Book.Num() : 0;
		const int32 StoryWheel = Tap.Wheel != 0 ? Tap.Wheel : int32(Pressed(EKeys::MouseScrollUp)) - int32(Pressed(EKeys::MouseScrollDown));
		const int32 Single = int32(Pressed(EKeys::Right)) - int32(Pressed(EKeys::Left)) - FMath::Sign(StoryWheel);
		const int32 Part = int32(Pressed(EKeys::Down)) - int32(Pressed(EKeys::Up));
		if (Tap.Wheel == 0 && Tap.Index >= 0)
		{
			if (Tap.Type == EClawTap::StoryPage && Tap.Index < Total) { StoryPick = Tap.Index; }
			else if (Tap.Type == EClawTap::Chapter && Tap.Index * FClawMission::PerChapter < Total
				&& Tap.Index != StoryPick / FClawMission::PerChapter)
			{
				StoryPick = Tap.Index * FClawMission::PerChapter;
			}
		}
		if (Total > 0) { StoryPick = (StoryPick + Single + Part * FClawMission::PerChapter + Total * 2) % Total; }
	}
	if (bStoryOpen && bReady && !bPausedLocal) { HoldStory(true); }
	if (HUD)
	{
		HUD->bStory = bStoryOpen;
		HUD->StoryPick = StoryPick;
		// Not tied to a frame: the setup opens before the first one and a paused match sends none.
		HUD->ResumePage = Profile.ChapterResume;
		HUD->StoryMedals = Profile.Medals;
		HUD->bCustomCast = Profile.bBringCrew;
		HUD->bHasCast = Profile.HasTeamList() && Profile.CrewMask != 0;
	}
	return bWasOpen || bStoryOpen;
}

void AClawHUD::TakeStory(const TSharedPtr<FJsonObject>& Next)
{
	const TArray<TSharedPtr<FJsonValue>>* List = nullptr;
	if (Next->TryGetArrayField(TEXT("book"), List))
	{
		Book.Reset();
		for (const TSharedPtr<FJsonValue>& Value : *List)
		{
			const TSharedPtr<FJsonObject> Entry = Value->AsObject();
			if (!Entry.IsValid()) { continue; }
			FClawMission& Page = Book.AddDefaulted_GetRef();
			Page.Title = Entry->GetStringField(TEXT("title"));
			Page.Story = Entry->GetStringField(TEXT("story"));
			Page.Chapter = Entry->GetStringField(TEXT("chapter"));
			Page.Aim = Entry->GetStringField(TEXT("aim"));
			Page.Facts = Entry->GetStringField(TEXT("facts"));
			Entry->TryGetBoolField(TEXT("boss"), Page.bBoss);
		}
		Next->RemoveField(TEXT("book"));
	}

	MissionNo = 0;
	MissionPower = 0.f;
	MissionShare = -1.f;
	MissionLost.Reset();
	MissionWhy.Reset();
	bMissionGoal = false;
	const TSharedPtr<FJsonObject>* Active = nullptr;
	if (!Next->TryGetObjectField(TEXT("chapter"), Active)) { return; }
	MissionNo = (*Active)->GetIntegerField(TEXT("story"));
	MissionStatus = (*Active)->GetStringField(TEXT("status"));
	MissionTip.Reset();
	(*Active)->TryGetStringField(TEXT("hint"), MissionTip);
	double PowerMark = 0.;
	if (MissionNo == 1 && (*Active)->TryGetNumberField(TEXT("powerMark"), PowerMark) && PowerMark > 0. && PowerMark < 1.)
	{
		MissionPower = static_cast<float>(PowerMark);
	}
	(*Active)->TryGetStringField(TEXT("lost"), MissionLost);
	(*Active)->TryGetStringField(TEXT("why"), MissionWhy);
	double Done = 0.0;
	if ((*Active)->TryGetNumberField(TEXT("share"), Done)) { MissionShare = FMath::Clamp(static_cast<float>(Done), 0.f, 1.f); }
	if ((*Active)->TryGetArrayField(TEXT("mark"), List) && List->Num() == 3)
	{
		MissionGoal = FVector((*List)[0]->AsNumber(), (*List)[1]->AsNumber(), (*List)[2]->AsNumber());
		bMissionGoal = true;
	}
}

void AClawHUD::Paragraph(const FString& Text, float X, float Y, float W, float Size, const FLinearColor& Color)
{
	TArray<FString> Words;
	Text.ParseIntoArrayWS(Words);
	FString Line;
	for (const FString& Word : Words)
	{
		const FString Longer = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
		if (!Line.IsEmpty() && TextWidth(Longer, Size) > W)
		{
			Label(Line, X, Y, Size, Color, 0.f, W);
			Y += Size * 1.3f;
			Line = Word;
		}
		else { Line = Longer; }
	}
	Label(Line, X, Y, Size, Color, 0.f, W);
}

void AClawHUD::DrawStory()
{
	using namespace ClawStoryUi;
	if (!Book.IsValidIndex(StoryPick)) { return; }
	const FClawMission& Page = Book[StoryPick];
	const int32 Each = FClawMission::PerChapter;
	const int32 Part = StoryPick / Each, Parts = FMath::DivideAndRoundUp(Book.Num(), Each);
	const FLinearColor Card = Srgb(16, 23, 46);
	const float W = 1780.f, H = 944.f, SideW = 372.f;
	const float X = (ViewW - W) * .5f, Y = FMath::Min((ViewH - H) * .5f, ViewH - H - 104.f);
	const float L = X + 28.f, Right = X + W - 28.f;
	const float MainX = L + SideW + 28.f, MainW = Right - MainX;
	const float ArtY = Y + 106.f, ArtH = MainW * .25f, ArtEnd = ArtY + ArtH;
	const float StripY = ArtEnd + 16.f, StripH = 56.f;
	const float StoryY = StripY + StripH + 14.f, StoryH = 176.f;
	const float AimY = StoryY + StoryH + 14.f, AimH = 72.f;
	const float FactsY = AimY + AimH + 14.f, FactsH = 54.f;
	const float FootY = Y + 872.f, FootH = 56.f;

	const auto Box = [&](bool bOn, float BoxX, float BoxY, float BoxW, float BoxH)
	{
		const float Rim = bOn ? 3.f : 2.f;
		Fill(bOn ? Gold : Slot, BoxX, BoxY, BoxW, BoxH);
		Fill(bOn ? DeepTeal : Card, BoxX + Rim, BoxY + Rim, BoxW - Rim * 2.f, BoxH - Rim * 2.f);
	};
	const auto Scene = [&](int32 Which, float SceneX, float SceneY, float SceneW)
	{
		const float SceneH = SceneW * .25f;
		if (DrawChapterArt(Which, SceneX, SceneY, SceneW, SceneH)) { return; }
		Fill(DeepTeal, SceneX, SceneY, SceneW, SceneH);
		for (int32 Step = -1; Step <= 1; ++Step)
		{
			Paw(SceneX + SceneW * .5f + SceneH * .6f * Step, SceneY + SceneH * .45f, SceneH * .17f, Step == 0 ? Gold : Teal);
		}
	};

	BlockMenu(EClawLayer::Campaign);
	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Badge(EClawIcon::Book, X + 62.f, Y + 48.f, 66.f);
	    Label(CT_UI("Kampagne", "Campaign"), X + 108.f, Y + 17.f, 62.f, Cream);
    const float CastX = X + W * .5f - 202.f;
    Fill(bHasCast && bCustomCast ? Gold : Slot, CastX, Y + 20.f, 404.f, 54.f);
    Label(!bHasCast ? CT_UI("Kampagnenteam", "Campaign team") : bCustomCast ? CT_UI("B    Mein Team spielt mit", "B    My team is playing")
              : CT_UI("B    Eigenes Team einsetzen", "B    Use your own team"),
          CastX + 202.f, Y + 31.f, 29.f, bHasCast && bCustomCast ? Solid : Cream, .5f, 380.f);
    if (bHasCast) Button(EKeys::B, CastX, Y + 20.f, 404.f, 54.f);
	Label(CT_FMT("Mission %d von %d", "Mission %d of %d", StoryPick + 1, Book.Num()), Right, Y + 31.f, 36.f, Gold, 1.f);
	Fill(Slot, X + 24.f, Y + 89.f, W - 48.f, 2.f);

	const float CardGap = 14.f, SideH = FactsY + FactsH - ArtY;
	const float CardH = FMath::Min(180.f, (SideH - CardGap * (Parts - 1)) / Parts);
	const float ThumbW = SideW - 12.f, ThumbH = ThumbW * .25f;
	for (int32 i = 0; i < Parts; ++i)
	{
		const bool bOn = i == Part;
		const float CardY = ArtY + (CardH + CardGap) * i;
		Box(bOn, L, CardY, SideW, CardH);
		Scene(i, L + 6.f, CardY + 6.f, ThumbW);
		if (!bOn) { Fill(Srgb(4, 6, 16, .5f), L + 6.f, CardY + 6.f, ThumbW, ThumbH); }
		Label(Book[i * Each].Chapter, L + 18.f, CardY + ThumbH + 16.f, 32.f, bOn ? Cream : Muted, 0.f, SideW - 98.f);
		Label(CT_FMT("Missionen %d bis %d", "Missions %d to %d", i * Each + 1, FMath::Min((i + 1) * Each, Book.Num())),
			L + 18.f, CardY + ThumbH + 50.f, 23.f, bOn ? Gold : Muted, 0.f, SideW - 98.f);
		if (bOn) { Badge(EClawIcon::Pin, L + SideW - 42.f, CardY + ThumbH + 45.f, 58.f); }
		Hot(EClawTap::Chapter, L, CardY, SideW, CardH, i);
	}

	Fill(Gold, MainX - 3.f, ArtY - 3.f, MainW + 6.f, ArtH + 6.f);
	Scene(Part, MainX, ArtY, MainW);
	for (int32 i = 0; i < 44; ++i)
	{
		Fill(Srgb(4, 6, 16, FMath::Min(.88f, .034f * (i + 1))), MainX, ArtEnd - 176.f + 4.f * i, MainW, 4.f);
	}
	Badge(Page.bBoss ? EClawIcon::Trophy : EClawIcon::Flag, MainX + 62.f, ArtEnd - 60.f, 82.f);
	Label(Page.bBoss ? Page.Chapter + CT_UI("   ·   Bosskampf", "   ·   Boss fight") : Page.Chapter,
		MainX + 118.f, ArtEnd - 106.f, 28.f, Gold, 0.f, MainW - 146.f);
	Label(Page.Title, MainX + 118.f, ArtEnd - 76.f, 58.f, Cream, 0.f, MainW - 146.f);

	const float CellW = (MainW - 10.f * (Each - 1)) / Each;
	for (int32 i = 0; i < Each && Book.IsValidIndex(Part * Each + i); ++i)
	{
		const int32 Index = Part * Each + i;
		const bool bOn = Index == StoryPick;
		const float CellX = MainX + (CellW + 10.f) * i, CellMid = CellX + CellW * .5f;
		Box(bOn, CellX, StripY, CellW, StripH);
		const bool bBoss = Book[Index].bBoss;
		if (bBoss) { Badge(EClawIcon::Trophy, CellMid - 28.f, StripY + StripH * .5f, 38.f); }
		else if (bOn) { Paw(CellMid - 28.f, StripY + StripH * .5f, 16.f, Gold); }
		Label(FString::FromInt(Index + 1), bOn || bBoss ? CellMid + 18.f : CellMid, StripY + 11.f, 34.f, bOn ? Cream : bBoss ? Gold : Muted, .5f);
		        if (StoryMedals & (1u<<Index)) Badge(EClawIcon::Medal, CellX + CellW - 13.f, StripY + 10.f, 28.f);
        Hot(EClawTap::StoryPage, CellX, StripY, CellW, StripH, Index);
	}

	const float TextX = MainX + 104.f, TextW = MainW - 132.f;
	TArray<FString> Words;
	Page.Story.ParseIntoArrayWS(Words);
	const auto Measure = [&](float Size)
	{
		int32 Sum = 1;
		FString Line;
		for (const FString& Word : Words)
		{
			const FString Longer = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
			if (!Line.IsEmpty() && TextWidth(Longer, Size) > TextW)
			{
				++Sum;
				Line = Word;
			}
			else { Line = Longer; }
		}
		return (Sum - 1) * Size * 1.3f + Size;
	};
	float StorySize = 34.f, StoryTall = Measure(StorySize);
	while (StoryTall > StoryH - 18.f && StorySize > 22.f)
	{
		StorySize -= 2.f;
		StoryTall = Measure(StorySize);
	}
	Fill(Card, MainX, StoryY, MainW, StoryH);
	Fill(Slot, MainX, StoryY, 6.f, StoryH);
	Badge(EClawIcon::Cat, MainX + 55.f, StoryY + StoryH * .5f, 70.f);
	Paragraph(Page.Story, TextX, StoryY + (StoryH - StoryTall) * .5f, TextW, StorySize, Cream);

	const float AimLabelW = TextWidth(CT_UI("Ziel", "Goal"), 34.f) + 24.f;
	Fill(DeepTeal, MainX, AimY, MainW, AimH);
	Fill(Gold, MainX, AimY, 6.f, AimH);
	Badge(EClawIcon::Target, MainX + 55.f, AimY + AimH * .5f, 62.f);
	Label(CT_UI("Ziel", "Goal"), TextX, AimY + 19.f, 34.f, Gold);
	Label(Page.Aim, TextX + AimLabelW, AimY + 20.f, 32.f, Cream, 0.f, TextW - AimLabelW);

	Fill(Card, MainX, FactsY, MainW, FactsH);
	Fill(Slot, MainX, FactsY, 6.f, FactsH);
	Badge(EClawIcon::Rules, MainX + 55.f, FactsY + FactsH * .5f, 46.f);
	Label(Page.Facts, TextX, FactsY + 13.f, 28.f, Muted, 0.f, TextW);

	const float KeyY = FootY + 8.f, KeySize = 26.f;
	float HintX = L;
	const auto Cap = [&](float CapX, float CapW)
	{
		Fill(Gold, CapX, KeyY, CapW, 40.f);
		Fill(Slot, CapX + 2.f, KeyY + 2.f, CapW - 4.f, 34.f);
	};
	const auto Arrow = [&](float MidX, float DirX, float DirY)
	{
		const float MidY = KeyY + 19.f;
		const float TipX = MidX + DirX * 5.f, TipY = MidY + DirY * 5.f;
		const float TailX = MidX - DirX * 4.f, TailY = MidY - DirY * 4.f;
		Stroke(TailX - DirY * 8.f, TailY - DirX * 8.f, TipX, TipY, Cream, 3.f);
		Stroke(TipX, TipY, TailX + DirY * 8.f, TailY + DirX * 8.f, Cream, 3.f);
	};
	const auto ArrowHint = [&](const FKey& Before, const FKey& After, float DirX, float DirY, const FString& Action)
	{
		Cap(HintX, 40.f);
		Cap(HintX + 46.f, 40.f);
		Arrow(HintX + 20.f, -DirX, -DirY);
		Arrow(HintX + 66.f, DirX, DirY);
		Button(Before, HintX, KeyY, 40.f, 40.f);
		Button(After, HintX + 46.f, KeyY, 40.f, 40.f);
		Label(Action, HintX + 98.f, KeyY + 6.f, KeySize, Cream);
		HintX += 98.f + TextWidth(Action, KeySize) + 36.f;
	};
	const auto KeyHint = [&](const FKey& Press, const FString& Caption, const FString& Action)
	{
		const float CapW = TextWidth(Caption, KeySize) + 24.f;
		Cap(HintX, CapW);
		Label(Caption, HintX + CapW * .5f, KeyY + 6.f, KeySize, Gold, .5f);
		Label(Action, HintX + CapW + 12.f, KeyY + 6.f, KeySize, Cream);
		Button(Press, HintX, KeyY, CapW + 12.f + TextWidth(Action, KeySize), 40.f);
		HintX += CapW + 12.f + TextWidth(Action, KeySize) + 36.f;
	};
	Fill(Slot, X + 24.f, Y + 862.f, W - 48.f, 2.f);
	ArrowHint(EKeys::Left, EKeys::Right, 1.f, 0.f, TEXT("Mission"));
	ArrowHint(EKeys::Up, EKeys::Down, 0.f, 1.f, CT_UI("Kapitel", "Chapter"));
	KeyHint(EKeys::Escape, TEXT("Esc"), CT_UI("Zur\u00FCck", "Back"));
	KeyHint(EKeys::End, CT_UI("Ende", "End"), CT_UI("Men\u00FC", "Menu"));

	const float GoW = 420.f, GoX = Right - GoW;
	const float EnterW = TextWidth(TEXT("Enter"), KeySize) + 24.f, EnterX = Right - EnterW - 12.f;
	Fill(Gold, GoX, FootY, GoW, FootH);
	Fill(Srgb(176, 116, 38), GoX, FootY + FootH - 4.f, GoW, 4.f);
	Badge(EClawIcon::Play, GoX + 38.f, FootY + FootH * .5f - 1.f, 48.f);
	Label(CT_UI("Mission starten", "Start mission"), GoX + 72.f, FootY + 11.f, 32.f, Solid, 0.f, EnterX - GoX - 88.f);
	Fill(Solid, EnterX, FootY + 9.f, EnterW, 36.f);
	Label(TEXT("Enter"), EnterX + EnterW * .5f, FootY + 14.f, KeySize, Gold, .5f);
	Button(EKeys::Enter, GoX, FootY, GoW, FootH);

	if (!Problem.IsEmpty()) { Toast(Problem, Y + H + 20.f, Alarm); }
}

void AClawHUD::DrawMission()
{
	using namespace ClawStoryUi;
	if (!Book.IsValidIndex(MissionNo - 1)) { return; }
	const FClawMission& Page = Book[MissionNo - 1];
	const float X = 24.f, Y = 20.f, W = FClawMission::PanelW, H = FClawMission::PanelH;
	const float L = X + 14.f, InW = W - 28.f;
	Panel(X, Y, W, H, Gold);
	Fill(DeepTeal, X + 10.f, Y + 2.f, W - 20.f, 8.f);
	Fill(DeepTeal, X + 2.f, Y + 10.f, W - 4.f, 27.f);
	Fill(Gold, X + 2.f, Y + 37.f, W - 4.f, 2.f);

	const FString Number = FString::FromInt(MissionNo);
	const float NumberW = TextWidth(Number, 26.f) + 14.f;
	const float TitleX = L + NumberW + 8.f;
	// Small screens draw larger letters, so a long chapter also gets the room that the title leaves.
	const float ChapterMax = FMath::Max(160.f, L + InW - 10.f - TitleX - TextWidth(Page.Title, 28.f));
	const float ChapterW = FMath::Min(TextWidth(Page.Chapter, 20.f), ChapterMax);
	Fill(Gold, L, Y + 6.f, NumberW, 27.f);
	Label(Number, L + NumberW * .5f, Y + 6.f, 26.f, Solid, .5f);
	Label(Page.Title, TitleX, Y + 6.f, 28.f, Cream, 0.f, L + InW - ChapterW - 10.f - TitleX);
	Label(Page.Chapter, L + InW, Y + 10.f, 20.f, Srgb(184, 218, 220), 1.f, ChapterMax);

	const float IconW = 48.f;
	const float Longest = FMath::Max(TextWidth(Page.Aim, 22.f), TextWidth(MissionStatus, 22.f));
	const bool bIcon = Longest * .8f <= InW - IconW;
	const float RowX = bIcon ? L + IconW : L, RowW = bIcon ? InW - IconW : InW;
	const float Drop = MissionShare < 0.f ? 4.f : 0.f;
	if (bIcon) { Badge(EClawIcon::Target, L + 20.f, Y + 65.f + Drop, 44.f); }
	Label(Page.Aim, RowX, Y + 42.f + Drop, 22.f, Cream, 0.f, RowW);
	Label(MissionStatus, RowX, Y + 65.f + Drop, 22.f, Teal, 0.f, RowW);
	if (MissionShare >= 0.f)
	{
		Fill(Slot, L, Y + 91.f, InW, 6.f);
		Fill(Teal, L, Y + 91.f, InW * MissionShare, 6.f);
		Fill(Gold, L + (InW - 3.f) * MissionShare, Y + 89.f, 3.f, 10.f);
	}

	bool bHeld = false;
	if (Frame.IsValid()) { Frame->TryGetBoolField(TEXT("paused"), bHeld); }
	if (MissionNo == 1 && !MissionTip.IsEmpty() && !bHeld && !bOver && !bHandoff)
	{
		Panel(X, Y + H + 8.f, W, 78.f, Teal);
		Paragraph(MissionTip, L, Y + H + 19.f, InW, 24.f, Cream);
	}
}

// Belongs to the picture like the names of the cats, so the panels go on top of it.
void AClawHUD::DrawGoal()
{
	using namespace ClawStoryUi;
	bool bHeld = false;
	if (Frame.IsValid()) { Frame->TryGetBoolField(TEXT("paused"), bHeld); }
	if (!bMissionGoal || bOver || bHandoff || bHeld) { return; }
	const FVector Spot(MissionGoal.X * 2.f, MissionGoal.Z * 2.f, (MissionGoal.Y + 40.f) * 2.f);
	if (FVector::DotProduct(Spot - ViewLoc, ViewRot.Vector()) <= 10.f) { return; }
	const FVector Screen = Project(Spot);
	const float U = static_cast<float>(Screen.X) / Unit, Real = static_cast<float>(Screen.Y) / Unit;
	if (Screen.Z <= 0.f || U < 20.f || U > ViewW - 20.f || Real > ViewH - 20.f) { return; }
	// A goal in a tree top is often above the picture. The mark then waits below the top bar and the notices.
	const float V = FMath::Max(Real, 230.f);
	const TCHAR* const Words = Real < V ? CT_UI("Ziel oben", "Goal above") : CT_UI("Ziel", "Goal");
	const float MarkX = U - (38.f + TextWidth(Words, 24.f)) * .5f;
	Ring(U, V, 13.f, Gold, 4.f);
	Badge(EClawIcon::Flag, MarkX + 17.f, V - 30.f, 34.f, .92f);
	Label(Words, MarkX + 38.f, V - 40.f, 24.f, Gold);
}
