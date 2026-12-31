#include "ClawEffects.h"
#include "ClawLines.h"
#include "Async/Async.h"
#include "Components/AudioComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "HAL/CriticalSection.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Misc/ScopeLock.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Sound/SoundWaveProcedural.h"
#include "UObject/Package.h"
#include <atomic>

struct FClawEffectBank
{
    TArray<int16> Clips[UClawEffects::Count];
    std::atomic<bool> bDone{false};
};

struct FClawEffectTake
{
    TSharedPtr<const FClawEffectBank,ESPMode::ThreadSafe> Bank;
    int32 Id=0;
    std::atomic<int32> At{0};
    std::atomic<double> TakenAt{0.};

    int32 Length() const
    {
        return Bank->Clips[Id].Num();
    }

    void Feed(USoundWaveProcedural& Target, int32 Needed)
    {
        const int32 From=At.load();
        const int32 Taken=FMath::Min(Needed,Length()-From);
        if (Taken<=0) return;
        if (From==0) TakenAt.store(FPlatformTime::Seconds());
        Target.QueueAudio(reinterpret_cast<const uint8*>(Bank->Clips[Id].GetData()+From),Taken*int32(sizeof(int16)));
        At.store(From+Taken);
    }
};

namespace ClawFx
{
    constexpr int32 Rate=48000;
    constexpr int64 SampleBytes=2;
    constexpr int64 MinSamples=Rate/10;
    constexpr int64 MaxSamples=int64(Rate)*4;
    constexpr int32 MaxWishes=3;
    constexpr int32 MaxSame=2;
    constexpr float Loudness=.6f;
    constexpr float Crowd=.5f;
    constexpr double CrowdWithin=.3;
    // What speech leaves of an effect, by rank. Steps and bounces hardly cover a voice, explosions do.
    constexpr float Ducked[]={.72f,.62f,.52f,.42f};
    constexpr float DuckIn=5.f;
    constexpr float DuckOut=1.25f;
    constexpr double DuckHold=.6;
    constexpr double Faint=.02;
    constexpr double StartWithin=.3;
    constexpr double Margin=.25;

    // Where the frame tells the origin of a sound: at the active cat, at the explosion or nowhere.
    enum class EFrom : uint8 { Cat, Blast, Open };

    struct FKind
    {
        const TCHAR* Name;
        int32 Rank;
        double Gap;
        EFrom From;
    };

    static const FKind Kinds[]=
    {
        {TEXT("launch"),2,.06,EFrom::Cat},
        {TEXT("cannon"),2,.08,EFrom::Cat},
        {TEXT("scatter"),2,.08,EFrom::Cat},
        {TEXT("rapid"),1,.055,EFrom::Cat},
        {TEXT("throw"),1,.1,EFrom::Cat},
        {TEXT("swing"),1,.1,EFrom::Cat},
        {TEXT("jet"),1,.2,EFrom::Cat},
        {TEXT("beam"),1,.12,EFrom::Cat},
        {TEXT("blast"),3,.07,EFrom::Blast},
        {TEXT("heavy"),3,.12,EFrom::Blast},
        {TEXT("splash"),2,.12,EFrom::Open},
        {TEXT("bounce"),0,.09,EFrom::Open},
        {TEXT("pickup"),2,.12,EFrom::Cat},
        {TEXT("jump"),0,.1,EFrom::Cat},
        {TEXT("land"),0,.1,EFrom::Open},
        {TEXT("crack"),1,.09,EFrom::Cat},
	{TEXT("winder"),2,.06,EFrom::Cat}, {TEXT("boop"),1,.08,EFrom::Cat},
	{TEXT("tin"),2,.1,EFrom::Cat}, {TEXT("seek"),2,.06,EFrom::Cat}, {TEXT("spool"),1,.08,EFrom::Cat}
    };
    static_assert(UE_ARRAY_COUNT(Kinds)==UClawEffects::Count,"Count must match the list of effects");

    struct FWish
    {
        int32 Id=INDEX_NONE;
        float Level=0.f;
    };
    using FWishes=TArray<FWish,TInlineAllocator<MaxWishes>>;

    static FString Folder()
    {
        return FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime/Effects"));
    }

    // Procedural Foley. Generated just once on the same loading worker as the dry recordings.
// No oscillators on the game thread, and no use of match RNG.
static void MakeSignature(int32 Kind, TArray<int16>& Out)
{
	static constexpr float Time[]={.68f,.24f,.75f,.83f,.46f};
	const int32 N=int32(Time[Kind]*Rate);
	Out.SetNumUninitialized(N);
	FRandomStream AirNoise(6161+Kind);
	float L=0.f,H=0.f,Peak=.01f;
	TArray<float> Raw;
	Raw.SetNumUninitialized(N);
	for (int32 I=0;I<N;++I)
	{
		const float T=float(I)/Rate;
		const float White=2.f*AirNoise.FRand()-1.f;
		L+=.047f*(White-L);
		H+=.42f*(White-H);
		const float Grit=H-L;
		const auto Pulse=[](float X,float K) -> float
		{
			return X<0.f ? 0.f : FMath::Min(1.f,X*1350.f)*FMath::Exp(-K*X);
		};
		const auto Wave=[](float Cycles){ return FMath::Sin(2.f*UE_PI*Cycles); };
		float V=0.f;
		if (Kind==0) // Yarn rocket. Ignition puff, then the reel spins free with a slowing flutter.
		{
			const float X=T-.024f;
			V=.56f*Wave(128.f*T+2.f*(1.f-FMath::Exp(-90.f*T)))*Pulse(T,27.f)
				+(.70f*Grit+L*2.7f)*Pulse(X,6.f)*(.77f+.23f*Wave(T*52.f-31.f*T*T))
				+.17f*Wave(330.f*T-154.f*T*T)*Pulse(X,7.f);
		}
		else if (Kind==1) // Soft, close double pad pop. Avoid a heavy weapon's low tail.
		{
			const float X=T-.034f;
			V=.46f*Grit*Pulse(T,53.f)+(.72f*Wave(193.f*X-238.f*X*X)+.24f*Grit)*Pulse(X,36.f)
				+.25f*Wave(530.f*T)*Pulse(T-.063f,42.f);
		}
		else if (Kind==2) // Tin lid bends and snaps, then the fuse catches.
		{
			const float X=T-.089f;
			V=(.35f*Wave(408.f*T)+.21f*Wave(1010.f*T)+.33f*Grit)*Pulse(T,30.f)
				+(.55f*Wave(880.f*X+240.f*X*X)+.31f*Wave(1472.f*X)+.41f*Grit)*Pulse(X,24.f)
				+.45f*(White-H)*Pulse(T-.14f,3.8f)*(.66f+.34f*Wave(T*44.f));
		}
		else if (Kind==3) // Seeker. Two clipped lock chirps and a narrow accelerating burn.
		{
			const float X=T-.115f;
			V=.36f*Wave(1130.f*T+670.f*T*T)*(Pulse(T,43.f)+Pulse(T-.056f,49.f))
				+(.78f*Grit+1.3f*L+.18f*Wave(316.f*X+405.f*X*X))*Pulse(X,5.3f);
		}
		else // Hook bites, line pulls taut, friction ratchet.
		{
			const float X=T-.03f;
			V=(.67f*Grit+.35f*Wave(762.f*T))*Pulse(T,61.f)
				+(.34f*Wave(145.f*X+430.f*X*X)+Grit*(.68f+.48f*Wave(92.f*T-46.f*T*T)))*Pulse(X,9.f);
		}
		V*=FMath::Clamp(float(N-I-1)/1400.f,0.f,1.f);
		Raw[I]=V;
		Peak=FMath::Max(Peak,FMath::Abs(V));
	}
	for (int32 I=0;I<N;++I) Out[I]=int16(23500.f*Raw[I]/Peak);
}

static bool ReadClip(const FString& Root, int32 Id, TArray<int16>& Samples)
    {
        Samples.Reset();
        if (Id>=16 && Id<UClawEffects::Count) { MakeSignature(Id-16,Samples);return true; }
	const FString Path=Root/(FString(Kinds[Id].Name)+TEXT(".pcm"));
        const TUniquePtr<FArchive> File(IFileManager::Get().CreateFileReader(*Path,FILEREAD_Silent));
        if (!File.IsValid()) return false;
        const int64 Bytes=File->TotalSize();
        if (Bytes<MinSamples*SampleBytes || Bytes>MaxSamples*SampleBytes || Bytes%SampleBytes!=0) return false;
        Samples.SetNumUninitialized(int32(Bytes/SampleBytes));
        File->Serialize(Samples.GetData(),Bytes);
        if (File->Close()) return true;
        Samples.Empty();
        return false;
    }

    static FWishes Read(const FJsonObject& Frame)
    {
        FWishes Wishes;
        const TArray<TSharedPtr<FJsonValue>>* Entries=nullptr;
        if (!Frame.TryGetArrayField(TEXT("fx"),Entries)) return Wishes;
        const int32 Last=FMath::Min(Entries->Num(),MaxWishes);
        for (int32 I=0;I<Last;++I)
        {
            const TSharedPtr<FJsonObject>* Entry=nullptr;
            if (!(*Entries)[I].IsValid() || !(*Entries)[I]->TryGetObject(Entry)) continue;
            if (!(*Entry)->HasTypedField<EJson::String>(TEXT("id")) || !(*Entry)->HasTypedField<EJson::Number>(TEXT("level"))) continue;
            const int32 Id=UClawEffects::Find((*Entry)->GetStringField(TEXT("id")));
            const double Level=(*Entry)->GetNumberField(TEXT("level"));
            if (Id==INDEX_NONE || !FMath::IsFinite(Level) || Level<=Faint) continue;
            const float Loud=float(FMath::Min(Level,1.));
            if (FWish* Same=Wishes.FindByPredicate([Id](const FWish& Old){return Old.Id==Id;}))
            {
                Same->Level=FMath::Max(Same->Level,Loud);
                continue;
            }
            FWish Wish;
            Wish.Id=Id;
            Wish.Level=Loud;
            Wishes.Add(Wish);
        }
        Wishes.StableSort([](const FWish& A,const FWish& B){return Kinds[A.Id].Rank>Kinds[B.Id].Rank;});
        return Wishes;
    }

    static FWishes ReadText(const TCHAR* Text)
    {
        TSharedPtr<FJsonObject> Frame;
        if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString(Text)),Frame) || !Frame.IsValid()) return FWishes();
        return Read(*Frame);
    }

    static int32 Choose(const TArray<FClawEffectVoice>& Playing, int32 Id)
    {
        int32 Free=INDEX_NONE,Same=0,OldestSame=INDEX_NONE,Weakest=INDEX_NONE;
        for (int32 I=0;I<Playing.Num();++I)
        {
            const FClawEffectVoice& Voice=Playing[I];
            if (Voice.Id==INDEX_NONE)
            {
                if (Free==INDEX_NONE) Free=I;
                continue;
            }
            if (Voice.Id==Id)
            {
                ++Same;
                if (OldestSame==INDEX_NONE || Voice.Since<Playing[OldestSame].Since) OldestSame=I;
            }
            const int32 Rank=Kinds[Voice.Id].Rank;
            const int32 Low=Weakest==INDEX_NONE?MAX_int32:Kinds[Playing[Weakest].Id].Rank;
            if (Rank<Low || (Rank==Low && Voice.Since<Playing[Weakest].Since)) Weakest=I;
        }
        if (Same>=MaxSame) return OldestSame;
        if (Free!=INDEX_NONE) return Free;
        if (Weakest==INDEX_NONE || Kinds[Playing[Weakest].Id].Rank>Kinds[Id].Rank) return INDEX_NONE;
        return Weakest;
    }

    static int32 Crowding(const TArray<FClawEffectVoice>& Playing, int32 Id, double Now)
    {
        int32 Others=0;
        for (const FClawEffectVoice& Voice:Playing)
        {
            if (Voice.Id==INDEX_NONE || Now>=Voice.Since+CrowdWithin) continue;
            if (Kinds[Voice.Id].Rank>=Kinds[Id].Rank) ++Others;
        }
        return Others;
    }

    static float Gain(float Level, int32 Others)
    {
        return Loudness*Level/(1.f+Crowd*float(Others));
    }

    static float UnderSpeech(int32 Id, float Speech)
    {
        return FMath::Lerp(1.f,Ducked[Kinds[Id].Rank],Speech);
    }

    static float EaseSpeech(float Speech, bool bTalking, float Delta)
    {
        return FMath::FInterpConstantTo(Speech,bTalking?1.f:0.f,Delta,bTalking?DuckIn:DuckOut);
    }

    static float SafeShare(float Share)
    {
        return FMath::IsFinite(Share)?FMath::Clamp(Share,0.f,1.f):1.f;
    }

    // Pan runs from -1 on the left to 1 on the right, Far from 0 to 1.
    struct FSpot
    {
        float Pan=0.f, Far=0.f;
    };

    static bool ReadNumbers(const FJsonObject& From, const TCHAR* Field, double* Into, int32 Wanted)
    {
        const TArray<TSharedPtr<FJsonValue>>* Values=nullptr;
        if (!From.TryGetArrayField(Field,Values) || Values->Num()!=Wanted) return false;
        for (int32 I=0;I<Wanted;++I)
        {
            if (!(*Values)[I].IsValid() || !(*Values)[I]->TryGetNumber(Into[I]) || !FMath::IsFinite(Into[I])) return false;
        }
        return true;
    }

    static bool ReadActiveCat(const FJsonObject& Frame, double* At)
    {
        double Active=0.;
        const TArray<TSharedPtr<FJsonValue>>* Cats=nullptr;
        if (!Frame.TryGetNumberField(TEXT("active"),Active) || !Frame.TryGetArrayField(TEXT("cats"),Cats)) return false;
        for (const TSharedPtr<FJsonValue>& Entry:*Cats)
        {
            const TSharedPtr<FJsonObject>* Cat=nullptr;
            double Id=0.;
            if (!Entry.IsValid() || !Entry->TryGetObject(Cat) || !(*Cat)->TryGetNumberField(TEXT("id"),Id) || Id!=Active) continue;
            return (*Cat)->TryGetNumberField(TEXT("x"),At[0]) && (*Cat)->TryGetNumberField(TEXT("y"),At[1])
                && (*Cat)->TryGetNumberField(TEXT("z"),At[2]) && FMath::IsFinite(At[0]+At[1]+At[2]);
        }
        return false;
    }

    // Everything unknown stays in the middle and near.
    static FSpot Locate(const FJsonObject& Frame, EFrom From)
    {
        FSpot Spot;
        double Eye[3]={},Look[3]={},At[3]={};
        const TSharedPtr<FJsonObject>* Camera=nullptr;
        if (From==EFrom::Open || !Frame.TryGetObjectField(TEXT("camera"),Camera)) return Spot;
        if (!ReadNumbers(**Camera,TEXT("pos"),Eye,3) || !ReadNumbers(**Camera,TEXT("target"),Look,3)) return Spot;
        if (!(From==EFrom::Blast?ReadNumbers(Frame,TEXT("blast"),At,3):ReadActiveCat(Frame,At))) return Spot;
        const double AimX=Look[0]-Eye[0],AimZ=Look[2]-Eye[2];
        const double X=At[0]-Eye[0],Y=At[1]-Eye[1],Z=At[2]-Eye[2];
        const double Aim=FMath::Sqrt(AimX*AimX+AimZ*AimZ);
        const double Away=FMath::Sqrt(X*X+Y*Y+Z*Z);
        // The maps are 1600 to 2700 units wide. Past the last value every shot sounds far away.
        Spot.Far=float(FMath::SmoothStep(250.,1100.,Away));
        if (Aim>1.e-3 && Away>1.) Spot.Pan=float(FMath::Clamp((Z*AimX-X*AimZ)/(Aim*Away),-1.,1.));
        return Spot;
    }

    static float WindForce(const FJsonObject& Frame)
    {
        double Wind[2]={};
        if (!ReadNumbers(Frame,TEXT("wind"),Wind,2)) return 0.f;
        return float(FMath::Clamp(FMath::Sqrt(Wind[0]*Wind[0]+Wind[1]*Wind[1]),0.,1.));
    }

    static UAudioComponent* MakeSpeaker(AActor* Owner)
    {
        UAudioComponent* Made=NewObject<UAudioComponent>(Owner);
        Made->SetAutoActivate(false);
        Made->bAutoDestroy=false;
        Made->bAllowSpatialization=false;
        Made->bIsUISound=true;
        Made->RegisterComponent();
        return Made;
    }

    static bool Finished(double Now, double Since, double TakenAt, int32 Samples)
    {
        if (TakenAt<=0.) return Now>=Since+StartWithin;
        return Now>=TakenAt+double(Samples)/double(Rate)+Margin;
    }

    static USoundWaveProcedural* MakeWave(UObject* Outer, const TSharedRef<FClawEffectTake,ESPMode::ThreadSafe>& Take)
    {
        USoundWaveProcedural* Wave=NewObject<USoundWaveProcedural>(Outer);
        Wave->SetSampleRate(uint32(Rate));
        Wave->NumChannels=1;
        Wave->Duration=10000.f;
        Wave->OnSoundWaveProceduralUnderflow.BindLambda([Take](USoundWaveProcedural* Target,int32 Needed)
        {
            if (Target) Take->Feed(*Target,Needed);
        });
        return Wave;
    }

    static bool QueueTest()
    {
        constexpr int32 ClipSamples=3000;
        constexpr int32 BlockSamples=1024;
        const auto Clips=MakeShared<FClawEffectBank,ESPMode::ThreadSafe>();
        Clips->Clips[0].SetNumUninitialized(ClipSamples);
        for (int32 I=0;I<ClipSamples;++I) Clips->Clips[0][I]=int16(I+1);
        const auto Take=MakeShared<FClawEffectTake,ESPMode::ThreadSafe>();
        Take->Bank=Clips;
        USoundWaveProcedural* Wave=MakeWave(GetTransientPackage(),Take);
        TArray<int16> Block,Heard;
        Block.SetNumZeroed(BlockSamples);
        for (int32 Pass=0;Pass<6;++Pass)
        {
            const int32 Bytes=Wave->GeneratePCMData(reinterpret_cast<uint8*>(Block.GetData()),BlockSamples);
            if (Bytes<=0 || Bytes>BlockSamples*int32(SampleBytes) || Bytes%int32(SampleBytes)!=0) return false;
            Heard.Append(Block.GetData(),Bytes/int32(SampleBytes));
        }
        if (Heard.Num()<=ClipSamples || Take->At.load()!=ClipSamples || Take->TakenAt.load()<=0.) return false;
        for (int32 I=0;I<Heard.Num();++I)
        {
            const int32 Expected=I<ClipSamples?I+1:0;
            if (int32(Heard[I])!=Expected) return false;
        }
        return true;
    }

    static bool MixTest()
    {
        const int32 Heavy=UClawEffects::Find(TEXT("heavy"));
        const int32 Cannon=UClawEffects::Find(TEXT("cannon"));
        const int32 Scatter=UClawEffects::Find(TEXT("scatter"));
        const int32 Jump=UClawEffects::Find(TEXT("jump"));
        TArray<FClawEffectVoice> Playing;
        Playing.SetNum(3);
        Playing[0].Id=Jump;
        Playing[0].Since=10.;
        if (Crowding(Playing,Heavy,10.)!=0 || Crowding(Playing,Jump,10.)!=1 || Crowding(Playing,Jump,11.)!=0) return false;
        Playing[0].Id=Heavy;
        if (Crowding(Playing,Cannon,10.)!=1) return false;
        Playing[1].Id=Cannon;
        Playing[1].Since=10.;
        if (Crowding(Playing,Scatter,10.)!=2 || Crowding(Playing,Scatter,11.)!=0) return false;
        const float Peak=.7943f*(Gain(1.f,0)+Gain(.9f,1)+Gain(.85f,2));
        if (UnderSpeech(Heavy,0.f)!=1.f || UnderSpeech(Heavy,1.f)>=UnderSpeech(Jump,1.f) || UnderSpeech(Jump,1.f)>=1.f) return false;
        if (EaseSpeech(0.f,true,.25f)!=1.f || EaseSpeech(1.f,false,.25f)<=.5f || EaseSpeech(1.f,false,1.f)!=0.f) return false;
        return Peak<1.f && Gain(1.f,1)<Gain(1.f,0);
    }

    static bool ChooseTest()
    {
        const int32 Blast=UClawEffects::Find(TEXT("blast"));
        const int32 Heavy=UClawEffects::Find(TEXT("heavy"));
        const int32 Bounce=UClawEffects::Find(TEXT("bounce"));
        const int32 Jump=UClawEffects::Find(TEXT("jump"));
        const int32 Splash=UClawEffects::Find(TEXT("splash"));
        TArray<FClawEffectVoice> Playing;
        Playing.SetNum(4);
        if (Choose(Playing,Jump)!=0) return false;
        const int32 Ids[]={Blast,Bounce,Blast,Heavy};
        for (int32 I=0;I<4;++I)
        {
            Playing[I].Id=Ids[I];
            Playing[I].Since=double(10-I);
        }
        if (Choose(Playing,Splash)!=1 || Choose(Playing,Jump)!=1) return false;
        if (Choose(Playing,Blast)!=2) return false;
        Playing[1].Id=Heavy;
        if (Choose(Playing,Jump)!=INDEX_NONE || Choose(Playing,Splash)!=INDEX_NONE) return false;
        if (Choose(Playing,Heavy)!=3) return false;
        Playing[1]=FClawEffectVoice();
        return Choose(Playing,Jump)==1;
    }
}

// The ambience of the maps. Everything is made here from noise and short damped partials.
// It reads the frame like the picture does and never feeds back into the simulation.
namespace ClawFx
{
    constexpr float AirDucked=.55f;
    constexpr float AirRise=1.f/(1.2f*float(Rate));
    constexpr float AirFall=1.f/(.35f*float(Rate));
    constexpr float AirGlue=.002f;
    constexpr float WindQ=1.1f;
    constexpr float WaterHz=650.f;
    constexpr float MurmurQ=1.6f;
    constexpr float MurmurHz[2][2]={{390.f,860.f},{430.f,790.f}};
    constexpr int32 MaxAirBlock=16384;

    // A rare small sound: mean seconds between two, range in Hz, seconds to -60 dB, glide in octaves
    // per second, level of a metallic overtone, strokes, seconds between strokes and level.
    struct FDetail
    {
        float Every, Low, High, Fade, Glide, Over;
        int32 Hits;
        float Gap, Loud;
    };

    // Levels are RMS values of the full scale. Wet is the level of the room, Size scales its echo paths,
    // Tail is the time to -60 dB and Bright the share of highs that each reflection keeps.
    struct FPlace
    {
        const TCHAR* Name;
        float Wind, WindHz, Water, Swell, Hum, HumHz, Murmur;
        float Wet, Size, Tail, Bright;
        FDetail Detail;
    };

    static const FPlace Places[]=
    {
        // An unknown map stays silent and dry.
        {TEXT(""),0.f,400.f,0.f,.1f,0.f,200.f,0.f, 0.f,1.f,.3f,.5f, {0.f,400.f,400.f,.1f,0.f,0.f,0,0.f,0.f}},
        // Halyards against a mast, open water.
        {TEXT("harbor"),.007f,420.f,.012f,.11f,.002f,160.f,0.f, .10f,1.3f,.7f,.45f, {6.f,1100.f,1700.f,.5f,0.f,.5f,2,.19f,.018f}},
        // Guests and glasses in a low wooden room.
        {TEXT("tavern"),0.f,400.f,.002f,.1f,.005f,220.f,.009f, .15f,.6f,.6f,.35f, {7.f,1900.f,3100.f,.25f,0.f,.6f,2,.12f,.013f}},
        // The hull knocks, wind in the sails.
        {TEXT("pirates"),.010f,380.f,.012f,.09f,.003f,120.f,0.f, .08f,.9f,.45f,.3f, {5.f,150.f,260.f,.16f,-1.f,.4f,2,.16f,.035f}},
        // Dull and full of bubbles.
        {TEXT("aquarium"),0.f,400.f,.006f,.2f,.008f,180.f,0.f, .20f,.8f,1.3f,.25f, {2.5f,420.f,950.f,.09f,4.f,0.f,4,.085f,.018f}},
        // Wind around chimneys, echo from the facades.
        {TEXT("rooftops"),.013f,520.f,.004f,.08f,.004f,110.f,0.f, .11f,1.4f,.9f,.4f, {9.f,620.f,900.f,.6f,0.f,.45f,1,0.f,.012f}},
        // Voices between wooden stalls.
        {TEXT("market"),.004f,600.f,0.f,.1f,.002f,200.f,.010f, .07f,.8f,.4f,.4f, {6.f,320.f,520.f,.07f,0.f,.3f,2,.14f,.020f}},
        // Drops between tiles.
        {TEXT("bath"),0.f,400.f,.007f,.25f,.004f,240.f,0.f, .26f,.45f,1.5f,.75f, {2.2f,900.f,1700.f,.07f,5.f,0.f,1,0.f,.024f}},
        // Snow swallows the room, the ice cracks.
        {TEXT("winter"),.016f,640.f,0.f,.1f,.002f,130.f,0.f, .04f,1.4f,.35f,.2f, {11.f,2300.f,3600.f,.05f,-3.f,.3f,2,.06f,.010f}},
        // A pendulum between cushions.
        {TEXT("lounge"),0.f,400.f,0.f,.1f,.005f,170.f,0.f, .06f,.5f,.3f,.2f, {4.f,1300.f,1500.f,.03f,0.f,.3f,2,.5f,.012f}},
        // Leaves and crickets.
        {TEXT("backyard"),.007f,700.f,.004f,.1f,.002f,150.f,0.f, .05f,1.1f,.35f,.3f, {3.5f,4100.f,4500.f,.045f,0.f,0.f,4,.055f,.007f}},
        // Only the outpost itself hums. There is no air for an echo.
        {TEXT("orbit"),0.f,400.f,0.f,.1f,.010f,75.f,0.f, 0.f,1.f,.3f,.3f, {0.f,400.f,400.f,.1f,0.f,0.f,0,0.f,0.f}},
        // Cutlery on enamel, steam.
        {TEXT("kitchen"),0.f,400.f,.005f,.13f,.005f,260.f,0.f, .15f,.5f,.55f,.65f, {5.f,2600.f,4300.f,.35f,0.f,.55f,2,.09f,.013f}},
        // A long stone nave.
        {TEXT("abbey"),.005f,300.f,0.f,.1f,.004f,140.f,0.f, .28f,1.4f,2.6f,.4f, {8.f,700.f,1200.f,.1f,3.f,0.f,1,0.f,.016f}}
    };

    static int32 FindPlace(const FString& Name)
    {
        if (Name==TEXT("hirnsdorf") || Name==TEXT("casa") || Name==TEXT("hdorf") ||
            Name==TEXT("b54") || Name==TEXT("tankstelle")) return FindPlace(TEXT("backyard"));
        if (Name==TEXT("graz")) return FindPlace(TEXT("rooftops"));
        if (Name==TEXT("schloss")) return FindPlace(TEXT("abbey"));
        if (Name==TEXT("weedshop")) return FindPlace(TEXT("market"));
        for (int32 Id=1;Id<int32(UE_ARRAY_COUNT(Places));++Id)
        {
            if (Name.Equals(Places[Id].Name,ESearchCase::CaseSensitive)) return Id;
        }
        return 0;
    }

    static int16 Pack(float Value)
    {
        return int16(FMath::Clamp<int32>(FMath::RoundToInt(Value),-32768,32767));
    }

    static float PoleShare(float Hz)
    {
        return 1.f-FMath::Exp(-2.f*UE_PI*Hz/float(Rate));
    }

    // Levels of white noise behind the filters below, so the table can state real levels.
    static float BandLevel(float Hz, float Q)
    {
        return FMath::Sqrt(UE_PI*Hz/(3.f*Q*float(Rate)));
    }

    static float SoftLevel(float Hz)
    {
        return FMath::Sqrt(PoleShare(Hz)/12.f);
    }

    struct FNoise
    {
        uint32 Seed=0x51ed270bu;
        float Next()
        {
            Seed=Seed*1664525u+1013904223u;
            return float(int32(Seed))/2147483648.f;
        }
        float Between(float Low, float High)
        {
            return Low+(High-Low)*(.5f+.5f*Next());
        }
    };

    // Two equal low-passes in a row.
    struct FSoft
    {
        float First=0.f, Second=0.f;
        float Pass(float Sample, float Share)
        {
            First+=Share*(Sample-First);
            Second+=Share*(First-Second);
            return Second;
        }
    };

    // Band-pass with unit peak gain. It stays stable while the frequency moves.
    struct FSweep
    {
        float Cut=0.f, Edge=1.f, Norm=1.f, One=0.f, Two=0.f;
        void Tune(float Hz, float Q)
        {
            Cut=FMath::Tan(UE_PI*Hz/float(Rate));
            Edge=1.f/Q;
            Norm=1.f/(1.f+Cut*(Cut+Edge));
        }
        float Pass(float Sample)
        {
            const float Band=Norm*(One+Cut*(Sample-Two));
            const float Low=Two+Cut*Band;
            One=2.f*Band-One;
            Two=2.f*Low-Two;
            return Edge*Band;
        }
    };
}

// One continuous stereo stream behind the effects: the ambience of the map and the answer of its room.
// The game only leaves wishes in the first block, everything below belongs to the mixer.
struct FClawAir
{
    static constexpr int32 Lines=8;
    static constexpr int32 Span=4096;
    static constexpr int32 Turn=64;
    static constexpr int32 MaxSends=6;
    static constexpr int32 MaxRings=6;
    static constexpr float TurnsPerSecond=float(ClawFx::Rate)/float(Turn);

    struct FSend
    {
        TSharedPtr<const FClawEffectBank,ESPMode::ThreadSafe> Clips;
        int32 Id=0, At=0;
        float Gain[2]={};
    };

    struct FRing
    {
        float Phase=0.f, Step=0.f, Bend=1.f, Size=0.f, Fall=0.f, Over=0.f;
        float Gain[2]={};
        int32 Wait=0;
    };

    FCriticalSection Guard;
    TArray<FSend> Inbox;
    std::atomic<int32> Wanted{0};
    std::atomic<float> LevelGoal{0.f};
    std::atomic<float> Talk{0.f};
    std::atomic<float> Gale{0.f};
    std::atomic<float> BedShare{1.f};
    std::atomic<float> FxShare{1.f};
    std::atomic<bool> bSilent{true};

    ClawFx::FNoise Noise;
    FSend Sends[MaxSends];
    FRing Rings[MaxRings];
    int32 Here=0, Clock=0, DetailWait=0;
    float Level=0.f, Goal=0.f, TalkNow=0.f, BedNow=1.f, FxNow=1.f, Breeze=0.f, Tide=0.f;

    ClawFx::FSweep Wind[2], Chat[2][2];
    ClawFx::FSoft Water[2], Hum[2];
    float WindScale=0.f, WaterScale=0.f, HumScale=0.f, HumCut=0.f, ChatScale[2][2]={};
    float Gust[2]={}, GustGoal[2]={}, WindGain[2]={}, WaterGain[2]={}, WaterCut[2]={};
    float ChatNow[2][2]={}, ChatGoal[2][2]={};
    int32 GustWait[2]={}, ChatWait[2][2]={};

    float Line[Lines][Span]={};
    float Damp[Lines]={}, Keep[Lines]={};
    int32 Length[Lines]={};
    int32 Head=0;
    TArray<int16> Block;

    FClawAir()
    {
        Enter(0);
    }

    void Throw(const TSharedPtr<const FClawEffectBank,ESPMode::ThreadSafe>& Clips, int32 Id, float Left, float Right)
    {
        FSend Send;
        Send.Clips=Clips;
        Send.Id=Id;
        Send.Gain[0]=Left;
        Send.Gain[1]=Right;
        FScopeLock Lock(&Guard);
        if (Inbox.Num()<MaxSends) Inbox.Add(MoveTemp(Send));
    }

    void TakeInbox()
    {
        FScopeLock Lock(&Guard);
        for (FSend& Fresh:Inbox)
        {
            // A free place, otherwise the effect that is closest to its end.
            FSend* Slot=&Sends[0];
            for (FSend& Old:Sends)
            {
                if (!Old.Clips.IsValid())
                {
                    Slot=&Old;
                    break;
                }
                if (Old.At>Slot->At) Slot=&Old;
            }
            *Slot=MoveTemp(Fresh);
        }
        Inbox.Reset();
    }

    // Only called while nothing can be heard.
    void Enter(int32 Next)
    {
        static const int32 Paths[Lines]={1009,1223,1447,1693,1949,2213,2503,2797};
        Here=Next;
        const ClawFx::FPlace& Place=ClawFx::Places[Here];
        FMemory::Memzero(Line,sizeof(Line));
        for (int32 I=0;I<Lines;++I)
        {
            Length[I]=FMath::Clamp(FMath::RoundToInt(float(Paths[I])*Place.Size),1,Span-1);
            Keep[I]=FMath::Pow(10.f,-3.f*float(Length[I])/(float(ClawFx::Rate)*Place.Tail));
            Damp[I]=0.f;
        }
        for (FRing& Old:Rings) Old=FRing();
        WindScale=Place.Wind/ClawFx::BandLevel(Place.WindHz,ClawFx::WindQ);
        WaterScale=Place.Water/ClawFx::SoftLevel(ClawFx::WaterHz);
        HumScale=Place.Hum/ClawFx::SoftLevel(Place.HumHz);
        HumCut=ClawFx::PoleShare(Place.HumHz);
        for (int32 Side=0;Side<2;++Side)
        {
            for (int32 Band=0;Band<2;++Band)
            {
                const float Hz=ClawFx::MurmurHz[Side][Band];
                Chat[Side][Band].Tune(Hz,ClawFx::MurmurQ);
                ChatScale[Side][Band]=Place.Murmur/ClawFx::BandLevel(Hz,ClawFx::MurmurQ);
            }
        }
        DetailWait=int32(TurnsPerSecond*Noise.Between(.5f,1.f)*Place.Detail.Every);
    }

    void Strike(const ClawFx::FDetail& Detail)
    {
        const float Hz=Detail.Low*FMath::Pow(Detail.High/Detail.Low,Noise.Between(0.f,1.f));
        const float Turned=.25f*UE_PI*(1.f+Noise.Between(-.8f,.8f));
        const float Loud=Detail.Loud*Noise.Between(.6f,1.f);
        for (int32 Hit=0;Hit<Detail.Hits;++Hit)
        {
            FRing* Free=nullptr;
            for (FRing& Old:Rings)
            {
                if (Old.Size<=0.f) Free=&Old;
            }
            if (!Free) return;
            *Free=FRing();
            Free->Step=2.f*UE_PI*Hz*Noise.Between(.985f,1.015f)/float(ClawFx::Rate);
            Free->Bend=FMath::Pow(2.f,Detail.Glide/float(ClawFx::Rate));
            Free->Size=Loud*(Hit==0?1.f:Noise.Between(.5f,.9f));
            Free->Fall=FMath::Exp(-6.9f/(Detail.Fade*float(ClawFx::Rate)));
            Free->Over=Detail.Over;
            Free->Gain[0]=FMath::Cos(Turned);
            Free->Gain[1]=FMath::Sin(Turned);
            Free->Wait=int32(float(Hit)*Detail.Gap*float(ClawFx::Rate));
        }
    }

    // Slow movement, one step every 64 samples.
    void Steer()
    {
        const int32 Next=Wanted.load();
        if (Next!=Here && Level<=0.f) Enter(Next);
        Goal=Next==Here?LevelGoal.load():0.f;
        const ClawFx::FPlace& Place=ClawFx::Places[Here];
        Breeze+=.0015f*(Gale.load()-Breeze);
        Tide=FMath::Frac(Tide+Place.Swell*(.7f+.6f*Gust[0])/TurnsPerSecond);
        for (int32 Side=0;Side<2;++Side)
        {
            if (--GustWait[Side]<=0)
            {
                GustWait[Side]=int32(Noise.Between(.9f,3.5f)*TurnsPerSecond);
                GustGoal[Side]=Noise.Between(0.f,1.f);
            }
            Gust[Side]+=.0025f*(GustGoal[Side]-Gust[Side]);
            Wind[Side].Tune(Place.WindHz*(.7f+.9f*Gust[Side]),ClawFx::WindQ);
            // The wind that carries the shots can be heard outdoors.
            WindGain[Side]=WindScale*(.35f+.65f*Gust[Side])*(.6f+.8f*Breeze);
            const float Crest=.5f+.5f*FMath::Sin(2.f*UE_PI*(Tide+.17f*float(Side)));
            WaterCut[Side]=ClawFx::PoleShare(ClawFx::WaterHz*(.5f+Crest));
            WaterGain[Side]=WaterScale*(.3f+.7f*Crest*Crest);
            for (int32 Band=0;Band<2;++Band)
            {
                // Syllables of a crowd, without any words.
                if (--ChatWait[Side][Band]<=0)
                {
                    ChatWait[Side][Band]=int32(Noise.Between(.08f,.26f)*TurnsPerSecond);
                    ChatGoal[Side][Band]=FMath::Square(Noise.Between(.35f,1.2f));
                }
                ChatNow[Side][Band]+=.03f*(ChatGoal[Side][Band]-ChatNow[Side][Band]);
            }
        }
        if (Place.Detail.Hits>0 && --DetailWait<=0)
        {
            // A detail waits for the end of a line.
            const bool bFree=TalkNow<.2f;
            if (bFree) Strike(Place.Detail);
            DetailWait=int32(TurnsPerSecond*(bFree?Place.Detail.Every*Noise.Between(.5f,1.5f):1.f));
        }
    }

    // Eight damped echo paths that feed each other. Even paths belong to the left, odd ones to the right.
    void Room(float (&Echo)[2], float Bright)
    {
        float Tap[Lines];
        float Heard[2]={};
        for (int32 I=0;I<Lines;++I)
        {
            Damp[I]+=Bright*(Line[I][(Head-Length[I])&(Span-1)]-Damp[I]);
            Tap[I]=Keep[I]*Damp[I];
            Heard[I&1]+=.5f*Tap[I];
        }
        for (int32 Half=1;Half<Lines;Half*=2)
        {
            for (int32 I=0;I<Lines;++I)
            {
                if ((I&Half)!=0) continue;
                const float One=Tap[I],Two=Tap[I|Half];
                Tap[I]=One+Two;
                Tap[I|Half]=One-Two;
            }
        }
        for (int32 I=0;I<Lines;++I) Line[I][Head]=.5f*Echo[I&1]+.35355339f*Tap[I];
        Head=(Head+1)&(Span-1);
        Echo[0]=Heard[0];
        Echo[1]=Heard[1];
    }

    void Render(int16* Out, int32 Frames)
    {
        TakeInbox();
        const float TalkGoal=Talk.load(),BedGoal=BedShare.load(),FxGoal=FxShare.load();
        for (int32 Frame=0;Frame<Frames;++Frame)
        {
            if (Clock==0) Steer();
            Clock=(Clock+1)%Turn;
            const ClawFx::FPlace& Place=ClawFx::Places[Here];
            Level=FMath::Clamp(Goal,Level-ClawFx::AirFall,Level+ClawFx::AirRise);
            TalkNow+=ClawFx::AirGlue*(TalkGoal-TalkNow);
            BedNow+=ClawFx::AirGlue*(BedGoal-BedNow);
            FxNow+=ClawFx::AirGlue*(FxGoal-FxNow);

            float Bed[2]={},Echo[2]={};
            for (FRing& Ring:Rings)
            {
                if (Ring.Size<=0.f) continue;
                if (Ring.Wait>0)
                {
                    --Ring.Wait;
                    continue;
                }
                const float Value=Ring.Size*(FMath::Sin(Ring.Phase)+Ring.Over*FMath::Sin(2.76f*Ring.Phase));
                Ring.Phase+=Ring.Step;
                Ring.Step*=Ring.Bend;
                Ring.Size=Ring.Size>1.e-5f?Ring.Size*Ring.Fall:0.f;
                for (int32 Side=0;Side<2;++Side) Bed[Side]+=Ring.Gain[Side]*Value;
            }
            for (int32 Side=0;Side<2;++Side)
            {
                const float White=Noise.Next();
                // The faint noise keeps the echo paths away from denormal numbers.
                Echo[Side]=BedNow*Bed[Side]+1.e-7f*White;
                Bed[Side]+=WindGain[Side]*Wind[Side].Pass(White);
                Bed[Side]+=WaterGain[Side]*Water[Side].Pass(White,WaterCut[Side]);
                Bed[Side]+=HumScale*Hum[Side].Pass(White,HumCut);
                for (int32 Band=0;Band<2;++Band)
                {
                    Bed[Side]+=ChatScale[Side][Band]*ChatNow[Side][Band]*Chat[Side][Band].Pass(White);
                }
            }
            for (FSend& Send:Sends)
            {
                if (!Send.Clips.IsValid()) continue;
                const TArray<int16>& Clip=Send.Clips->Clips[Send.Id];
                if (Send.At>=Clip.Num())
                {
                    Send=FSend();
                    continue;
                }
                const float Value=FxNow*float(Clip[Send.At++])/32768.f;
                for (int32 Side=0;Side<2;++Side) Echo[Side]+=Send.Gain[Side]*Value;
            }
            Room(Echo,Place.Bright);
            const float Scale=32767.f*Level*(1.f-(1.f-ClawFx::AirDucked)*TalkNow);
            for (int32 Side=0;Side<2;++Side) Out[Frame*2+Side]=ClawFx::Pack(Scale*(BedNow*Bed[Side]+Place.Wet*Echo[Side]));
        }
        bSilent.store(Level<=0.f);
    }

    void Feed(USoundWaveProcedural& Target, int32 Needed)
    {
        const int32 Frames=FMath::Clamp((Needed+1)/2,1,ClawFx::MaxAirBlock);
        Block.SetNumUninitialized(Frames*2);
        Render(Block.GetData(),Frames);
        Target.QueueAudio(reinterpret_cast<const uint8*>(Block.GetData()),Block.Num()*int32(sizeof(int16)));
    }
};

namespace ClawFx
{
    static USoundWaveProcedural* MakeAirWave(UObject* Outer, const TSharedRef<FClawAir,ESPMode::ThreadSafe>& Source)
    {
        USoundWaveProcedural* Wave=NewObject<USoundWaveProcedural>(Outer);
        Wave->SetSampleRate(uint32(Rate));
        Wave->NumChannels=2;
        Wave->Duration=10000.f;
        Wave->OnSoundWaveProceduralUnderflow.BindLambda([Source](USoundWaveProcedural* Target,int32 Needed)
        {
            if (Target) Source->Feed(*Target,Needed);
        });
        return Wave;
    }

    static int32 AirPeak(FClawAir& Source, int32 Frames)
    {
        TArray<int16> Out;
        Out.SetNumZeroed(2048);
        int32 Peak=0;
        for (int32 Done=0;Done<Frames;Done+=1024)
        {
            Source.Render(Out.GetData(),1024);
            for (const int16 Sample:Out) Peak=FMath::Max(Peak,FMath::Abs(int32(Sample)));
        }
        return Peak;
    }

    // Every map has its own ambience. None overloads, each gives way to speech and can fall silent.
    static bool AirTest()
    {
        static const TCHAR* const Maps[]={TEXT("backyard"),TEXT("kitchen"),TEXT("rooftops"),TEXT("harbor"),TEXT("lounge"),TEXT("market"),TEXT("bath"),
            TEXT("aquarium"),TEXT("winter"),TEXT("orbit"),TEXT("pirates"),TEXT("tavern"),TEXT("abbey")};
        static_assert(UE_ARRAY_COUNT(Maps)+1==UE_ARRAY_COUNT(Places),"Every map needs its own ambience");
        for (const TCHAR* Name:Maps)
        {
            if (FindPlace(Name)==0) return false;
        }
        if (FindPlace(TEXT(""))!=0 || FindPlace(TEXT("Harbor"))!=0 || FindPlace(TEXT("menu"))!=0) return false;
        const auto Clips=MakeShared<FClawEffectBank,ESPMode::ThreadSafe>();
        FNoise Source;
        for (int32 I=0;I<Rate/4;++I) Clips->Clips[0].Add(Pack(26000.f*Source.Next()));
        for (int32 Id=0;Id<int32(UE_ARRAY_COUNT(Places));++Id)
        {
            int32 Peaks[2]={};
            for (int32 Talking=0;Talking<2;++Talking)
            {
                const auto Test=MakeShared<FClawAir,ESPMode::ThreadSafe>();
                Test->Wanted.store(Id);
                Test->LevelGoal.store(1.f);
                Test->Talk.store(float(Talking));
                Test->Throw(Clips,0,.6f,.6f);
                Peaks[Talking]=AirPeak(*Test,Rate);
                Test->LevelGoal.store(0.f);
                AirPeak(*Test,Rate/2);
                if (!Test->bSilent.load() || AirPeak(*Test,1024)!=0) return false;
            }
            if (Id==0 && (Peaks[0]!=0 || Peaks[1]!=0)) return false;
            if (Id>0 && (Peaks[0]<=0 || Peaks[0]>=30000 || Peaks[1]*10>=Peaks[0]*8)) return false;
        }
        return true;
    }

    static bool SpotTest()
    {
        TSharedPtr<FJsonObject> Frame;
        const FString Text=TEXT(R"({"camera":{"pos":[0,0,0],"target":[0,0,-100]},"blast":[300,0,-300],"active":3,"wind":[0.6,-0.8],)")
            TEXT(R"("cats":[{"id":0,"x":9,"y":0,"z":9},{"id":3,"x":-20,"y":0,"z":-20}]})");
        if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text),Frame) || !Frame.IsValid()) return false;
        const FSpot Right=Locate(*Frame,EFrom::Blast),Left=Locate(*Frame,EFrom::Cat),Middle=Locate(*Frame,EFrom::Open);
        const FSpot Unknown=Locate(FJsonObject(),EFrom::Blast);
        return Right.Pan>.6f && Right.Far>0.f && Right.Far<1.f && Left.Pan<-.6f && Left.Far==0.f && Middle.Pan==0.f
            && Unknown.Pan==0.f && Unknown.Far==0.f && FMath::IsNearlyEqual(WindForce(*Frame),1.f,1.e-3f);
    }
}

UClawEffects::UClawEffects()
{
    PrimaryComponentTick.bCanEverTick=true;
    PrimaryComponentTick.bStartWithTickEnabled=false;
    PrimaryComponentTick.bTickEvenWhenPaused=true;
    Voices.SetNum(MaxVoices);
}

bool UClawEffects::Enabled()
{
    static const bool bWanted=!FParse::Param(FCommandLine::Get(),TEXT("NoSound"))
        && (!FParse::Param(FCommandLine::Get(),TEXT("ClawProbe")) || FParse::Param(FCommandLine::Get(),TEXT("ClawProbeVoice")))
        && !FParse::Param(FCommandLine::Get(),TEXT("ClawNoEffects"));
    return bWanted;
}

UClawEffects* UClawEffects::For(AActor* Actor)
{
    if (!Actor || !Enabled()) return nullptr;
    if (UClawEffects* Found=Actor->FindComponentByClass<UClawEffects>()) return Found;
    UClawEffects* Made=NewObject<UClawEffects>(Actor);
    Actor->AddInstanceComponent(Made);
    Made->RegisterComponent();
    return Made;
}

int32 UClawEffects::Find(const FString& Name)
{
    for (int32 Id=0;Id<Count;++Id)
    {
        if (Name.Equals(ClawFx::Kinds[Id].Name,ESearchCase::CaseSensitive)) return Id;
    }
    return INDEX_NONE;
}

bool UClawEffects::IsLoaded()
{
    if (!Bank.IsValid())
    {
        const auto Job=MakeShared<FClawEffectBank,ESPMode::ThreadSafe>();
        Bank=Job;
        Async(EAsyncExecution::ThreadPool,[Job,Root=ClawFx::Folder()]()
        {
            for (int32 Id=0;Id<UClawEffects::Count;++Id) ClawFx::ReadClip(Root,Id,Job->Clips[Id]);
            Job->bDone.store(true,std::memory_order_release);
        });
        return false;
    }
    if (!Bank->bDone.load(std::memory_order_acquire)) return false;
    if (!bReported)
    {
        bReported=true;
        FString Missing;
        for (int32 Id=0;Id<Count;++Id)
        {
            if (!Bank->Clips[Id].IsEmpty()) continue;
            Missing+=TEXT(" ");
            Missing+=ClawFx::Kinds[Id].Name;
        }
        if (!Missing.IsEmpty()) UE_LOG(LogTemp,Warning,TEXT("Clawtillery: sound effects missing or unusable:%s"),*Missing);
    }
    return true;
}

int32 UClawEffects::Sounding() const
{
    int32 Active=0;
    for (const FClawEffectVoice& Voice:Voices)
    {
        if (Voice.Id!=INDEX_NONE) ++Active;
    }
    return Active;
}

bool UClawEffects::IsTalking(double Now)
{
    const AActor* Speaking=GetOwner();
    const UClawLines* Lines=Speaking?Speaking->FindComponentByClass<UClawLines>():nullptr;
    if (Lines && Lines->IsSpeaking()) DuckUntil=Now+ClawFx::DuckHold;
    return Now<DuckUntil || (Lines && Lines->IsImminent());
}

float UClawEffects::GainOf(const FClawEffectVoice& Voice) const
{
    return Voice.Volume*EffectShare*ClawFx::UnderSpeech(Voice.Id,SpeechNow);
}

void UClawEffects::Balance()
{
    for (int32 I=0;I<Voices.Num();++I)
    {
        if (Voices[I].Id!=INDEX_NONE) Speakers[I]->SetVolumeMultiplier(GainOf(Voices[I]));
    }
}

void UClawEffects::SetVolume(float Share)
{
    const float Next=ClawFx::SafeShare(Share);
    if (Next==EffectShare) return;
    EffectShare=Next;
    if (Air.IsValid()) Air->FxShare.store(Next);
    Expire(FPlatformTime::Seconds());
    Balance();
}

void UClawEffects::SetAmbience(float Share)
{
    AmbienceShare=ClawFx::SafeShare(Share);
    if (Air.IsValid()) Air->BedShare.store(AmbienceShare);
}

UAudioComponent* UClawEffects::SpeakerAt(int32 Index)
{
    if (Speakers.Num()<MaxVoices) Speakers.SetNum(MaxVoices);
    if (!IsValid(Speakers[Index].Get())) Speakers[Index]=ClawFx::MakeSpeaker(GetOwner());
    return Speakers[Index].Get();
}

bool UClawEffects::IsAirPlaying() const
{
    return IsValid(AirSpeaker.Get()) && AirSpeaker->IsPlaying();
}

void UClawEffects::Surround(const FJsonObject& Frame, double Now)
{
    FString Site;
    if (!Frame.TryGetStringField(TEXT("level"),Site)) return;
    if (!Air.IsValid())
    {
        Air=MakeShared<FClawAir,ESPMode::ThreadSafe>();
        Air->FxShare.store(EffectShare);
        Air->BedShare.store(AmbienceShare);
        Air->Talk.store(SpeechNow);
    }
    Air->Wanted.store(ClawFx::FindPlace(Site));
    Air->Gale.store(ClawFx::WindForce(Frame));
    Air->LevelGoal.store(1.f);
    SetComponentTickEnabled(true);
    if (IsAirPlaying() || Now<AirRetryAt) return;
    AirRetryAt=Now+1.;
    if (!IsValid(AirSpeaker.Get())) AirSpeaker=ClawFx::MakeSpeaker(GetOwner());
    if (!IsValid(AirWave.Get())) AirWave=ClawFx::MakeAirWave(this,Air.ToSharedRef());
    AirSpeaker->SetSound(AirWave.Get());
    AirSpeaker->Play();
    ++AirStarts;
}

void UClawEffects::HaltAir()
{
    if (IsValid(AirSpeaker.Get()))
    {
        AirSpeaker->Stop();
        AirSpeaker->SetSound(nullptr);
    }
    AirWave=nullptr;
    Air.Reset();
    AirRetryAt=0.;
}

void UClawEffects::SampleLaunch(float Share)
{
    UWorld* World=GetWorld();
    if (!World || !World->GetAudioDeviceRaw() || !IsLoaded() || Share<=0.f) return;
    const int32 Id=Find(TEXT("launch"));
    if (Id==INDEX_NONE) return;
    const double Now=FPlatformTime::Seconds();
    SetVolume(Share);
    Expire(Now);
    Start(Id,.72f,0.f,0.f,Now);
    if (Sounding()>0) SetComponentTickEnabled(true);
}

void UClawEffects::Hear(const FJsonObject& Frame)
{
    UWorld* World=GetWorld();
    if (!World || !World->GetAudioDeviceRaw()) return;
    const double Now=FPlatformTime::Seconds();
    // A sleeping component has not followed the speech.
    if (!IsComponentTickEnabled()) SpeechNow=IsTalking(Now)?1.f:0.f;
    Surround(Frame,Now);
    if (!IsLoaded()) return;
    const ClawFx::FWishes Wishes=ClawFx::Read(Frame);
    if (Wishes.IsEmpty()) return;
    Expire(Now);
    for (const ClawFx::FWish& Wish:Wishes)
    {
        const ClawFx::FSpot Spot=ClawFx::Locate(Frame,ClawFx::Kinds[Wish.Id].From);
        Start(Wish.Id,Wish.Level,Spot.Pan,Spot.Far,Now);
    }
    if (Sounding()>0) SetComponentTickEnabled(true);
}

void UClawEffects::Start(int32 Id, float Level, float Pan, float Far, double Now)
{
    if (EffectShare<=0.f || Bank->Clips[Id].IsEmpty() || Now<NextAt[Id]) return;
    const int32 Index=ClawFx::Choose(Voices,Id);
    if (Index==INDEX_NONE) return;
    Cut(Index);
    const auto Take=MakeShared<FClawEffectTake,ESPMode::ThreadSafe>();
    Take->Bank=Bank;
    Take->Id=Id;
    const float Volume=ClawFx::Gain(Level,ClawFx::Crowding(Voices,Id,Now));
    FClawEffectVoice& Voice=Voices[Index];
    Voice.Take=Take;
    Voice.Id=Id;
    Voice.Since=Now;
    // A far effect loses up to 3 dB itself and gains in the room.
    Voice.Volume=Volume*(1.f-.3f*Far);
    UAudioComponent* Speaker=SpeakerAt(Index);
    Speaker->SetSound(ClawFx::MakeWave(this,Take));
	// Reset pitch also on reuse. This affects the dry source only. The room keeps its own decay.
	static constexpr float Rates[]={1.f,1.052f,.961f};
	const bool bVary=Id==4 || Id==8 || Id==9;
	Speaker->SetPitchMultiplier(bVary?Rates[Variation[Id]++%3u]:1.f);
    Speaker->SetVolumeMultiplier(GainOf(Voice));
    Speaker->Play();
    ++EffectStarts;
    if (Air.IsValid())
    {
        // Only the room is panned. The effect itself stays centred and mono as before.
        const float Turned=.25f*UE_PI*(1.f+.8f*Pan);
        const float Send=UE_SQRT_2*Volume*(1.f+.5f*Far);
        Air->Throw(Bank,Id,Send*FMath::Cos(Turned),Send*FMath::Sin(Turned));
    }
    NextAt[Id]=Now+ClawFx::Kinds[Id].Gap;
}

void UClawEffects::Cut(int32 Index)
{
    if (Voices[Index].Id==INDEX_NONE) return;
    if (Speakers.IsValidIndex(Index) && IsValid(Speakers[Index].Get())) Speakers[Index]->Stop();
    Voices[Index]=FClawEffectVoice();
}

void UClawEffects::Expire(double Now)
{
    for (int32 I=0;I<Voices.Num();++I)
    {
        const FClawEffectVoice& Voice=Voices[I];
        if (Voice.Id==INDEX_NONE) continue;
        const bool bPlaying=Speakers.IsValidIndex(I) && IsValid(Speakers[I].Get()) && Speakers[I]->IsPlaying();
        if (!bPlaying || ClawFx::Finished(Now,Voice.Since,Voice.Take->TakenAt.load(),Voice.Take->Length())) Cut(I);
    }
}

void UClawEffects::Silence()
{
    if (Air.IsValid()) Air->LevelGoal.store(0.f);
    if (Sounding()==0) return;
    for (int32 I=0;I<Voices.Num();++I) Cut(I);
    if (!Air.IsValid()) SetComponentTickEnabled(false);
}

void UClawEffects::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime,TickType,ThisTickFunction);
    const double Now=FPlatformTime::Seconds();
    Expire(Now);
    // After a fade the ambience is released. The next frame of a match starts it again.
    if (Air.IsValid() && Air->LevelGoal.load()<=0.f && (Air->bSilent.load() || !IsAirPlaying())) HaltAir();
    if (Sounding()==0 && !Air.IsValid())
    {
        SetComponentTickEnabled(false);
        return;
    }
    const float Before=SpeechNow;
    SpeechNow=ClawFx::EaseSpeech(SpeechNow,IsTalking(Now),DeltaTime);
    if (SpeechNow==Before) return;
    if (Air.IsValid()) Air->Talk.store(SpeechNow);
    Balance();
}

void UClawEffects::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
    Silence();
    HaltAir();
    AirSpeaker=nullptr;
    Super::EndPlay(EndPlayReason);
}

bool UClawEffects::SelfTest(FString& Problem)
{
    static const TCHAR* const Expected[]={TEXT("launch"),TEXT("cannon"),TEXT("scatter"),TEXT("rapid"),TEXT("throw"),TEXT("swing"),TEXT("jet"),TEXT("beam"),
        TEXT("blast"),TEXT("heavy"),TEXT("splash"),TEXT("bounce"),TEXT("pickup"),TEXT("jump"),TEXT("land"),TEXT("crack"),TEXT("winder"),TEXT("boop"),TEXT("tin"),TEXT("seek"),TEXT("spool")};
    static_assert(UE_ARRAY_COUNT(Expected)==Count,"The test must cover every effect");
    for (int32 Id=0;Id<Count;++Id)
    {
        if (Find(Expected[Id])==Id) continue;
        Problem=FString::Printf(TEXT("Effektprobe: Der Effekt '%s' ist nicht zugeordnet."),Expected[Id]);
        return false;
    }
    static const TCHAR* const Refused[]={TEXT(""),TEXT("Launch"),TEXT("../launch"),TEXT("music")};
    for (const TCHAR* Name:Refused)
    {
        if (Find(Name)==INDEX_NONE) continue;
        Problem=FString::Printf(TEXT("Effektprobe: Der Name '%s' wurde nicht abgewiesen."),Name);
        return false;
    }
    if (Enabled())
    {
        Problem=TEXT("Effektprobe: Im Prueflauf muessen Effekte abgeschaltet sein.");
        return false;
    }
    const ClawFx::FWishes Mixed=ClawFx::ReadText(TEXT(R"({"fx":[{"id":"land","level":0.25},{"id":"blast","level":0.5},{"id":"blast","level":4}]})"));
    const ClawFx::FWishes Limited=ClawFx::ReadText(TEXT(R"({"fx":[{"id":"Jump","level":1},{"id":"jump","level":0},{"id":"crack","level":0.25},{"id":"heavy","level":1}]})"));
    const bool bMixed=Mixed.Num()==2 && Mixed[0].Id==Find(TEXT("blast")) && Mixed[0].Level==1.f && Mixed[1].Id==Find(TEXT("land")) && Mixed[1].Level==.25f;
    const bool bLimited=Limited.Num()==1 && Limited[0].Id==Find(TEXT("crack")) && Limited[0].Level==.25f;
    const bool bRefused=ClawFx::ReadText(TEXT(R"({"time":1})")).IsEmpty()
        && ClawFx::ReadText(TEXT(R"({"fx":"blast"})")).IsEmpty()
        && ClawFx::ReadText(TEXT(R"({"fx":[7,{"id":"jump"},{"id":"jump","level":"1"}]})")).IsEmpty();
    if (!bMixed || !bLimited || !bRefused)
    {
        Problem=TEXT("Effektprobe: Die Effektliste der Simulation wird falsch gelesen.");
        return false;
    }
    if (!ClawFx::ChooseTest())
    {
        Problem=TEXT("Effektprobe: Die Auswahl der Effektstimmen ist fehlerhaft.");
        return false;
    }
    if (!ClawFx::MixTest())
    {
        Problem=TEXT("Effektprobe: Die Lautstaerke gleichzeitiger Effekte ist fehlerhaft.");
        return false;
    }
    if (!ClawFx::SpotTest())
    {
        Problem=TEXT("Effektprobe: Richtung, Entfernung oder Wind werden falsch gelesen.");
        return false;
    }
    if (!ClawFx::AirTest())
    {
        Problem=TEXT("Effektprobe: Die Umgebung einer Karte fehlt, uebersteuert oder verstummt nicht.");
        return false;
    }
    if (ClawFx::Finished(10.2,10.,0.,ClawFx::Rate) || !ClawFx::Finished(10.4,10.,0.,ClawFx::Rate)
        || ClawFx::Finished(10.9,10.,10.,ClawFx::Rate) || !ClawFx::Finished(11.3,10.,10.,ClawFx::Rate))
    {
        Problem=TEXT("Effektprobe: Beendete Effekte werden nicht rechtzeitig freigegeben.");
        return false;
    }
    if (!ClawFx::QueueTest())
    {
        Problem=TEXT("Effektprobe: Die Warteschlange liefert einen Effekt nicht vollstaendig oder endet nicht mit Stille.");
        return false;
    }
    for (int32 I=0;I<5;++I)
	{
		TArray<int16> Test;
		ClawFx::MakeSignature(I,Test);
		if (Test.Num()<ClawFx::MinSamples || Test.Num()>ClawFx::Rate || Test[0] || Test.Last()
			|| !Test.ContainsByPredicate([](int16 V){return FMath::Abs(int32(V))>18000;}))
		{
			Problem=TEXT("Waffensignal hat falsche Länge, fehlende Flanken oder keinen Pegel.");
			return false;
		}
	}
	if (!FParse::Param(FCommandLine::Get(),TEXT("ClawEffectsAssets"))) return true;
    const FString Root=ClawFx::Folder();
    TArray<int16> Samples;
    for (int32 Id=0;Id<Count;++Id)
    {
        if (!ClawFx::ReadClip(Root,Id,Samples))
        {
            Problem=FString::Printf(TEXT("Effektprobe: runtime/Effects/%s.pcm fehlt oder ist nicht 0,1 bis 4 s lang (mono, 16 Bit, 48 kHz)."),ClawFx::Kinds[Id].Name);
            return false;
        }
        if (!Samples.ContainsByPredicate([](int16 Value){return Value!=0;}))
        {
            Problem=FString::Printf(TEXT("Effektprobe: runtime/Effects/%s.pcm enthaelt nur Stille."),ClawFx::Kinds[Id].Name);
            return false;
        }
    }
    return true;
}
