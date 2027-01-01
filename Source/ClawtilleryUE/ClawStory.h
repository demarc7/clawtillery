// Clawtillery: one page of the original campaign as shown by the mission chooser.
#pragma once

#include "CoreMinimal.h"

struct FClawMission
{
	static constexpr int32 Count = 32;
	static constexpr int32 PerChapter = 8;
	static constexpr float PanelW = 440.f;
	static constexpr float PanelH = 104.f;

	FString Title;
	FString Story;
	FString Chapter;
	FString Aim;
	FString Facts;
	bool bBoss = false;
};
