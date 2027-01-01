#pragma once

// Local, in-memory first-to-two series. A result frame can be presented many times.
struct FClawCup
{
    enum class EMap { Hdorf, Casa, Graz };
    static constexpr int Playing = -2, Draw = -1, Goal = 2, CatsPerSide = 2;
    bool bActive = false;
    EMap Map = EMap::Hdorf;
    int Wins[2] = {};
    int Result = Playing;

    constexpr void Begin()
    {
        *this = FClawCup{};
        bActive = true;
    }

    constexpr bool Complete() const { return Wins[0] == Goal || Wins[1] == Goal; }
    constexpr int Chooser() const { return Result >= 0 && !Complete() ? 1 - Result : -1; }

    constexpr void Observe(int Winner)
    {
        if (!bActive || Result != Playing || Winner < Draw || Winner > 1) return;
        Result = Winner;
        if (Winner >= 0) ++Wins[Winner];
    }

    // 1 and 2 choose a map. F5 (0) repeats a draw, restarts an unfinished round or starts a new cup.
    constexpr bool Advance(int Key)
    {
        if (!bActive) return false;
        if (Chooser() >= 0)
        {
            if (Key != 1 && Key != 2) return false;
            Map = Key == 1 ? EMap::Casa : EMap::Graz;
        }
        else if (Key != 0) return false;
        else if (Complete()) Begin();
        Result = Playing;
        return true;
    }
};

// Checked by the compiler in every configuration, including a standalone syntax check without Unreal.
namespace ClawCupCheck
{
    constexpr bool Series(int First, int Second, int Last)
    {
        FClawCup Test;
        Test.Observe(0);
        if (Test.bActive || Test.Wins[0] || Test.Advance(0)) return false;
        Test.Begin();
        Test.Observe(-2);
        Test.Observe(2);
        if (Test.Map!=FClawCup::EMap::Hdorf || Test.Advance(1) || !Test.Advance(0)) return false;
        Test.Observe(First);
        Test.Observe(First);
        Test.Observe(1-First);
        if (Test.Wins[First]!=1 || Test.Wins[1-First]!=0 || Test.Chooser()!=1-First || Test.Advance(0)) return false;
        if (!Test.Advance(1) || Test.Map!=FClawCup::EMap::Casa) return false;
        Test.Observe(-1);
        if (Test.Chooser()!=-1 || Test.Advance(2) || !Test.Advance(0) || Test.Map!=FClawCup::EMap::Casa) return false;
        if (Test.Wins[First]!=1 || Test.Wins[1-First]!=0) return false;
        Test.Observe(Second);
        if (First!=Second)
        {
            if (Test.Complete() || Test.Chooser()!=1-Second || !Test.Advance(2) || Test.Map!=FClawCup::EMap::Graz) return false;
            Test.Observe(Last);
        }
        const int Champion = First==Second ? First : Last;
        if (!Test.Complete() || Test.Chooser()!=-1 || Test.Wins[Champion]!=2 || Test.Advance(1) || !Test.Advance(0)) return false;
        return Test.Map==FClawCup::EMap::Hdorf && !Test.Wins[0] && !Test.Wins[1] && Test.Result==FClawCup::Playing;
    }
    static_assert(Series(0,0,0) && Series(1,1,1) && Series(0,1,0) && Series(0,1,1) && Series(1,0,1) && Series(1,0,0));
}
