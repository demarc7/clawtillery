#include "ClawStage.h"
#include "ClawDissolve.h"
#include "Async/Async.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PointLightComponent.h"
#include "Engine/Texture2D.h"
#include "Misc/Crc.h"
#include "HAL/PlatformTime.h"
#include "TextureResource.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/Texture.h"
#include "Engine/World.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/AutomationTest.h"
#include "Misc/Base64.h"
#include "Misc/FileHelper.h"
#include "ProceduralMeshComponent.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformProcess.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "Templates/UniquePtr.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

struct FClawTileFiles
{
    int32 Opens=0;
    int32 Direct=0;
    int32 Fallbacks=0;

    bool Load(const FString& Path,TArray<uint8>& Bytes)
    {
#if PLATFORM_WINDOWS
        if (Pull(Path,Bytes))
        {
            ++Direct;
            return true;
        }
        Bytes.Reset();
#endif
        ++Fallbacks;
        return FFileHelper::LoadFileToArray(Bytes,*Path);
    }

#if PLATFORM_WINDOWS
private:
    class FGrip
    {
    public:
        uint64 Stamp=0;

        explicit FGrip(const FString& Path)
            : Handle(::CreateFileW(*Path,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr))
        {
        }
        ~FGrip()
        {
            if (IsOpen()) ::CloseHandle(Handle);
        }
        FGrip(const FGrip&)=delete;
        FGrip& operator=(const FGrip&)=delete;

        bool IsOpen() const { return Handle!=INVALID_HANDLE_VALUE; }

        bool Read(TArray<uint8>& Bytes) const
        {
            LARGE_INTEGER Size;
            LARGE_INTEGER Start;
            Size.QuadPart=0;
            Start.QuadPart=0;
            if (!::GetFileSizeEx(Handle,&Size) || Size.QuadPart<=0 || Size.QuadPart>Limit) return false;
            if (!::SetFilePointerEx(Handle,Start,nullptr,FILE_BEGIN)) return false;
            const int32 Total=static_cast<int32>(Size.QuadPart);
            Bytes.SetNumUninitialized(Total);
            int32 Done=0;
            while (Done<Total)
            {
                unsigned long Got=0;
                if (!::ReadFile(Handle,Bytes.GetData()+Done,static_cast<unsigned long>(Total-Done),&Got,nullptr) || Got==0) return false;
                Done+=static_cast<int32>(Got);
            }
            return true;
        }

    private:
        static constexpr int64 Limit=int64(64)<<20;
        HANDLE Handle;
    };

    static constexpr int32 Room=256;
    TMap<FString,TUniquePtr<FGrip>> Grips;
    uint64 Clock=0;

    void DropOldest()
    {
        const FString* Oldest=nullptr;
        uint64 Age=MAX_uint64;
        for (const auto& Pair:Grips)
            if (Pair.Value->Stamp<Age) {Age=Pair.Value->Stamp;Oldest=&Pair.Key;}
        if (!Oldest) return;
        const FString Key=*Oldest;
        Grips.Remove(Key);
    }

    bool Pull(const FString& Path,TArray<uint8>& Bytes)
    {
        TUniquePtr<FGrip>* Grip=Grips.Find(Path);
        if (!Grip)
        {
            TUniquePtr<FGrip> Fresh=MakeUnique<FGrip>(Path);
            if (!Fresh->IsOpen()) return false;
            ++Opens;
            if (Grips.Num()>=Room) DropOldest();
            Grip=&Grips.Add(Path,MoveTemp(Fresh));
        }
        (*Grip)->Stamp=++Clock;
        if ((*Grip)->Read(Bytes)) return true;
        Grips.Remove(Path);
        return false;
    }
#endif
};

struct FClawShelf
{
    struct FStock
    {
        FProcMeshSection Section;
        SIZE_T Bytes=0;
        uint64 Stamp=0;
        bool bTissue=false;
    };
    static constexpr SIZE_T Budget=SIZE_T(192)<<20;
    static constexpr int32 Room=1024;
    TMap<uint32,FStock> Stocks;
    SIZE_T Bytes=0;
    uint64 Clock=0;

    void Drop(uint32 Key)
    {
        const FStock* Stock=Stocks.Find(Key);
        if (!Stock) return;
        Bytes-=Stock->Bytes;
        Stocks.Remove(Key);
    }

    void Store(uint32 Key,bool bTissue,FProcMeshSection& Section)
    {
        const SIZE_T Size=Section.ProcVertexBuffer.GetAllocatedSize()+Section.ProcIndexBuffer.GetAllocatedSize();
        if (Section.ProcVertexBuffer.IsEmpty() || Size>Budget/4) return;
        Drop(Key);
        while (!Stocks.IsEmpty() && (Bytes+Size>Budget || Stocks.Num()>=Room))
        {
            uint32 Oldest=0;
            uint64 Age=MAX_uint64;
            for (const auto& Pair:Stocks)
                if (Pair.Value.Stamp<Age) {Age=Pair.Value.Stamp;Oldest=Pair.Key;}
            Drop(Oldest);
        }
        FStock& Stock=Stocks.Add(Key);
        Stock.Section=MoveTemp(Section);
        Stock.Bytes=Size;
        Stock.Stamp=++Clock;
        Stock.bTissue=bTissue;
        Bytes+=Size;
    }

    bool Fetch(uint32 Key,bool bTissue,UProceduralMeshComponent& Model)
    {
        FStock* Stock=Stocks.Find(Key);
        if (!Stock || Stock->bTissue!=bTissue) return false;
        FProcMeshSection Shell;
        Shell.SectionLocalBox=Stock->Section.SectionLocalBox;
        Model.SetProcMeshSection(0,Shell);
        *Model.GetProcMeshSection(0)=MoveTemp(Stock->Section);
        Drop(Key);
        return true;
    }
};

// Distance map of the shoreline in progress. Two raster sweeps carry the nearest shoreline
// point to every cell in range. They run in slices, because a whole map in one frame is a
// visible hitch after every blast on a beach and all the time while the water rises.
struct FClawSurvey
{
    static constexpr int32 Cells=256;
    static constexpr int32 AllRows=2*Cells;
    static constexpr int32 Slice=64;
    TArray<int32> Nearest;
    TArray<double> Best;
    FVector2D Origin=FVector2D::ZeroVector;
    FLinearColor Legend=FLinearColor::Black;
    double Pitch=1.0;
    double Limit=0.0;
    uint32 Mark=0;
    // Next row, counted over both sweeps. INDEX_NONE means that no map is open.
    int32 Row=INDEX_NONE;

    void Offer(const TArray<FVector2D>& Shore,int32 X,int32 Y,int32 Point)
    {
        if (Point<0) return;
        const int32 Cell=Y*Cells+X;
        const double Away=FVector2D::DistSquared(Shore[Point],Origin+FVector2D(X+.5,Y+.5)*Pitch);
        if (Away<Limit && Away<Best[Cell])
        {
            Best[Cell]=Away;
            Nearest[Cell]=Point;
        }
    }

    void Open(const TArray<FVector2D>& Shore,const FVector2D& Corner,double Size,double Range)
    {
        Origin=Corner;
        Pitch=Size/Cells;
        Limit=FMath::Square(Range+2.0*Pitch);
        Nearest.Init(INDEX_NONE,Cells*Cells);
        Best.Init(1.e12,Cells*Cells);
        Row=0;
        for (int32 Point=0;Point<Shore.Num();++Point)
        {
            const FVector2D Spot=(Shore[Point]-Origin)/Pitch;
            Offer(Shore,FMath::Clamp(static_cast<int32>(Spot.X),0,Cells-1),FMath::Clamp(static_cast<int32>(Spot.Y),0,Cells-1),Point);
        }
    }

    // The points must stay the same from Open() to the last row. True once the map is complete.
    bool Spread(const TArray<FVector2D>& Shore,int32 Rows)
    {
        const int32 Stop=FMath::Min(Row+Rows,AllRows);
        for (;Row<Stop;++Row)
        {
            const bool bBack=Row>=Cells;
            const int32 Step=Row%Cells;
            const int32 Ahead=bBack ? -1 : 1;
            const int32 Y=bBack ? Cells-1-Step : Step;
            for (int32 X=0;X<Cells;++X)
            {
                if (X>0) Offer(Shore,X,Y,Nearest[Y*Cells+X-1]);
                if (Step==0) continue;
                for (int32 Skew=-1;Skew<=1;++Skew)
                    if (X+Skew>=0 && X+Skew<Cells) Offer(Shore,X,Y,Nearest[(Y-Ahead)*Cells+X+Skew]);
            }
            for (int32 X=Cells-2;X>=0;--X) Offer(Shore,X,Y,Nearest[Y*Cells+X+1]);
        }
        return Row>=AllRows;
    }
};

namespace ClawScene
{
    // One IEEE little-endian record. Positions are column vectors in JS,
    // row vectors here. Swap Y/Z on both sides of the basis transform.
    struct FRecord { uint32 Id, Key; float M[12], Tint[4], Glow; uint32 Flags; };
    static_assert(sizeof(FRecord) == 80, "Scene protocol mismatch");
    // Set on heads whose tissue masks lie beside the geometry as .ctm.kin.
    constexpr uint32 TissueBit=1u<<16;
    constexpr uint32 HiddenSetBit=1u<<17; // Resident Ultra scenery, see Scene.cjs.
    // Live expression of one drawn face part, see FACES in Scene.cjs.
    struct FVisage { uint32 Id, Region; float Value[8]; };
    static_assert(sizeof(FVisage) == 40, "Face protocol mismatch");
    using FNumbers = TArray<TSharedPtr<FJsonValue>>;
    static FVector Read(const FNumbers& A, double Scale=1)
    {
        return A.Num()==3 ? FVector(A[0]->AsNumber(),A[2]->AsNumber(),A[1]->AsNumber())*Scale : FVector::ZeroVector;
    }
    static FLinearColor Hue(const FNumbers& A)
    {
        return A.Num()==3 ? FLinearColor(A[0]->AsNumber(), A[1]->AsNumber(), A[2]->AsNumber()) : FLinearColor::White;
    }
    static FTransform Pose(const float* M)
    {
        const FMatrix Basis(FPlane(M[0],M[2],M[1],0),FPlane(M[6],M[8],M[7],0),
                            FPlane(M[3],M[5],M[4],0),FPlane(2*M[9],2*M[11],2*M[10],1));
        return FTransform(Basis);
    }
    static FTransform Between(const FTransform& A,const FTransform& B,double Share)
    {
        return FTransform(FQuat::Slerp(A.GetRotation(),B.GetRotation(),Share),
            FMath::Lerp(A.GetTranslation(),B.GetTranslation(),Share),
            FMath::Lerp(A.GetScale3D(),B.GetScale3D(),Share));
    }
    // Dressing the map, independent of the screen and of the character lights.
    // Sky fog only starts past the near fight. Lower density on the airless station.
    // Span: how much larger the field is than 1600 units. Tools/Inlays71.cjs draws the ground for the same span.
    struct FVenuePaint { const TCHAR* Site; float Fade, Start, Fog, Return, Strength; float Span=1.f; };
    static const FVenuePaint& PaintFor(const FString& Name)
    {
        static constexpr FVenuePaint Table[]={
            {TEXT("hirnsdorf"),1.85f,1000.f,.063f,.72f,.91f,1.6f},
            {TEXT("graz"),1.31f,980.f,.069f,.75f,.89f,1.7f},
            {TEXT("schloss"),1.59f,870.f,.074f,.84f,.93f,1.5f},
            {TEXT("weedshop"),2.05f,990.f,.042f,.59f,1.f,1.45f},
            {TEXT("casa"),1.64f,1090.f,.057f,.64f,.9f,1.65f},
            {TEXT("hdorf"),1.75f,1060.f,.061f,.65f,.92f,1.65f},
            {TEXT("b54"),1.72f,1080.f,.058f,.65f,.9f,1.8f},
            {TEXT("tankstelle"),1.62f,1120.f,.055f,.68f,.86f,1.8f},
            {TEXT("tavern"), 1.65f,3120.f,.057f,.58f,1.f},
            {TEXT("winter"), 1.38f, 770.f,.102f,.45f,.97f},
            {TEXT("market"), 1.72f,1210.f,.064f,.61f,.9f},
            {TEXT("lounge"), 1.88f,3350.f,.0f,.54f,.95f},
            {TEXT("kitchen"),1.92f,3350.f,.0f,.51f,.88f},
            {TEXT("bath"),   1.84f,3350.f,.0f,.62f,.9f},
            {TEXT("backyard"),1.73f,740.f,.087f,.54f,.94f},
            {TEXT("pirates"),1.47f, 920.f,.069f,.5f,.95f},
            {TEXT("harbor"), 1.57f,3270.f,.05f,.59f,1.f},
            {TEXT("aquarium"),1.82f,810.f,.095f,1.08f,1.f},
            {TEXT("orbit"),  .85f,1390.f,.031f,.84f,1.f},
            {TEXT("abbey"), 1.49f, 720.f,.083f,1.06f,1.f},
            {TEXT("rooftops"),1.27f,840.f,.078f,.69f,.95f},
        };
        static constexpr FVenuePaint Fallback={TEXT(""),1.15f,1400.f,.018f,.46f,0.f};
        for (const FVenuePaint& Item:Table) if(Name==Item.Site)return Item;
        return Fallback;
    }
    // The liquid that rises in each venue, in linear colour and clear of the four team hues.
    // Surf: foam width at the shore in world units. Veil: marbling. Clear: caustics.
    // Suds: drifting foam. Glow: own light, mostly for night venues. Roll: rollers towards the shore.
    struct FMedium { const TCHAR* Site; FLinearColor Deep, Shoal, Froth; float Surf, Veil, Clear, Suds, Glow, Roll; };
    static const FMedium& MediumFor(const FString& Name)
    {
        using FHue=FLinearColor;
        static const FMedium Table[]={
            {TEXT("hirnsdorf"),FHue(.08f,.041f,.018f),FHue(.251f,.165f,.083f),FHue(.89f,.72f,.45f),29.f,.27f,.08f,.2f,.04f,.31f},
            {TEXT("graz"),FHue(.014f,.056f,.062f),FHue(.127f,.26f,.238f),FHue(.82f,.86f,.76f),32.f,.08f,.72f,.1f,.12f,.86f},
            {TEXT("schloss"),FHue(.034f,.041f,.075f),FHue(.14f,.159f,.22f),FHue(.7f,.76f,.86f),38.f,.13f,.61f,.03f,.12f,.59f},
            {TEXT("weedshop"),FHue(.014f,.072f,.056f),FHue(.078f,.25f,.186f),FHue(.71f,.89f,.73f),22.f,.22f,.24f,.27f,.35f,.2f},
            {TEXT("casa"),FHue(.018f,.062f,.068f),FHue(.119f,.27f,.226f),FHue(.83f,.92f,.77f),34.f,.18f,.61f,.22f,.13f,.72f},
            {TEXT("hdorf"),FHue(.06f,.048f,.025f),FHue(.25f,.19f,.104f),FHue(.9f,.79f,.52f),30.f,.23f,.18f,.22f,.06f,.35f},
            {TEXT("b54"),FHue(.03f,.058f,.05f),FHue(.15f,.245f,.19f),FHue(.86f,.88f,.72f),32.f,.12f,.55f,.12f,.08f,.6f},
            {TEXT("tankstelle"),FHue(.022f,.052f,.06f),FHue(.125f,.235f,.235f),FHue(.82f,.87f,.8f),32.f,.16f,.5f,.16f,.1f,.6f},
            {TEXT("tavern"),  FHue(.062f,.029f,.013f),FHue(.205f,.1f,.038f),  FHue(.8f,.69f,.5f),  36.f,.16f,0.f,.7f,.1f,.55f},     // dark beer
            {TEXT("winter"),  FHue(.052f,.056f,.066f),FHue(.205f,.222f,.245f),FHue(.82f,.86f,.88f),30.f,.34f,.05f,.45f,.12f,.25f},  // slush
            {TEXT("market"),  FHue(.046f,.05f,.017f), FHue(.17f,.172f,.066f), FHue(.74f,.75f,.58f),28.f,.14f,.25f,.25f,.16f,.2f},   // pickle brine
            {TEXT("lounge"),  FHue(.19f,.118f,.07f),  FHue(.37f,.262f,.17f),  FHue(.87f,.8f,.69f), 32.f,.42f,0.f,.35f,.08f,.2f},    // milky coffee
            {TEXT("kitchen"), FHue(.5f,.47f,.405f),   FHue(.64f,.605f,.53f),  FHue(.9f,.88f,.82f), 26.f,.22f,0.f,.12f,.05f,.3f},    // milk
            {TEXT("bath"),    FHue(.225f,.205f,.262f),FHue(.43f,.405f,.47f),  FHue(.9f,.89f,.92f), 42.f,.2f,.15f,1.f,.06f,.2f},     // soap suds
            {TEXT("backyard"),FHue(.024f,.046f,.026f),FHue(.135f,.178f,.082f),FHue(.76f,.76f,.62f),26.f,.05f,.6f,.05f,.06f,.35f},   // garden pond
            {TEXT("pirates"), FHue(.02f,.056f,.056f), FHue(.155f,.262f,.214f),FHue(.86f,.82f,.72f),34.f,0.f,.9f,0.f,.06f,1.f},      // verdigris lagoon
            {TEXT("harbor"),  FHue(.012f,.05f,.056f), FHue(.085f,.215f,.2f),  FHue(.8f,.82f,.76f), 30.f,.06f,.6f,.08f,.07f,.9f},    // petrol dock water
            {TEXT("aquarium"),FHue(.026f,.056f,.034f),FHue(.14f,.222f,.128f), FHue(.78f,.82f,.7f), 26.f,0.f,1.f,0.f,.1f,.4f},       // kelp water
            {TEXT("orbit"),   FHue(.05f,.026f,.078f), FHue(.178f,.112f,.24f), FHue(.72f,.65f,.8f), 24.f,.3f,.1f,.12f,.34f,.1f},     // coolant
            {TEXT("abbey"),   FHue(.06f,.036f,.046f), FHue(.215f,.152f,.16f), FHue(.82f,.75f,.7f), 30.f,.1f,.3f,.05f,.1f,.3f},      // dusk in the cloister
            {TEXT("rooftops"),FHue(.06f,.054f,.047f), FHue(.185f,.166f,.142f),FHue(.68f,.66f,.6f), 30.f,.24f,0.f,.15f,.18f,.35f},   // silty flood
        };
        static const FMedium Fallback={TEXT(""),FHue(.04f,.046f,.038f),FHue(.15f,.17f,.14f),FHue(.74f,.73f,.66f),28.f,.15f,.2f,.1f,.08f,.6f};
        for (const FMedium& Item:Table) if (Name==Item.Site) return Item;
        return Fallback;
    }
    // Fills M_Tide or M_TideLite. Only needed for a fresh instance and after a venue change.
    static void Pour(const FString& Name,UMaterialInstanceDynamic& Paint)
    {
        const FMedium& Liquid=MediumFor(Name);
        Paint.SetVectorParameterValue(TEXT("Deep"),Liquid.Deep);
        Paint.SetVectorParameterValue(TEXT("Shoal"),Liquid.Shoal);
        Paint.SetVectorParameterValue(TEXT("Froth"),Liquid.Froth);
        Paint.SetVectorParameterValue(TEXT("Nature"),FLinearColor(1.f/Liquid.Surf,Liquid.Veil,Liquid.Clear,0.f));
        Paint.SetVectorParameterValue(TEXT("Habit"),FLinearColor(Liquid.Suds,Liquid.Glow,Liquid.Roll,0.f));
    }
    // Look of a freshly cut crater wall. Soot is the share of brightness that a full cut loses.
    // A wall that ends up darker than Floor is lifted by (Floor/brightness)^Power. One factor for
    // all channels keeps the hue, and a power below one keeps the order of the materials.
    struct FBreak { float Soot, Floor, Power; };
    static const FBreak& Break(const FString& Level)
    {
        // The dark beams below the tavern planks turned black in the shade, so the edge was lost.
        static const FBreak Tavern{.15f,.22f,.3f};
        static const FBreak Other{.35f,.16f,.3f};
        return Level.Contains(TEXT("tavern")) ? Tavern : Other;
    }
    static FLinearColor Pigment(float R,float G,float B,bool bTerrain,const FBreak& Fresh)
    {
        if (bTerrain && R < -16.f) return FLinearColor(.825f,.529f,.261f,1.f);
        // Original terrain embeds the fresh crater amount in the blue channel.
        if (bTerrain && R >= 3.f)
        {
            const float Tag=FMath::FloorToFloat((R+1.f)*.25f);
            const float Cut=FMath::Clamp(B,0.f,1.f);
            R-=4.f*Tag; B=(Tag-1.f)*(R+G)/64.f;
            float Shade=1.f-Fresh.Soot*Cut;
            const float Grey=Shade*(.3f*R+.59f*G+.11f*B);
            if (Grey>.001f && Grey<Fresh.Floor) Shade*=FMath::Lerp(1.f,FMath::Pow(Fresh.Floor/Grey,Fresh.Power),Cut);
            R*=Shade; G*=Shade; B*=Shade;
        }
        return FLinearColor(FMath::Abs(R),FMath::Abs(G),FMath::Abs(B),1.f);
    }
}
AClawStage::AClawStage()
{
    // Off except for the few frames of the warm-up, see OpenWarmup().
    PrimaryActorTick.bCanEverTick=true;
    PrimaryActorTick.bStartWithTickEnabled=false;
    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Origin")));
    Sun=CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Key"));
    Sun->SetupAttachment(RootComponent);
    Sun->SetMobility(EComponentMobility::Movable);
    Sun->SetAtmosphereSunLight(true);
    Sun->SetIntensity(5.f);
    // A wide disc opens the penumbra with distance. Contact rays keep paws grounded.
    Sun->LightSourceAngle=1.15f;
    Sun->ContactShadowLength=.045f;
    // Cascaded shadows end in a soft fade. Show() picks their distance at low quality.
    Sun->ShadowDistanceFadeoutFraction=.2f;
    // Sunlit ground hands more of its own colour to the shadow side.
    Sun->IndirectLightingIntensity=1.25f;
    // Shadowless bounce card beside the lens. Show() places it for every shot.
    HeroFill=CreateDefaultSubobject<UPointLightComponent>(TEXT("HeroFill"));
    HeroFill->SetupAttachment(RootComponent);
    HeroFill->SetMobility(EComponentMobility::Movable);
    HeroFill->SetCastShadows(false);
    HeroFill->bUseInverseSquaredFalloff=false;
    HeroFill->LightFalloffExponent=2.f;
    HeroFill->SourceRadius=11.f;
    HeroFill->SoftSourceRadius=18.f;
    HeroFill->IndirectLightingIntensity=0.f;
    HeroFill->VolumetricScatteringIntensity=0.f;
    HeroFill->SetIntensity(0.f);
    // Shadowless edge light for the cats alone: only their parts join lighting channel 1.
    // It hangs on the bounce card, so the camera glide carries both.
    auto* Edge=CreateDefaultSubobject<UPointLightComponent>(TEXT("HeroEdge"));
    Edge->SetupAttachment(HeroFill.Get());
    Edge->SetMobility(EComponentMobility::Movable);
    Edge->SetCastShadows(false);
    Edge->bUseInverseSquaredFalloff=false;
    Edge->LightFalloffExponent=2.f;
    Edge->SourceRadius=8.f;
    Edge->SoftSourceRadius=20.f;
    Edge->SpecularScale=.6f;
    Edge->IndirectLightingIntensity=0.f;
    Edge->VolumetricScatteringIntensity=0.f;
    Edge->LightingChannels.bChannel0=false;
    Edge->LightingChannels.bChannel1=true;
    Edge->SetAttenuationRadius(520.f);
    Edge->SetIntensity(0.f);
    HeroRim=Edge;
    for (int32 I=0;I<6;++I)
    {
        auto* Practical=CreateDefaultSubobject<UPointLightComponent>(*FString::Printf(TEXT("DistrictLamp%d"),I));
        Practical->SetupAttachment(RootComponent);
        Practical->SetMobility(EComponentMobility::Movable);
        Practical->SetCastShadows(false);
        Practical->bUseInverseSquaredFalloff=false;
        Practical->LightFalloffExponent=2.2f;
        Practical->SourceRadius=27.f;
        Practical->SoftSourceRadius=42.f;
        Practical->SpecularScale=.73f;
        Practical->IndirectLightingIntensity=0.f;
        Practical->VolumetricScatteringIntensity=0.f;
        Practical->LightingChannels.bChannel0=false;
        Practical->LightingChannels.bChannel2=true;
        Practical->SetVisibility(false);
        DistrictLamps.Add(Practical);
    }
    Air=CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Atmosphere"));
    Air->SetupAttachment(RootComponent);
    auto* Sky=CreateDefaultSubobject<USkyLightComponent>(TEXT("Bounce"));
    Sky->SetupAttachment(RootComponent);
    Sky->SetMobility(EComponentMobility::Movable);
    Sky->SetRealTimeCapture(true);
    Sky->SetIntensity(2.3f);
    SkyFill=Sky;
    Haze=CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("Haze"));
    Haze->SetFogHeightFalloff(.32f);
    Haze->SetupAttachment(RootComponent);
    Haze->SetMobility(EComponentMobility::Movable);
    Haze->SetFogDensity(.018f);
    Haze->SetStartDistance(1400.f);
    Haze->SetFogMaxOpacity(.88f);
    Haze->SetDirectionalInscatteringExponent(12.f);
    Flash=CreateDefaultSubobject<UPointLightComponent>(TEXT("Blast"));
    Flash->SetupAttachment(RootComponent);
    Flash->SetMobility(EComponentMobility::Movable);
    Flash->SetCastShadows(false);
    Flash->SetLightColor(FLinearColor(1.f,.34f,.08f));
    Flash->SetAttenuationRadius(650.f);
    Flash->SetIntensity(0.f);
}

// The opaque sea cannot read scene depth. Instead, the terrain contour at sea
// level becomes a small distance map for foam and shallows. One tile that touches
// the water is scanned per frame, then the map grows in slices, see FClawSurvey.
// The old map stays up meanwhile. A new stage is charted in one go.
void AClawStage::TraceCoast(const TArray<UProceduralMeshComponent*>& Tiles, double SeaLevel)
{
    constexpr int32 Cells=FClawSurvey::Cells;
    constexpr double Margin=240.0;
    constexpr double Range=220.0; // Must match the reach constant in M_Tide.
    if (Tiles.IsEmpty())
    {
        ForgetCoast();
        return;
    }
    const bool bWhole=CoastStep<0;
    if (!CoastSurvey) CoastSurvey=MakeShared<FClawSurvey>();
    FClawSurvey& Survey=*CoastSurvey;
    if (bWhole) Survey.Row=INDEX_NONE;
    if (Survey.Row==INDEX_NONE)
    {
        if (CoastStep<=0)
        {
            CoastStep=0;
            // Rest while the terrain, its layout and the sea level are unchanged.
            uint32 Layout=GetTypeHash(SeaLevel);
            for (const UProceduralMeshComponent* Tile:Tiles) Layout=HashCombine(Layout,GetTypeHash(Tile->GetComponentLocation()));
            if (!bWhole && Coast && !bCoastStale && Layout==CoastLayout) return;
            bCoastStale=false;
            CoastLayout=Layout;
            Shoreline.Reset();
            CoastLevel=SeaLevel;
        }
        int32 Budget=bWhole ? Tiles.Num() : 1;
        for (;CoastStep<Tiles.Num() && Budget>0;++CoastStep)
        {
            // A tile that lies wholly above or below the water has no shoreline and costs nothing.
            const FBox Hull=Tiles[CoastStep]->Bounds.GetBox();
            if (Hull.Min.Z>CoastLevel+.01 || Hull.Max.Z<CoastLevel-.01) continue;
            const FProcMeshSection* Section=Tiles[CoastStep]->GetProcMeshSection(0);
            if (!Section) continue;
            --Budget;
            const FTransform& Place=Tiles[CoastStep]->GetComponentTransform();
            const TArray<FProcMeshVertex>& Mesh=Section->ProcVertexBuffer;
            // LoadGeometry writes three consecutive vertices per triangle.
            for (int32 K=0;K+2<Mesh.Num();K+=3)
            {
                const FVector Corner[3]={Place.TransformPosition(Mesh[K].Position),
                    Place.TransformPosition(Mesh[K+1].Position),Place.TransformPosition(Mesh[K+2].Position)};
                FVector2D Cut[2]={FVector2D::ZeroVector,FVector2D::ZeroVector};
                int32 Cuts=0;
                for (int32 Edge=0;Edge<3 && Cuts<2;++Edge)
                {
                    const FVector& From=Corner[Edge];
                    const FVector& To=Corner[(Edge+1)%3];
                    if ((From.Z<CoastLevel)==(To.Z<CoastLevel)) continue;
                    const double Share=(CoastLevel-From.Z)/(To.Z-From.Z);
                    Cut[Cuts++]=FVector2D(From.X+(To.X-From.X)*Share,From.Y+(To.Y-From.Y)*Share);
                }
                if (Cuts<2) continue;
                const int32 Pieces=FMath::Min(1+static_cast<int32>(FVector2D::Distance(Cut[0],Cut[1])/6.0),64);
                for (int32 Piece=0;Piece<=Pieces;++Piece)
                    Shoreline.Add(Cut[0]+(Cut[1]-Cut[0])*(static_cast<double>(Piece)/Pieces));
            }
        }
        if (CoastStep<Tiles.Num()) return;
        CoastStep=0;

        FBox Area(ForceInit);
        for (const UProceduralMeshComponent* Tile:Tiles) Area+=Tile->Bounds.GetBox();
        const double Size=FMath::Max(Area.GetSize().X,Area.GetSize().Y)+2.0*Margin;
        const FVector2D Origin(Area.Min.X-Margin,Area.Min.Y-Margin);
        const FLinearColor Chart(static_cast<float>(Origin.X),static_cast<float>(Origin.Y),static_cast<float>(1.0/Size),1.f);
        const uint32 Mark=FCrc::MemCrc32(Shoreline.GetData(),static_cast<int32>(Shoreline.Num()*sizeof(FVector2D)));
        if (Coast && Mark==CoastMark && Chart==CoastChart) return;
        Survey.Open(Shoreline,Origin,Size,Range);
        Survey.Mark=Mark;
        Survey.Legend=Chart;
        if (!bWhole) return;
    }
    if (Survey.Row<FClawSurvey::AllRows)
    {
        // The texture follows one frame after the last slice.
        Survey.Spread(Shoreline,bWhole ? FClawSurvey::AllRows : FClawSurvey::Slice);
        if (!bWhole) return;
    }
    Survey.Row=INDEX_NONE;
    UTexture2D* Map=UTexture2D::CreateTransient(Cells,Cells,PF_G8);
    if (!Map) return;
    Map->SRGB=false;
    Map->Filter=TF_Bilinear;
    Map->AddressX=TA_Clamp;
    Map->AddressY=TA_Clamp;
    Map->NeverStream=true;
    FTexture2DMipMap& Mip=Map->GetPlatformData()->Mips[0];
    uint8* Pixels=static_cast<uint8*>(Mip.BulkData.Lock(LOCK_READ_WRITE));
    for (int32 K=0;K<Cells*Cells;++K)
        Pixels[K]=static_cast<uint8>(255.0*FMath::Min(FMath::Sqrt(Survey.Best[K])/Range,1.0)+.5);
    Mip.BulkData.Unlock();
    Map->UpdateResource();
    Coast=Map;
    CoastMark=Survey.Mark;
    CoastChart=Survey.Legend;
}

// Drops the chart, so the next terrain is swept in one go instead of showing an old shoreline.
void AClawStage::ForgetCoast()
{
    Coast=nullptr;
    CoastSurvey.Reset();
    Shoreline.Reset();
    CoastChart=FLinearColor::Black;
    CoastLevel=0.0;
    CoastMark=0;
    CoastLayout=0;
    bCoastStale=true;
    CoastStep=INDEX_NONE;
}

// Tells the terrain how hard it rains or snows. M_Ground darkens and lets puddles stand on level
// spots, or turns white where the snow can lie.
void AClawStage::WetGround(const FJsonObject& Frame)
{
    double Rain=0.0;
    Frame.TryGetNumberField(TEXT("rain"),Rain);
    const float Wet=FMath::IsFinite(Rain) ? static_cast<float>(FMath::Clamp(Rain,0.0,1.0)) : 0.f;
    // The colour of the snow, only present while it falls.
    const TArray<TSharedPtr<FJsonValue>>* Hue=nullptr;
    const float White=Frame.TryGetArrayField(TEXT("snow"),Hue) && Hue->Num()==3 ? 1.f : 0.f;
    for (auto& Pair:Parts)
    {
        FClawSlot& Tile=Pair.Value;
        if (!(Tile.Flags&4) || !Tile.Paint || (Tile.Rain==Wet && Tile.Snow==White) || Tile.Look!=Ground.Get()) continue;
        Tile.Rain=Wet;
        Tile.Snow=White;
        Tile.Paint->SetScalarParameterValue(TEXT("Rain"),Wet);
        Tile.Paint->SetScalarParameterValue(TEXT("Snow"),White);
        if (White>0.f) Tile.Paint->SetVectorParameterValue(TEXT("SnowHue"),FLinearColor((*Hue)[0]->AsNumber(),(*Hue)[1]->AsNumber(),(*Hue)[2]->AsNumber()));
    }
}

void AClawStage::TendSea(const FVector& KeyAxis, const FLinearColor& Beam)
{
    const UProceduralMeshComponent* Sea=nullptr;
    TArray<UProceduralMeshComponent*> Tiles;
    for (const auto& Pair:Parts)
    {
        const FClawSlot& Part=Pair.Value;
        if (!Part.Model) continue;
        if (Part.Flags&1)
        {
            // The widest water surface defines the sea level.
            if (!Sea || Part.Model->Bounds.BoxExtent.X>Sea->Bounds.BoxExtent.X) Sea=Part.Model;
        }
        else if (Part.Flags&4) Tiles.Add(Part.Model);
    }
    if (!Sea)
    {
        ForgetCoast();
        return;
    }
    const double SeaLevel=FMath::GridSnap(Sea->Bounds.Origin.Z+Sea->Bounds.BoxExtent.Z,0.5);
    TraceCoast(Tiles,SeaLevel);
    // M_Ground and M_GroundLite wet a narrow band above this line.
    const float Waterline=static_cast<float>(SeaLevel);
    for (auto& Pair:Parts)
    {
        FClawSlot& Tile=Pair.Value;
        if (!(Tile.Flags&4) || !Tile.Paint || Tile.Tide==Waterline || (Tile.Look!=Ground.Get() && Tile.Look!=GroundLite.Get())) continue;
        Tile.Tide=Waterline;
        Tile.Paint->SetScalarParameterValue(TEXT("Tide"),Waterline);
    }
    const bool bCharted=Coast && CoastStep>=0;
    const FLinearColor Axis(static_cast<float>(KeyAxis.X),static_cast<float>(KeyAxis.Y),static_cast<float>(KeyAxis.Z),0.f);
    for (const auto& Pair:Parts)
    {
        UMaterialInstanceDynamic* Paint=(Pair.Value.Flags&1) ? Pair.Value.Paint : nullptr;
        if (!Paint) continue;
        Paint->SetVectorParameterValue(TEXT("Key"),Axis);
        Paint->SetVectorParameterValue(TEXT("Beam"),Beam);
        // Without a chart the shore must be switched off again, not just left alone.
        Paint->SetScalarParameterValue(TEXT("Shore"),bCharted ? 1.f : 0.f);
        if (!bCharted) continue;
        Paint->SetTextureParameterValue(TEXT("Coast"),Coast.Get());
        Paint->SetVectorParameterValue(TEXT("Chart"),CoastChart);
    }
}

bool AClawStage::Setup()
{
    Camera=GetWorld()->SpawnActor<ACameraActor>();
    if (!Camera) return false;
    auto* Lens=Camera->GetCameraComponent();
    Lens->bConstrainAspectRatio=false;
    auto& Post=Lens->PostProcessSettings;
    Post.bOverride_BloomIntensity=true; Post.BloomIntensity=.3f;
    Post.bOverride_VignetteIntensity=true; Post.VignetteIntensity=.24f;
    Post.bOverride_MotionBlurAmount=true; Post.MotionBlurAmount=0;
    Post.bOverride_AutoExposureMethod=true; Post.AutoExposureMethod=AEM_Manual;
    Post.bOverride_AutoExposureApplyPhysicalCameraExposure=true; Post.AutoExposureApplyPhysicalCameraExposure=false;
    Post.bOverride_AutoExposureBias=true; Post.AutoExposureBias=.2f;
    Post.bOverride_ColorSaturation=true;
    const bool bValues=FParse::Param(FCommandLine::Get(),TEXT("ClawProbe")) && FParse::Param(FCommandLine::Get(),TEXT("ClawGray"));
    Post.ColorSaturation=bValues ? FVector4(0.,0.,0.,0.) : FVector4(.90,.90,.90,1.0);
    // Cool open shadows against warm highlights. A softer toe keeps dark fur readable.
    Post.bOverride_ColorGammaShadows=true; Post.ColorGammaShadows=FVector4(.97,1.0,1.05,1.07);
    Post.bOverride_ColorGainHighlights=true; Post.ColorGainHighlights=FVector4(1.015,1.0,.975,.97);
    Post.bOverride_FilmSlope=true; Post.FilmSlope=.86f;
    Post.bOverride_FilmToe=true; Post.FilmToe=.5f;
    // An early, wide shoulder rolls sunlit cream and white fur off instead of bleaching it.
    Post.bOverride_FilmShoulder=true; Post.FilmShoulder=.22f;
    Post.bOverride_LumenSkylightLeaking=true; Post.LumenSkylightLeaking=.03f;
    // Tight occlusion for paws and props. Show() enables the strength above low quality only.
    Post.AmbientOcclusionIntensity=.9f;
    Post.bOverride_AmbientOcclusionRadius=true; Post.AmbientOcclusionRadius=65.f;
    Surface=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Paint.M_Paint"));
    Ocean=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Tide.M_Tide"));
    Embers=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Spark.M_Spark"));
    if (!Surface || !Ocean || !Embers) return false;
    OceanLite=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_TideLite.M_TideLite"));
    if (!OceanLite) OceanLite=Ocean;
    Solid=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Solid.M_Solid"));
    Ground=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Ground.M_Ground"));
    if (!Solid) Solid=Surface;
    if (!Ground) Ground=Solid;
    GroundLite=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_GroundLite.M_GroundLite"));
    if (!GroundLite) GroundLite=Solid;
    Atelier=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Atelier.M_Atelier"));
    if (!Atelier) Atelier=Solid;
    Weathered=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Weathered.M_Weathered"));
    if (!Weathered) Weathered=Solid;
    Fur=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Coat.M_Coat"));
    if (!Fur) Fur=Solid;
    // Without M_Strand the cats simply keep their painted coat.
    Strand=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Strand.M_Strand"));
    Iris=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Iris.M_Iris"));
    if (!Iris) Iris=Fur;
    Timber=LoadObject<UTexture>(nullptr,TEXT("/Game/Claw/T_Timber.T_Timber"));
    Stone=LoadObject<UTexture>(nullptr,TEXT("/Game/Claw/T_Stone.T_Stone"));
    Grain=LoadObject<UTexture>(nullptr,TEXT("/Game/Claw/T_Grain.T_Grain"));
    Sparks=MakeMesh(); Sparks->SetMaterial(0,Embers); Sparks->SetCastShadow(false);
    Sparks->SetVisibleInRayTracing(false);
    SetupPyro();
    OpenWarmup();
    return true;
}

// A pipeline is built when a material is first drawn in a pass, which stalls that frame. The
// host needs a moment for the first scene anyway, so the stage draws its materials meanwhile,
// one per frame, with the same component type and view as in the match.
namespace ClawWarm
{
    // Distance to the lens and half size of the bounds. Large enough for the shadow and velocity passes.
    constexpr double Near=300.;
    constexpr double Half=30.;
    // Far enough that the lens lies outside the blast light with its radius of 650.
    constexpr double Outside=2000.;
    // Reach of the lamp: like the bounce card in a wide shot, and a ball that ends before the near plane.
    constexpr float Glow=456.f;
    constexpr float Pin=2.f;

    // One triangle per corner of a box, each folded into a single point. The bounds are real,
    // the draw call is real, but no pixel is covered.
    static void Fold(TArray<FVector>& P,TArray<int32>& I)
    {
        for (int32 K=0;K<8;++K)
        {
            const FVector Corner((K&1) ? Half : -Half,(K&2) ? Half : -Half,(K&4) ? Half : -Half);
            for (int32 V=0;V<3;++V)
            {
                I.Add(P.Num());
                P.Add(Corner);
            }
        }
    }
}

void AClawStage::OpenWarmup()
{
    // The same switch that picks the quality in ClawGameMode.cpp. The first scene arrives too late for this.
    bWarmLow=FParse::Param(FCommandLine::Get(),TEXT("ClawLow"));
    WarmLooks.Reset();
    // Shots and blasts come first. The first scene draws most of the others itself.
    UMaterialInterface* const Full[]={Embers.Get(),Fumes.Get(),Surface.Get(),Solid.Get(),Atelier.Get(),Weathered.Get(),
        Fur.Get(),Strand.Get(),Iris.Get(),Ground.Get(),Ocean.Get()};
    UMaterialInterface* const Lite[]={Embers.Get(),Surface.Get(),Solid.Get(),GroundLite.Get(),OceanLite.Get()};
    // Missing assets are null or fall back to a look that is already listed.
    if (bWarmLow) {for (UMaterialInterface* Look:Lite) if (Look) WarmLooks.AddUnique(Look);}
    else for (UMaterialInterface* Look:Full) if (Look) WarmLooks.AddUnique(Look);
    Warmup.Open(WarmLooks.Num());
    WarmSince=FPlatformTime::Seconds();
    SetActorTickEnabled(Warmup.IsOpen());
}

void AClawStage::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    if (!Camera || !Warmup.HasNext())
    {
        CloseWarmup();
        return;
    }
    const FVector Eye=Camera->GetActorLocation();
    const FVector Ahead=Camera->GetActorForwardVector();
    const bool bOdd=(Warmup.Step&1)!=0;
    const FVector Seat=Eye+Ahead*(ClawWarm::Near+(bOdd ? 4. : 0.));
    for (const auto& Model:WarmModels) if (Model) Model->SetWorldLocation(Seat);
    const int32 Pick=Warmup.Take();
    if (WarmLooks.IsValidIndex(Pick))
    {
        UMaterialInterface* Look=WarmLooks[Pick].Get();
        // Same switches as on the real meshes: effects and fibres neither cast nor reflect.
        const bool bPart=Look!=Embers.Get() && Look!=Fumes.Get() && Look!=Strand.Get();
        const bool bSea=Look==Ocean.Get() || Look==OceanLite.Get();
        UProceduralMeshComponent* Model=MakeMesh();
        Model->SetCastShadow(bPart && !bSea);
        Model->SetVisibleInRayTracing(bPart);
        Model->SetLightingChannels(true,bPart && !bWarmLow,false);
        TArray<FVector> P;
        TArray<int32> I;
        ClawWarm::Fold(P,I);
        Model->CreateMeshSection(0,P,I,{},{}, {}, {}, {},{}, {},false);
        Model->SetMaterial(0,Look);
        Model->SetWorldLocation(Seat);
        WarmModels.Add(Model);
        // Above low quality the parts use a second lighting channel as in the match, which also selects the
        // light shader. So the lamp waits for the first of them.
        if (bPart && !WarmLamp) WarmLamp=MakeWarmLamp();
    }
    // The only light with inverse square falloff first shines at a blast. Its volume is drawn
    // differently with the lens inside and outside, so show both. There is nothing to light yet.
    if (!bSceneReady)
    {
        Flash->SetWorldLocation(Eye+Ahead*(bOdd ? ClawWarm::Near : ClawWarm::Outside));
        Flash->SetIntensity(100.f);
    }
    // All other lights fall off by an exponent. The bounce card has no intensity in a wide shot, so the
    // first one around the lens would otherwise appear in the middle of the opening flight.
    if (WarmLamp)
    {
        // Beside a live scene the ball ends in front of the near plane: the same draw, but no lit surface.
        WarmLamp->SetAttenuationRadius(bSceneReady ? ClawWarm::Pin : ClawWarm::Glow);
        WarmLamp->SetRelativeLocation(FVector(bSceneReady ? 0. : bOdd ? ClawWarm::Outside : ClawWarm::Near,0.,0.));
        // A shadowless radius change alone skips the light change set, see HeroFill in Show().
        WarmLamp->MarkRenderTransformDirty();
        WarmLamp->SetIntensity(1.f);
    }
}

UPointLightComponent* AClawStage::MakeWarmLamp()
{
    auto* Lamp=NewObject<UPointLightComponent>(this);
    Lamp->SetupAttachment(GetRootComponent());
    Lamp->SetMobility(EComponentMobility::Movable);
    // Everything that selects the light shader is the same as on HeroFill, HeroRim and DistrictLamps.
    Lamp->SetCastShadows(false);
    Lamp->bUseInverseSquaredFalloff=false;
    Lamp->LightFalloffExponent=HeroFill->LightFalloffExponent;
    Lamp->SourceRadius=HeroFill->SourceRadius;
    Lamp->SoftSourceRadius=HeroFill->SoftSourceRadius;
    Lamp->IndirectLightingIntensity=0.f;
    Lamp->VolumetricScatteringIntensity=0.f;
    // Dark until Tick() has placed it.
    Lamp->SetIntensity(0.f);
    AddInstanceComponent(Lamp);
    Lamp->RegisterComponent();
    // On the lens itself, because the camera may still move after this tick.
    Lamp->AttachToComponent(Camera->GetCameraComponent(),FAttachmentTransformRules::KeepRelativeTransform);
    return Lamp;
}

void AClawStage::CloseWarmup()
{
    SetActorTickEnabled(false);
    if (!Warmup.IsOpen()) return;
    UE_LOG(LogTemp,Display,TEXT("Clawtillery: Vorwaermen: %d von %d Materialien in %.0f ms gezeichnet."),
        WarmModels.Num(),WarmLooks.Num(),(FPlatformTime::Seconds()-WarmSince)*1000.);
    Warmup.Close();
    WarmedCount=WarmModels.Num();
    for (const auto& Model:WarmModels) if (Model) Model->DestroyComponent();
    WarmModels.Empty();
    if (WarmLamp) WarmLamp->DestroyComponent();
    WarmLamp=nullptr;
    WarmLooks.Empty();
    if (!bSceneReady) Flash->SetIntensity(0.f);
}

UProceduralMeshComponent* AClawStage::MakeMesh()
{
    auto* Part=NewObject<UProceduralMeshComponent>(this);
    Part->SetupAttachment(GetRootComponent());
    Part->SetMobility(EComponentMobility::Movable);
    Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Part->SetGenerateOverlapEvents(false);
    Part->SetCanEverAffectNavigation(false);
    AddInstanceComponent(Part);
    Part->RegisterComponent();
    return Part;
}

// Colour separation from practicals. Only scenery belongs to lighting channel 2.
// The position list is static in game coordinates. No attachment to a breakable,
// no shadow maps, no tick and no local light passes at Low quality.
void AClawStage::LightDistrict(bool bLow)
{
    if (DistrictName==Venue && DistrictGrade==int32(bLow)) return;
    DistrictName=Venue;
    DistrictGrade=int32(bLow);
    int32 Used=0;
    const auto Lamp=[this,&Used](double X,double Y,double Z,float Reach,uint32 Hue,float Watts)
    {
        if (!DistrictLamps.IsValidIndex(Used)) return;
        auto* P=DistrictLamps[Used++].Get();
        P->SetWorldLocation(FVector(X*2,Y*2,Z*2));
        P->SetAttenuationRadius(Reach*2.f);
        P->SetLightColor(FColor(uint8(Hue>>16),uint8(Hue>>8),uint8(Hue)));
        P->SetIntensity(Watts);
        P->SetVisibility(true);
    };
    const double Span=ClawScene::PaintFor(Venue).Span;
    const auto Pair=[&Lamp,Span](double X,double Y,double H,float Reach,uint32 Hue,float Power)
    {
        Lamp((800-X)*Span,(800-Y)*Span,H,Reach*float(Span),Hue,Power);
        Lamp((800+X)*Span,(800+Y)*Span,H,Reach*float(Span),Hue,Power);
    };
    if (!bLow)
    {
        if (Venue==TEXT("tavern"))
        {
            Pair(330,26,352,330.f,0xffb46e,2.65f);
            Pair(457,-420,253,334.f,0x53cafa,2.4f);
            Pair(420,420,286,287.f,0xffa05d,2.35f);
        }
        else if (Venue==TEXT("hirnsdorf"))
        {
            Pair(434,24,332,305.f,0xffac55,2.4f);
            Pair(419,426,278,290.f,0xffdb9c,1.9f);
            Pair(155,-418,211,243.f,0xffb560,1.7f);
        }
        else if (Venue==TEXT("graz"))
        {
            Pair(231,434,287,319.f,0xffb562,3.8f);
            Pair(322,-442,272,363.f,0xff9949,3.1f);
            Pair(37,131,199,237.f,0x52e7ef,2.9f);
        }
        else if (Venue==TEXT("schloss"))
        {
            Pair(474,461,315,309.f,0xff802f,5.3f);
            Pair(466,-455,319,308.f,0xffbc41,4.6f);
            Pair(158,135,255,318.f,0x9971ff,3.95f);
        }
        else if (Venue==TEXT("weedshop"))
        {
            Pair(368,246,308,373.f,0x36ffb1,6.1f);
            Pair(390,-231,319,384.f,0xff2688,6.7f);
            Pair(84,304,352,315.f,0x6daaff,3.8f);
        }
        else if (Venue==TEXT("market"))
        {
            Pair(306,157,301,399.f,0x25d7ff,4.35f);
            Pair(274,-254,341,344.f,0xff3880,4.6f);
            Pair(22,522,345,355.f,0xffbb60,2.9f);
        }
        else if (Venue==TEXT("orbit"))
        {
            Pair(234,20,289,275.f,0x32cdff,4.f);
            Pair(355,-359,299,295.f,0xa660ff,3.65f);
            Pair(121,431,273,308.f,0xff6539,3.15f);
        }
        else if (Venue==TEXT("rooftops"))
        {
            Pair(336,406,351,403.f,0xff3973,4.45f);
            Pair(372,-324,375,365.f,0x22dbff,3.8f);
            Pair(159,108,388,288.f,0xffbc5c,3.45f);
        }
        else if (Venue==TEXT("winter"))
        {
            Pair(132,111,225,249.f,0xff9743,2.9f);
            Pair(348,-280,412,310.f,0x5ca7ff,2.35f);
            Pair(398,260,344,274.f,0xff486d,2.2f);
        }
        else if (Venue==TEXT("abbey"))
        {
            Pair(301,0,292,260.f,0xff8430,5.6f);
            Pair(0,301,292,260.f,0x61cbff,5.45f);
            Pair(120,-91,330,286.f,0xff497e,3.45f);
        }
        else if (Venue==TEXT("aquarium"))
        {
            Pair(119,25,182,239.f,0x23f5e3,6.6f);
            Pair(310,330,259,350.f,0x26c9ff,4.15f);
            Pair(290,-350,258,345.f,0xff50a6,3.65f);
        }
        else if (Venue==TEXT("bath"))
        {
            Pair(487,-321,314,317.f,0x58ddff,3.4f);
            Pair(324,221,238,257.f,0x48cde9,3.f);
        }
        else if (Venue==TEXT("kitchen") || Venue==TEXT("lounge"))
        {
            Pair(475,272,348,360.f,0xff9942,4.4f);
            Pair(395,-264,271,309.f,0x6bbdff,3.25f);
            Pair(33,275,389,371.f,0xffcb7a,2.2f);
        }
        else if (Venue==TEXT("pirates") || Venue==TEXT("harbor"))
        {
            Pair(488,94,260,320.f,0xffaa47,2.75f);
            Pair(241,-214,161,395.f,0x44ccf0,2.35f);
        }
        else if (Venue==TEXT("backyard"))
        {
            Pair(272,192,361,402.f,0xffd151,2.55f);
            Pair(321,-309,307,328.f,0x5adbb1,1.9f);
        }
    }
    for (int32 I=Used;I<DistrictLamps.Num();++I) DistrictLamps[I]->SetVisibility(false);
}

void AClawStage::DressMap(UMaterialInstanceDynamic* Paint) const
{
    if (!Paint) return;
    const auto& Recipe=ClawScene::PaintFor(Venue);
    if (MapInlay) Paint->SetTextureParameterValue(TEXT("Inlay"),MapInlay.Get());
    else if (Grain) Paint->SetTextureParameterValue(TEXT("Inlay"),Grain.Get());
    Paint->SetScalarParameterValue(TEXT("InlaySpan"),1.f/Recipe.Span);
    Paint->SetScalarParameterValue(TEXT("InlayStrength"),MapInlay ? Recipe.Strength : 0.f);
    Paint->SetScalarParameterValue(TEXT("Rebound"),Recipe.Return*(Paint->Parent==GroundLite ? 1.18f : .91f));
    // Cut faces have their own palette, independent of the paint on the surface.
    FLinearColor Rock(.36f,.188f,.105f);
    float Layer=62.f;
    if(Venue==TEXT("tavern") || Venue==TEXT("harbor")) { Rock=FLinearColor(.59f,.30f,.113f); Layer=31.f; }
    else if(Venue==TEXT("kitchen")) { Rock=FLinearColor(.84f,.49f,.165f); Layer=45.f; }
    else if(Venue==TEXT("lounge")) { Rock=FLinearColor(.59f,.335f,.265f); Layer=40.f; }
    else if(Venue==TEXT("winter")) { Rock=FLinearColor(.37f,.555f,.71f); Layer=84.f; }
    else if(Venue==TEXT("orbit")) { Rock=FLinearColor(.22f,.33f,.49f); Layer=34.f; }
    else if(Venue==TEXT("aquarium") || Venue==TEXT("pirates")) { Rock=FLinearColor(.69f,.37f,.245f); Layer=68.f; }
    else if(Venue==TEXT("bath") || Venue==TEXT("abbey")) { Rock=FLinearColor(.425f,.37f,.35f); Layer=78.f; }
    else if(Venue==TEXT("rooftops")) { Rock=FLinearColor(.49f,.255f,.192f); Layer=54.f; }
    Paint->SetVectorParameterValue(TEXT("Stratum"),Rock);
    Paint->SetScalarParameterValue(TEXT("BedFrequency"),1.f/Layer);
    Paint->SetScalarParameterValue(TEXT("Worktop"),Venue==TEXT("kitchen") ? 1.f : 0.f);
    Paint->SetScalarParameterValue(TEXT("Shelf"),Venue==TEXT("market") ? 1.f : 0.f);
    Paint->SetScalarParameterValue(TEXT("ReefWall"),Venue==TEXT("aquarium") ? 1.f : 0.f);
    // Refresh all coefficients on a venue change. The Lite shader has no projection pass.
    if (Paint->Parent==Ground)
    {
        const float Pool=Venue==TEXT("aquarium") ? .36f : Venue==TEXT("bath") ? .19f :
            Venue==TEXT("pirates") || Venue==TEXT("harbor") ? .11f : 0.f;
        const float Shade=Venue==TEXT("backyard") ? .30f : Venue==TEXT("pirates") ? .29f :
            Venue==TEXT("winter") ? .20f : 0.f;
        Paint->SetScalarParameterValue(TEXT("Pool"),Pool);
        Paint->SetScalarParameterValue(TEXT("Bough"),Shade);
    }
}

void AClawStage::Dress(UMaterialInstanceDynamic* Paint) const
{
    if (!Paint) return;
    // Venue skins. Width is the world size of one repeat, Grit scales the loose sand layer.
    struct FSkin { const TCHAR* Site; const TCHAR* Image; float Width, Relief, Contrast, Rough, Grit, Gloss, Metal, Glint; };
    static const FSkin Skins[]=
    {
        {TEXT("hirnsdorf"),TEXT("Lawn"),80.f,.9f,.66f,1.04f,.3f,.2f,0.f,0.f},
        {TEXT("graz"),TEXT("Slate"),118.f,1.08f,.85f,.92f,.15f,.1f,0.f,0.f},
        {TEXT("schloss"),TEXT("Stone"),147.f,.9f,.5f,.82f,.19f,.32f,0.f,0.f},
        {TEXT("weedshop"),TEXT("Timber"),121.f,.6f,.5f,.7f,.08f,.45f,0.f,0.f},
        {TEXT("casa"),TEXT("Lawn"),78.f,.85f,.68f,.86f,.22f,.22f,0.f,0.f},
        {TEXT("hdorf"),TEXT("Lawn"),95.f,.56f,.44f,.93f,.16f,.22f,0.f,0.f},
        {TEXT("b54"),TEXT("Lawn"),90.f,.6f,.46f,.95f,.16f,.2f,0.f,0.f},
        {TEXT("tankstelle"),TEXT("Lawn"),92.f,.5f,.4f,.9f,.12f,.24f,0.f,0.f},
        {TEXT("backyard"),TEXT("Lawn"),80.f,.9f,.66f,1.04f,.3f,.2f,0.f,0.f},
        {TEXT("kitchen"),TEXT("Enamel"),128.f,.5f,.7f,.54f,.06f,.5f,0.f,0.f},
        {TEXT("bath"),TEXT("Enamel"),104.f,.5f,.7f,.48f,.04f,.5f,0.f,0.f},
        {TEXT("rooftops"),TEXT("Slate"),120.f,1.1f,.85f,.84f,.2f,.4f,0.f,0.f},
        {TEXT("lounge"),TEXT("Felt"),60.f,.8f,.75f,1.12f,0.f,.12f,0.f,0.f},
        {TEXT("aquarium"),TEXT("Reef"),66.f,.9f,.5f,.78f,.3f,.4f,0.f,0.f},
        {TEXT("orbit"),TEXT("Alloy"),168.f,.7f,.85f,.6f,.04f,.5f,.3f,0.f},
        {TEXT("winter"),TEXT("Frost"),88.f,.6f,.85f,.8f,.35f,.45f,0.f,1.f},
        {TEXT("market"),TEXT("Enamel"),128.f,.5f,.6f,.6f,.06f,.45f,0.f,0.f},
    };
    const FSkin* Own=nullptr;
    for (const FSkin& Row:Skins) if (Venue.Contains(Row.Site)) { Own=&Row; break; }
    // Loaded on demand, so Low and other venues never hold it. The material instance keeps it alive.
    const bool bStaged=Own!=nullptr;
    UTexture* Picture=Own ? LoadObject<UTexture>(nullptr,*FString::Printf(TEXT("/Game/Claw/T_%s.T_%s"),Own->Image,Own->Image)) : nullptr;
    if (!Picture) Own=nullptr; // Missing asset: use the shared sand, stone or timber below.
    const auto Set=[Paint](const TCHAR* Knob,float Value){Paint->SetScalarParameterValue(Knob,Value);};
    // Always written, because a venue change reuses the instances.
    // Picture and relief always change together.
    const auto Lay=[Paint](UTexture* Image)
    {
        if (!Image) return;
        Paint->SetTextureParameterValue(TEXT("Surface"),Image);
        const FString Name=Image->GetName()+TEXT("_Form");
        if (UTexture* Form=LoadObject<UTexture>(nullptr,*FString::Printf(TEXT("/Game/Claw/%s.%s"),*Name,*Name)))
            Paint->SetTextureParameterValue(TEXT("Form"),Form);
    };
    // Second ground, see BuildMaterials.py. Beds: how clearly the layers of a cut show.
    // Firm: above 0 only clear hues get it, so close neighbours do not end up as a mix of both.
    struct FUnder { const TCHAR* Site; const TCHAR* Image; float Width, Weave, Beds, Firm=0.f; };
    static const FUnder Unders[]=
    {
        {TEXT("hirnsdorf"),TEXT("Timber"),139.f,0.f,.25f},
        {TEXT("graz"),TEXT("Alloy"),168.f,1.f,0.f},
        {TEXT("schloss"),TEXT("Felt"),60.f,1.f,0.f},
        {TEXT("weedshop"),TEXT("Felt"),60.f,1.f,0.f},
        {TEXT("casa"),TEXT("Grain"),74.f,0.f,.5f},
        {TEXT("hdorf"),TEXT("Grain"),74.f,0.f,.5f},
        {TEXT("b54"),TEXT("Grain"),74.f,0.f,.5f},
        {TEXT("tankstelle"),TEXT("Grain"),74.f,0.f,.5f},
        {TEXT("pirates"),TEXT("Timber"),150.f,0.f,0.f},
        {TEXT("backyard"),TEXT("Grain"),74.f,0.f,.8f},
        {TEXT("abbey"),TEXT("Slate"),210.f,1.f,0.f},
        // A supermarket: shelves and counters of planks, tiles on everything painted.
        {TEXT("market"),TEXT("Timber"),139.f,0.f,0.f},
        // Wooden table and floor between knitted cushions. The mustard ones stay knitted.
        {TEXT("lounge"),TEXT("Timber"),139.f,0.f,0.f,2.f},
        // Tablecloths and seats of the harbour pub.
        {TEXT("tavern"),TEXT("Felt"),60.f,1.f,0.f},
    };
    const FUnder* Under=nullptr;
    for (const FUnder& Row:Unders) if (Venue.Contains(Row.Site)) { Under=&Row; break; }
    const auto Load=[](const TCHAR* Image,const TCHAR* End)
    {
        const FString Name=FString::Printf(TEXT("T_%s%s"),Image,End);
        return LoadObject<UTexture>(nullptr,*FString::Printf(TEXT("/Game/Claw/%s.%s"),*Name,*Name));
    };
    UTexture* Below=Under ? Load(Under->Image,TEXT("")) : nullptr;
    UTexture* BelowForm=Below ? Load(Under->Image,TEXT("_Form")) : nullptr;
    const bool bUnder=Below && BelowForm;
    if (bUnder)
    {
        Paint->SetTextureParameterValue(TEXT("Under"),Below);
        Paint->SetTextureParameterValue(TEXT("UnderForm"),BelowForm);
        Set(TEXT("UnderTile"),1.f/Under->Width);
        Set(TEXT("Weave"),Under->Weave);
        Set(TEXT("Beds"),Under->Beds);
        Set(TEXT("Firm"),Under->Firm);
    }
    Set(TEXT("Second"),bUnder ? 1.f : 0.f);
    // Under Grain covers whatever is not green, so no blades grow on asphalt, plaster or cars.
    Set(TEXT("Turf"),bUnder && Own && !FCString::Strcmp(Own->Image,TEXT("Lawn")) && !FCString::Strcmp(Under->Image,TEXT("Grain")) ? 1.f : 0.f);
    Set(TEXT("Cover"),Own ? 1.f : 0.f);
    Set(TEXT("Grit"),Own ? Own->Grit : 1.f);
    Set(TEXT("Gloss"),Own ? Own->Gloss : .3f);
    Set(TEXT("Metal"),Own ? Own->Metal : 0.f);
    Set(TEXT("Glint"),Own ? Own->Glint : 0.f);
    const auto Naturalise=[&Set](float InWild,float InDune,float InMeadow,float InLift)
    {
        Set(TEXT("Wild"),InWild);
        Set(TEXT("Dune"),InDune);
        Set(TEXT("Meadow"),InMeadow);
        Set(TEXT("Lift"),InLift);
    };
    if (Own)
    {
        Lay(Picture);
        Set(TEXT("Tile"),1.f/Own->Width);
        Set(TEXT("Plank"),0.f);
        Set(TEXT("Relief"),Own->Relief);
        Set(TEXT("Contrast"),Own->Contrast);
        Set(TEXT("Rough"),Own->Rough);
        const bool bLawn=Venue.Contains(TEXT("backyard")) || Venue.Contains(TEXT("hirnsdorf")) || Venue==TEXT("casa") || Venue==TEXT("hdorf") ||
            Venue==TEXT("b54") || Venue==TEXT("tankstelle");
        const bool bIce=Venue.Contains(TEXT("winter"));
        Naturalise(bIce ? .45f : (bLawn ? .3f : 0.f),0.f,bLawn ? .85f : 0.f,(bLawn || bIce) ? 1.f : .6f);
        return;
    }
    const auto Any=[this](std::initializer_list<const TCHAR*> Names)
    {
        for (const TCHAR* Name:Names) if (Venue.Contains(Name)) return true;
        return false;
    };
    const bool bPlank=Timber && Any({TEXT("tavern"),TEXT("saloon")});
    const bool bPave=!bPlank && Stone && Any({TEXT("abbey"),TEXT("market"),TEXT("urban"),TEXT("city"),TEXT("castle"),TEXT("town")});
    const bool bSnow=!bPlank && !bPave && Any({TEXT("winter"),TEXT("snow"),TEXT("frost"),TEXT("christmas")});
    UTexture* Skin=bPlank ? Timber.Get() : bPave ? Stone.Get() : Grain.Get();
    Lay(Skin);
    Paint->SetScalarParameterValue(TEXT("Tile"),bPlank ? 1.f/104.f : bPave ? 1.f/112.f : 1.f/54.f);
    Paint->SetScalarParameterValue(TEXT("Plank"),bPlank ? 1.f : 0.f);
    Paint->SetScalarParameterValue(TEXT("Relief"),bPlank ? 1.3f : bPave ? 1.1f : bSnow ? .5f : .7f);
    Paint->SetScalarParameterValue(TEXT("Contrast"),bPlank ? .9f : bPave ? .7f : bSnow ? .4f : .7f);
    Paint->SetScalarParameterValue(TEXT("Rough"),bPlank ? .8f : bPave ? .96f : bSnow ? .84f : 1.f);
    if (bPlank) Set(TEXT("Gloss"),.42f);
    const bool bBuilt=bStaged || Any({TEXT("tavern"),TEXT("saloon"),TEXT("abbey"),TEXT("market"),TEXT("urban"),TEXT("city"),TEXT("castle"),TEXT("town")});
    const bool bIsland=!bBuilt && !bSnow;
    Naturalise(bIsland ? 1.f : (bSnow ? .45f : 0.f),bIsland ? 1.f : 0.f,bIsland ? 1.f : (bSnow ? .3f : 0.f),1.f);
}

// One request at a time owns the tile handles. The worker only sees paths and
// the reader, never a UObject, the frame, or the renderer's mutable state.
struct FClawTileBatch
{
    using FData=TMap<FString,TArray<uint8>>;
    TFuture<FData> Task;
    FData Data;
    double Started=0.;

    void Start(TSharedPtr<FClawTileFiles> Files,TArray<FString> Paths)
    {
        check(!Task.IsValid());
        Started=FPlatformTime::Seconds();
        Task=Async(EAsyncExecution::ThreadPool,[Files=MoveTemp(Files),Paths=MoveTemp(Paths)]()
        {
            FData Loaded;
            int64 Total=0;
            for (const FString& Path:Paths)
            {
                TArray<uint8> Bytes;
                if (!Files->Load(Path,Bytes)) continue; // normal synchronous fallback in LoadGeometry
                Total+=Bytes.Num();
                Loaded.Add(Path,MoveTemp(Bytes));
                if (Total>=12*1024*1024) break;
            }
            return Loaded;
        });
    }

    bool Collect(bool bFirst)
    {
        if (!Task.IsValid()) return true;
        if (!Task.IsReady() && (!bFirst || !Task.WaitFor(FTimespan::FromMilliseconds(2)))) return false;
        Data=Task.Get();
        Task=TFuture<FData>();
        return true;
    }
};

void AClawStage::PrepareTiles(const FJsonObject& Frame,const FString& Cache)
{
    if (TileBatch) TileBatch->Data.Reset();
    const TArray<TSharedPtr<FJsonValue>>* Keys=nullptr;
    if (!Frame.TryGetArrayField(TEXT("tiles"),Keys) || !Keys || Keys->IsEmpty() || Keys->Num()>16) return;
    TArray<FString> Paths;
    for (const auto& Entry:*Keys)
    {
        uint32 Key=0;
        if (!Entry || Entry->Type!=EJson::Number || !Entry->TryGetNumber(Key) || Key==0) return;
        Paths.Add(Cache/FString::Printf(TEXT("%u.ctm"),Key));
    }
    if (!TerrainFiles) TerrainFiles=MakeShared<FClawTileFiles>();
    if (!TileBatch) TileBatch=MakeShared<FClawTileBatch>();
    TileBatch->Start(TerrainFiles,MoveTemp(Paths));
    ++TileJobs;
}

bool AClawStage::TilesReady(bool bFirst)
{
    if (!TileBatch || !TileBatch->Task.IsValid()) return true;
    const double Start=FPlatformTime::Seconds();
    const bool bReady=TileBatch->Collect(bFirst);
    const double End=FPlatformTime::Seconds();
    MaxTileWaitMs=FMath::Max(MaxTileWaitMs,(End-Start)*1000.);
    if (bReady) MaxTileLatencyMs=FMath::Max(MaxTileLatencyMs,(End-TileBatch->Started)*1000.);
    else if (bFirst) ++TileDeferrals;
    return bReady;
}

void AClawStage::ReleaseTerrainFiles()
{
    if (TileBatch && TileBatch->Task.IsValid()) TileBatch->Task.Wait();
    TileBatch.Reset();
    if (!TerrainFiles) return;
    if (bMeterLoads)
    {
        UE_LOG(LogTemp,Display,TEXT("Clawtillery: Gelaendedateien: %d geoeffnet, %d direkt gelesen, %d Rueckfaelle."),
            TerrainFiles->Opens,TerrainFiles->Direct,TerrainFiles->Fallbacks);
    }
    TerrainFiles.Reset();
}

bool AClawStage::TerrainFileSelfTest(FString& Problem)
{
    IFileManager& Disk=IFileManager::Get();
    const FString Box=FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir()/(TEXT("ClawTileTest-")+FGuid::NewGuid().ToString()));
    const FString Path=Box/TEXT("1.ctm");
    constexpr int32 Usual=108*6000;
    TSharedPtr<FClawTileFiles> Held=MakeShared<FClawTileFiles>();
    auto Insist=[](auto&& Act)
    {
        for (int32 Try=0;Try<50;++Try)
        {
            if (Act()) return true;
            FPlatformProcess::Sleep(.01f);
        }
        return false;
    };
    auto Matches=[&](int32 Count,uint8 Seed,uint32 WriteFlags)
    {
        TArray<uint8> Wanted;
        TArray<uint8> Found;
        Wanted.SetNumUninitialized(Count);
        for (int32 J=0;J<Count;++J) Wanted[J]=static_cast<uint8>(J*31+(J>>8)+Seed);
        if (!Insist([&]{return FFileHelper::SaveArrayToFile(Wanted,*Path,&Disk,WriteFlags);})) return false;
        return Held->Load(Path,Found) && Found==Wanted;
    };
    auto Run=[&]()->const TCHAR*
    {
        if (!Disk.MakeDirectory(*Box,true)) return TEXT("Der Testordner ist nicht beschreibbar.");
        if (!Matches(Usual,1,FILEWRITE_AllowRead)) return TEXT("Das erste Lesen ist fehlerhaft.");
        if (!Matches(Usual,2,FILEWRITE_AllowRead)) return TEXT("Ueberschreiben mit gleicher Groesse ist fehlerhaft.");
        if (!Matches(Usual+108*500,3,FILEWRITE_AllowRead)) return TEXT("Ueberschreiben mit groesserer Datei ist fehlerhaft.");
        if (!Matches(108*700,4,FILEWRITE_AllowRead)) return TEXT("Ueberschreiben mit kleinerer Datei ist fehlerhaft.");
#if PLATFORM_WINDOWS
        if (Held->Opens!=1 || Held->Direct!=4 || Held->Fallbacks!=0) return TEXT("Der offene Lesezugriff wurde nicht wiederverwendet.");
#endif
        Held.Reset();
        Held=MakeShared<FClawTileFiles>();
        if (!Matches(Usual,5,FILEWRITE_None)) return TEXT("Nach der Freigabe ist die Datei gesperrt oder veraltet.");
#if PLATFORM_WINDOWS
        if (Held->Opens!=1 || Held->Direct!=1 || Held->Fallbacks!=0) return TEXT("Nach der Freigabe wurde nicht neu geoeffnet.");
#endif
        // A late tile must not block a subsequent poll or publish half a frame.
        FClawTileBatch Batch;
        TPromise<FClawTileBatch::FData> Gate;
        Batch.Task=Gate.GetFuture();
        const bool bEarly=Batch.Collect(true) || Batch.Collect(false);
        Gate.SetValue(FClawTileBatch::FData());
        if (bEarly || !Batch.Collect(false)) return TEXT("Ein Bild wurde zu frueh oder gar nicht freigegeben.");
        Batch.Start(Held,{Path});
        Batch.Task.Wait();
        TArray<uint8> Expected;
        if (!Batch.Collect(false) || !Batch.Data.Contains(Path) || !FFileHelper::LoadFileToArray(Expected,*Path)
            || Batch.Data.FindChecked(Path)!=Expected) return TEXT("Der Krater wurde im Hintergrund falsch gelesen.");
        return nullptr;
    };
    const TCHAR* Fault=Run();
    Held.Reset();
    const bool bClean=Insist([&]
    {
        Disk.DeleteDirectory(*Box,false,true);
        return !Disk.DirectoryExists(*Box);
    });
    if (!Fault && !bClean) Fault=TEXT("Der Testordner liess sich nicht entfernen.");
    if (Fault) Problem=FString(TEXT("Gelaendedateien: "))+Fault;
    return Fault==nullptr;
}

namespace ClawParking
{
    // Far below every map. A transform update keeps the scene proxy and its ray tracing geometry, hiding
    // the component would rebuild both.
    static const FVector Lot(0.,0.,-400000.);
    constexpr int32 Room=640;
    constexpr int64 Verts=900000;

    static bool CanKeep(uint32 Flags, uint32 Key, const TSet<uint32>& Changed)
    {
        // A part removed on the very frame its mesh changed is not in the parked list yet.
        // Never put this stale copy back on the shelf or show it when the part reappears.
        return (Flags & (5u | ClawScene::HiddenSetBit)) == 0 && !Changed.Contains(Key);
    }
}

int64 AClawStage::VertsOf(const FClawSlot& Slot)
{
    FProcMeshSection* Skin=Slot.Model ? Slot.Model->GetProcMeshSection(0) : nullptr;
    return Skin ? Skin->ProcVertexBuffer.Num() : 0;
}

void AClawStage::Raze(FClawSlot& Slot)
{
    Shave(Slot);
    if (Slot.Model) Slot.Model->DestroyComponent();
    Slot.Model=nullptr;
}

// Takes over a part that the host no longer draws. Water, terrain and resident scenery never park,
// nor does the cat with the bill, whose slip belongs to a part in the picture.
bool AClawStage::Park(uint32 Id,FClawSlot& Slot)
{
    if (!Slot.Model) return false;
    if (BillSlip && BillSlip->GetAttachParent()==Slot.Model) return false;
    Evict(Id);
    Slot.bGlide=Slot.bPlaced=false;
    Slot.Model->SetWorldLocation(ClawParking::Lot);
    ParkedVerts+=VertsOf(Slot);
    Parked.Add(Id,MoveTemp(Slot));
    ParkedIds.Add(Id);
    return true;
}

// Steer() places the part, because it counts as new. Its way from the lot must not count as motion.
bool AClawStage::Unpark(uint32 Id)
{
    FClawSlot Slot;
    if (!Parked.RemoveAndCopyValue(Id,Slot)) return false;
    ParkedIds.RemoveSingle(Id);
    ParkedVerts-=VertsOf(Slot);
    for (UProceduralMeshComponent* Mesh : {Slot.Model,Slot.Fuzz})
        if (Mesh) Mesh->ResetSceneVelocity();
    Parts.Add(Id,MoveTemp(Slot));
    return true;
}

void AClawStage::Evict(uint32 Id)
{
    FClawSlot Slot;
    if (!Parked.RemoveAndCopyValue(Id,Slot)) return;
    ParkedIds.RemoveSingle(Id);
    ParkedVerts-=VertsOf(Slot);
    // The geometry may still serve another part.
    if (Shelf && Slot.bIntact)
        if (FProcMeshSection* Skin=Slot.Model->GetProcMeshSection(0)) Shelf->Store(Slot.Key,Slot.bTissue,*Skin);
    Raze(Slot);
}

// Lets the oldest go, a few per scene so that clearing up is no hitch of its own.
void AClawStage::TrimParked()
{
    for (int32 K=0;K<12 && !ParkedIds.IsEmpty() && (ParkedIds.Num()>ClawParking::Room || ParkedVerts>ClawParking::Verts);++K)
        Evict(ParkedIds[0]);
}

float AClawStage::PreviousViewShare() const
{
    return CameraDissolve ? CameraDissolve->PreviousShare() : 0.f;
}

void AClawStage::ResetStage()
{
    if (CameraDissolve) CameraDissolve->ResetShot();
    ReleaseTerrainFiles();
    DropBill();
    for (auto& Pair : Parts) Raze(Pair.Value);
    Parts.Empty();
    for (auto& Pair : Parked) Raze(Pair.Value);
    Parked.Empty();
    ParkedIds.Empty();
    ParkedVerts=0;
    ClearTurf();
    Shelf.Reset();
    Brush.Reset();
    if (Sparks) Sparks->ClearAllMeshSections();
    ClearPyro();
    ForgetCoast();
    ClearHinterland();
    HeroLead=FClawHero();
    FlashLevel=0.f;
    Flash->SetIntensity(0.f);
}

bool AClawStage::LoadGeometry(UProceduralMeshComponent* Model, const FString& Path, const FString& Encoded, bool bTerrain, bool bTissue)
{
    TArray<uint8> Bytes;
    const double LoadStart=bMeterLoads?FPlatformTime::Seconds():0.;
    bool bLoaded=false;
    if (!Encoded.IsEmpty()) bLoaded=FBase64::Decode(Encoded,Bytes);
    else if (bTerrain)
    {
        if (TileBatch && TileBatch->Data.RemoveAndCopyValue(Path,Bytes)) bLoaded=true;
        else
        {
            if (!TerrainFiles) TerrainFiles=MakeShared<FClawTileFiles>();
            bLoaded=TerrainFiles->Load(Path,Bytes);
        }
    }
    else bLoaded=FFileHelper::LoadFileToArray(Bytes,*Path);
    const double ReadEnd=bMeterLoads?FPlatformTime::Seconds():0.;
    double MaskTime=0.;
    if (!bLoaded || Bytes.IsEmpty() || Bytes.Num()%108) return false;
    if (bTerrain) bCoastStale=true;
    const int32 Count=Bytes.Num()/36;
    TArray<FVector> P,N;
    TArray<FColor> C;
    TArray<FVector2D> UV,Height,Muzzle,Arch;
    // Four core mask bytes per vertex: chin, pad, arch and neck share.
    // A missing or mismatched file leaves zeros, which M_Coat draws as a rigid face.
    TArray<uint8> Masks;
    if (bTissue)
    {
        Muzzle.Init(FVector2D::ZeroVector,Count);
        Arch.Init(FVector2D::ZeroVector,Count);
        const double MaskStart=bMeterLoads?FPlatformTime::Seconds():0.;
        if (!FFileHelper::LoadFileToArray(Masks,*(Path+TEXT(".kin"))) || Masks.Num()!=4*Count) Masks.Reset();
        if (bMeterLoads) MaskTime=FPlatformTime::Seconds()-MaskStart;
    }
    if (bMeterLoads) LoadMeter.Note(!Encoded.IsEmpty(),bTerrain,Bytes.Num(),ReadEnd-LoadStart,Masks.Num(),MaskTime);
    TArray<FProcMeshTangent> T;
    P.Reserve(Count);N.Reserve(Count);C.Reserve(Count);UV.Reserve(Count);Height.Reserve(Count);T.Reserve(Count);
    const float* Source=reinterpret_cast<const float*>(Bytes.GetData());
    // Show() sets the venue before it loads any tile.
    const ClawScene::FBreak& Fresh=ClawScene::Break(Venue);
    for (int32 J=0; J<Count; J+=3,Source+=27)
    {
        const FVector A(Source[0],Source[2],Source[1]);
        const FVector E1=FVector(Source[9],Source[11],Source[10])-A;
        const FVector E2=FVector(Source[18],Source[20],Source[19])-A;
        const FVector Sum(Source[3]+Source[12]+Source[21],Source[5]+Source[14]+Source[23],Source[4]+Source[13]+Source[22]);
        FVector Face=FVector::CrossProduct(E2,E1).GetSafeNormal();
        const bool bFlip=FVector::DotProduct(Face,Sum)<0.0;
        if (bFlip) Face=-Face;
        for (int32 V=0;V<3;++V)
        {
            const int32 Pick=(bFlip && V>0) ? 3-V : V;
            const float* D=Source+9*Pick;
            if (!Masks.IsEmpty())
            {
                // Masks keep the file order, so they follow the same flip as the position.
                const uint8* Mask=Masks.GetData()+4*(J+Pick);
                Muzzle[J+V]=FVector2D(Mask[0]/255.0,Mask[1]/255.0);
                Arch[J+V]=FVector2D(Mask[2]/255.0,0.0);
            }
            const FVector Normal=FVector(D[3],D[5],D[4]).GetSafeNormal(UE_SMALL_NUMBER,Face);
            const FVector Side=FMath::Abs(Normal.Z)<.9 ? FVector(-Normal.Y,Normal.X,0.0) : FVector(Normal.Z,0.0,-Normal.X);
            P.Emplace(2*D[0],2*D[2],2*D[1]);
            N.Add(Normal);
            T.Emplace(Side.GetSafeNormal(),false);
            UV.Emplace(D[0]/100.f,D[2]/100.f);
            // Walls of the backdrop carry a material and their place on its picture, see pack() in Facades.cjs:
            // the colour is what remains below 2, above it are material, and quarter units along and up the wall.
            float Paint[3]={D[6],D[7],D[8]};
            const bool bWall=!bTerrain && D[6]>=2.f;
            if (bWall)
            {
                float Part[3];
                for (int32 Axis=0;Axis<3;++Axis)
                {
                    Part[Axis]=FMath::FloorToFloat(.5f*D[6+Axis]);
                    Paint[Axis]-=2.f*Part[Axis];
                }
                if (Muzzle.IsEmpty()) Muzzle.Init(FVector2D::ZeroVector,Count);
                Muzzle[J+V]=FVector2D(Part[1]/512.0,Part[2]/512.0); // 128 units per picture.
                Height.Emplace(D[1]/100.f,Part[0]);
            }
            else Height.Emplace(D[1]/100.f,0.f);
            FColor Swatch=ClawScene::Pigment(Paint[0],Paint[1],Paint[2],bTerrain,Fresh).ToFColor(false);
            if (bTerrain && D[6]>=3.f) Swatch.A=uint8(255.f*FMath::Clamp(1.f-2.5f*D[8],0.f,1.f));
            C.Add(Swatch);
        }
    }
    const FProcMeshSection* Old=Model->GetProcMeshSection(0);
    if (Old && Old->ProcVertexBuffer.Num()==Count)
    {
        const double SubmitStart=bMeterLoads?FPlatformTime::Seconds():0.;
        Model->UpdateMeshSection(0,P,N,UV,Height,Muzzle,Arch,C,T);
        if (bMeterLoads) LoadMeter.Add(bTerrain,Count,LoadStart,ReadEnd,MaskTime,SubmitStart,FPlatformTime::Seconds());
        return true;
    }
    TArray<int32> I;
    I.Reserve(Count);
    for (int32 J=0;J<Count;++J) I.Add(J);
    const double SubmitStart=bMeterLoads?FPlatformTime::Seconds():0.;
    Model->CreateMeshSection(0,P,I,N,UV,Height,Muzzle,Arch,C,T,false);
    if (bMeterLoads) LoadMeter.Add(bTerrain,Count,LoadStart,ReadEnd,MaskTime,SubmitStart,FPlatformTime::Seconds());
    return true;
}

void AClawStage::PoseFaces(const FJsonObject& Frame)
{
    constexpr int32 Stride=sizeof(ClawScene::FVisage);
    FString Data;
    TArray<uint8> Bytes;
    // Expressions are cosmetic: a missing or malformed list keeps the last face.
    if (!Frame.TryGetStringField(TEXT("faces"),Data) || Data.IsEmpty()) return;
    if (!FBase64::Decode(Data,Bytes) || Bytes.Num()%Stride) return;
    static const FName Knobs[9]={TEXT("FaceRegion"),TEXT("LipOpen"),TEXT("LipRound"),TEXT("LipWide"),TEXT("LipPress"),
        TEXT("BrowL"),TEXT("BrowR"),TEXT("FaceCurl"),TEXT("FaceTilt")};
    for (int32 K=0;K<Bytes.Num();K+=Stride)
    {
        ClawScene::FVisage Visage;
        FMemory::Memcpy(&Visage,Bytes.GetData()+K,sizeof(Visage));
        if (Visage.Region<5u || Visage.Region>7u) continue;
        FClawSlot* Slot=Parts.Find(Visage.Id);
        // The part may be gone, and a fading cat wears M_Paint without these parameters.
        if (!Slot || !Slot->Paint || Slot->Look!=Fur.Get()) continue;
        for (int32 J=0;J<9;++J)
        {
            const float Raw=J>0 ? Visage.Value[J-1] : static_cast<float>(Visage.Region);
            // Fixed steps skip invisible changes and keep head and mouth in exact agreement.
            const float Goal=J==0 ? Raw : FMath::IsFinite(Raw) ? FMath::RoundToFloat(512.f*FMath::Clamp(Raw,-2.f,2.f))/512.f : 0.f;
            if (Slot->Face[J]==Goal) continue;
            Slot->Face[J]=Goal;
            Slot->Paint->SetScalarParameterValue(Knobs[J],Goal);
        }
    }
}

// Soot after a blast and water after a bath, see "worn" in Scene.cjs. The list names every stained part, so a part
// that is missing from it is clean again.
void AClawStage::StainCoats(const FJsonObject& Frame)
{
    struct FStain { uint32 Id; float Wear; };
    static_assert(sizeof(FStain)==8,"Stain protocol mismatch");
    FString Data;
    TArray<uint8> Bytes;
    TMap<uint32,float> Stains;
    if (Frame.TryGetStringField(TEXT("worn"),Data) && FBase64::Decode(Data,Bytes) && Bytes.Num()%sizeof(FStain)==0)
        for (int32 K=0;K<Bytes.Num();K+=sizeof(FStain))
        {
            FStain Stain;
            FMemory::Memcpy(&Stain,Bytes.GetData()+K,sizeof(Stain));
            // Fixed steps skip invisible changes.
            if (FMath::IsFinite(Stain.Wear)) Stains.Add(Stain.Id,FMath::RoundToFloat(64.f*FMath::Clamp(Stain.Wear,-1.f,1.f))/64.f);
        }
    const auto Write=[](UMaterialInstanceDynamic& Paint,float Wear)
    {
        Paint.SetScalarParameterValue(TEXT("Soot"),FMath::Max(0.f,Wear));
        Paint.SetScalarParameterValue(TEXT("Soak"),FMath::Max(0.f,-Wear));
    };
    for (auto& Pair:Parts)
    {
        FClawSlot& Slot=Pair.Value;
        if (!Slot.Paint || !(Slot.Flags&16u) || Slot.Look!=Fur.Get()) continue;
        const float Wear=Stains.FindRef(Pair.Key);
        const bool bNew=Slot.Wear!=Wear;
        if (bNew) Write(*Slot.Paint,Wear);
        Slot.Wear=Wear;
        if (!Slot.Fuzz) continue;
        // Clean fibres share one material. The first stain gives them their own.
        auto* Hair=Cast<UMaterialInstanceDynamic>(Slot.Fuzz->GetMaterial(0));
        if (!Hair && Wear!=0.f && Strand)
        {
            Hair=UMaterialInstanceDynamic::Create(Strand,Slot.Fuzz);
            Slot.Fuzz->SetMaterial(0,Hair);
            Write(*Hair,Wear);
        }
        else if (Hair && bNew) Write(*Hair,Wear);
    }
}

bool AClawStage::DrawSparks(const FString& Data)
{
    if (Data.IsEmpty()){Sparks->SetVisibility(false);return true;}
    TArray<uint8> Bytes;
    if (!FBase64::Decode(Data,Bytes) || Bytes.Num()%32) return false;
    const FVector R=Camera->GetActorRightVector(),U=Camera->GetActorUpVector();
    const FVector Eye=Camera->GetActorLocation(),Ahead=Camera->GetActorForwardVector();
    struct FSpark { double Depth; const float* Data; };
    TArray<FSpark> Order;
    Order.Reserve(Bytes.Num()/32);
    for (int32 K=0;K<Bytes.Num();K+=32)
    {
        const float* V=reinterpret_cast<const float*>(Bytes.GetData()+K);
        if (!(V[7]>=.008f) || !(V[3]>0.f)) continue;
        FSpark Spark;
        Spark.Depth=FVector::DotProduct(FVector(2*V[0],2*V[2],2*V[1])-Eye,Ahead);
        Spark.Data=V;
        Order.Add(Spark);
    }
    Sparks->SetVisibility(!Order.IsEmpty());
    if (Order.IsEmpty()) return true;
    Order.Sort([](const FSpark& Left,const FSpark& Right){return Left.Depth>Right.Depth;});
    const FProcMeshSection* Old=Sparks->GetProcMeshSection(0);
    const int32 Previous=Old ? Old->ProcVertexBuffer.Num() : 0;
    const int32 Need=4*static_cast<int32>(FMath::RoundUpToPowerOfTwo(static_cast<uint32>(FMath::Max(Order.Num(),256))));
    SparkSpare=Previous>=4*Need ? SparkSpare+1 : 0;
    const bool bTrim=SparkSpare>240;
    if (bTrim) SparkSpare=0;
    const int32 Count=bTrim ? Need : FMath::Max(Previous,Need);
    const float* First=Order[0].Data;
    TArray<FVector> P;
    TArray<FColor> C;
    TArray<FVector2D> UV,Gain;
    P.Init(FVector(2*First[0],2*First[2],2*First[1]),Count);
    C.Init(FColor(0,0,0,0),Count);
    UV.Init(FVector2D(0.0,0.0),Count);
    Gain.Init(FVector2D(1.0,0.0),Count);
    for (int32 K=0;K<Order.Num();++K)
    {
        const float* V=Order[K].Data;
        const FVector Centre(2*V[0],2*V[2],2*V[1]);
        const double Radius=2*V[3];
        const float Peak=FMath::Max(1.f,FMath::Max3(V[4],V[5],V[6]));
        const FColor Colour=FLinearColor(V[4]/Peak,V[5]/Peak,V[6]/Peak,V[7]).ToFColor(false);
        const int32 J=4*K;
        P[J]=Centre-(R+U)*Radius;P[J+1]=Centre+(R-U)*Radius;
        P[J+2]=Centre+(R+U)*Radius;P[J+3]=Centre+(U-R)*Radius;
        UV[J+1]=FVector2D(1.0,0.0);UV[J+2]=FVector2D(1.0,1.0);UV[J+3]=FVector2D(0.0,1.0);
        for (int32 B=0;B<4;++B){C[J+B]=Colour;Gain[J+B]=FVector2D(Peak,0.0);}
    }
    if (Previous==Count) Sparks->UpdateMeshSection(0,P,{},UV,Gain,{}, {},C,{});
    else
    {
        TArray<int32> I;
        I.Reserve(Count/4*6);
        for (int32 J=0;J<Count;J+=4) I.Append({J,J+1,J+2,J,J+2,J+3});
        Sparks->CreateMeshSection(0,P,I,{},UV,Gain,{}, {},C,{},false);
    }
    return true;
}

namespace ClawSky
{
    // Behind every skyline prop. Height fog stops halfway there, see DressSky.
    constexpr double Reach=1200000.0;
    // Image row of the geometric horizon. Brief30.json keeps the rows below it as plain haze.
    constexpr double Skyline=.76;
    // Share of the image skipped at the side and top borders, about 57 of 4096 texels.
    // The generated pictures have a faulty rim there. The margin also covers filtering.
    constexpr double Crop=.014;
    // One rendered half panorama plus a colour grade per level. Gain also scales the
    // ambient light, because the real-time sky light captures the dome.
    struct FMood { const TCHAR* Site; const TCHAR* Image; FLinearColor Tint; float Gain, Flare; };
    // A mission may play at another hour than its map usually does. Then the picture follows
    // the mission, with a plain grade. Light and fog already come from there.
    static const FMood& Find(const FString& Level,const FString& Hour)
    {
        static const FMood Moods[]=
        {
            {TEXT("tavern"),TEXT("Sunset"),FLinearColor(1.05f,.97f,.97f),1.1f,1.5f},
            {TEXT("hirnsdorf"),TEXT("Day"),FLinearColor(1.09f,1.03f,.96f),1.2f,1.22f},
            {TEXT("graz"),TEXT("Sunset"),FLinearColor(1.05f,1.f,1.07f),1.04f,1.4f},
            {TEXT("schloss"),TEXT("Sunset"),FLinearColor(.94f,.89f,1.16f),1.02f,1.28f},
            {TEXT("weedshop"),TEXT("Night"),FLinearColor(.92f,.86f,1.24f),1.05f,1.65f},
            {TEXT("casa"),TEXT("Day"),FLinearColor(1.02f,1.02f,1.03f),1.16f,1.23f},
            {TEXT("hdorf"),TEXT("Day"),FLinearColor(1.09f,1.02f,.97f),1.11f,1.33f},
            {TEXT("b54"),TEXT("Day"),FLinearColor(1.05f,1.02f,1.f),1.14f,1.26f},
            {TEXT("tankstelle"),TEXT("Day"),FLinearColor(1.03f,1.01f,1.02f),1.13f,1.24f},
            {TEXT("abbey"),TEXT("Sunset"),FLinearColor(.96f,.94f,1.1f),1.05f,1.3f},
            {TEXT("pirates"),TEXT("Sunset"),FLinearColor(1.06f,1.f,.9f),1.15f,1.3f},
            {TEXT("lounge"),TEXT("Sunset"),FLinearColor(1.04f,.98f,.94f),1.05f,1.1f},
            {TEXT("harbor"),TEXT("Day"),FLinearColor(1.f,1.f,1.f),.95f,.35f},
            {TEXT("backyard"),TEXT("Day"),FLinearColor(1.03f,1.01f,.95f),.95f,.35f},
            {TEXT("kitchen"),TEXT("Day"),FLinearColor(1.05f,1.f,.93f),.9f,.3f},
            {TEXT("bath"),TEXT("Day"),FLinearColor(1.02f,.97f,1.05f),.92f,.3f},
            {TEXT("aquarium"),TEXT("Lagoon"),FLinearColor(1.f,1.f,1.f),.9f,.35f},
            {TEXT("rooftops"),TEXT("Night"),FLinearColor(1.11f,.86f,1.02f),1.68f,1.9f},
            {TEXT("market"),TEXT("Night"),FLinearColor(1.1f,.95f,1.08f),2.f,2.2f},
            {TEXT("winter"),TEXT("Night"),FLinearColor(.92f,1.04f,1.08f),2.2f,2.2f},
            {TEXT("orbit"),TEXT("Night"),FLinearColor(.78f,.51f,.94f),1.16f,1.26f},
        };
        static const FMood Hours[]=
        {
            {TEXT("day"),TEXT("Day"),FLinearColor(1.f,1.f,1.f),.92f,.35f},
            {TEXT("sunset"),TEXT("Sunset"),FLinearColor(1.04f,.97f,.97f),1.1f,1.3f},
            {TEXT("night"),TEXT("Night"),FLinearColor(1.05f,.92f,1.05f),1.8f,2.f},
        };
        // The reef lies under water at every hour, so its missions only change the light.
        static const FMood Depths[]=
        {
            {TEXT("day"),TEXT("Lagoon"),FLinearColor(1.f,1.f,1.f),.92f,.35f},
            {TEXT("sunset"),TEXT("Lagoon"),FLinearColor(1.16f,.9f,.84f),.74f,.5f},
            {TEXT("night"),TEXT("Lagoon"),FLinearColor(.62f,.8f,1.2f),.42f,.5f},
        };
        const FMood* Own=&Moods[0];
        for (const FMood& Mood:Moods) if (Level.Contains(Mood.Site)) {Own=&Mood;break;}
        if (FCString::Strcmp(Own->Image,TEXT("Lagoon"))==0)
        {
            for (const FMood& Mood:Depths) if (Hour==Mood.Site) return Mood;
            return *Own;
        }
        for (const FMood& Mood:Hours) if (Hour==Mood.Site && FCString::Strcmp(Mood.Image,Own->Image)!=0) return Mood;
        return *Own;
    }
    // Light plan per level. Key and Air grade the beam and fog sent by the scene. Shade colours
    // the sky fill, Edge the cat rim, Bounce the ground reflection. Key, Shade and Edge stay
    // at or below one, because light colours are stored in eight bits.
    struct FRig { const TCHAR* Site; FLinearColor Key, Shade, Edge, Bounce, Air; float Fill, Rim; };
    static const FRig& Light(const FString& Level)
    {
        using FHue=FLinearColor;
        static const FRig Rigs[]=
        {
            {TEXT("hirnsdorf"),FHue(1.f,.94f,.82f),FHue(.81f,.93f,1.f),FHue(1.f,.84f,.47f),FHue(1.f,.74f,.43f),FHue(.99f,1.f,.97f),.88f,1.06f},
            {TEXT("graz"),FHue(1.f,.89f,.78f),FHue(.69f,.83f,1.f),FHue(.41f,.84f,1.f),FHue(1.f,.68f,.41f),FHue(.95f,1.f,1.1f),.93f,1.17f},
            {TEXT("schloss"),FHue(1.f,.86f,.75f),FHue(.78f,.77f,1.f),FHue(.82f,.72f,1.f),FHue(.93f,.7f,.65f),FHue(.94f,.93f,1.11f),.94f,1.13f},
            {TEXT("weedshop"),FHue(.88f,.72f,1.f),FHue(.54f,.85f,.92f),FHue(.5f,1.f,.73f),FHue(.96f,.49f,.84f),FHue(.83f,.95f,1.12f),.97f,1.29f},
            {TEXT("casa"),FHue(1.f,.96f,.86f),FHue(.76f,.9f,1.f),FHue(1.f,.89f,.64f),FHue(1.f,.83f,.54f),FHue(.93f,1.f,1.f),.86f,1.04f},
            {TEXT("hdorf"),FHue(1.f,.92f,.81f),FHue(.78f,.89f,1.f),FHue(1.f,.84f,.57f),FHue(1.f,.78f,.49f),FHue(1.f,.98f,.97f),.88f,1.08f},
            {TEXT("b54"),FHue(1.f,.94f,.83f),FHue(.77f,.9f,1.f),FHue(1.f,.86f,.58f),FHue(1.f,.79f,.5f),FHue(.97f,.99f,1.f),.88f,1.06f},
            {TEXT("tankstelle"),FHue(1.f,.95f,.86f),FHue(.76f,.89f,1.f),FHue(.94f,.88f,.68f),FHue(1.f,.82f,.6f),FHue(.95f,1.f,1.03f),.88f,1.08f},
            {TEXT("tavern"),FHue(1.f,.92f,.82f),FHue(.74f,.84f,1.f),FHue(.5f,.72f,1.f),FHue(1.f,.66f,.4f),FHue(.92f,.98f,1.1f),.88f,1.f},
            {TEXT("abbey"),FHue(1.f,.91f,.84f),FHue(.78f,.8f,1.f),FHue(.64f,.66f,1.f),FHue(.86f,.72f,.62f),FHue(.94f,.95f,1.1f),.86f,1.1f},
            {TEXT("pirates"),FHue(1.f,.94f,.82f),FHue(.7f,.88f,1.f),FHue(.42f,.82f,1.f),FHue(1.f,.76f,.46f),FHue(.9f,1.f,1.1f),.86f,1.f},
            {TEXT("lounge"),FHue(1.f,.93f,.85f),FHue(.8f,.84f,1.f),FHue(.62f,.7f,1.f),FHue(.9f,.56f,.44f),FHue(.96f,.97f,1.06f),.88f,.9f},
            {TEXT("harbor"),FHue(.98f,.93f,.85f),FHue(.74f,.88f,1.f),FHue(.6f,.82f,1.f),FHue(.92f,.78f,.56f),FHue(.9f,.99f,1.08f),.82f,.85f},
            {TEXT("backyard"),FHue(.97f,.93f,.82f),FHue(.76f,.9f,1.f),FHue(.7f,.88f,1.f),FHue(.62f,.8f,.36f),FHue(.92f,1.f,1.05f),.82f,.8f},
            {TEXT("kitchen"),FHue(.96f,.91f,.83f),FHue(.8f,.9f,1.f),FHue(.7f,.86f,1.f),FHue(.96f,.82f,.66f),FHue(.95f,.99f,1.06f),.8f,.8f},
            {TEXT("bath"),FHue(.95f,.92f,.88f),FHue(.78f,.9f,1.f),FHue(.66f,.9f,1.f),FHue(.8f,.84f,.9f),FHue(.93f,.99f,1.06f),.8f,.8f},
            {TEXT("aquarium"),FHue(.94f,.95f,.86f),FHue(.66f,.92f,1.f),FHue(.44f,.92f,1.f),FHue(.66f,.86f,.7f),FHue(.86f,1.02f,1.08f),.84f,.95f},
            {TEXT("rooftops"),FHue(1.f,.95f,.9f),FHue(.74f,.84f,1.f),FHue(.56f,.72f,1.f),FHue(.7f,.62f,.66f),FHue(.92f,.98f,1.08f),.94f,1.1f},
            {TEXT("market"),FHue(1.f,.93f,.86f),FHue(.76f,.8f,1.f),FHue(1.f,.66f,.46f),FHue(1.f,.62f,.46f),FHue(.96f,.95f,1.08f),.94f,1.f},
            {TEXT("winter"),FHue(1.f,.95f,.9f),FHue(.72f,.9f,1.f),FHue(.56f,.9f,1.f),FHue(.74f,.84f,1.f),FHue(.92f,1.f,1.07f),.92f,1.05f},
            {TEXT("orbit"),FHue(1.f,.95f,.92f),FHue(.78f,.8f,1.f),FHue(.72f,.6f,1.f),FHue(.66f,.62f,.8f),FHue(.95f,.95f,1.08f),.92f,1.15f},
        };
        for (const FRig& Rig:Rigs) if (Level.Contains(Rig.Site)) return Rig;
        return Rigs[0];
    }
    // Calibration per image, on top of the level grade. Fill returns the ambient light that
    // a darker picture takes away. Bend pulls the upper image down towards the roofs.
    // Heading (degrees) turns the night star band to the side opposite the key light.
    // That picture has no painted light source, so it need not follow the key.
    struct FPlate { FLinearColor Tint; float Gain, Flare, Fill; double Bend, Heading; };
    static const FPlate& Develop(const FMood& Mood)
    {
        static const FPlate Sunset{FLinearColor(1.f,1.f,1.f),1.f,1.f,1.f,1.7,0.0};
        static const FPlate Day{FLinearColor(1.f,1.f,1.f),.88f,.6f,1.14f,1.7,0.0};
        static const FPlate Night{FLinearColor(1.2f,.64f,1.12f),.4f,.6f,4.2f,2.2,135.0};
        // Tools/RenderLagoon.py paints with the same bend.
        static const FPlate Lagoon{FLinearColor(1.f,1.f,1.f),.95f,.7f,1.1f,1.7,0.0};
        if (FCString::Strcmp(Mood.Image,TEXT("Night"))==0) return Night;
        if (FCString::Strcmp(Mood.Image,TEXT("Lagoon"))==0) return Lagoon;
        return FCString::Strcmp(Mood.Image,TEXT("Day"))==0 ? Day : Sunset;
    }
}

void AClawStage::BuildSky()
{
    // An even column count puts both fold lines exactly on vertices.
    constexpr int32 Columns=128;
    constexpr int32 Rows=64;
    constexpr double Depth=ClawSky::Skyline-ClawSky::Crop;
    const double Bend=ClawSky::Develop(ClawSky::Find(Venue,Hour)).Bend;
    if (!SkyDome) SkyDome=MakeMesh();
    SkyDome->SetCastShadow(false);
    SkyDome->SetVisibleInRayTracing(false);
    TArray<FVector> P;
    TArray<FVector2D> UV,Lift;
    TArray<int32> I;
    P.Reserve((Columns+1)*(Rows+1));UV.Reserve((Columns+1)*(Rows+1));Lift.Reserve((Columns+1)*(Rows+1));
    I.Reserve(Columns*Rows*6);
    for (int32 Row=0;Row<=Rows;++Row)
    {
        // -1 nadir, 0 horizon, 1 zenith.
        const double Rise=2.0*Row/Rows-1.0;
        const double Pitch=Rise*.5*UE_DOUBLE_PI;
        for (int32 Column=0;Column<=Columns;++Column)
        {
            // 0 is the bright image edge, 1 is opposite. 1..2 folds back inside the crop.
            const double Turn=2.0*Column/Columns;
            const double Fold=FMath::Min(Turn,2.0-Turn);
            // The halves warp in opposite ways, so their clouds differ in place and height.
            // The squared sine vanishes smoothly at both fold lines.
            const double Skew=FMath::Square(FMath::Sin(Fold*UE_DOUBLE_PI))*(Turn<1.0 ? 1.0 : -1.0);
            const double Across=ClawSky::Crop+(1.0-2.0*ClawSky::Crop)*(Fold+.1*Skew);
            // The curve spends most of the image on the low band a player really sees.
            // Both branches meet at the horizon with the same slope.
            const double Curve=Bend*(1.0+.12*Skew);
            const double Down=ClawSky::Crop+Depth*(Rise>0.0 ? FMath::Pow(1.0-Rise,Curve) : 1.0-Curve*Rise);
            const double Yaw=Turn*UE_DOUBLE_PI;
            P.Emplace(ClawSky::Reach*FMath::Cos(Pitch)*FMath::Cos(Yaw),
                      ClawSky::Reach*FMath::Cos(Pitch)*FMath::Sin(Yaw),
                      ClawSky::Reach*FMath::Sin(Pitch));
            UV.Emplace(Across,Down);
            Lift.Emplace(Rise,0.0);
            if (Row<Rows && Column<Columns)
            {
                const int32 J=Row*(Columns+1)+Column;
                const int32 K=J+Columns+1;
                I.Append({J,K,J+1,J+1,K,K+1});
            }
        }
    }
    SkyDome->CreateMeshSection(0,P,I,{},UV,Lift,{}, {},{}, {},false);
}

void AClawStage::DressSky()
{
    const ClawSky::FMood& Mood=ClawSky::Find(Venue,Hour);
    auto* Look=LoadObject<UMaterialInterface>(nullptr,SkyGrade==1 ? TEXT("/Game/Claw/M_SkyLite.M_SkyLite") : TEXT("/Game/Claw/M_Sky.M_Sky"));
    auto* Picture=LoadObject<UTexture>(nullptr,*FString::Printf(TEXT("/Game/Claw/T_%s.T_%s"),Mood.Image,Mood.Image));
    SkyPaint=nullptr;
    if (Look && Picture)
    {
        BuildSky(); // The mapping depends on the image, so every level change refreshes it.
        SkyPaint=UMaterialInstanceDynamic::Create(Look,SkyDome.Get());
    }
    if (SkyPaint)
    {
        SkyPaint->SetTextureParameterValue(TEXT("Panorama"),Picture);
        const ClawSky::FPlate& Plate=ClawSky::Develop(Mood);
        SkyPaint->SetVectorParameterValue(TEXT("Tint"),Mood.Tint*Plate.Tint);
        SkyPaint->SetScalarParameterValue(TEXT("Gain"),Mood.Gain*Plate.Gain);
        SkyPaint->SetScalarParameterValue(TEXT("Flare"),Mood.Flare*Plate.Flare);
        SkyPaint->SetScalarParameterValue(TEXT("Colour"),FCString::Strcmp(Mood.Image,TEXT("Night"))==0 ? .5f : .92f);
        SkyDome->SetMaterial(0,SkyPaint.Get());
    }
    // Without the generated assets the SkyAtmosphere sky shows through as before.
    if (SkyDome) SkyDome->SetVisibility(SkyPaint!=nullptr);
    // The panorama carries its own haze, so height fog must not cover it.
    Haze->SetFogCutoffDistance(SkyPaint ? static_cast<float>(.5*ClawSky::Reach) : 0.f);
}

void AClawStage::PaintSky(const FLinearColor& Fog, const FLinearColor& Beam, const FVector& Eye, bool bLow)
{
    // Assets load once per level or quality change. A missing asset is not retried every frame.
    const int32 Grade=bLow ? 1 : 0;
    const FString Site=Venue+TEXT(" ")+Hour;
    if (SkyGrade!=Grade || SkySite!=Site)
    {
        SkyGrade=Grade;
        SkySite=Site;
        DressSky();
    }
    if (!SkyDome || !SkyPaint) return;
    // The bright image edge follows the key light. The slow sway moves the clouds
    // by at most a tenth of a degree per second and never leaves the sun behind.
    const FVector Sunward=-Sun->GetForwardVector();
    const double Bearing=FMath::RadiansToDegrees(FMath::Atan2(Sunward.Y,Sunward.X));
    const double Sway=9.0*FMath::Sin(GetWorld()->GetTimeSeconds()*.011);
    const ClawSky::FPlate& Plate=ClawSky::Develop(ClawSky::Find(Venue,Hour));
    SkyDome->SetWorldLocationAndRotation(Eye,FRotator(0.0,Bearing+Plate.Heading+Sway,0.0));
    SkyPaint->SetVectorParameterValue(TEXT("Sunward"),FLinearColor(float(Sunward.X),float(Sunward.Y),float(Sunward.Z),0.f));
    SkyPaint->SetVectorParameterValue(TEXT("Mist"),Fog);
    SkyPaint->SetVectorParameterValue(TEXT("Beam"),Beam);
}

void AClawStage::Expect(int32 Steps)
{
    Pace.Due=FMath::Clamp(Pace.Due+Steps,0,8);
}

void AClawStage::ForgetGlide()
{
    Pace=FClawPace();
}

void AClawStage::Glide(float DeltaSeconds)
{
    if (!Camera || Pace.Span<=Pace.Done) return;
    Pace.Advance(DeltaSeconds);
    PlaceGlide();
}

void AClawStage::Settle()
{
    if (!Camera || Pace.Span<=Pace.Done) return;
    Pace.Done=Pace.Span;
    PlaceGlide();
}

// Starts a new stretch from the pose on screen to the scene that just arrived.
void AClawStage::PlanGlide(const FJsonObject& Frame,const FJsonObject& Cam,const FVector& Eye,const FQuat& Look,float Lens,double Reach,float Aspect)
{
    if (!CameraDissolve) CameraDissolve = FSceneViewExtensions::NewExtension<FClawDissolve>(GetWorld());
    CameraDissolve->SetShot(Frame);
    bool bOverview=false;
    double Focus=0.;
    Frame.TryGetBoolField(TEXT("overview"),bOverview);
    Cam.TryGetNumberField(TEXT("focus"),Focus);
    const int32 Mode=(bOverview ? 1 : 0)+(Focus>0. ? 2 : 0);
    const double Share=Pace.Share();
    const FVector EyeNow=FMath::Lerp(Pace.EyeFrom,Pace.EyeTo,Share);
    const FVector SkyNow=FMath::Lerp(Pace.SkyFrom,Pace.SkyTo,Share);
    const FVector FillNow=FMath::Lerp(Pace.FillFrom,Pace.FillTo,Share);
    const FQuat LookNow=FQuat::Slerp(Pace.LookFrom,Pace.LookTo,Share);
    const float LensNow=FMath::Lerp(Pace.LensFrom,Pace.LensTo,static_cast<float>(Share));
    Pace.Extend();
    // Limits per tick. Anything faster is a cut, a snap to a close view or a teleport.
    const double Ticks=FMath::Clamp(Pace.Span/FClawPace::Tick,1.,3.);
    const bool bFast=Pace.IsLeap(EyeNow,Eye,Reach);
    // The engine drops its history on every cut it is told of. Only the first picture of a fast flight may count.
    const FVector Way=(Eye-EyeNow)/Ticks;
    bLeap=bFast && !Pace.GoesOn(Way);
    Pace.Ride=Way;
    const bool bCut=Pace.bCut || Parts.IsEmpty() || Pace.Span<=0. || Mode!=Pace.Mode
        || !FMath::IsNearlyEqual(Aspect,Pace.Aspect,.001f)
        || bFast
        || LookNow.AngularDistance(Look)>FMath::DegreesToRadians(15.)*Ticks
        || FMath::Abs(Lens-LensNow)>8.f*static_cast<float>(Ticks);
    if (bCut) Pace.Span=0.;
    Pace.EyeFrom=EyeNow;Pace.EyeTo=Eye;
    Pace.LookFrom=LookNow;Pace.LookTo=Look;
    Pace.LensFrom=LensNow;Pace.LensTo=Lens;
    Pace.SkyFrom=SkyNow;
    Pace.FillFrom=FillNow;
    Pace.Reach=Reach;
    Pace.Aspect=Aspect;
    Pace.Mode=Mode;
    Pace.bCut=false;
    for (int32 K=Movers.Num()-1;K>=0;--K)
    {
        FClawSlot* Slot=Parts.Find(Movers[K]);
        if (!Slot || !Slot->bGlide || !Slot->Model)
        {
            Movers.RemoveAtSwap(K,EAllowShrinking::No);
            continue;
        }
        Slot->From=ClawScene::Between(Slot->From,Slot->Goal,Share);
        if (!bCut && !Slot->From.Equals(Slot->Goal)) continue;
        Slot->bGlide=false;
        Slot->Model->SetWorldTransform(Slot->Goal);
        Movers.RemoveAtSwap(K,EAllowShrinking::No);
    }
}

// Takes the authoritative pose of one part. Water, terrain, new parts and jumps are placed directly.
void AClawStage::Steer(uint32 Id,FClawSlot& Slot,const FTransform& Goal)
{
    if (Slot.bPlaced && Slot.Goal.Equals(Goal)) return;
    const FTransform Start=Slot.bGlide ? Slot.From : Slot.Goal;
    bool bDirect=!Slot.bPlaced || (Slot.Flags&5u)!=0 || Pace.Span<=Pace.Done;
    if (!bDirect)
    {
        const double Ticks=FMath::Clamp(Pace.Span/FClawPace::Tick,1.,3.);
        const FVector Before=Start.GetScale3D(),After=Goal.GetScale3D();
        // A vanishing or mirrored scale has no usable rotation to blend with.
        bDirect=Before.GetAbsMin()<=1.e-4 || After.GetAbsMin()<=1.e-4 || (Before*After).GetMin()<0.
            || FVector::Dist(Start.GetTranslation(),Goal.GetTranslation())>90.*Ticks
            || Start.GetRotation().AngularDistance(Goal.GetRotation())>FMath::DegreesToRadians(100.);
    }
    Slot.bPlaced=true;
    Slot.Goal=Goal;
    if (bDirect)
    {
        Slot.bGlide=false;
        Slot.Model->SetWorldTransform(Goal);
        return;
    }
    Slot.From=Start;
    if (Slot.bGlide) return;
    Slot.bGlide=true;
    Movers.Add(Id);
}

void AClawStage::PlaceGlide()
{
    const double Share=Pace.Share();
    const bool bThere=Share>=1.;
    Camera->SetActorLocationAndRotation(FMath::Lerp(Pace.EyeFrom,Pace.EyeTo,Share),FQuat::Slerp(Pace.LookFrom,Pace.LookTo,Share));
    Camera->GetCameraComponent()->SetFieldOfView(FMath::Lerp(Pace.LensFrom,Pace.LensTo,static_cast<float>(Share)));
    // The dome and the bounce card belong to the lens and must not step against it.
    if (SkyDome) SkyDome->SetWorldLocation(FMath::Lerp(Pace.SkyFrom,Pace.SkyTo,Share));
    HeroFill->SetWorldLocation(FMath::Lerp(Pace.FillFrom,Pace.FillTo,Share));
    for (const uint32 Id:Movers)
    {
        FClawSlot* Slot=Parts.Find(Id);
        if (!Slot || !Slot->bGlide || !Slot->Model) continue;
        Slot->Model->SetWorldTransform(bThere ? Slot->Goal : ClawScene::Between(Slot->From,Slot->Goal,Share));
        if (bThere) Slot->bGlide=false;
    }
    if (bThere) Movers.Reset();
}

// Finds the cat that carries the shot and returns the point its lights are built around. Most
// views look straight at that cat, but aiming looks past it at a target far away. Without
// this the shooter lost both fill and rim light, and they pulsed with the depth of the aim.
FVector AClawStage::LeadHero(const FJsonObject& Frame,const FVector& Eye,const FVector& Aim,float Width,double Focus,double Seconds)
{
    const FVector Ahead=Aim.GetSafeNormal(UE_SMALL_NUMBER,FVector::ForwardVector);
    FVector Goal=Eye+Ahead*FMath::Clamp(Focus>0. ? 2.*Focus : Aim.Size(),70.,900.);
    int32 Lead=INDEX_NONE;
    const TArray<TSharedPtr<FJsonValue>>* Cats=nullptr;
    // A portrait already looks at its cat.
    if (Focus<=0. && Frame.TryGetArrayField(TEXT("cats"),Cats) && Cats)
    {
        constexpr double Near=120.;
        const double Cone=1.1*FMath::Tan(.5*FMath::DegreesToRadians(static_cast<double>(Width)));
        const FVector Target=Eye+Aim;
        double Least=UE_BIG_NUMBER;
        int32 Active=INDEX_NONE;
        Frame.TryGetNumberField(TEXT("active"),Active);
        for (const TSharedPtr<FJsonValue>& Item:*Cats)
        {
            const TSharedPtr<FJsonObject>* Cat=nullptr;
            if (!Item.IsValid() || !Item->TryGetObject(Cat) || !Cat || !Cat->IsValid()) continue;
            bool bAlive=true;
            int32 Id=INDEX_NONE;
            double X=0.,Y=0.,Z=0.;
            (*Cat)->TryGetBoolField(TEXT("alive"),bAlive);
            if (!bAlive || !(*Cat)->TryGetNumberField(TEXT("id"),Id) || !(*Cat)->TryGetNumberField(TEXT("x"),X)
                || !(*Cat)->TryGetNumberField(TEXT("y"),Y) || !(*Cat)->TryGetNumberField(TEXT("z"),Z)) continue;
            // Simulation units with Y up. The middle of a cat lies six of them above its feet.
            const FVector Heart(2.*X,2.*Z,2.*Y+12.);
            const FVector Offset=Heart-Eye;
            const double Depth=FVector::DotProduct(Offset,Ahead);
            if (Depth<40. || Depth>900. || (Offset-Ahead*Depth).Size()>Cone*Depth+20.) continue;
            // First a cat that the director looks at, then the active one anywhere in the picture.
            const bool bTurn=Id==Active;
            const double Miss=FVector::Dist(Heart,Target);
            if (!bTurn && Miss>=Near) continue;
            const double Rank=bTurn ? (Miss<Near ? -1. : Near) : Miss;
            if (Rank>=Least) continue;
            Least=Rank;
            Lead=Id;
            Goal=Heart;
        }
    }
    // A handover between two subjects wanders across. A camera cut takes the new light at once.
    if (!HeroLead.bSet || FVector::Dist(Eye,HeroLead.Eye)>FMath::Max(1.,7200.*Seconds)) HeroLead.Slip=FVector::ZeroVector;
    else if (Lead!=HeroLead.Id) HeroLead.Slip=HeroLead.Spot-Goal;
    HeroLead.Slip*=FMath::Exp(-7.*Seconds);
    HeroLead.Spot=Goal+HeroLead.Slip;
    HeroLead.Eye=Eye;
    HeroLead.Id=Lead;
    HeroLead.bSet=true;
    return HeroLead.Spot;
}

bool AClawStage::Show(const TSharedPtr<FJsonObject>& Frame, const FString& Cache, float Aspect)
{
    if (bMeterLoads) LoadMeter=FClawLoadMeter();
    // PlayerTick may deliver the entire level before the first actor tick. In that case still
    // submit the invisible material draws over the next few frames. The flash belongs exclusively
    // to the live scene from this point on. No waiting or extra frame before the first input.
    if (!bSceneReady)
    {
        bSceneReady=true;
        Flash->SetIntensity(0.f);
        // Its wide reach must not touch this scene. The next Tick() lights it again as a ball on the lens.
        if (WarmLamp) WarmLamp->SetIntensity(0.f);
    }
    using namespace ClawScene;
    // PlanGlide() uses up the announced steps, so note the simulated time first.
    const double Elapsed=Pace.Due*FClawPace::Tick;
    const auto& Cam=Frame->GetObjectField(TEXT("camera"));
    const FVector Pos=Read(Cam->GetArrayField(TEXT("pos")),2);
    const FVector Aim=Read(Cam->GetArrayField(TEXT("target")),2)-Pos;
    const FVector Up=Read(Cam->GetArrayField(TEXT("up")));
    const FRotator Facing=FRotationMatrix::MakeFromXZ(Aim,Up).Rotator();
    const double Vertical=Cam->GetNumberField(TEXT("fov"));
    const float Horizontal=static_cast<float>(FMath::RadiansToDegrees(2.*FMath::Atan(FMath::Tan(.5*Vertical)*Aspect)));
    PlanGlide(*Frame,*Cam,Pos,Facing.Quaternion(),Horizontal,Aim.Size(),Aspect);
    // Everything below is computed for the authoritative view. Glide() then puts the shown one back.
    Camera->SetActorLocationAndRotation(Pos,Facing);
    Camera->GetCameraComponent()->SetFieldOfView(Horizontal);
    const FVector KeyAxis=Read(Frame->GetArrayField(TEXT("sun"))).GetSafeNormal();
    Sun->SetWorldRotation((-KeyAxis).Rotation());
    FString Grade;
    Frame->TryGetStringField(TEXT("quality"),Grade);
    const bool bLow=Grade==TEXT("low");
    double Focus=0.;
    Cam->TryGetNumberField(TEXT("focus"),Focus);
    const bool bShallow=Focus>0. && !bLow;
    auto& Post=Camera->GetCameraComponent()->PostProcessSettings;
    Post.bOverride_AmbientOcclusionIntensity=!bLow;
    Post.bOverride_DepthOfFieldFocalDistance=bShallow;
    Post.bOverride_DepthOfFieldFstop=bShallow;
    Post.bOverride_DepthOfFieldSensorWidth=bShallow;
    if (bShallow)
    {
        Post.DepthOfFieldFocalDistance=float(2.*Focus);
        Post.DepthOfFieldFstop=2.f;
        Post.DepthOfFieldSensorWidth=24.576f;
    }
    FString Site;
    if (Frame->TryGetStringField(TEXT("level"),Site) && !Site.IsEmpty() && Site!=Venue)
    {
        Venue=Site;
        Mist.A=-1.f; // Never matches a real fog, so haze and bounce are refreshed below.
        const auto& Palette=ClawScene::PaintFor(Site);
        MapInlay=Palette.Strength>0.f ? LoadObject<UTexture>(nullptr,
            *FString::Printf(TEXT("/Game/Claw/T_Inlay_%s.T_Inlay_%s"),Palette.Site,Palette.Site)) : nullptr;
        Haze->SetStartDistance(Palette.Start*Palette.Span);
        Haze->SetFogDensity(Palette.Fog);
        Sun->SetLightSourceAngle(Palette.Fade);
        for (auto& Pair:Parts)
        {
            if ((Pair.Value.Flags&1) && Pair.Value.Paint) ClawScene::Pour(Site,*Pair.Value.Paint);
            if (!(Pair.Value.Flags&4)) continue;
            if (Pair.Value.Look==Ground.Get()) Dress(Pair.Value.Paint);
            if (Pair.Value.Look==Ground.Get() || Pair.Value.Look==GroundLite.Get()) DressMap(Pair.Value.Paint);
        }
    }
    Hour.Reset();
    Frame->TryGetStringField(TEXT("hour"),Hour);
    LightDistrict(bLow);
    const ClawSky::FRig& Rig=ClawSky::Light(Venue);
    const FLinearColor Beam=Hue(Frame->GetArrayField(TEXT("light")))*Rig.Key;
    const FLinearColor Fog=Hue(Frame->GetArrayField(TEXT("fog")))*Rig.Air;
    const float BeamPeak=FMath::Max3(Beam.R,Beam.G,Beam.B);
    const float FogPeak=FMath::Max3(Fog.R,Fog.G,Fog.B);
    Sun->SetLightColor(BeamPeak>.001f ? Beam*(1.f/BeamPeak) : FLinearColor::White);
    Sun->SetIntensity(5.f*FMath::Clamp(BeamPeak,.34f,1.4f));
    // Dark skies carry less light, so dusk and night get a stronger sky fill.
    const float Gloom=1.f-FMath::Clamp(FogPeak*1.8f,0.f,1.f);
    {
        const FVector Star=LeadHero(*Frame,Pos,Aim,Horizontal,Focus,Elapsed);
        // Low draws one small cascade. Over the default distance a cat covers about one texel
        // of it, so its shadow vanishes. Play views get a tight cascade, which also leaves out
        // far casters. Views of the whole map get a wide one. The gap between both limits
        // keeps a slow zoom from switching back and forth, because each switch renews the light.
        bWideShadow=HeroLead.Id==INDEX_NONE && Focus<=0. && Aim.Size()>(bWideShadow ? 1400. : 1800.);
        Sun->SetDynamicShadowDistanceMovableLight(!bLow ? GetDefault<UDirectionalLightComponent>()->DynamicShadowDistanceMovableLight
            : bWideShadow ? 12000.f : 3600.f);
        // The bounce card sits above the lens on the side away from the sun. It
        // grows for backlit faces and fades out for wide overview shots.
        const FVector Ahead=Camera->GetActorForwardVector();
        const FVector Right=Camera->GetActorRightVector();
        const double Subject=FMath::Clamp(FVector::DotProduct(Star-Pos,Ahead),70.,900.);
        const double Throw=FMath::Min(Subject,260.);
        const double Contra=FMath::Clamp(FVector::DotProduct(Ahead,KeyAxis)+.35,0.,1.);
        const double Lateral=-FMath::Clamp(2.*FVector::DotProduct(Right,KeyAxis),-1.,1.);
        const double Presence=1.-FMath::SmoothStep(320.,800.,Subject);
        const FLinearColor Warmth=BeamPeak>.001f ? Beam*(1.f/BeamPeak) : FLinearColor::White;
        const FLinearColor Coolness=FogPeak>.001f ? Fog*(1.f/FogPeak) : FLinearColor::White;
        HeroFill->SetWorldLocation(Pos+Ahead*(.2*Throw)+Right*(.34*Lateral*Throw)+Camera->GetActorUpVector()*(.3*Throw));
        const float FillReach=static_cast<float>(170.+1.1*Throw);
        if (HeroFill->AttenuationRadius!=FillReach)
        {
            // A shadowless radius change alone skips the light change set. The transform update queues it.
            HeroFill->SetAttenuationRadius(FillReach);
            HeroFill->MarkRenderTransformDirty();
        }
        HeroFill->SetLightColor(Rig.Shade*.5f+FLinearColor::White*.22f+Warmth*.2f+Coolness*.08f);
        // Low has neither rim nor bounced light, so the card does a little more there.
        HeroFill->SetIntensity(static_cast<float>((.52+.98*Contra)*Presence)*FMath::Lerp(1.f,.85f,Gloom)*(bLow ? 1.15f : 1.f));
        if (HeroRim) HeroRim->SetVisibility(!bLow);
        if (HeroRim && !bLow)
        {
            // Behind, above and on the shadow side of the subject. The level heading keeps it
            // above ground in steep views. A backlit cat already has the sun as its rim.
            const FVector Behind=FVector(Ahead.X,Ahead.Y,0.).GetSafeNormal(UE_SMALL_NUMBER,Camera->GetActorUpVector());
            const double Gap=FMath::Clamp(.45*Subject,60.,170.);
            const double Nearness=1.-FMath::SmoothStep(480.,900.,Subject);
            HeroRim->SetWorldLocation(Star+Behind*(.9*Gap)+Right*(.55*Lateral*Gap)+FVector(0.,0.,.7*Gap));
            HeroRim->SetLightColor(Rig.Edge);
            HeroRim->SetIntensity(static_cast<float>((2.6-1.3*Contra)*Nearness)*Rig.Rim*FMath::Lerp(1.f,.62f,Gloom));
        }
    }
    const bool bMist=!Mist.Equals(Fog,.002f);
    if (bMist)
    {
        Mist=Fog;
        Haze->SetFogInscatteringColor(Fog);
        Haze->SetDirectionalInscatteringColor(Beam*.24f);
        const FLinearColor Tone=FogPeak>.001f ? Fog*(1.f/FogPeak) : FLinearColor::White;
        Air->SetSkyLuminanceFactor((FLinearColor::White*.3f+Tone*.7f)*FMath::Clamp(FogPeak*1.6f,.4f,1.1f));
        if (auto* Sky=FindComponentByClass<USkyLightComponent>()) Sky->SetLowerHemisphereColor(Fog*.04f+Beam*Rig.Bounce*.1f);
    }
    // Every frame: the dome follows the camera, the sun and the current level.
    PaintSky(Fog,Beam,Pos,bLow);
    // The cool, lower fill lets the key model the forms. Low has less bounce and keeps more of it.
    // Written once with every factor, so a resting level sends no light update at all.
    const float SkyShare=(SkyDome && SkyPaint) ? ClawSky::Develop(ClawSky::Find(Venue,Hour)).Fill : 1.f;
    SkyFill->SetLightColor(Rig.Shade);
    SkyFill->SetIntensity(FMath::Lerp(2.3f,3.1f,Gloom)*Rig.Fill*(bLow ? 1.12f : 1.f)*SkyShare);
    if (SkyDome) Pace.SkyTo=SkyDome->GetComponentLocation();
    Pace.FillTo=HeroFill->GetComponentLocation();
    // The flash light follows the live bursts, see DrawPyro at the end of this function.

    // A few permanent meshes arrive inline to avoid blocking on their first frame.
    // Keep only file-backed entries. Dynamic trails, debris and ground stay transient.
    TArray<uint32,TInlineAllocator<16>> Reusable;
    const TArray<TSharedPtr<FJsonValue>>* Backed=nullptr;
    if (Frame->TryGetArrayField(TEXT("reusable"),Backed) && Backed)
        for (const auto& Value:*Backed) Reusable.Add(static_cast<uint32>(Value->AsNumber()));
    TSet<uint32> Changed, Updated;
    for (const auto& Item:Frame->GetArrayField(TEXT("assets"))) Changed.Add(static_cast<uint32>(Item->AsNumber()));
    if (!Shelf) Shelf=MakeShared<FClawShelf>();
    for (const uint32 Key:Changed) Shelf->Drop(Key);
    // What changes while it is out of the picture would come back in its old shape.
    if (!Changed.IsEmpty())
    {
        TArray<uint32,TInlineAllocator<16>> Stale;
        for (const auto& Pair:Parked) if (Changed.Contains(Pair.Value.Key)) Stale.Add(Pair.Key);
        for (const uint32 Id:Stale)
        {
            Parked.FindChecked(Id).bIntact=false;
            Evict(Id);
        }
    }
    TArray<uint8> Bytes;
    const FString Moves=Frame->GetStringField(TEXT("instances"));
    if (!Moves.IsEmpty() && (!FBase64::Decode(Moves,Bytes) || Bytes.Num()%sizeof(FRecord))) return false;
    auto Stash=[&](FClawSlot& Part)
    {
        if (!Part.Model || !Part.bIntact || Changed.Contains(Part.Key)) return;
        if (FProcMeshSection* Skin=Part.Model->GetProcMeshSection(0)) Shelf->Store(Part.Key,Part.bTissue,*Skin);
    };
    auto Borrow=[&](FClawSlot& Part)
    {
        if (Shelf->Fetch(Part.Key,Part.bTissue,*Part.Model)) return true;
        const bool bFresh=Changed.Contains(Part.Key);
        for (const auto& Pair:Parts)
        {
            const FClawSlot& Twin=Pair.Value;
            if (Twin.Key!=Part.Key || !Twin.bIntact || !Twin.Model || Twin.Model==Part.Model || Twin.bTissue!=Part.bTissue) continue;
            if (bFresh && !Updated.Contains(Pair.Key)) continue;
            const FProcMeshSection* Skin=Twin.Model->GetProcMeshSection(0);
            if (!Skin || Skin->ProcVertexBuffer.IsEmpty()) continue;
            Part.Model->SetProcMeshSection(0,*Skin);
            return true;
        }
        return false;
    };
    auto Reload=[&](FClawSlot& Part,bool bSwap)
    {
        const FString Name=FString::Printf(TEXT("%u"), Part.Key);
        FString Encoded;
        Frame->GetObjectField(TEXT("inline"))->TryGetStringField(Name,Encoded);
        const bool bReusable=(Encoded.IsEmpty() || Reusable.Contains(Part.Key)) && (Part.Flags&5u)==0;
        Part.bIntact=false;
        if (BillSlip && BillSlip->GetAttachParent()==Part.Model) BillSkin=0;
        Part.bTissue=(Part.Flags & TissueBit)!=0;
        const bool bBorrowed=bSwap && bReusable && Borrow(Part);
        if (bMeterLoads) LoadMeter.Aim(Part.Key,Changed.Contains(Part.Key));
        if (!bBorrowed && !LoadGeometry(Part.Model,Cache / (Name+TEXT(".ctm")), Encoded, (Part.Flags & 4)!=0, Part.bTissue)) return false;
        Part.bIntact=bReusable;
        return true;
    };
    for (int32 K=0;K<Bytes.Num();K+=sizeof(FRecord))
    {
        FRecord R;
        FMemory::Memcpy(&R,Bytes.GetData()+K,sizeof(R));
        if (!R.Key)
        {
            FClawSlot Old;
            if (Parts.RemoveAndCopyValue(R.Id,Old)
                && (!ClawParking::CanKeep(Old.Flags,Old.Key,Changed) || !Park(R.Id,Old)))
            {
                Stash(Old);
                Raze(Old);
            }
            continue;
        }
        if (!Parked.IsEmpty() && !Parts.Contains(R.Id)) Unpark(R.Id);
        FClawSlot& Slot=Parts.FindOrAdd(R.Id);
        if (!Slot.Model) Slot.Model=MakeMesh();
        const bool bSwap=Slot.Key!=R.Key;
        if (bSwap || Changed.Contains(R.Key))
        {
            if (bSwap) Stash(Slot);
            Slot.Key=R.Key;Slot.Flags=R.Flags;
            if (!Reload(Slot,bSwap)) return false;
            Updated.Add(R.Id);
        }
        // Keep large fixed scenery resident across camera cuts. In particular,
        // revealing the fourth side needs no disk read or conversion in Show().
        if ((Slot.Flags|R.Flags)&HiddenSetBit || bSwap)
            Slot.Model->SetHiddenInGame((R.Flags&HiddenSetBit)!=0);
        Slot.Flags=R.Flags;
        const FLinearColor Tint(R.Tint[0],R.Tint[1],R.Tint[2],R.Tint[3]);
        UMaterialInterface* Look=((R.Flags&8) && !bLow) ? Fur.Get() : Solid.Get();
        // Region bits without the fur bit mark the eye and pupil meshes.
        if (!bLow && (R.Flags&8) && !(R.Flags&16) && (R.Flags&96)) Look=Iris.Get();
        if (R.Flags&1) Look=bLow ? OceanLite.Get() : Ocean.Get();
        else if (Tint.A<.995f) Look=Surface.Get();
        else if (R.Flags&4) Look=bLow ? GroundLite.Get() : Ground.Get();
        // Bits 8..11 hold the finish picked by Scene.cjs. Only opaque nodes on the plain material qualify.
        const uint32 Craft=(R.Flags>>8)&15u;
        if (Craft && !bLow && Tint.A>=.995f && Look==Solid.Get()) Look=Atelier.Get();
        // Bits 12..14 mark cat accessories: 1 fabric, 2 bell, 3 eyewear, 4 crown. Fibre surfaces never qualify.
        const uint32 Wear=(R.Flags>>12)&7u;
        if (Wear && !bLow && Tint.A>=.995f && (R.Flags&24u)==8u && Look==Fur.Get()) Look=Atelier.Get();
        // Everything else that is opaque carries stains, streaks and dust. Low keeps the plain paint.
        if (!bLow && Look==Solid.Get()) Look=Weathered.Get();
        if (!Slot.Paint || Slot.Look!=Look)
        {
            Slot.Look=Look;
            Slot.Paint=UMaterialInstanceDynamic::Create(Look,Slot.Model);
            Slot.Model->SetMaterial(0,Slot.Paint);
            Slot.Tint=FLinearColor::Transparent;
            Slot.Glow=-1.f;
            Slot.Tide=-1.e30f;
            Slot.Rain=Slot.Snow=0.f;
            // A fresh instance starts at the neutral zero defaults of M_Coat.
            for (float& Value:Slot.Face) Value=0.f;
            Slot.Wear=0.f;
            Slot.bCoat=false;
            if (R.Flags&1)
            {
                Slot.Paint->SetVectorParameterValue(TEXT("Horizon"),Mist);
                ClawScene::Pour(Venue,*Slot.Paint);
                CoastStep=INDEX_NONE; // New water means a new stage: chart the whole coast at once.
            }
            if ((R.Flags&4) && Look==Ground.Get()) Dress(Slot.Paint);
            if ((R.Flags&4) && (Look==Ground.Get() || Look==GroundLite.Get())) DressMap(Slot.Paint);
        }
        if ((R.Flags&8) && !Slot.bCoat)
        {
            Slot.bCoat=true;
            Slot.Paint->SetScalarParameterValue(TEXT("Coat"),1.f);
            Slot.Paint->SetScalarParameterValue(TEXT("Nap"),(R.Flags&16) ? 1.f : .25f);
        }
        Slot.Model->SetCastShadow((R.Flags&2)!=0 && (R.Flags&1)==0);
        // Channel 1 receives the edge light. The call returns early when nothing changes.
        const bool bLocation=!bLow && (R.Flags&8)==0 && !Wear && ((R.Flags&5u)!=0 || Craft>=6u);
        Slot.Model->SetLightingChannels(true,!bLow && (R.Flags&8)!=0,bLocation);
        if (Slot.Tint!=Tint)
        {
            Slot.Tint=Tint;
            Slot.Paint->SetVectorParameterValue(TEXT("Tint"),Tint);
            Slot.Paint->SetScalarParameterValue(TEXT("Opacity"),Tint.A);
        }
        // Glow is negative only on a fresh instance, so the finish is written once.
        if (Slot.Glow<0.f && (Craft || Wear) && Look==Atelier.Get())
        {
            static const TCHAR* const Knobs[7]={TEXT("Wood"),TEXT("Metal"),TEXT("Glaze"),TEXT("Glass"),TEXT("Cloth"),TEXT("Weave"),TEXT("Gem")};
            static constexpr float Recipes[][7]={
                {0.f,0.f,.5f,0.f,0.f},    // unused
                {.6f,1.f,.75f,0.f,0.f},   // 1 armoury: enamel, brass, gunmetal
                {0.f,.6f,.1f,0.f,1.f},    // 2 yarn and plush
                {1.f,.8f,.3f,0.f,0.f},    // 3 wooden gear
                {.2f,.9f,.9f,.6f,0.f},    // 4 crystal and ceramic
                {0.f,.5f,.8f,0.f,0.f},    // 5 fish and vegetables
                {1.f,1.f,.35f,0.f,0.f},   // 6 barrel
                {.7f,.5f,.85f,0.f,0.f},   // 7 stein
                {0.f,.8f,.9f,1.f,0.f},    // 8 bottle
                // Cat accessories. Fabric has no Metal, so a yellow team scarf never turns to brass.
                {0.f,0.f,.1f,0.f,1.f,1.f,0.f},    // 9 scarf and jacket
                {0.f,1.f,.8f,0.f,0.f,0.f,0.f},    // 10 bell
                {0.f,1.f,.8f,0.f,0.f,0.f,.6f},    // 11 eyewear
                {0.f,1.f,.8f,0.f,.5f,.5f,1.f},    // 12 crown
                // Foreground props, Craft 9 to 15. Only metal and optics set Metal, so yellow food or cloth never turns to brass.
                {0.f,0.f,.95f,0.f,0.f,0.f,0.f},   // 13 glazed ceramic
                {0.f,1.f,.8f,0.f,0.f,0.f,.25f},   // 14 metal, with a little Gem to polish thin pale wires
                {0.f,0.f,.7f,0.f,0.f,0.f,0.f},    // 15 food and paint glaze
                {0.f,0.f,.15f,0.f,1.f,.7f,0.f},   // 16 stitched fabric
                {0.f,.8f,.9f,.7f,0.f,0.f,.5f},    // 17 optics
                {1.f,0.f,.35f,0.f,0.f,0.f,0.f},   // 18 timber
                {.2f,0.f,.15f,0.f,0.f,0.f,0.f}};  // 19 dry and porous, with a trace of grain
            static_assert(sizeof(Recipes)/sizeof(Recipes[0])==20,"Craft 15 must select the last recipe");
            const uint32 Row=Wear ? (Wear<5u ? 8u+Wear : 0u) : (Craft<9u ? Craft : 4u+Craft);
            for (int32 Knob=0;Knob<7;++Knob) Slot.Paint->SetScalarParameterValue(Knobs[Knob],Recipes[Row][Knob]);
            const bool bProp=Craft>=6u;
            // Props may be scaled by their node. Weapons pop in from zero scale, so give them a fixed density.
            const float Density=bProp ? static_cast<float>(FMath::Clamp(Pose(R.M).GetScale3D().GetAbsMax(),.1,60.)) : Wear ? 1.f : 1.8f;
            Slot.Paint->SetScalarParameterValue(TEXT("Density"),Density);
            // Timber props (14) lie flat, so their grain runs level instead of upright.
            Slot.Paint->SetScalarParameterValue(TEXT("Axis"),((bProp && Craft!=14u) || Wear) ? 0.f : 1.f);
        }
        // Nodes may scale their model. The marks keep their size in the world.
        if (Slot.Glow<0.f && Look==Weathered.Get() && Look!=Solid.Get())
            Slot.Paint->SetScalarParameterValue(TEXT("Density"),static_cast<float>(FMath::Clamp(Pose(R.M).GetScale3D().GetAbsMax(),.1,60.)));
        if (Slot.Glow!=R.Glow)
        {
            Slot.Glow=R.Glow;
            Slot.Paint->SetScalarParameterValue(TEXT("Glow"),R.Glow);
        }
        Steer(R.Id,Slot,Pose(R.M));
    }
    TrimParked();
    if (!bLow) PoseFaces(*Frame);
    GroomCats(Pos,Vertical,bLow ? 0. : Grade==TEXT("medium") ? .4 : Grade==TEXT("high") ? .7 : 1.,bShallow);
    if (!bLow) StainCoats(*Frame);
    // Low portraits have no depth of field, so ask for the focus itself.
    FindCrews(*Frame,Pos,Focus>0.);
    PinBill(*Frame);
    if (bMist)
    {
        for (auto& Pair:Parts)
            if ((Pair.Value.Flags&1) && Pair.Value.Paint) Pair.Value.Paint->SetVectorParameterValue(TEXT("Horizon"),Mist);
    }
    // Fibres must catch the same edge light as the coat below them.
    for (auto& Pair:Parts) if (Pair.Value.Fuzz) Pair.Value.Fuzz->SetLightingChannels(true,true,false);
    TendSea(KeyAxis,Beam);
    WetGround(*Frame);
    TendHinterland(bLow ? 0 : Grade==TEXT("medium") ? 1 : Grade==TEXT("high") ? 2 : 3);
    // Craters change the vertex buffer but not the tile's world transform.
    if (!Changed.IsEmpty()) for (auto& Pair:Parts)
        if (!Updated.Contains(Pair.Key) && Changed.Contains(Pair.Value.Key) && !Reload(Pair.Value,false)) return false;
    TendTurf(!bLow && Grade!=TEXT("medium") && Grade!=TEXT("high"),Changed);
    return DrawPyro(*Frame) && DrawSparks(Frame->GetStringField(TEXT("particles")));
}

// "Die Zeche": a paper receipt on the back of the cat that owes the bill. Ordinary depth tested
// geometry on the torso: no light, no shadow, nothing
// through terrain. Tools/TavernRead70.test.cjs holds the real coats and jackets against the seat.
namespace ClawTab
{
    // Unreal units in torso space, X forward and Z up from the joint. The slip starts behind the
    // brooch, lies over the tip of the kerchief and ends above the root of the tail. Between the
    // flank badges there is only room for a narrow one.
    constexpr double LeanX=-.585,LeanZ=.811,CrownX=-7.,CrownZ=20.;
    constexpr double Half=4.6,Long=11.7,Tooth=1.3,Rim=.5;
    // Air above the coat, and the farthest that a long one may lift the slip off its seat.
    constexpr double Air=1.6,Most=5.7;
    constexpr int32 Teeth=5;
    const FColor Paper(255,246,220),Shade(186,174,146),Print(9,13,30),Total(178,28,42);

    struct FSlip
    {
        FVector Out=FVector(LeanX,0.,LeanZ).GetSafeNormal();
        FVector Down=FVector(-LeanZ,0.,LeanX).GetSafeNormal();
        FVector Crown=FVector(CrownX,0.,CrownZ);
        TArray<FVector> P,N;
        TArray<FColor> C;
        TArray<int32> I;

        // Across runs to the right for a reader behind the cat, Along from the neck to the tail.
        FVector At(double Across,double Along,double Height) const
        {
            return Crown+FVector(0.,Across,0.)+Down*Along+Out*Height;
        }
        // Winds each triangle like LoadGeometry(), with its front towards Face.
        void Add(const FVector& A,FVector B,FVector D,const FVector& Face,const FColor& Dye)
        {
            if ((FVector::CrossProduct(D-A,B-A)|Face)<0.) Swap(B,D);
            for (const FVector& Point:{A,B,D})
            {
                I.Add(P.Num());
                P.Add(Point);N.Add(Face);C.Add(Dye);
            }
        }
        void Box(double Left,double Right,double Top,double Bottom,double Height,const FVector& Face,const FColor& Dye)
        {
            const FVector A=At(Left,Top,Height),B=At(Right,Top,Height),D=At(Right,Bottom,Height),E=At(Left,Bottom,Height);
            Add(A,B,D,Face,Dye);
            Add(A,D,E,Face,Dye);
        }
        // A sheet with a torn lower edge.
        void Sheet(double Wide,double Top,double Bottom,double Height,const FVector& Face,const FColor& Dye)
        {
            const double Base=Bottom-Tooth,Step=2.*Wide/Teeth;
            Box(-Wide,Wide,Top,Base,Height,Face,Dye);
            for (int32 K=0;K<Teeth;++K)
                Add(At(-Wide+K*Step,Base,Height),At(-Wide+(K+1)*Step,Base,Height),At(-Wide+(K+.5)*Step,Bottom,Height),Face,Dye);
        }
        // Block figures, so the sum needs neither a font nor a texture.
        void Figure(int32 Digit,double Left,double Top,double Height)
        {
            // Bars from the lowest bit on: top, upper left, upper right, middle, lower left, lower right, bottom.
            static constexpr uint8 Bars[10]={0x77,0x24,0x5d,0x6d,0x2e,0x6b,0x7b,0x25,0x7f,0x6f};
            constexpr double Wide=2.6,Tall=3.6,Pen=.7;
            const uint8 Lit=Bars[FMath::Clamp(Digit,0,9)];
            const double Right=Left+Wide,Bottom=Top+Tall,Middle=Top+.5*(Tall-Pen);
            if (Lit&1) Box(Left,Right,Top,Top+Pen,Height,Out,Total);
            if (Lit&2) Box(Left,Left+Pen,Top,Middle+Pen,Height,Out,Total);
            if (Lit&4) Box(Right-Pen,Right,Top,Middle+Pen,Height,Out,Total);
            if (Lit&8) Box(Left,Right,Middle,Middle+Pen,Height,Out,Total);
            if (Lit&16) Box(Left,Left+Pen,Middle,Bottom,Height,Out,Total);
            if (Lit&32) Box(Right-Pen,Right,Middle,Bottom,Height,Out,Total);
            if (Lit&64) Box(Left,Right,Bottom-Pen,Bottom,Height,Out,Total);
        }
        void Write(int32 Amount,double Lift)
        {
            // The dark rim keeps the paper apart from white fur. From below the slip shows its reverse.
            Sheet(Half+Rim,-Rim,Long+Rim,Lift-.25,Out,Print);
            Sheet(Half+Rim,-Rim,Long+Rim,Lift-.3,-Out,Shade);
            Sheet(Half,0.,Long,Lift,Out,Paper);
            const double Ink=Lift+.2;
            Box(-3.,3.,.9,1.8,Ink,Out,Print);
            Box(-3.6,.8,2.9,3.4,Ink,Out,Print);
            Box(2.,3.6,2.9,3.4,Ink,Out,Print);
            Box(-3.6,-.2,4.2,4.7,Ink,Out,Print);
            Box(2.,3.6,4.2,4.7,Ink,Out,Print);
            Box(-3.6,3.6,5.5,5.8,Ink,Out,Print);
            const int32 Sum=FMath::Clamp(Amount,0,99);
            if (Sum<10) {Figure(Sum,-1.3,6.5,Ink);return;}
            Figure(Sum/10,-3.05,6.5,Ink);
            Figure(Sum%10,.45,6.5,Ink);
        }
        // How far the slip has to leave its seat for the coat below it. Jackets are parts of their
        // own and always fit under the seat.
        double Rest(const TArray<FProcMeshVertex>& V) const
        {
            double Far=0.;
            for (const FProcMeshVertex& Point:V)
            {
                const FVector Off=Point.Position-Crown;
                const double Along=Off|Down;
                if (FMath::Abs(Off.Y)<=Half+Rim && Along>=-Rim && Along<=Long+Rim) Far=FMath::Max(Far,(Off|Out)+Air);
            }
            return FMath::Min(Far,Most);
        }
    };
}

void AClawStage::DropBill()
{
    if (BillSlip) BillSlip->DestroyComponent();
    BillSlip=nullptr;
    BillSkin=0;
}

void AClawStage::PinBill(const FJsonObject& Frame)
{
    const TSharedPtr<FJsonObject>* Bill=nullptr;
    const FClawSlot* Wearer=nullptr;
    int32 Debtor=INDEX_NONE,Amount=0;
    bool bSeen=false;
    if (Solid && Frame.TryGetObjectField(TEXT("bill"),Bill) && Bill && Bill->IsValid()
        && (*Bill)->TryGetBoolField(TEXT("seen"),bSeen) && bSeen
        && (*Bill)->TryGetNumberField(TEXT("owner"),Debtor) && (*Bill)->TryGetNumberField(TEXT("amount"),Amount))
    {
        // FindCrews() has just decided whether this torso is alive, opaque and outside its box.
        for (const auto& Pair:Parts)
        {
            const FClawSlot& Slot=Pair.Value;
            if (Slot.Crew!=Debtor || !Slot.Model || !Slot.bBack) continue;
            Wearer=&Slot;
            break;
        }
    }
    const FProcMeshSection* Skin=Wearer ? Wearer->Model->GetProcMeshSection(0) : nullptr;
    if (!Skin)
    {
        if (BillSlip) BillSlip->SetVisibility(false);
        return;
    }
    if (!BillSlip)
    {
        BillSlip=MakeMesh();
        BillSlip->SetCastShadow(false);
        BillSlip->SetVisibleInRayTracing(false);
        BillPaper=UMaterialInstanceDynamic::Create(Solid,this);
        BillPaper->SetVectorParameterValue(TEXT("Tint"),FLinearColor::White);
        BillPaper->SetScalarParameterValue(TEXT("Opacity"),1.f);
        BillPaper->SetScalarParameterValue(TEXT("Glow"),.08f);
    }
    if (BillSlip->GetAttachParent()!=Wearer->Model)
    {
        BillSlip->AttachToComponent(Wearer->Model,FAttachmentTransformRules::SnapToTargetIncludingScale);
        BillSkin=0;
    }
    if (BillSkin!=Wearer->Key || BillAmount!=Amount)
    {
        ClawTab::FSlip Slip;
        Slip.Write(Amount,Slip.Rest(Skin->ProcVertexBuffer));
        TArray<FVector2D> UV;
        UV.Reserve(Slip.P.Num());
        for (const FVector& Point:Slip.P) UV.Emplace(Point.X/200.,Point.Y/200.);
        BillSlip->CreateMeshSection(0,Slip.P,Slip.I,Slip.N,UV,{}, {}, {},Slip.C,{},false);
        BillSlip->SetMaterial(0,BillPaper);
        BillSkin=Wearer->Key;
        BillAmount=Amount;
    }
    BillSlip->SetVisibility(true);
}

#if WITH_DEV_AUTOMATION_TESTS
// Winding, clearance and height only exist in this mesh, so node cannot see them.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawBillTest,"Clawtillery.Stage.BillSlip",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawBillTest::RunTest(const FString&)
{
    using namespace ClawTab;
    // The core torso, and the same with a jacket. See part('body') and jacket() in art.js.
    const FVector Torso(22.6,14.5,14.9),Vest(23.8,15.6,16.);
    for (const double Lift:{0.,Most})
    {
        FSlip Slip;
        Slip.Write(20,Lift);
        int32 Turned=0,Sunk=0,Reverse=0;
        double Top=0.,Side=0.;
        for (int32 J=0;J+2<Slip.P.Num();J+=3)
        {
            const FVector& A=Slip.P[J];
            if ((FVector::CrossProduct(Slip.P[J+2]-A,Slip.P[J+1]-A)|Slip.N[J])<=0.) ++Turned;
            if ((Slip.N[J]|Slip.Out)<0.) ++Reverse;
        }
        for (const FVector& Place:Slip.P)
        {
            if ((Place/Torso).SizeSquared()<=1. || (Place/Vest).SizeSquared()<=1.) ++Sunk;
            Top=FMath::Max(Top,Place.Z);
            Side=FMath::Max(Side,FMath::Abs(Place.Y));
        }
        TestEqual(TEXT("Triangles that face the wrong way"),Turned,0);
        TestEqual(TEXT("Only the sheet itself has a reverse"),Reverse,Teeth+2);
        TestEqual(TEXT("Points inside the torso or the jacket"),Sunk,0);
        // The skull ends 30 units above the joint. The slip must not be the first thing over a wall.
        TestTrue(TEXT("The slip stays below the skull"),Top<=26.);
        TestTrue(TEXT("The slip fits between the flank badges"),Side<=5.2);
        TestTrue(TEXT("The slip stays below 150 triangles"),Slip.I.Num()/3<150);
    }
    // Printed above the paper, the paper above its rim. Equal heights would flicker.
    FSlip Slip;
    Slip.Write(20,0.);
    double Rows[3]={-UE_BIG_NUMBER,-UE_BIG_NUMBER,UE_BIG_NUMBER};
    for (int32 J=0;J<Slip.P.Num();++J)
    {
        const double Height=(Slip.P[J]-Slip.Crown)|Slip.Out;
        if (Slip.C[J]==Total) Rows[2]=FMath::Min(Rows[2],Height);
        else if (Slip.C[J]==Paper) Rows[1]=FMath::Max(Rows[1],Height);
        else if (Slip.C[J]==Shade) Rows[0]=FMath::Max(Rows[0],Height);
    }
    TestTrue(TEXT("Reverse, paper and print lie apart"),Rows[0]<Rows[1]-.1 && Rows[1]<Rows[2]-.1);

    // A tuft below the slip lifts it, one beside it does not, and nothing lifts it into the neck.
    TArray<FProcMeshVertex> Coat;
    Coat.AddDefaulted();
    Coat[0].Position=Slip.At(0.,.5*Long,1.);
    TestTrue(TEXT("Fur below the slip lifts it"),FMath::IsNearlyEqual(Slip.Rest(Coat),1.+Air,.001));
    Coat[0].Position=Slip.At(2.*Half,.5*Long,1.);
    TestEqual(TEXT("Fur beside the slip does not move it"),Slip.Rest(Coat),0.);
    Coat[0].Position=Slip.At(0.,.5*Long,50.);
    TestEqual(TEXT("The lift has a limit"),Slip.Rest(Coat),Most);
    // The figures follow the amount of the frame.
    FSlip Other;
    Other.Write(11,0.);
    TestTrue(TEXT("Another amount prints other figures"),Other.P.Num()<Slip.P.Num());
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawParkingTest,"Clawtillery.Stage.Parking",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawParkingTest::RunTest(const FString&)
{
    TSet<uint32> Changed;
    Changed.Add(77u);
    TestTrue(TEXT("A stable part can return"),ClawParking::CanKeep(8u,78u,Changed));
    TestFalse(TEXT("Removed and rebuilt in the same frame"),ClawParking::CanKeep(8u,77u,Changed));
    TestFalse(TEXT("Water is not parked"),ClawParking::CanKeep(1u,78u,Changed));
    TestFalse(TEXT("Terrain is not parked"),ClawParking::CanKeep(4u,78u,Changed));
    TestFalse(TEXT("Resident set stays separate"),ClawParking::CanKeep(ClawScene::HiddenSetBit,78u,Changed));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPaceTest,"Clawtillery.Stage.FramePacing",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawPaceTest::RunTest(const FString&)
{
    // Same order as PlayerTick: receive, glide, then request whole 60 Hz steps for the next frame.
    for (const double Rate:{48.,60.,83.,144.,240.})
    {
        FClawPace Clock;
        const double Step=1./Rate;
        double Bank=0.,Start=0.,Target=0.,Shown=0.,Least=1.,Most=0.,Behind=0.,Ahead=0.;
        int32 Sent=0;
        for (int32 K=0;K<1200;++K)
        {
            if (Sent>0)
            {
                Start=Shown;
                Target+=Sent*FClawPace::Tick;
                Clock.Due=Sent;
                Clock.Extend();
                Sent=0;
            }
            Clock.Advance(Step);
            const double Next=FMath::Lerp(Start,Target,Clock.Share());
            Ahead=FMath::Max(Ahead,Next-Target);
            if (K>=600)
            {
                Least=FMath::Min(Least,Next-Shown);
                Most=FMath::Max(Most,Next-Shown);
                Behind=FMath::Max(Behind,Target-Next);
            }
            Shown=Next;
            Bank+=Step;
            Sent=static_cast<int32>(FMath::FloorToInt(Bank*60.+1.e-6));
            Bank=FMath::Max(0.,Bank-Sent*FClawPace::Tick);
        }
        TestTrue(FString::Printf(TEXT("%.0f fps: no repeated or short frame"),Rate),Least>.75*Step);
        TestTrue(FString::Printf(TEXT("%.0f fps: no rushed frame"),Rate),Most<1.25*Step);
        TestTrue(FString::Printf(TEXT("%.0f fps: at most about one tick behind"),Rate),Behind<=1.05*FClawPace::Tick);
        TestTrue(FString::Printf(TEXT("%.0f fps: no extrapolation"),Rate),Ahead<=1.e-9);
    }
    FClawPace Ride;
    Ride.Reach=400.;
    Ride.Due=1;
    Ride.Extend();
    TestFalse(TEXT("A quick ride is no cut"),Ride.IsLeap(FVector::ZeroVector,FVector(120.,0.,0.),400.));
    TestTrue(TEXT("The other side of the island is a cut"),Ride.IsLeap(FVector::ZeroVector,FVector(900.,0.,0.),400.));
    TestTrue(TEXT("Close to the cat a short way is a cut"),Ride.IsLeap(FVector::ZeroVector,FVector(120.,0.,0.),60.));
    TestFalse(TEXT("A flight from a standstill is a cut"),Ride.GoesOn(FVector(272.,0.,0.)));
    Ride.Ride=FVector(272.,0.,0.);
    TestTrue(TEXT("The rest of the flight goes on"),Ride.GoesOn(FVector(239.,12.,0.)));
    TestFalse(TEXT("A second cut in another direction still counts"),Ride.GoesOn(FVector(0.,300.,0.)));
    TestFalse(TEXT("A far longer way still counts"),Ride.GoesOn(FVector(900.,0.,0.)));
    FClawPace Late;
    Late.Due=8;
    Late.Extend();
    Late.Advance(1./83.);
    TestTrue(TEXT("A hitch leaves at most two ticks"),Late.Rest()<=2.*FClawPace::Tick+1.e-9);
    Late.Advance(1.);
    TestTrue(TEXT("Without new scenes the glide ends at its goal"),Late.Share()==1. && Late.Rest()==0.);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawWarmupTest,"Clawtillery.Stage.Warmup",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawWarmupTest::RunTest(const FString&)
{
    FClawWarmup Plan;
    TestFalse(TEXT("A new stage has no warm-up"),Plan.IsOpen() || Plan.HasNext());
    Plan.Open(0);
    TestFalse(TEXT("Without materials nothing opens"),Plan.IsOpen() || Plan.HasNext());
    Plan.Open(3);
    TArray<int32> Added;
    int32 Frames=0;
    while (Plan.HasNext() && Frames<20)
    {
        const int32 Look=Plan.Take();
        if (Look!=INDEX_NONE) Added.Add(Look);
        ++Frames;
    }
    const TArray<int32> Wanted={0,1,2};
    TestTrue(TEXT("One look per frame, each once and in order"),Added==Wanted);
    TestEqual(TEXT("One more frame moves the last look"),Frames,4);
    TestTrue(TEXT("It stays open until the stage has cleaned up"),Plan.IsOpen());
    Plan.Close();
    TestFalse(TEXT("Afterwards nothing is left to do"),Plan.IsOpen() || Plan.HasNext());

    TArray<FVector> P;
    TArray<int32> I;
    ClawWarm::Fold(P,I);
    int32 Open=0;
    for (int32 J=0;J+2<I.Num();J+=3)
        if (P[I[J]]!=P[I[J+1]] || P[I[J]]!=P[I[J+2]]) ++Open;
    TestTrue(TEXT("There is something to draw"),I.Num()>=3 && I.Num()%3==0);
    TestEqual(TEXT("Triangles that could cover a pixel"),Open,0);
    // Empty bounds would be culled from the shadow and velocity passes.
    TestTrue(TEXT("The bounds keep their size"),FBox(P).GetExtent().Equals(FVector(ClawWarm::Half),.001));
    TestTrue(TEXT("The bounds stay in front of the lens"),ClawWarm::Near>4.*ClawWarm::Half);
    TestTrue(TEXT("The lamp is drawn with the lens inside and outside"),ClawWarm::Near<ClawWarm::Glow && ClawWarm::Outside>2.*ClawWarm::Glow);
    TestTrue(TEXT("Beside a scene the lamp stays within the free space of the lens"),ClawWarm::Pin>0.f && ClawWarm::Pin<=2.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawSurveyTest,"Clawtillery.Stage.CoastSlices",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawSurveyTest::RunTest(const FString&)
{
    // A round island in a chart of 2560 units, so one cell measures ten.
    constexpr double Radius=700.;
    constexpr double Range=220.;
    const FVector2D Middle(1280.,1280.);
    TArray<FVector2D> Shore;
    for (int32 K=0;K<1000;++K)
    {
        const double Turn=2.*UE_DOUBLE_PI*K/1000.;
        Shore.Add(Middle+FVector2D(FMath::Cos(Turn),FMath::Sin(Turn))*Radius);
    }
    FClawSurvey Whole,Sliced;
    Whole.Open(Shore,FVector2D::ZeroVector,2560.,Range);
    Sliced.Open(Shore,FVector2D::ZeroVector,2560.,Range);
    TestTrue(TEXT("One go completes the map"),Whole.Spread(Shore,FClawSurvey::AllRows));
    int32 Frames=1;
    while (!Sliced.Spread(Shore,FClawSurvey::Slice) && Frames<100) ++Frames;
    TestTrue(TEXT("The slices finish within eight frames"),Frames<=8);
    TestTrue(TEXT("Slices give the same map as one go"),Whole.Best==Sliced.Best && Whole.Nearest==Sliced.Nearest);
    double Worst=0.;
    for (int32 Y=0;Y<FClawSurvey::Cells;++Y) for (int32 X=0;X<FClawSurvey::Cells;++X)
    {
        const double Exact=FMath::Abs(FVector2D::Distance(FVector2D(X+.5,Y+.5)*10.,Middle)-Radius);
        const double Shown=FMath::Sqrt(Sliced.Best[Y*FClawSurvey::Cells+X]);
        if (Exact<Range) Worst=FMath::Max(Worst,FMath::Abs(Shown-Exact));
    }
    TestTrue(TEXT("Distances are right to half a cell"),Worst<5.);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawBreakTest,"Clawtillery.Stage.FreshBreaks",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawBreakTest::RunTest(const FString&)
{
    using namespace ClawScene;
    const FBreak& Pub=Break(TEXT("tavern"));
    const FBreak& Quay=Break(TEXT("harbor"));
    // Walls of the dark beams and of the planks above them, shaded like terrainColor() in scenery.js.
    const FLinearColor Beam(.218f,.13f,.166f);
    const FLinearColor Plank(.486f,.265f,.13f);
    const auto Grey=[](const FLinearColor& Dye){return .3f*Dye.R+.59f*Dye.G+.11f*Dye.B;};
    // Coded like cutTag() and put() in mesher.js.
    const auto Cut=[](const FLinearColor& Dye,float Share,const FBreak& Fresh)
    {
        return Pigment(Dye.R+4.f*(1.f+FMath::RoundToFloat(64.f*Dye.B/(Dye.R+Dye.G))),Dye.G,Share,true,Fresh);
    };
    for (const FLinearColor& Raw:{Beam,Plank})
    {
        const FLinearColor Open=Cut(Raw,1.f,Pub);
        TestTrue(TEXT("Intact ground keeps its colour"),Pigment(Raw.R,Raw.G,Raw.B,true,Pub).Equals(Raw,1.e-4f));
        TestTrue(TEXT("The rim of a crater has no seam"),Cut(Raw,0.f,Pub).Equals(Raw,.01f));
        TestTrue(TEXT("Tavern breaks are clearly lighter than elsewhere"),Grey(Open)>1.25f*Grey(Cut(Raw,1.f,Quay)));
        TestTrue(TEXT("A break does not outshine these intact walls"),Grey(Open)<=1.02f*Grey(Raw));
        TestTrue(TEXT("The hue stays"),FMath::IsNearlyEqual(Open.R/Open.G,Raw.R/Raw.G,.01f));
        float Last=Grey(Cut(Raw,0.f,Pub)),Jump=0.f;
        for (int32 K=1;K<=16;++K)
        {
            const float Next=Grey(Cut(Raw,K/16.f,Pub));
            Jump=FMath::Max(Jump,FMath::Abs(Next-Last));
            Last=Next;
        }
        TestTrue(TEXT("The shade runs smoothly into the crater"),Jump<.01f);
    }
    TestTrue(TEXT("Planks and beams stay apart"),Grey(Cut(Plank,1.f,Pub))>1.5f*Grey(Cut(Beam,1.f,Pub)));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawMediumTest,"Clawtillery.Stage.RisingMedia",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawMediumTest::RunTest(const FString&)
{
    for (const TCHAR* Site:{TEXT("tavern"),TEXT("winter"),TEXT("market"),TEXT("lounge"),TEXT("kitchen"),TEXT("bath"),TEXT("backyard"),
        TEXT("pirates"),TEXT("harbor"),TEXT("aquarium"),TEXT("orbit"),TEXT("abbey"),TEXT("rooftops"),
        TEXT("hirnsdorf"),TEXT("graz"),TEXT("schloss"),TEXT("weedshop"),TEXT("casa"),TEXT("hdorf"),TEXT("b54"),TEXT("tankstelle")})
    {
        const ClawScene::FMedium& Liquid=ClawScene::MediumFor(Site);
        const FLinearColor& Hue=Liquid.Shoal;
        TestTrue(FString(Site)+TEXT(": the venue has its own liquid"),FString(Site)==Liquid.Site);
        TestTrue(FString(Site)+TEXT(": foam stands out"),Liquid.Froth.GetLuminance()>1.35f*Hue.GetLuminance());
        TestTrue(FString(Site)+TEXT(": the liquid stays muted"),FMath::Max3(Hue.R,Hue.G,Hue.B)-FMath::Min3(Hue.R,Hue.G,Hue.B)<.21f);
    }
    return true;
}
#endif
