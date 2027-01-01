#include "ClawTeamEditor.h"
#include "ClawUi.h"
#include "ClawCast.h"

#include "ClawGameMode.h"
#include "ClawHUD.h"
#include "ClawLines.h"
#include "ClawEffects.h"
#include "Dom/JsonValue.h"
#include "Engine/GameViewportClient.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerInput.h"
#include "HAL/PlatformApplicationMisc.h"
#include "InputCoreTypes.h"
#include "Misc/Base64.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Widgets/SCompoundWidget.h"

namespace ClawTeamUi
{
    // The Original option shares an actual coat with a named swatch for five breeds.
    // Tools/RosterCheckNight verifies these aliases against the rendered models.
    static int32 VisibleFur(const FClawProfile::FCat& Pet)
    {
        static constexpr int32 Natural[]={1,3,6,7,0,4,0,0};
        return Pet.Look[1]!=0 ? Pet.Look[1] : Natural[FMath::Clamp(int32(Pet.Look[0]),0,7)];
    }
    // Both wordings of a fixed label. Show() asks for the language on every call, so a switch takes effect at once.
    struct FPhrase
    {
        const TCHAR* De;
        const TCHAR* En;
        const TCHAR* Show() const { return ClawUi::English()?En:De; }
    };
    struct FPaint { FPhrase Name; FColor Color; };
    static const FPaint Paints[]={
        {{TEXT("Rot"),TEXT("Red")},FColor(232,72,63)},{{TEXT("Orange"),TEXT("Orange")},FColor(240,138,50)},{{TEXT("Gelb"),TEXT("Yellow")},FColor(250,204,64)},
        {{TEXT("Limette"),TEXT("Lime")},FColor(165,214,60)},{{TEXT("Gr\u00FCn"),TEXT("Green")},FColor(77,204,107)},{{TEXT("T\u00FCrkis"),TEXT("Turquoise")},FColor(46,205,196)},
        {{TEXT("Himmelblau"),TEXT("Sky Blue")},FColor(70,180,240)},{{TEXT("Blau"),TEXT("Blue")},FColor(63,134,238)},{{TEXT("Violett"),TEXT("Violet")},FColor(138,108,240)},
        {{TEXT("Magenta"),TEXT("Magenta")},FColor(211,95,224)},{{TEXT("Rosa"),TEXT("Pink")},FColor(242,122,176)},{{TEXT("Creme"),TEXT("Cream")},FColor(232,226,208)}};
    constexpr int32 PaintCount=UE_ARRAY_COUNT(Paints);

    using ClawCast::Banks;
    constexpr int32 BankCount=ClawCast::PerLanguage;
    // ClawCast.h is generated and names each role in its own language. Keys missing here read the same in English.
    static const TCHAR* BankName(int32 Index)
    {
        struct FEnglishName { const TCHAR* Key; const TCHAR* Name; };
        static const FEnglishName EnglishNames[]={
            {TEXT("defamily"),TEXT("Family")},
            {TEXT("decartoon"),TEXT("Cartoon Command")},
            {TEXT("dedry"),TEXT("Deadpan")},
            {TEXT("at"),TEXT("Rude Austrian")},
            {TEXT("deundertaker"),TEXT("Viennese Undertaker")},
            {TEXT("deblock"),TEXT("Vienna Housing Block")},
            {TEXT("derescue"),TEXT("Tyrolean Mountain Rescue")},
            {TEXT("deberlin"),TEXT("Berlin Loudmouth")},
            {TEXT("dedrill"),TEXT("German Army")},
            {TEXT("deoffice"),TEXT("German Bureaucracy")},
            {TEXT("defarm"),TEXT("Styrian Farmers' Table")},
            {TEXT("defairy"),TEXT("Fairy Tale Narrator")},
            {TEXT("esfamily"),TEXT("Family")},
            {TEXT("escartoon"),TEXT("Mustache Command")},
            {TEXT("esdry"),TEXT("Deadpan")},
            {TEXT("esrough"),TEXT("No Filter")},
            {TEXT("esmadrid"),TEXT("Madrid Barrio")},
            {TEXT("esandaluz"),TEXT("Andalusia")},
            {TEXT("esmexico"),TEXT("Mexican Streets")},
            {TEXT("esargentina"),TEXT("Buenos Aires")},
            {TEXT("esgol"),TEXT("Latin Soccer")},
            {TEXT("espirate"),TEXT("Caribbean Corsairs")},
            {TEXT("estoon"),TEXT("Cartoons")},
            {TEXT("off"),TEXT("Off")}};
        if (ClawUi::English())
        {
            for (const FEnglishName& Entry:EnglishNames) if (FCString::Strcmp(Entry.Key,Banks[Index].Key)==0) return Entry.Name;
        }
        return Banks[Index].Name;
    }
    static FString BankLabel(int32 Index)
    {
        if (Index==ClawCast::Count) return CT_UI("Aus","Off");
        return FString(BankName(Index))+(Banks[Index].bSafe?TEXT("  SFW"):TEXT("  18+"));
    }

    static const FPhrase Breeds[]={{TEXT("Hauskatze"),TEXT("House Cat")},{TEXT("Maine Coon"),TEXT("Maine Coon")},{TEXT("Siamkatze"),TEXT("Siamese")},{TEXT("Perser"),TEXT("Persian")},
        {TEXT("Bengal"),TEXT("Bengal")},{TEXT("Japan-Bobtail"),TEXT("Japanese Bobtail")},{TEXT("Britisch Kurzhaar"),TEXT("British Shorthair")},{TEXT("Sphynx"),TEXT("Sphynx")}};
    static const FPhrase Furs[]={{TEXT("Original"),TEXT("Original")},{TEXT("Getigert"),TEXT("Tabby")},{TEXT("Smoking"),TEXT("Tuxedo")},{TEXT("Rot"),TEXT("Ginger")},
        {TEXT("Gl\u00FCckskatze"),TEXT("Calico")},{TEXT("Schwarz"),TEXT("Black")},{TEXT("Siam"),TEXT("Siamese")},{TEXT("Schneewei\u00DF"),TEXT("Snow White")}};
    static const FPhrase Eyes[]={{TEXT("Nat\u00FCrlich"),TEXT("Natural")},{TEXT("Minze"),TEXT("Mint")},{TEXT("Bernstein"),TEXT("Amber")},{TEXT("Limette"),TEXT("Lime")},
        {TEXT("Himmelblau"),TEXT("Sky Blue")},{TEXT("Violett"),TEXT("Violet")}};
    static const FPhrase Hats[]={{TEXT("Ohne Hut"),TEXT("No Hat")},{TEXT("Baskenm\u00FCtze"),TEXT("Beret")},{TEXT("Krone"),TEXT("Crown")},{TEXT("Strickm\u00FCtze"),TEXT("Beanie")},
        {TEXT("Zylinder"),TEXT("Top Hat")},{TEXT("Piratenhut"),TEXT("Pirate Hat")},{TEXT("Kochm\u00FCtze"),TEXT("Chef's Hat")},{TEXT("Keimling"),TEXT("Sprout")},
        {TEXT("Nachtschl\u00FCssel"),TEXT("Night Key")},{TEXT("Express"),TEXT("Express")},{TEXT("Kochtopf"),TEXT("Cooking Pot")},{TEXT("Showtime"),TEXT("Showtime")}};
    static const FPhrase Bodies[]={{TEXT("Klassisch"),TEXT("Classic")},{TEXT("Pl\u00FCschig"),TEXT("Fluffy")},{TEXT("Schlaksig"),TEXT("Lanky")},{TEXT("Taschenformat"),TEXT("Pocket-Sized")}};
    static const FPhrase Outfits[]={{TEXT("Teamschal"),TEXT("Team Scarf")},{TEXT("College-Jacke"),TEXT("Varsity Jacket")},{TEXT("Regenmantel"),TEXT("Raincoat")},{TEXT("Admiral"),TEXT("Admiral")},{TEXT("Sternenlicht"),TEXT("Starlight")}};
    static const FPhrase Moods[]={{TEXT("Neugierig"),TEXT("Curious")},{TEXT("Gelassen"),TEXT("Laid-Back")},{TEXT("Nerv\u00F6s"),TEXT("Nervous")},{TEXT("Mutig"),TEXT("Brave")}};
    static const FPhrase Voices[]={{TEXT("Klassisch"),TEXT("Classic")},{TEXT("Quietschig"),TEXT("Squeaky")},{TEXT("Rauchig"),TEXT("Raspy")},{TEXT("K\u00F6niglich"),TEXT("Regal")}};
    struct FOptions { const FPhrase* Names; int32 Count; };
    static const FOptions Options[8]={{Breeds,8},{Furs,8},{Eyes,6},{Hats,12},{Bodies,4},{Outfits,5},{Moods,4},{Voices,4}};

    static const FPhrase RowNames[]={{TEXT("Team"),TEXT("Team")},{TEXT("Teamname"),TEXT("Team Name")},{TEXT("Teamfarbe"),TEXT("Team Color")},{TEXT("Katze"),TEXT("Cat")},{TEXT("Katzenname"),TEXT("Cat Name")},
        {TEXT("Rasse"),TEXT("Breed")},{TEXT("Fell"),TEXT("Coat")},{TEXT("Augen"),TEXT("Eyes")},{TEXT("Hut"),TEXT("Hat")},{TEXT("K\u00F6rperbau"),TEXT("Build")},{TEXT("Kleidung"),TEXT("Outfit")},{TEXT("Charakter"),TEXT("Personality")},{TEXT("Stimme"),TEXT("Voice")},
        {TEXT("Sprechrolle"),TEXT("Voice Role")},{TEXT("Stimmensprache"),TEXT("Voice Language")},{TEXT("Sprachpaket"),TEXT("Voice Pack")},{TEXT("Stimmen mischen"),TEXT("Mix Voices")},{TEXT("Nur diese Sprache"),TEXT("This Language Only")},{TEXT("Kneipenmodus"),TEXT("Pub Mode")},{TEXT("Maustempo"),TEXT("Mouse Speed")}};
    static_assert(UE_ARRAY_COUNT(RowNames)==int32(FClawTeamEditor::Save));

    // Rows of the sound and camera page. Each one is either a level or a switch.
    struct FKnob
    {
        FPhrase Name;
        FPhrase Hint;
        EClawIcon Icon;
        int32 Lowest, Highest, Step;
        int32 FClawProfile::* Level;
        bool FClawProfile::* Switch;
    };
    static const FKnob Knobs[]={
        {{TEXT("Stimmen"),TEXT("Voices")},{TEXT("Lautstärke der Katzenstimmen."),TEXT("Volume of the cats' voices.")},EClawIcon::Mic,0,100,10,&FClawProfile::SpeechVolume,nullptr},
        {{TEXT("Effekte"),TEXT("Effects")},{TEXT("Lautstärke von Waffen, Treffern und Explosionen."),TEXT("Volume of weapons, hits and explosions.")},EClawIcon::Bolt,0,100,10,&FClawProfile::EffectsVolume,nullptr},
        {{TEXT("Musik"),TEXT("Music")},{TEXT("Lautstärke der Musik. Außerhalb dieses Menüs schaltet M sie ganz aus."),TEXT("Music volume. Outside this menu, M turns it off completely.")},EClawIcon::Music,0,100,10,&FClawProfile::MusicVolume,nullptr},
        {{TEXT("Umgebung"),TEXT("Ambience")},{TEXT("Lautstärke der Umgebungsgeräusche."),TEXT("Volume of ambient sounds.")},EClawIcon::Wind,0,100,10,&FClawProfile::AmbienceVolume,nullptr},
        {{TEXT("Untertitel"),TEXT("Subtitles")},{TEXT("Zeigt Sprüche der Katzen auch als Text."),TEXT("Also shows the cats' lines as text.")},EClawIcon::Language,0,1,1,nullptr,&FClawProfile::bSubtitles},
        {{TEXT("Nur Familienstimmen"),TEXT("Family Voices Only")},{TEXT("Nur familienfreundliche Stimmen und Untertitel, auch für Rollen, Vorschau und Online-Partien."),TEXT("Only family-friendly voices and subtitles, also for roles, previews and online matches.")},EClawIcon::Shield,0,1,1,nullptr,&FClawProfile::bFamilyOnly},
		{{TEXT("Sichtfeld"),TEXT("Field of View")},{TEXT("Mehr zeigt einen größeren Ausschnitt, weniger rückt näher heran. 100 % ist der normale Blick."),TEXT("Higher shows more of the scene, lower moves in closer. 100% is the normal view.")},EClawIcon::Eye,85,115,5,&FClawProfile::FieldOfView,nullptr},
        {{TEXT("Ruhige Kamera"),TEXT("Calm Camera")},{TEXT("Verringert Kamerafahrten und schnelle Schwenks."),TEXT("Reduces camera travel and fast pans.")},EClawIcon::Mood,0,1,1,nullptr,&FClawProfile::bCalmCamera},
        {{TEXT("Ohne Wackeln"),TEXT("No Camera Shake")},{TEXT("An schaltet das Wackeln der Kamera ab."),TEXT("On disables camera shake.")},EClawIcon::Shield,0,1,1,nullptr,&FClawProfile::bNoShake},
        {{TEXT("Grafik"),TEXT("Graphics")},{TEXT("Low: 1080p, etwa ab RX 6600 XT. Mittel: ab RTX 3070 oder 4060. Ultra: ab RTX 5070 Ti. Gilt nach einem Neustart."),TEXT("Low: 1080p, from about RX 6600 XT. Medium: from RTX 3070 or 4060. Ultra: from RTX 5070 Ti. Applies after a restart.")},EClawIcon::Palette,0,FClawProfile::GraphicsCount-1,1,&FClawProfile::Graphics,nullptr}};
    static_assert(UE_ARRAY_COUNT(Knobs)==int32(FClawTeamEditor::KnobSave));
    static const FPhrase GraphicsNames[]={{TEXT("Automatisch"),TEXT("Automatic")},{TEXT("Low · 1080p"),TEXT("Low · 1080p")},{TEXT("Mittel"),TEXT("Medium")},{TEXT("Ultra"),TEXT("Ultra")}};
    static_assert(UE_ARRAY_COUNT(GraphicsNames)==int32(FClawProfile::GraphicsCount));

    static FLinearColor Raw(const FColor& Color)
    {
        FLinearColor Result=FLinearColor::FromSRGBColor(Color);
        Result.A=1.f;
        return Result;
    }
    static FLinearColor Srgb(uint8 R,uint8 G,uint8 B,float A=1.f)
    {
        FLinearColor Result=Raw(FColor(R,G,B));
        Result.A=A;
        return Result;
    }
    static FLinearColor Readable(const FColor& Color)
    {
        const FLinearColor Result=Raw(Color);
        return Result.GetLuminance()<.12f?FMath::Lerp(Result,FLinearColor::White,.3f):Result;
    }
    static const FLinearColor Solid=Srgb(9,13,30);
    static const FLinearColor Slot=Srgb(25,36,66);
    static const FLinearColor Gold=Srgb(242,190,84);
    static const FLinearColor Teal=Srgb(46,205,196);
    static const FLinearColor DeepTeal=Srgb(14,84,96);
    static const FLinearColor Cream=Srgb(255,246,220);
    static const FLinearColor Muted=Srgb(154,168,194);
    static const FLinearColor Alarm=Srgb(255,84,84);

    constexpr int32 PreviewLooks=7;
    constexpr int32 PreviewSide=256;
    constexpr int32 PreviewBytes=PreviewSide*PreviewSide*4;
    constexpr int32 PreviewLetters=(PreviewBytes+2)/3*4;

    static bool SameRgb(const FColor& A,const FColor& B) { return A.R==B.R && A.G==B.G && A.B==B.B; }
    static int32 PaintIndex(const FColor& Color)
    {
        for (int32 i=0;i<PaintCount;++i) if (SameRgb(Paints[i].Color,Color)) return i;
        return INDEX_NONE;
    }
    constexpr int32 PickOnly=2;
    static int32 PaintHolder(const FClawProfile& Edited,int32 Side,int32 Index)
    {
        for (int32 i=0;i<4;++i) if (i!=Side && SameRgb(Edited.Teams[i].Color,Paints[Index].Color)) return i;
        return INDEX_NONE;
    }
    static TCHAR FlipCase(TCHAR Letter)
    {
        const int32 Code=int32(Letter);
        const bool bBig=(Code>=65 && Code<=90) || (Code>=0xC0 && Code<=0xDE && Code!=0xD7);
        const bool bSmall=(Code>=97 && Code<=122) || (Code>=0xE0 && Code<=0xFE && Code!=0xF7);
        return TCHAR(bBig?Code+32:bSmall?Code-32:Code);
    }
    static int32 BankIndex(const FString& Key) {return ClawCast::Index(Key);}
    static FString LookText(int32 Kind,int32 Value)
    {
        return Options[Kind].Names[FMath::Clamp(Value,0,Options[Kind].Count-1)].Show();
    }
    static FString RoleName(int32 Actor)
    {
        static const TCHAR* const Codes[]={TEXT("DE"),TEXT("EN"),TEXT("ES")};
        if (Actor<0 || Actor>=ClawCast::Count) return CT_UI("Stumm","Silent");
        return FString(Codes[Actor/BankCount])+TEXT("  ")+BankName(Actor);
    }
    static bool SameCat(const FClawProfile::FCat& A,const FClawProfile::FCat& B)
    {
        bool bSame=A.Name.Equals(B.Name,ESearchCase::CaseSensitive);
        for (int32 i=0;i<9;++i) bSame=bSame && A.Look[i]==B.Look[i];
        return bSame;
    }
    static bool SameEdits(const FClawProfile& A,const FClawTeamEditor::FState& B)
    {
        bool bSame=A.VoiceBank==B.VoiceBank && A.Sensitivity==B.Sensitivity && A.Graphics==B.Graphics && A.bMixVoices==B.bMixVoices
            && A.bFamilyOnly==B.bFamilyOnly && A.bOnlyMyLanguage==B.bOnlyMyLanguage && A.bTipsy==B.bTipsy
            && A.SpeechVolume==B.SpeechVolume && A.MusicVolume==B.MusicVolume && A.EffectsVolume==B.EffectsVolume && A.AmbienceVolume==B.AmbienceVolume && A.FieldOfView==B.FieldOfView && A.bSubtitles==B.bSubtitles && A.bNoShake==B.bNoShake && A.bCalmCamera==B.bCalmCamera;
        for (int32 i=0;i<4;++i)
        {
            bSame=bSame && A.Teams[i].Name.Equals(B.Teams[i].Name,ESearchCase::CaseSensitive) && SameRgb(A.Teams[i].Color,B.Teams[i].Color);
            for (int32 k=0;k<4;++k) bSame=bSame && SameCat(A.Teams[i].Cats[k],B.Teams[i].Cats[k]);
        }
        return bSame;
    }

    // Side view and gait card. Stride and weight follow GAITS and walkStyle in core/view.js, restlessness
    // follows NERVE in Acting.cjs. They only describe looks, the simulation treats every cat alike.
    struct FShape { float Ear, Snout, Cheek, Leg, Fluff, Tail, Stride, Weight; };
    static const FShape Shapes[]={
        {1.f,1.f,1.f,1.f,0.f,1.f,25.f,1.f},
        {1.25f,1.15f,1.05f,1.05f,1.f,1.1f,27.f,1.55f},
        {1.4f,1.3f,.8f,1.2f,0.f,1.1f,26.f,.7f},
        {.65f,.4f,1.25f,.72f,1.f,.9f,19.f,1.2f},
        {.95f,1.1f,.95f,1.1f,0.f,1.f,26.5f,.95f},
        {1.1f,1.f,.95f,1.1f,.2f,.22f,22.f,.8f},
        {.75f,.7f,1.3f,.86f,.3f,.9f,21.f,1.45f},
        {1.6f,1.05f,.75f,1.1f,0.f,1.05f,24.5f,.75f}};
    static_assert(UE_ARRAY_COUNT(Shapes)==UE_ARRAY_COUNT(Breeds));
    struct FBuild { float Size, Girth, Leg, Stride, Weight; };
    static const FBuild Builds[]={{1.f,1.f,1.f,1.f,1.f},{1.f,1.24f,.94f,.95f,1.25f},{1.f,.84f,1.22f,1.07f,1.f},{.84f,.94f,.84f,.86f,.7f}};
    static_assert(UE_ARRAY_COUNT(Builds)==UE_ARRAY_COUNT(Bodies));
    static const float Restless[]={1.f,.6f,1.5f,.8f};
    static_assert(UE_ARRAY_COUNT(Restless)==UE_ARRAY_COUNT(Moods));
    // Play style of a bot with this character, see BY_LOOK in core/ai.js.
    static const FPhrase BotStyles[]={{TEXT("Trickser"),TEXT("Trickster")},{TEXT("Scharfsch\u00FCtze"),TEXT("Sharpshooter")},{TEXT("Bombenwerfer"),TEXT("Bomber")},{TEXT("Raufbold"),TEXT("Brawler")}};
    static_assert(UE_ARRAY_COUNT(BotStyles)==UE_ARRAY_COUNT(Moods));
    static const FPhrase GaitNames[]={{TEXT("Schrittweite"),TEXT("Stride")},{TEXT("Gewicht"),TEXT("Weight")},{TEXT("Unruhe"),TEXT("Restlessness")}};
    constexpr int32 GaitCount=UE_ARRAY_COUNT(GaitNames);

    static const FShape& ShapeOf(const FClawProfile::FCat& Pet) { return Shapes[FMath::Clamp(Pet.Look[0],0,7)]; }
    static const FBuild& BuildOf(const FClawProfile::FCat& Pet) { return Builds[FMath::Clamp(Pet.Look[4],0,3)]; }
    static float PaceOf(const FClawProfile::FCat& Pet) { return Restless[FMath::Clamp(Pet.Look[6],0,3)]; }
    static float GaitShare(const FClawProfile::FCat& Pet,int32 Id)
    {
        if (Id==0) return (ShapeOf(Pet).Stride*BuildOf(Pet).Stride-14.f)/16.f;
        if (Id==1) return (ShapeOf(Pet).Weight*BuildOf(Pet).Weight-.3f)/1.7f;
        return PaceOf(Pet)/1.6f;
    }

    enum class ECoat : uint8 { Plain, Stripes, Spots, Patches, Points, Bib };
    struct FCoat { FColor Base, Mark, Pale; ECoat Pattern; };
    // Index 0 of the coats is the natural one, which depends on the breed.
    static const FCoat NaturalCoats[]={
        {FColor(150,122,92),FColor(92,70,52),FColor(222,204,176),ECoat::Stripes},
        {FColor(128,92,62),FColor(70,48,34),FColor(206,178,140),ECoat::Stripes},
        {FColor(232,216,190),FColor(78,58,50),FColor(244,234,216),ECoat::Points},
        {FColor(226,206,178),FColor(196,168,134),FColor(246,236,220),ECoat::Plain},
        {FColor(206,150,84),FColor(92,56,32),FColor(240,214,170),ECoat::Spots},
        {FColor(244,238,228),FColor(214,122,54),FColor(58,50,50),ECoat::Patches},
        {FColor(122,134,150),FColor(92,104,120),FColor(158,168,182),ECoat::Plain},
        {FColor(226,176,160),FColor(196,138,126),FColor(240,204,190),ECoat::Plain}};
    static_assert(UE_ARRAY_COUNT(NaturalCoats)==UE_ARRAY_COUNT(Breeds));
    static const FCoat ChosenCoats[]={
        {FColor(150,122,92),FColor(86,64,46),FColor(224,206,178),ECoat::Stripes},
        {FColor(40,42,54),FColor(24,26,36),FColor(244,244,244),ECoat::Bib},
        {FColor(226,132,62),FColor(176,88,34),FColor(250,214,170),ECoat::Stripes},
        {FColor(244,238,228),FColor(214,122,54),FColor(58,50,50),ECoat::Patches},
        {FColor(40,40,52),FColor(26,26,36),FColor(70,70,86),ECoat::Plain},
        {FColor(232,216,190),FColor(78,58,50),FColor(244,234,216),ECoat::Points},
        {FColor(242,244,248),FColor(206,212,224),FColor(255,255,255),ECoat::Plain}};
    static_assert(UE_ARRAY_COUNT(ChosenCoats)+1==UE_ARRAY_COUNT(Furs));
    static const FCoat& CoatOf(const FClawProfile::FCat& Pet)
    {
        const int32 Fur=FMath::Clamp(Pet.Look[1],0,7);
        return Fur>0?ChosenCoats[Fur-1]:NaturalCoats[FMath::Clamp(Pet.Look[0],0,7)];
    }
    static FLinearColor EyeOf(const FClawProfile::FCat& Pet)
    {
        static const FColor Tints[]={FColor(126,196,112),FColor(124,226,180),FColor(236,168,56),FColor(176,220,70),FColor(96,180,240),FColor(170,130,236)};
        static const int32 ByBreed[]={0,3,4,2,3,2,2,1};
        const int32 Eye=FMath::Clamp(Pet.Look[2],0,5);
        return Raw(Tints[Eye>0?Eye:ByBreed[FMath::Clamp(Pet.Look[0],0,7)]]);
    }

    // Round and pointed shapes from rows of rectangles. Box must outlive the sketch.
    struct FSketch
    {
        TFunctionRef<void(const FLinearColor&,float,float,float,float)> Box;
        float Zoom;

        int32 Rows(float High) const { return FMath::Clamp(FMath::CeilToInt(High*Zoom),3,64); }
        void Oval(const FLinearColor& Shade,float CX,float CY,float RadX,float RadY) const
        {
            const int32 Count=Rows(RadY*2.f);
            const float Step=RadY*2.f/Count;
            for (int32 i=0;i<Count;++i)
            {
                const float V=(i+.5f)*2.f/Count-1.f;
                const float Half=RadX*FMath::Sqrt(FMath::Max(0.f,1.f-V*V));
                Box(Shade,CX-Half,CY-RadY+Step*i,Half*2.f,Step);
            }
        }
        void Spike(const FLinearColor& Shade,float CX,float Foot,float Half,float High,float Lean) const
        {
            const int32 Count=Rows(High);
            const float Step=High/Count;
            for (int32 i=0;i<Count;++i)
            {
                const float Down=(i+.5f)/Count;
                Box(Shade,CX+Lean*(1.f-Down)-Half*Down,Foot-High+Step*i,Half*2.f*Down,Step);
            }
        }
    };

    // The cat from the side, facing right, about 170 wide and at most 112 high. The first pass is only the
    // light rim, so dark coats stay readable on the dark card.
    static void DrawProfile(const FSketch& Sketch,const FClawProfile::FCat& Pet,const FLinearColor& Scarf,const FLinearColor& Rim,float CX,float Ground,float Time)
    {
        const FShape& Shape=ShapeOf(Pet);
        const FBuild& Build=BuildOf(Pet);
        const FCoat& Coat=CoatOf(Pet);
        const bool bPoints=Coat.Pattern==ECoat::Points;
        const FLinearColor Base=Raw(Coat.Base), Mark=Raw(Coat.Mark), Pale=Raw(Coat.Pale), Limb=bPoints?Mark:Base;
        const FLinearColor Far=FMath::Lerp(Limb,Solid,.35f), Pink=Srgb(226,142,140);
        const float K=Build.Size;
        const float LegH=26.f*K*Shape.Leg*Build.Leg, BodyH=(18.f+3.f*Shape.Fluff)*K*Build.Girth;
        const float BodyY=Ground-LegH-BodyH*.72f;
        const float HeadR=(16.5f+3.f*Shape.Cheek)*K, HeadX=CX+46.f*K, HeadY=BodyY-27.f*K;
        const float EarH=HeadR*(.5f+.55f*Shape.Ear);
        const float SnoutR=HeadR*(.26f+.24f*Shape.Snout), SnoutX=HeadX+HeadR*.68f+4.5f*K*Shape.Snout;
        const float Pace=PaceOf(Pet);

        Sketch.Oval(Solid,CX,Ground,64.f*K,5.f);
        for (int32 Pass=0;Pass<2;++Pass)
        {
            const bool bRim=Pass==0;
            const float Grow=bRim?2.5f:0.f;
            const FLinearColor Fur=bRim?Rim:Base, Paws=bRim?Rim:Limb, Behind=bRim?Rim:Far;
            constexpr int32 Joints=7;
            for (int32 i=0;i<=Joints;++i)
            {
                const float Along=float(i)/float(Joints);
                const float Sway=FMath::Sin(Time*1.7f*Pace-Along*1.6f)*7.f*Along*Along*Shape.Tail;
                const float Thick=(4.4f+5.f*Shape.Fluff*FMath::Sin(UE_PI*(.2f+.7f*Along)))*K+Grow;
                Sketch.Oval(Paws,CX-(38.f+34.f*Along*Shape.Tail)*K+Sway,BodyY-(4.f+46.f*Along*Along*Shape.Tail)*K,Thick,Thick);
            }
            for (int32 i=0;i<4;++i)
            {
                if (i==2)
                {
                    Sketch.Oval(Fur,CX,BodyY,44.f*K+Grow,BodyH+Grow);
                    Sketch.Oval(Fur,CX-26.f*K,BodyY+K,20.f*K+Grow,BodyH*.95f+Grow);
                    Sketch.Oval(Fur,CX+28.f*K,BodyY-5.f*K,20.f*K+Grow,BodyH*.5f+11.f*K+Grow);
                    Sketch.Oval(Fur,CX+38.f*K,BodyY-16.f*K,13.f*K+Grow,16.f*K+Grow);
                }
                const bool bNear=i>1;
                const float LegX=CX+(((i&1)!=0?30.f:-28.f)+(bNear?0.f:8.f))*K, LegY=BodyY+BodyH*.4f, LegW=5.2f*K+Grow;
                const FLinearColor& Skin=bNear?Paws:Behind;
                Sketch.Box(Skin,LegX-LegW,LegY,LegW*2.f,Ground-3.f*K-LegY);
                Sketch.Oval(Skin,LegX+2.5f*K,Ground-4.f*K,8.f*K+Grow,4.5f*K+Grow);
            }
            if (!bRim)
            {
                switch (Coat.Pattern)
                {
                case ECoat::Stripes:
                    for (int32 i=0;i<4;++i) Sketch.Oval(Mark,CX+(-30.f+17.f*i)*K,BodyY-BodyH*.5f,2.6f*K,BodyH*.38f);
                    break;
                case ECoat::Spots:
                    for (int32 i=0;i<7;++i) Sketch.Oval(Mark,CX+(-34.f+11.f*i)*K,BodyY-BodyH*((i&1)!=0?.05f:.48f),3.6f*K,3.f*K);
                    break;
                case ECoat::Patches:
                    Sketch.Oval(Mark,CX-22.f*K,BodyY-BodyH*.35f,15.f*K,BodyH*.48f);
                    Sketch.Oval(Pale,CX+9.f*K,BodyY-BodyH*.35f,10.f*K,BodyH*.42f);
                    break;
                case ECoat::Bib:
                    Sketch.Oval(Pale,CX+39.f*K,BodyY-2.f*K,8.f*K,12.f*K);
                    break;
                default:
                    break;
                }
                if (Shape.Fluff>.9f) Sketch.Oval(FMath::Lerp(Base,Pale,.6f),CX+38.f*K,BodyY-3.f*K,12.f*K,14.f*K);
                Sketch.Oval(Scarf,CX+39.f*K,BodyY-13.f*K,14.5f*K,5.5f*K);
            }
            Sketch.Spike(Behind,HeadX+HeadR*.32f,HeadY-HeadR*.5f,HeadR*.4f+Grow,EarH+Grow,HeadR*.1f);
            Sketch.Oval(Fur,HeadX,HeadY,HeadR+Grow,HeadR*.93f+Grow);
            Sketch.Oval(Fur,HeadX+HeadR*.1f,HeadY+HeadR*.36f,HeadR*(.5f+.4f*Shape.Cheek)+Grow,HeadR*.6f+Grow);
            Sketch.Oval(bRim?Rim:bPoints?Mark:Coat.Pattern==ECoat::Patches?Base:Pale,SnoutX,HeadY+HeadR*.34f,SnoutR+Grow,HeadR*.32f+Grow);
            Sketch.Spike(Paws,HeadX-HeadR*.38f,HeadY-HeadR*.42f,HeadR*.46f+Grow,EarH+Grow,-HeadR*.12f);
            if (bRim) continue;
            Sketch.Spike(Pink,HeadX-HeadR*.38f,HeadY-HeadR*.46f,HeadR*.24f,EarH*.66f,-HeadR*.08f);
            Sketch.Oval(Pink,SnoutX+SnoutR*.82f,HeadY+HeadR*.2f,3.2f*K,2.5f*K);
            const bool bBlink=FMath::Fmod(Time,4.3f)<.13f;
            Sketch.Oval(EyeOf(Pet),HeadX+HeadR*.42f,HeadY-HeadR*.1f,4.6f*K,bBlink?1.f:5.2f*K);
            if (!bBlink) Sketch.Oval(Solid,HeadX+HeadR*.5f,HeadY-HeadR*.1f,1.7f*K,4.3f*K);
        }
    }
}

class SClawNameInput : public SCompoundWidget
{
public:
    SLATE_BEGIN_ARGS(SClawNameInput) {}
    SLATE_END_ARGS()

    void Construct(const FArguments& InArgs,const TSharedRef<FClawTeamEditor>& InEditor) { Editor=InEditor; }
    virtual bool SupportsKeyboardFocus() const override { return true; }
    virtual FReply OnMouseButtonDown(const FGeometry&,const FPointerEvent&) override { return FReply::Handled(); }
    virtual FReply OnKeyChar(const FGeometry&,const FCharacterEvent& Event) override
    {
        const TSharedPtr<FClawTeamEditor> Ed=Editor.Pin();
        if (Ed.IsValid() && Ed->Finish==0) Ed->Insert(FString::Chr(Event.GetCharacter()));
        return FReply::Handled();
    }
    virtual FReply OnKeyDown(const FGeometry&,const FKeyEvent& Event) override
    {
        const TSharedPtr<FClawTeamEditor> Ed=Editor.Pin();
        if (!Ed.IsValid() || (Event.IsAltDown() && !Event.IsControlDown())) return FReply::Unhandled();
        if (Ed->Finish!=0) return FReply::Handled();
        const FKey Key=Event.GetKey();
        const bool bCtrl=Event.IsControlDown() && !Event.IsAltDown();
        const int32 Length=Ed->Typed.Len();
        if (Key==EKeys::Enter && Event.IsRepeat()) return FReply::Handled();
        if (Key==EKeys::Enter || Key==EKeys::Tab) Ed->Finish=1;
        else if (Key==EKeys::Escape) Ed->Finish=-1;
        else if (Key==EKeys::BackSpace) Ed->Erase(false);
        else if (Key==EKeys::Delete) Ed->Erase(true);
        else if (Key==EKeys::Left) Ed->Go(Ed->bAll?0:Ed->Caret-1,-1);
        else if (Key==EKeys::Right) Ed->Go(Ed->bAll?Length:Ed->Caret+1,1);
        else if (Key==EKeys::Home) Ed->Go(0,-1);
        else if (Key==EKeys::End) Ed->Go(Length,1);
        else if (bCtrl && Key==EKeys::A) Ed->bAll=Length>0;
        else if ((bCtrl && Key==EKeys::V) || (Event.IsShiftDown() && Key==EKeys::Insert))
        {
            FString Clip;
            FPlatformApplicationMisc::ClipboardPaste(Clip);
            Ed->Insert(Clip);
        }
        return FReply::Handled();
    }

private:
    TWeakPtr<FClawTeamEditor> Editor;
};

void FClawTeamEditor::Move(int32 Step)
{
    Row=(Row+Step+RowCount)%RowCount;
    Calm();
}

FClawTeamEditor::FState FClawTeamEditor::Now() const
{
    FState Result;
    for (int32 i=0;i<4;++i) Result.Teams[i]=Edited.Teams[i];
    Result.VoiceBank=Edited.VoiceBank;
    Result.Sensitivity=Edited.Sensitivity;
    Result.bMixVoices=Edited.bMixVoices;
    Result.bOnlyMyLanguage=Edited.bOnlyMyLanguage;
    Result.bTipsy=Edited.bTipsy;
    Result.SpeechVolume=Edited.SpeechVolume;
    Result.MusicVolume=Edited.MusicVolume;
    Result.EffectsVolume=Edited.EffectsVolume;
    Result.AmbienceVolume=Edited.AmbienceVolume;
    Result.FieldOfView=Edited.FieldOfView;
    Result.Graphics=Edited.Graphics;
    Result.bSubtitles=Edited.bSubtitles;
    Result.bFamilyOnly=Edited.bFamilyOnly;
	Result.bNoShake=Edited.bNoShake;
    Result.bCalmCamera=Edited.bCalmCamera;
    Result.bOptions=bOptions; Result.Knob=Knob;
    Result.bDirty=bDirty;
    Result.Team=Team;
    Result.Cat=Cat;
    Result.Row=Row;
    return Result;
}

void FClawTeamEditor::Keep(const FState& Before)
{
    if (Past.Num()>=UndoLimit) Past.RemoveAt(0);
    Past.Add(Before);
    bDirty=true;
}

bool FClawTeamEditor::Undo()
{
    Calm();
    if (Past.IsEmpty()) return false;
    const FState Old=Past.Pop();
    for (int32 i=0;i<4;++i) Edited.Teams[i]=Old.Teams[i];
    Edited.VoiceBank=Old.VoiceBank;
    Edited.Sensitivity=Old.Sensitivity;
    Edited.bMixVoices=Old.bMixVoices;
    Edited.bOnlyMyLanguage=Old.bOnlyMyLanguage;
    Edited.bTipsy=Old.bTipsy;
    Edited.SpeechVolume=Old.SpeechVolume;
    Edited.MusicVolume=Old.MusicVolume;
    Edited.EffectsVolume=Old.EffectsVolume;
    Edited.AmbienceVolume=Old.AmbienceVolume;
    Edited.FieldOfView=Old.FieldOfView;
    Edited.Graphics=Old.Graphics;
    Edited.bSubtitles=Old.bSubtitles;
    Edited.bFamilyOnly=Old.bFamilyOnly;
	Edited.bNoShake=Old.bNoShake;
    Edited.bCalmCamera=Old.bCalmCamera;
    bOptions=Old.bOptions; Knob=Old.Knob;
    bDirty=Old.bDirty;
    // Back to the place of the edit, so the player sees what has changed.
    Team=Old.Team;
    Cat=Old.Cat;
    Row=Old.Row;
    return true;
}

void FClawTeamEditor::Roll(const FRandomStream& Dice)
{
    using namespace ClawTeamUi;
    Calm();
    const FState Before=Now();
    const FClawProfile::FTeam& Side=Edited.Teams[Team];
    FClawProfile::FCat& Pet=Edited.Teams[Team].Cats[Cat];
    const int32 OldBreed=Pet.Look[0], OldFur=VisibleFur(Pet);
    // Breed and coat together must be new for this cat and unlike its team mates.
    for (int32 Try=0;Try<32;++Try)
    {
        for (int32 i=0;i<8;++i) Pet.Look[i]=Dice.RandRange(0,Options[i].Count-1);
        const int32 Fur=VisibleFur(Pet);
        bool bTaken=Pet.Look[0]==OldBreed && Fur==OldFur;
        for (int32 i=0;i<4;++i) bTaken=bTaken || (i!=Cat && Side.Cats[i].Look[0]==Pet.Look[0] && VisibleFur(Side.Cats[i])==Fur);
        if (!bTaken) break;
    }
    Keep(Before);
}

bool FClawTeamEditor::CanRestore() const
{
    return !ClawTeamUi::SameCat(Edited.Teams[Team].Cats[Cat],Saved.Teams[Team].Cats[Cat]);
}

bool FClawTeamEditor::Restore()
{
    Calm();
    if (!CanRestore()) return false;
    const FState Before=Now();
    Edited.Teams[Team].Cats[Cat]=Saved.Teams[Team].Cats[Cat];
    Keep(Before);
    bDirty=!ClawTeamUi::SameEdits(Edited,Saved);
    return true;
}

void FClawTeamEditor::Change(int32 Step)
{
    using namespace ClawTeamUi;
    Calm();
    if (Row==TeamPick) {Team=(Team+Step+4)%4;return;}
    if (Row==CatPick) {Cat=(Cat+Step+4)%4;return;}
    const FState Before=Now();
    if (Row==TeamColor)
    {
        int32 Index=PaintIndex(Edited.Teams[Team].Color);
        if (Index<0 && Step<0) Index=0;
        for (int32 Try=0;Try<PaintCount;++Try)
        {
            Index=(Index+Step+PaintCount)%PaintCount;
            bool bTaken=false;
            for (int32 i=0;i<4;++i) bTaken|=i!=Team && SameRgb(Edited.Teams[i].Color,Paints[Index].Color);
            if (!bTaken) break;
        }
        Edited.Teams[Team].Color=Paints[Index].Color;
    }
    else if (Row>=LookFirst && Row<Dub)
    {
        const int32 Kind=Row-LookFirst, Count=Options[Kind].Count;
        int32& Value=Edited.Teams[Team].Cats[Cat].Look[Kind];
        Value=(FMath::Clamp(Value,0,Count-1)+Step+Count)%Count;
    }
    else if (Row==Dub)
    {
        int32& Pick=Edited.Teams[Team].Cats[Cat].Look[8];
        Pick=(Pick+Step+26)%26;
    }
    else if (Row==Language)
    {
        const int32 Current=BankIndex(Edited.VoiceBank);
        const int32 Lang=(Current/BankCount+4+Step)%4;
        // Switching languages never silently enables adult humour or a new role.
        Edited.VoiceBank=Banks[Lang*BankCount].Key;
    }
    else if (Row==Bank)
    {
        const int32 Current=BankIndex(Edited.VoiceBank);
        const int32 Next=Current==ClawCast::Count?0:(Current/BankCount)*BankCount+(Current%BankCount+Step+BankCount)%BankCount;
        int32 Allowed=Next;
		if (Edited.bFamilyOnly) for (int32 J=0;J<BankCount && !Banks[Allowed].bSafe;++J)
			Allowed=Next/BankCount*BankCount+(Allowed%BankCount+(Step<0?-1:1)+BankCount)%BankCount;
		Edited.VoiceBank=Banks[Allowed].Key;
    }
    else if (Row==Mix) Edited.bMixVoices=!Edited.bMixVoices;
    else if (Row==LocalOnly) Edited.bOnlyMyLanguage=!Edited.bOnlyMyLanguage;
    else if (Row==Tipsy) Edited.bTipsy=!Edited.bTipsy;
    else if (Row==Mouse)
    {
        const double Next=FClawProfile::StepMouse(Edited.Sensitivity,Step);
        if (FMath::IsNearlyEqual(double(Edited.Sensitivity),Next,1.e-6)) return;
        Edited.Sensitivity=Next;
    }
    else return;
    Keep(Before);
}

void FClawTeamEditor::Insert(const FString& Added)
{
    FString Clean;
    for (const TCHAR Letter:Added)
    {
        // The profile drops the same characters, so a name cannot look filled and still be refused.
        if (FClawProfile::AllowsLetter(Letter) && !(Letter>=0xD800 && Letter<=0xDFFF)) Clean.AppendChar(Letter);
    }
    if (Clean.IsEmpty()) return;
    if (bAll) {Typed.Empty();Caret=0;bAll=false;}
    Clean=Clean.Left(FMath::Max(0,Limit()-Typed.Len()));
    if (Clean.IsEmpty()) return;
    Typed.InsertAt(Caret,Clean);
    Caret+=Clean.Len();
}

void FClawTeamEditor::Erase(bool bForward)
{
    if (bAll) {Typed.Empty();Caret=0;bAll=false;return;}
    const int32 From=bForward?Caret:SafeCaret(Typed,Caret-1,-1);
    const int32 To=bForward?SafeCaret(Typed,Caret+1,1):Caret;
    if (From>=To) return;
    Typed.RemoveAt(From,To-From);
    Caret=From;
}

int32 FClawTeamEditor::SafeCaret(const FString& Words,int32 Place,int32 Way)
{
    Place=FMath::Clamp(Place,0,Words.Len());
    const bool bSplit=Place>0 && Place<Words.Len() && (Words[Place-1]&0xFC00)==0xD800 && (Words[Place]&0xFC00)==0xDC00;
    return bSplit?Place+(Way<0?-1:1):Place;
}

void FClawTeamEditor::Go(int32 Place,int32 Way)
{
    Caret=SafeCaret(Typed,Place,Way);
    bAll=false;
}

float FClawTeamEditor::AdviceSize(const FString& Words,float Wide,float Room,TFunctionRef<float(const FString&,float)> Width)
{
    TArray<FString> Parts;
    Words.ParseIntoArrayWS(Parts);
    // Same wrapping and line height as AClawHUD::Paragraph.
    auto Height=[&Parts,&Width,Wide](float Size)
    {
        int32 Lines=1;
        FString Line;
        for (const FString& Part:Parts)
        {
            const FString Longer=Line.IsEmpty()?Part:Line+TEXT(" ")+Part;
            const bool bNext=!Line.IsEmpty() && Width(Longer,Size)>Wide;
            if (bNext) ++Lines;
            Line=bNext?Part:Longer;
        }
        return Lines*Size*1.3f;
    };
    float Size=26.f;
    while (Size>16.f && Height(Size)>Room) Size-=2.f;
    return Size;
}

void FClawTeamEditor::Tell(const FString& Words)
{
    Flash=Words;
    FlashUntil=FPlatformTime::Seconds()+6.;
}

FString FClawTeamEditor::Text(int32 Id) const
{
    using namespace ClawTeamUi;
    const FClawProfile::FTeam& Side=Edited.Teams[Team];
    const FClawProfile::FCat& Pet=Side.Cats[Cat];
    if (Id==TeamPick) return FString::Printf(TEXT("Team %d"),Team+1);
    if (Id==TeamName) return Side.Name;
    if (Id==TeamColor)
    {
        const int32 Index=PaintIndex(Side.Color);
        return Index>=0?FString(Paints[Index].Name.Show()):FString(TEXT("#"))+Side.Color.ToHex().Left(6);
    }
    if (Id==CatPick) return CT_FMT("%d von 4","%d of 4",Cat+1);
    if (Id==CatName) return Pet.Name;
    if (Id>=LookFirst && Id<Dub) return LookText(Id-LookFirst,Pet.Look[Id-LookFirst]);
    const int32 Current=BankIndex(Edited.VoiceBank);
    if (Id==Language)
    {
        const TCHAR* const Languages[]={CT_UI("Deutsch","German"),TEXT("English"),CT_UI("Espa\u00F1ol","Spanish"),CT_UI("Aus","Off")};
        return Languages[Current/BankCount];
    }
    if (Id==Bank) return BankLabel(Current);
    if (Id==Dub)
    {
        const int32 Pick=Pet.Look[8];
        if (Pick==0) return CT_UI("Wie im Sprachpaket","Same as Voice Pack");
        if (Pick==1) return TEXT("International");
        const int32 Actor=ClawCast::Role(Pick);
        const TCHAR* const Codes[]={TEXT("DE"),TEXT("EN"),TEXT("ES")};
        return FString(Codes[Actor/BankCount])+TEXT("  ")+BankLabel(Actor);
    }
    if (Id==Mix) return Edited.bMixVoices?CT_UI("An","On"):CT_UI("Aus","Off");
    if (Id==LocalOnly) return Edited.bOnlyMyLanguage?CT_UI("An","On"):CT_UI("Aus","Off");
    if (Id==Tipsy) return !Edited.bTipsy?CT_UI("Aus","Off"):Banks[Current].bSafe?CT_UI("Pausiert (nur 18+)","Paused (18+ only)"):CT_UI("An","On");
    if (Id==Mouse)
    {
        const FString Speed=FString::Printf(TEXT("%.2f"),Edited.Sensitivity);
        return ClawUi::English()?Speed:Speed.Replace(TEXT("."),TEXT(","));
    }
    return FString();
}

FClawTeamEditor::FVoice FClawTeamEditor::Voice(int32 Member) const
{
    const int32 Global=ClawCast::Index(Edited.VoiceBank), Pick=Edited.Teams[Team].Cats[Member].Look[8];
    const bool bFixed=Pick>=2 && Pick<=25;
    FVoice Result;
    Result.Actor=ClawCast::Active(Global,Pick,Edited.bMixVoices,Edited.bOnlyMyLanguage,Team+4*Member,0u);
    if (bFixed) Result.Wanted=ClawCast::Role(Pick);
    if (Global==ClawCast::Count) Result.Why=EVoice::Off;
    else if (Result.IsHeld())
    {
        const bool bForeign=Result.Wanted/ClawCast::PerLanguage!=Global/ClawCast::PerLanguage;
        Result.Why=Edited.bOnlyMyLanguage && bForeign?EVoice::Language:EVoice::Safe;
    }
    else if (bFixed) Result.Why=EVoice::Fixed;
    else if (Pick==1 || Edited.bMixVoices)
    {
        Result.Why=EVoice::Mixed;
        // One language has a single safe role, so there is nothing left to draw.
        Result.bVaries=!(ClawCast::Banks[Global].bSafe && Edited.bOnlyMyLanguage);
    }
    return Result;
}

FString FClawTeamEditor::VoiceNote(const FVoice& Heard) const
{
    switch (Heard.Why)
    {
    case EVoice::Off: return Heard.IsHeld()?CT_UI("Sprachpaket aus: Die feste Rolle bleibt stumm.","Voice pack off: the fixed role stays silent."):CT_UI("Sprachpaket aus: Die Katze bleibt stumm.","Voice pack off: this cat stays silent.");
    case EVoice::Safe: return CT_UI("SFW ist an: Eine sichere Rolle springt ein.","SFW is on: a safe role fills in.");
    case EVoice::Language: return CT_UI("Nur diese Sprache: Dein Sprachpaket spricht.","This language only: your voice pack speaks.");
    case EVoice::Fixed: return CT_UI("Feste Rolle dieser Katze.","Fixed role for this cat.");
    case EVoice::Mixed:
        if (!Heard.bVaries) return CT_UI("SFW l\u00E4sst hier nur diese Rolle zu.","SFW allows only this role here.");
        return ClawCast::Banks[ClawCast::Index(Edited.VoiceBank)].bSafe
            ?CT_UI("Beispiel, SFW mischt nur sichere Rollen.","Example: SFW mixes safe roles only."):CT_UI("Beispiel, die Mischung wechselt je Partie.","Example: the mix changes every match.");
    default: return CT_UI("Folgt deinem Sprachpaket.","Follows your voice pack.");
    }
}

int32 FClawTeamEditor::VoicePreview() const
{
    if (Row==Bank || Row==Language) return ClawCast::Index(Edited.VoiceBank);
    return Voice(Cat).Actor;
}

FString FClawTeamEditor::Hint() const
{
    if (bTyping) return CT_UI("Tippen oder Tasten anklicken. Aa wechselt zwischen Gro\u00DF und Klein.","Type or click the keys. Aa switches between upper and lower case.");
    switch (Row)
    {
    case TeamPick: return CT_UI("Klicke oben ein Team an oder wechsle mit den Pfeiltasten. Online spielst du immer mit Team 1.","Click a team above or switch with the arrow keys. Online you always play as Team 1.");
    case TeamName: return CT_UI("Anklicken oder mit Enter umbenennen, bis 20 Zeichen.","Click or press Enter to rename, up to 20 characters.");
    case TeamColor: return CT_UI("Farbe anklicken oder mit den Pfeiltasten w\u00E4hlen. Durchgestrichene Farben geh\u00F6ren anderen Teams.","Click a color or choose with the arrow keys. Crossed-out colors belong to other teams.");
    case CatPick: return CT_UI("Bei weniger Katzen pro Team spielen die ersten der Liste.","With fewer cats per team, the first ones in the list play.");
    case CatName: return CT_UI("Anklicken oder mit Enter umbenennen, bis 16 Zeichen.","Click or press Enter to rename, up to 16 characters.");
    case LookFirst:
    case LookFirst+4: return CT_UI("Pr\u00E4gt Silhouette und Gang. Treffer, Tempo und Reichweite bleiben f\u00FCr alle Katzen gleich.","Shapes silhouette and gait. Hits, speed and range stay the same for all cats.");
    case LookFirst+6: return CT_FMT("Pr\u00E4gt Mimik und Gesten. Vom Computer gesteuert spielt die Katze als %s.","Shapes expressions and gestures. Under computer control, the cat plays as a %s.",ClawTeamUi::BotStyles[PreviewLook(6)].Show());
    case Dub-1: return CT_UI("Klang der Katze. V spielt eine Probe mit ihrer Sprechrolle.","How the cat sounds. V plays a sample with its voice role.");
    case Dub: return CT_UI("Feste Rollen haben Vorrang. Bei SFW ersetzt eine sichere Rolle den Erwachsenenhumor.","Fixed roles take priority. With SFW, a safe role replaces adult humor.");
    case Language: return CT_UI("Sprache oder Aus. Ein Sprachwechsel startet mit dem Familienpaket.","Language or Off. Changing the language starts with the family pack.");
    case Bank: return Edited.bFamilyOnly?CT_UI("Nur Familienstimmen. Filter unter Ton mit F1. Vorschau mit V.","Family voices only. Filter under Sound with F1. Preview with V."):CT_UI("V zum Anhören. Österreich derb enthält Kraftausdrücke. SFW gilt auch online.","Press V to listen. Rude Austrian contains strong language. SFW also applies online.");
    case Mix: return CT_UI("Freie Pl\u00E4tze erhalten verschiedene Rollen. Die Mischung wechselt je Partie.","Open slots get different roles. The mix changes every match.");
    case LocalOnly: return CT_UI("An ersetzt fremdsprachige Rollen durch dein Paket und begrenzt die Mischung.","On replaces roles in other languages with your pack and limits the mix.");
    case Tipsy: return CT_UI("Nur Hafenkneipe und 18+. Ab Runde 2 zunehmend beschwipst. V spielt die letzte Stufe.","Harbor Pub and 18+ only. Increasingly tipsy from round 2. V plays the final stage.");
    case Mouse: return CT_UI("Gilt f\u00FCr alle Spieler an diesem PC, von 0,20 bis 6,00.","Applies to all players on this PC, from 0.20 to 6.00.");
    case Save: return CT_UI("Ein Klick oder Enter speichert alle Teams in Clawtillery.json.","One click or Enter saves all teams in Clawtillery.json.");
    default: return CT_UI("Mit Mausrad, Pfeilfl\u00E4chen oder Pfeiltasten \u00E4nderst du den Wert f\u00FCr diese Katze.","Use the mouse wheel, arrow buttons or arrow keys to change this cat's value.");
    }
}

int32 FClawTeamEditor::PreviewLook(int32 Kind) const
{
    return FMath::Clamp(Edited.Teams[Team].Cats[Cat].Look[Kind],0,ClawTeamUi::Options[Kind].Count-1);
}

uint64 FClawTeamEditor::PreviewKey() const
{
    const FColor& Shade=Edited.Teams[Team].Color;
    uint64 Key=uint64(PreviewSeed());
    Key=(Key<<8)|uint64(Shade.R);
    Key=(Key<<8)|uint64(Shade.G);
    Key=(Key<<8)|uint64(Shade.B);
    for (int32 i=0;i<ClawTeamUi::PreviewLooks;++i) Key=(Key<<4)|uint64(PreviewLook(i));
    return Key|(uint64(Spin&15)<<58);
}

bool FClawTeamEditor::Unpack(const FString& Pixels, TArray<uint8>& Bytes)
{
    using namespace ClawTeamUi;
    Bytes.Reset();
    if (Pixels.Len()!=PreviewLetters || !FBase64::Decode(Pixels,Bytes) || Bytes.Num()!=PreviewBytes) return false;
    for (int32 i=3;i<PreviewBytes;i+=4)
    {
        if (Bytes[i]!=0) return true;
    }
    return false;
}

void FClawTeamEditor::MoveKnob(int32 Step)
{
    Knob=(Knob+Step+KnobCount)%KnobCount;
    Calm();
}

void FClawTeamEditor::SetKnob(int32 Id,int32 Value)
{
    Calm();
    if (Id<0 || Id>=KnobSave) return;
    const ClawTeamUi::FKnob& Dial=ClawTeamUi::Knobs[Id];
    if (Dial.Switch)
    {
        const bool bWanted=Value!=0;
        if (Edited.*Dial.Switch==bWanted) return;
        Keep(Now());
        Edited.*Dial.Switch=bWanted;
		if (Id==FamilyKnob && bWanted)
		{
			const int32 I=ClawCast::Index(Edited.VoiceBank);
			if (I<ClawCast::Count && !ClawCast::Banks[I].bSafe) Edited.VoiceBank=ClawCast::Banks[I/ClawCast::PerLanguage*ClawCast::PerLanguage].Key;
		}
    }
    else
    {
        const int32 Next=FMath::Clamp(Value,Dial.Lowest,Dial.Highest);
        if (Edited.*Dial.Level==Next) return;
        Keep(Now());
        Edited.*Dial.Level=Next;
    }
    bDirty=true;
}

void FClawTeamEditor::TurnKnob(int32 Step)
{
    if (Knob<0 || Knob>=KnobSave || Step==0) return;
    const ClawTeamUi::FKnob& Dial=ClawTeamUi::Knobs[Knob];
    if (Dial.Switch)
    {
        const bool bOn=Edited.*Dial.Switch;
        SetKnob(Knob,bOn?0:1);
        return;
    }
    // A value typed into the file by hand moves to the next full step first.
    const int32 Now=Edited.*Dial.Level;
    SetKnob(Knob,Step>0?(Now/Dial.Step+1)*Dial.Step:((Now+Dial.Step-1)/Dial.Step-1)*Dial.Step);
}

FString FClawTeamEditor::KnobText(int32 Id) const
{
    if (Id<0 || Id>=KnobSave) return FString();
    const ClawTeamUi::FKnob& Dial=ClawTeamUi::Knobs[Id];
    if (Dial.Switch)
    {
        const bool bOn=Edited.*Dial.Switch;
        return bOn?CT_UI("An","On"):CT_UI("Aus","Off");
    }
    if (Id==GraphicsKnob) return ClawTeamUi::GraphicsNames[Edited.Graphics].Show();
    const int32 Percent=Edited.*Dial.Level;
    if (Percent==0) return CT_UI("Stumm","Muted");
    return CT_FMT("%d %%","%d%%",Percent);
}

bool FClawTeamEditor::SelfTest(FString& Problem)
{
    using namespace ClawTeamUi;
    FClawTeamEditor Ed;
    auto Check=[&Problem](bool bGood,const TCHAR* Why) { if (!bGood) Problem=Why; return bGood; };
    Ed.Row=CatName;
    Ed.Insert(TEXT("M\u00FC\u00DFli\r\n"));
    if (!Check(Ed.Typed.Equals(TEXT("M\u00FC\u00DFli"),ESearchCase::CaseSensitive) && Ed.Caret==5,TEXT("Team-Editor: Umlaute"))) return false;
    Ed.Insert(FString::ChrN(40,TEXT('x')));
    if (!Check(Ed.Typed.Len()==CatLimit && Ed.Caret==CatLimit,TEXT("Team-Editor: Namenslaenge"))) return false;
    Ed.bAll=true;
    Ed.Erase(false);
    if (!Check(Ed.Typed.IsEmpty() && Ed.Caret==0,TEXT("Team-Editor: Loeschen"))) return false;
    const TCHAR Hidden[]={TCHAR(0x200B),TCHAR(0x202E),TCHAR(0xFEFF),TCHAR(0)};
    Ed.Insert(Hidden);
    if (!Check(Ed.Typed.IsEmpty() && Ed.Caret==0,TEXT("Team-Editor: Unsichtbare Zeichen"))) return false;
    // A name from the file may hold an emoji. It takes two places but moves and goes as one.
    const FString Smile=FString(TEXT("A\U0001F63A"))+TEXT("b");
    Ed.Typed=Smile;
    Ed.Go(2,-1);
    const bool bBack=Ed.Caret==1;
    Ed.Erase(true);
    const bool bAhead=Ed.Typed==TEXT("Ab") && Ed.Caret==1;
    Ed.Typed=Smile;
    Ed.Go(2,1);
    const bool bOver=Ed.Caret==3;
    Ed.Erase(false);
    const bool bBehind=Ed.Typed==TEXT("Ab") && Ed.Caret==1;
    Ed.Erase(false);
    Ed.Erase(false);
    if (!Check(bBack && bAhead && bOver && bBehind && Ed.Typed==TEXT("b") && Ed.Caret==0,TEXT("Team-Editor: Emoji im Namen"))) return false;
    // The longest usual error has to end above the voice box, also with the larger type of small windows.
    const FString Fault=TEXT("Clawtillery.json wurde außerhalb des Spiels geändert. Die Änderungen wurden nicht gespeichert, die Datei bleibt unverändert.");
    auto Normal=[](const FString& Words,float Size) { return Words.Len()*Size*.43f; };
    auto Small=[](const FString& Words,float Size) { return Words.Len()*Size*.54f; };
    const float Tight=AdviceSize(Fault,800.f,86.f,Small);
    if (!Check(AdviceSize(Fault,800.f,86.f,Normal)==26.f && Tight<26.f && Tight>=20.f && AdviceSize(TEXT("Kurz"),800.f,86.f,Small)==26.f,
        TEXT("Team-Editor: Hinweis in kleinen Fenstern"))) return false;
    for (int32 i=0;i<4;++i) Ed.Edited.Teams[i].Color=Paints[i].Color;
    Ed.Row=TeamColor;
    Ed.Change(1);
    const bool bSkips=PaintIndex(Ed.Edited.Teams[0].Color)==4;
    Ed.Change(-1);
    if (!Check(bSkips && PaintIndex(Ed.Edited.Teams[0].Color)==0,TEXT("Team-Editor: Farbwahl"))) return false;
    for (int32 i=0;i<8;++i)
    {
        const int32& Value=Ed.Edited.Teams[0].Cats[0].Look[i];
        Ed.Row=LookFirst+i;
        Ed.Change(-1);
        const bool bLast=Value==Options[i].Count-1;
        Ed.Change(1);
        if (!Check(bLast && Value==0,TEXT("Team-Editor: Auswahlgrenzen"))) return false;
    }
    const FString First=Ed.Edited.VoiceBank;
    Ed.Row=Bank;
    for (int32 i=0;i<BankCount;++i) Ed.Change(1);
    if (!Check(Ed.Edited.VoiceBank==First,TEXT("Team-Editor: Sprachpaket"))) return false;
    Ed.Row=Language;
    Ed.Change(1);
    Ed.Row=Bank;
    Ed.Change(1);Ed.Change(1);
    if (!Check(Ed.Edited.VoiceBank==TEXT("endry"),TEXT("Team-Editor: Deadpan"))) return false;
    Ed.Row=Dub;
    for (int32 i=0;i<10;++i) Ed.Change(1);
    if (!Check(FString(Banks[Ed.VoicePreview()].Key)==TEXT("enroast"),TEXT("Team-Editor: British Roast"))) return false;
    Ed.Edited.VoiceBank=TEXT("defamily");
    if (!Check(FString(Banks[Ed.VoicePreview()].Key)==TEXT("entoon"),TEXT("Team-Editor: SFW"))) return false;
    Ed.Edited.Teams[0].Cats[0].Look[8]=0;
    Ed.Row=Mouse;
    for (int32 i=0;i<60;++i) Ed.Change(1);
    const bool bTop=FMath::IsNearlyEqual(Ed.Edited.Sensitivity,6.,1.e-6);
    for (int32 i=0;i<60;++i) Ed.Change(-1);
    if (!Check(bTop && FMath::IsNearlyEqual(Ed.Edited.Sensitivity,.2,1.e-6),TEXT("Team-Editor: Maustempo"))) return false;
    Ed.bDirty=false;
    Ed.Change(-1);
    const bool bIdle=!Ed.bDirty;
    Ed.Change(1);
    if (!Check(bIdle && Ed.bDirty,TEXT("Team-Editor: Maustempo ohne Aenderung"))) return false;
    FClawProfile::FCat& Pet=Ed.Edited.Teams[0].Cats[0];
    const uint64 Key=Ed.PreviewKey();
    Ed.ShotKey=Key;
    Ed.ShotAt=10.;
    if (!Check(Ed.ShotActive(10.73) && !Ed.ShotActive(9.9) && !Ed.ShotActive(11.4),TEXT("Team-Editor: Probeschuss und Tonfenster"))) return false;
    Ed.ShotKey=0;
    if (!Check(!Ed.ShotActive(10.2),TEXT("Team-Editor: Fremde Vorschau"))) return false;
    Ed.ShotAt=0.;
    Pet.Name=TEXT("Probe");
    Pet.Look[7]=1;
    if (!Check(Key!=0 && Ed.PreviewSeed()==2 && Ed.PreviewKey()==Key,TEXT("Team-Editor: Vorschau ohne Anlass"))) return false;
    for (int32 i=0;i<PreviewLooks;++i)
    {
        Pet.Look[i]=1;
        const bool bNew=Ed.PreviewKey()!=Key;
        Pet.Look[i]=0;
        if (!Check(bNew && Ed.PreviewKey()==Key,TEXT("Team-Editor: Vorschau Aussehen"))) return false;
    }
    FColor& Shade=Ed.Edited.Teams[0].Color;
    const FColor OldShade=Shade;
    Shade=FColor(OldShade.R,OldShade.G,uint8(OldShade.B^1));
    const bool bShadeSeen=Ed.PreviewKey()!=Key;
    Shade=OldShade;
    Ed.Team=3;
    Ed.Cat=3;
    if (!Check(bShadeSeen && Ed.PreviewSeed()==17 && Ed.PreviewKey()!=Key,TEXT("Team-Editor: Vorschau Auswahl"))) return false;
    uint32 Seeds=0;
    bool bSeedInKey=true;
    for (int32 i=0;i<16;++i)
    {
        Ed.Team=i%4;
        Ed.Cat=i/4;
        Seeds|=1u<<Ed.PreviewSeed();
        if ((Ed.PreviewKey()>>52)!=uint64(Ed.PreviewSeed())) bSeedInKey=false;
    }
    if (!Check(bSeedInKey && Seeds==0x3FFFCu,TEXT("Team-Editor: Vorschau Plaetze"))) return false;

    // Rolling touches one cat only and never its name, role, language or SFW choice.
    FClawTeamEditor Work;
    Work.Team=1;
    Work.Cat=2;
    Work.Row=LookFirst+1;
    FClawProfile::FCat& Marked=Work.Edited.Teams[1].Cats[2];
    Marked.Look[8]=10;
    Work.Saved=Work.Now();
    const FRandomStream Dice(22);
    bool bOnlyMarked=true;
    for (int32 i=0;i<40;++i)
    {
        const int32 OldBreed=Marked.Look[0], OldFur=VisibleFur(Marked);
        Work.Roll(Dice);
        bOnlyMarked=bOnlyMarked && (Marked.Look[0]!=OldBreed || VisibleFur(Marked)!=OldFur);
        for (int32 j=0;j<4;++j)
        {
            const FClawProfile::FCat& Other=Work.Edited.Teams[1].Cats[j];
            bOnlyMarked=bOnlyMarked && (j==2 || Marked.Look[0]!=Other.Look[0] || VisibleFur(Marked)!=VisibleFur(Other));
        }
        FClawProfile Rest=Work.Edited;
        for (int32 k=0;k<8;++k)
        {
            bOnlyMarked=bOnlyMarked && Marked.Look[k]>=0 && Marked.Look[k]<Options[k].Count;
            Rest.Teams[1].Cats[2].Look[k]=Work.Saved.Teams[1].Cats[2].Look[k];
        }
        bOnlyMarked=bOnlyMarked && SameEdits(Rest,Work.Saved);
    }
    if (!Check(bOnlyMarked && Work.bDirty && Work.Past.Num()==40,TEXT("Team-Editor: Wuerfeln"))) return false;
    int32 Undone=0;
    while (Work.Undo()) ++Undone;
    if (!Check(Undone==40 && !Work.bDirty && SameEdits(Work.Edited,Work.Saved),TEXT("Team-Editor: Rueckgaengig"))) return false;
    Work.Change(1);
    Work.Team=0;
    Work.Cat=0;
    Work.Row=Save;
    Work.Change(1);
    const bool bOneStep=Work.Past.Num()==1 && Work.Undo();
    if (!Check(bOneStep && Work.Team==1 && Work.Cat==2 && Work.Row==LookFirst+1 && !Work.bDirty,TEXT("Team-Editor: Rueckgaengig am Ort"))) return false;
    for (int32 i=0;i<UndoLimit+5;++i) Work.Roll(Dice);
    const bool bCapped=Work.Past.Num()==UndoLimit;
    while (Work.Undo()) {}
    if (!Check(bCapped && Work.bDirty,TEXT("Team-Editor: Grenze fuer Rueckgaengig"))) return false;
    const bool bRestored=Work.CanRestore() && Work.Restore() && !Work.bDirty && SameEdits(Work.Edited,Work.Saved) && !Work.Restore();
    const bool bRolledBack=Work.Undo() && Work.bDirty && Work.CanRestore();
    Work.Edited.Teams[0].Name=TEXT("Anders");
    if (!Check(bRestored && bRolledBack && Work.Restore() && Work.bDirty,TEXT("Team-Editor: Zuruecksetzen"))) return false;

    // The shown role is the one that really speaks, together with the reason.
    FClawTeamEditor Choir;
    int32& Pick=Choir.Edited.Teams[0].Cats[0].Look[8];
    auto Sings=[&Choir](const TCHAR* Package,EVoice Why,int32 Actor,bool bWaits)
    {
        Choir.Edited.VoiceBank=Package;
        const FVoice Heard=Choir.Voice(0);
        return Heard.Why==Why && Heard.Actor==Actor && Heard.IsHeld()==bWaits && Choir.VoicePreview()==Actor && !Choir.VoiceNote(Heard).IsEmpty();
    };
    bool bVoices=Sings(TEXT("dedry"),EVoice::Package,2,false);
    Pick=10;
    bVoices=bVoices && Sings(TEXT("dedry"),EVoice::Fixed,16,false) && Sings(TEXT("defamily"),EVoice::Safe,23,true)
        && Sings(TEXT("off"),EVoice::Off,ClawCast::Count,true);
    Choir.Edited.bOnlyMyLanguage=true;
    bVoices=bVoices && Sings(TEXT("dedry"),EVoice::Language,2,true) && Sings(TEXT("endry"),EVoice::Fixed,16,false);
    Pick=1;
    bVoices=bVoices && Sings(TEXT("defamily"),EVoice::Mixed,11,false) && !Choir.Voice(0).bVaries;
    Choir.Edited.bOnlyMyLanguage=false;
    bVoices=bVoices && Sings(TEXT("dedry"),EVoice::Mixed,4,false) && Choir.Voice(0).bVaries;
    if (!Check(bVoices,TEXT("Team-Editor: Wirksame Sprechrolle"))) return false;

    bool bGaits=true;
    FClawProfile::FCat Walker;
    for (int32 i=0;i<8*4*4;++i)
    {
        Walker.Look[0]=i%8;
        Walker.Look[4]=i/8%4;
        Walker.Look[6]=i/32;
        for (int32 k=0;k<GaitCount;++k) bGaits=bGaits && GaitShare(Walker,k)>0.f && GaitShare(Walker,k)<=1.f;
    }
    if (!Check(bGaits,TEXT("Team-Editor: Gangkarte"))) return false;

    for (int32 i=0;i<KnobSave;++i)
    {
        const FKnob& Dial=Knobs[i];
        bool bRange=false;
        Ed.Knob=i;
        if (Dial.Switch)
        {
            Ed.TurnKnob(1);
            bRange=Ed.Edited.*Dial.Switch;
            Ed.TurnKnob(-1);
            bRange=bRange && !(Ed.Edited.*Dial.Switch);
        }
        else
        {
            for (int32 k=0;k<12;++k) Ed.TurnKnob(1);
            bRange=Ed.Edited.*Dial.Level==Dial.Highest;
            for (int32 k=0;k<12;++k) Ed.TurnKnob(-1);
            Ed.bDirty=false;
            Ed.TurnKnob(-1);
            bRange=bRange && Ed.Edited.*Dial.Level==Dial.Lowest && !Ed.bDirty;
        }
        if (!Check(bRange,TEXT("Team-Editor: Ton und Kamera"))) return false;
    }
    Ed.Knob=MusicKnob;
    Ed.SetKnob(MusicKnob,35);
    Ed.TurnKnob(1);
    const bool bStepUp=Ed.bDirty && Ed.Edited.MusicVolume==40;
    Ed.SetKnob(MusicKnob,35);
    Ed.TurnKnob(-1);
    const bool bStepDown=Ed.Edited.MusicVolume==30;
    Ed.Knob=SpeechKnob;
    Ed.Tell(TEXT("Hinweis"));
    Ed.MoveKnob(-1);
    if (!Check(bStepUp && bStepDown && Ed.Knob==KnobSave && Ed.FlashUntil==0.,TEXT("Team-Editor: Reglerschritte"))) return false;
    Ed.Edited.VoiceBank=TEXT("at");
	Ed.SetKnob(FamilyKnob,1);
	Ed.Row=Bank;
	if (!Check(Ed.VoicePreview()==0,TEXT("Familienfilter ersetzt derben Dialekt"))) return false;
	Ed.SetKnob(FamilyKnob,0);
	Ed.SetKnob(GraphicsKnob,FClawProfile::Ultra);
    const bool bGraphics=Ed.Edited.Graphics==FClawProfile::Ultra && Ed.KnobText(GraphicsKnob)==TEXT("Ultra");
    if (!Check(bGraphics && Ed.Undo() && Ed.Edited.Graphics==FClawProfile::AutoGraphics,TEXT("Team-Editor: Grafikstufe"))) return false;
    TArray<uint8> Bytes,Back;
    Bytes.SetNumZeroed(PreviewBytes);
    const bool bBlank=Unpack(FBase64::Encode(Bytes),Back);
    Bytes[PreviewBytes/2+3]=255;
    FString Sent=FBase64::Encode(Bytes);
    const bool bIntact=Unpack(Sent,Back) && Back==Bytes;
    const bool bShort=Unpack(Sent.LeftChop(4),Back);
    const bool bLong=Unpack(Sent+TEXT("AAAA"),Back);
    const bool bEmpty=Unpack(FString(),Back);
    Sent[8]=TEXT('?');
    const bool bBroken=Unpack(Sent,Back);
    return Check(bIntact && !bBlank && !bShort && !bLong && !bEmpty && !bBroken,TEXT("Team-Editor: Vorschaubild"));
}

bool AClawController::TeamsOpen() const
{
    return bSetupOpen && TeamEditor.IsValid() && TeamEditor->bOpen;
}

bool AClawController::PreviewDue() const
{
    if (!TeamsOpen() || bOnline || !bReady || !bPausedLocal) return false;
    const auto* HUD=Cast<AClawHUD>(GetHUD());
    bool bHeld=false;
    if (!HUD || !HUD->Frame.IsValid() || !HUD->Frame->TryGetBoolField(TEXT("paused"),bHeld) || !bHeld) return false;
    const uint64 Key=TeamEditor->PreviewKey();
    return Key!=FitKey && !HUD->HasTeamPreview(Key);
}

void AClawController::AddPreview(FJsonObject& Packet)
{
    if (!PreviewDue()) return;
    const FClawTeamEditor& Ed=*TeamEditor;
    const FColor& Shade=Ed.Edited.Teams[Ed.Team].Color;
    FitTicket=FitTicket==MAX_int32?1:FitTicket+1;
    FitKey=Ed.PreviewKey();
    bFitSent=true;
    TArray<TSharedPtr<FJsonValue>> Rgb,Looks;
    Rgb.Add(MakeShared<FJsonValueNumber>(Shade.R/255.));
    Rgb.Add(MakeShared<FJsonValueNumber>(Shade.G/255.));
    Rgb.Add(MakeShared<FJsonValueNumber>(Shade.B/255.));
    for (int32 i=0;i<8;++i) Looks.Add(MakeShared<FJsonValueNumber>(double(Ed.PreviewLook(i))));
    const auto Wish=MakeShared<FJsonObject>();
    Wish->SetNumberField(TEXT("ticket"),FitTicket);
    Wish->SetNumberField(TEXT("seed"),Ed.PreviewSeed());
    Wish->SetNumberField(TEXT("spin"),Ed.Spin);
    Wish->SetArrayField(TEXT("color"),Rgb);
    Wish->SetArrayField(TEXT("look"),Looks);
    Packet.SetObjectField(TEXT("fitting"),Wish);
}

void AClawController::TakePreview(const TSharedPtr<FJsonObject>& Frame)
{
    if (!bFitSent) return;
    bFitSent=false;
    const TSharedPtr<FJsonObject>* Reply=nullptr;
    FString Pixels;
    int32 Ticket=0;
    const bool bOurs=Frame->TryGetObjectField(TEXT("fitting"),Reply)
        && (*Reply)->TryGetNumberField(TEXT("ticket"),Ticket) && Ticket==FitTicket
        && (*Reply)->TryGetStringField(TEXT("pixels"),Pixels);
    Frame->RemoveField(TEXT("fitting"));
    if (!TeamsOpen() || TeamEditor->PreviewKey()!=FitKey) {FitKey=0;return;}
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (!bOurs || !HUD || !HUD->TakeTeamPreview(FitKey,Pixels))
    {
        UE_LOG(LogTemp,Warning,TEXT("Clawtillery: Keine gueltige Katzenvorschau, die Farbskizze bleibt."));
    }
}

void AClawController::ForgetPreview()
{
    FitKey=0;
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->DropTeamPreview();
}

void AClawController::OpenTeams()
{
    if (!TeamEditor.IsValid()) TeamEditor=MakeShared<FClawTeamEditor>();
    if (auto* HUD=Cast<AClawHUD>(GetHUD())) HUD->TeamEditor=TeamEditor;
    if (!Profile.bActive)
    {
        TeamEditor->Tell(CT_UI("Clawtillery.json ist nicht nutzbar, siehe Teams.txt.","Clawtillery.json cannot be used, see Teams.txt."));
        return;
    }
    *TeamEditor=FClawTeamEditor();
    TeamEditor->Edited=Profile;
	const int32 FamilyPick=ClawCast::Index(Profile.VoiceBank);
	if (Profile.bFamilyOnly && FamilyPick<ClawCast::Count && !ClawCast::Banks[FamilyPick].bSafe)
		TeamEditor->Edited.VoiceBank=ClawCast::Banks[FamilyPick/ClawCast::PerLanguage*ClawCast::PerLanguage].Key;
    TeamEditor->Saved=TeamEditor->Now();
    TeamEditor->bOpen=true;
    ForgetPreview();
    if (bProbe)
    {
        TeamEditor->Row=FClawTeamEditor::LookFirst;
        PreviewUntil=FPlatformTime::Seconds()+30.;
    }
    if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
    // Volume zero plays nothing but loads the clips, or the first test shot of a session stays silent.
    if (auto* Sounds=UClawEffects::For(this)) Sounds->SampleLaunch(0.f);
}

void AClawController::CloseTeams(const FString& Note)
{
    EndTeamText(false);
    TeamEditor->bOpen=false;
    TeamEditor->bAskDiscard=false;
    ForgetPreview();
    TeamEditor->FlashUntil=0;
    if (!Note.IsEmpty()) TeamEditor->Tell(Note);
    if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
}

void AClawController::SaveTeams()
{
    FClawTeamEditor& Ed=*TeamEditor;
    Ed.bAskDiscard=false;
    if (!Ed.bDirty) {CloseTeams(CT_UI("Keine \u00C4nderungen.","No changes."));return;}
    FString Why;
    const FString OldNotice=Profile.Notice;
    const bool bNewGraphics=Profile.Graphics!=Ed.Edited.Graphics;
    const bool bSaved=Profile.SaveTeamEdits(Ed.Edited,Why);
    auto* HUD=Cast<AClawHUD>(GetHUD());
    if (bSaved && HUD)
    {
        HUD->TakeRoster(Profile);
        // Saving settles the notice. TickNotice only removes one that the profile still holds.
        if (!OldNotice.IsEmpty() && HUD->Problem==OldNotice) HUD->Problem.Empty();
    }
    if (bSaved) NoticeUntil=0.;
    if (bSaved && bNewGraphics) CloseTeams(CT_UI("Gespeichert. Neue Grafik nach einem Neustart.","Saved. New graphics apply after a restart."));
    else if (bSaved) CloseTeams(Ed.bOptions?CT_UI("Gespeichert. Teams gelten ab dem n\u00E4chsten Match.","Saved. Teams apply from the next match."):CT_UI("Gespeichert. Gilt ab dem n\u00E4chsten Match.","Saved. Applies from the next match."));
    else Ed.Error=Why.IsEmpty()?FString(CT_UI("Speichern fehlgeschlagen.","Saving failed.")):Why;
}

void AClawController::BeginTeamText()
{
    UGameViewportClient* Screen=GetWorld()?GetWorld()->GetGameViewport():nullptr;
    if (!Screen || !FSlateApplication::IsInitialized()) return;
    FClawTeamEditor& Ed=*TeamEditor;
    Ed.Typed=Ed.EditName().Left(Ed.Limit());
    Ed.Caret=Ed.Typed.Len();
    Ed.bAll=Ed.Caret>0;
    Ed.Finish=0;
    Ed.Error.Empty();
    Ed.bTyping=true;
    Ed.Input=SNew(SClawNameInput,TeamEditor.ToSharedRef());
    Screen->AddViewportWidgetContent(Ed.Input.ToSharedRef(),100);
    FSlateApplication::Get().SetKeyboardFocus(Ed.Input,EFocusCause::SetDirectly);
}

void AClawController::EndTeamText(bool bKeep)
{
    if (!TeamEditor.IsValid() || !TeamEditor->bTyping) return;
    FClawTeamEditor& Ed=*TeamEditor;
    Ed.bTyping=false;
    Ed.Finish=0;
    if (bKeep)
    {
        const FString Clean=Ed.Typed.TrimStartAndEnd();
        FString& Target=Ed.EditName();
        if (Clean.IsEmpty()) Ed.Error=CT_UI("Der Name darf nicht leer sein.","The name cannot be empty.");
        else if (!Clean.Equals(Target,ESearchCase::CaseSensitive))
        {
            const FClawTeamEditor::FState Before=Ed.Now();
            Target=Clean;
            Ed.Keep(Before);
        }
    }
    UGameViewportClient* Screen=GetWorld()?GetWorld()->GetGameViewport():nullptr;
    if (Screen && Ed.Input.IsValid()) Screen->RemoveViewportWidgetContent(Ed.Input.ToSharedRef());
    Ed.Input.Reset();
    if (FSlateApplication::IsInitialized()) FSlateApplication::Get().SetAllUserFocusToGameViewport();
}

bool AClawController::TickTeams()
{
    if (!bTeamKeyFree && PlayerInput)
    {
        bTeamKeyFree=true;
        PlayerInput->DebugExecBindings.RemoveAll([](const FKeyBind& Bind) { return Bind.Key==EKeys::F1; });
    }
    if (!TeamsOpen())
    {
        if (bProbe || bAskHost || !Pressed(EKeys::F1)) return false;
        OpenTeams();
        return true;
    }
    if (bProbe)
    {
        if (ReviewHold==0 && PreviewUntil>0. && FPlatformTime::Seconds()>PreviewUntil)
        {
            PreviewUntil=0.;
            Fail(CT_UI("Die Katzenvorschau kam nicht rechtzeitig.","The cat preview did not arrive in time."));
        }
        return true;
    }
    FClawTeamEditor& Ed=*TeamEditor;
    if (Ed.bTyping)
    {
        if (Ed.Finish==0)
        {
            if (Pressed(EKeys::Enter)) Ed.Finish=1;
            else if (Pressed(EKeys::Escape)) Ed.Finish=-1;
            else if (Tap.Type==EClawTap::Erase) Ed.Erase(false);
            else if (Tap.Type==EClawTap::Letter)
            {
                if (Tap.Step==0) Ed.Insert(FString::Chr(TCHAR(Tap.Index)));
                else if (!Ed.bAll && Ed.Typed.IsValidIndex(Ed.Caret-1)) Ed.Typed[Ed.Caret-1]=ClawTeamUi::FlipCase(Ed.Typed[Ed.Caret-1]);
            }
            else if (Tap.Type==EClawTap::Paste)
            {
                FString Clip;
                FPlatformApplicationMisc::ClipboardPaste(Clip);
                Ed.Insert(Clip);
            }
            else if (Tap.Type==EClawTap::Caret)
            {
                const int32 Length=Ed.Typed.Len();
                Ed.Go(Tap.Step==0?Tap.Index:Ed.bAll?(Tap.Step<0?0:Length):Ed.Caret+Tap.Step,Tap.Step);
            }
        }
        if (Ed.Finish!=0) EndTeamText(Ed.Finish>0);
        else if (FSlateApplication::Get().IsActive() && Ed.Input.IsValid() && !Ed.Input->HasKeyboardFocus())
            FSlateApplication::Get().SetKeyboardFocus(Ed.Input,EFocusCause::SetDirectly);
        return true;
    }
    const bool bEnter=Pressed(EKeys::Enter), bEscape=Pressed(EKeys::Escape);
    if (Ed.bAskDiscard)
    {
        if (bEnter) SaveTeams();
        else if (bEscape) Ed.bAskDiscard=false;
        else if (Pressed(EKeys::Delete)) CloseTeams(CT_UI("\u00C4nderungen verworfen.","Changes discarded."));
        return true;
    }
    if (bEscape)
    {
        if (Ed.bDirty) Ed.bAskDiscard=true;
        else CloseTeams(FString());
        return true;
    }
    if (Pressed(EKeys::F1))
    {
        Ed.bOptions=!Ed.bOptions;
        Ed.Calm();
        return true;
    }
    if (Pressed(EKeys::Z))
    {
        if (!Ed.Undo()) Ed.Tell(CT_UI("Es gibt nichts r\u00FCckg\u00E4ngig zu machen.","There is nothing to undo."));
        else if (Ed.Edited.VoiceBank==TEXT("off"))
        {
            if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
        }
        return true;
    }
    if (Ed.bOptions)
    {
        if (Tap.Type==EClawTap::Save || (bEnter && Ed.Knob==FClawTeamEditor::KnobSave))
        {
            Ed.Knob=FClawTeamEditor::KnobSave;
            SaveTeams();
            return true;
        }
        if (bEnter) {Ed.Knob=FClawTeamEditor::KnobSave;return true;}
        if (Tap.Type==EClawTap::Detail)
        {
            const bool bSet=Tap.Index>=FClawTeamEditor::KnobSetTap;
            const int32 Id=Tap.Index-(bSet?FClawTeamEditor::KnobSetTap:FClawTeamEditor::KnobTap);
            const int32 Notch=FMath::Clamp(Tap.Wheel,-1,1);
            if (Id<0 || Id>=FClawTeamEditor::KnobSave) return true;
            if (Notch!=0 && !bSet && Tap.Step==ClawTeamUi::PickOnly) {Ed.MoveKnob(-Notch);return true;}
            Ed.Knob=Id;
            Ed.Calm();
            if (Notch!=0) Ed.TurnKnob(Notch);
            else if (bSet) Ed.SetKnob(Id,Tap.Step);
            else if (Tap.Step==-1 || Tap.Step==1) Ed.TurnKnob(Tap.Step);
            return true;
        }
        const int32 Down=int32(Pressed(EKeys::Down) || Pressed(EKeys::S) || Pressed(EKeys::MouseScrollDown))
            -int32(Pressed(EKeys::Up) || Pressed(EKeys::W) || Pressed(EKeys::MouseScrollUp));
        const int32 More=int32(Pressed(EKeys::Right) || Pressed(EKeys::D))-int32(Pressed(EKeys::Left) || Pressed(EKeys::A));
        if (Down!=0) Ed.MoveKnob(Down);
        else if (More!=0) Ed.TurnKnob(More);
        return true;
    }
    const int32 OrbitStep=Pressed(EKeys::Q)?-1:Pressed(EKeys::E)?1:
        (Tap.Type==EClawTap::Detail && Tap.Index==1600)?FMath::Clamp(Tap.Wheel!=0?Tap.Wheel:Tap.Step,-1,1):0;
    if (OrbitStep)
    {
        Ed.Spin=(Ed.Spin+OrbitStep+16)%16;
        return true;
    }
    if (bEnter)
    {
        if (Ed.IsName()) BeginTeamText();
        else if (Ed.Row==FClawTeamEditor::Save) SaveTeams();
        else Ed.Row=FClawTeamEditor::Save;
        return true;
    }
    auto Adjust=[this,&Ed](int32 Way)
    {
        const bool bWasOff=Ed.Edited.VoiceBank==TEXT("off");
        Ed.Change(Way);
        if (!bWasOff && Ed.Edited.VoiceBank==TEXT("off"))
        {
            if (auto* Talker=FindComponentByClass<UClawLines>()) Talker->Silence();
        }
    };
    const int32 Wheel=FMath::Clamp(Tap.Wheel,-1,1);
    if (Tap.Type==EClawTap::Save)
    {
        Ed.Row=FClawTeamEditor::Save;
        SaveTeams();
        return true;
    }
    if (Tap.Type==EClawTap::Team || Tap.Type==EClawTap::Cat)
    {
        int32& Place=Tap.Type==EClawTap::Team?Ed.Team:Ed.Cat;
        Place=Wheel!=0?(Place+Wheel+4)%4:FMath::Clamp(Tap.Index,0,3);
        Ed.Calm();
        return true;
    }
    if (Tap.Type==EClawTap::Paint)
    {
        Ed.Row=FClawTeamEditor::TeamColor;
        Ed.Calm();
        if (Wheel!=0) {Ed.Change(Wheel);return true;}
        if (Tap.Index<0 || Tap.Index>=ClawTeamUi::PaintCount) return true;
        const int32 Holder=ClawTeamUi::PaintHolder(Ed.Edited,Ed.Team,Tap.Index);
        const FColor Wanted=ClawTeamUi::Paints[Tap.Index].Color;
        FColor& Shade=Ed.Edited.Teams[Ed.Team].Color;
        if (Holder>=0) Ed.Tell(CT_FMT("%s geh\u00F6rt schon Team %d.","%s already belongs to Team %d.",ClawTeamUi::Paints[Tap.Index].Name.Show(),Holder+1));
        else if (!ClawTeamUi::SameRgb(Shade,Wanted))
        {
            const FClawTeamEditor::FState Before=Ed.Now();
            Shade=Wanted;
            Ed.Keep(Before);
        }
        return true;
    }
    if (Tap.Type==EClawTap::Detail)
    {
        if (Tap.Index<0 || Tap.Index>=FClawTeamEditor::Save) return true;
        if (Wheel!=0 && Tap.Step==ClawTeamUi::PickOnly) {Ed.Move(-Wheel);return true;}
        Ed.Row=Tap.Index;
        Ed.Calm();
        if (Wheel!=0) Adjust(Wheel);
        else if (Tap.Step==-1 || Tap.Step==1) Adjust(Tap.Step);
        else if (Tap.Step==0 && Ed.IsName()) BeginTeamText();
        return true;
    }
    if (Pressed(EKeys::T))
    {
        const double Now=FPlatformTime::Seconds();
        if (Now-Ed.ShotAt>.45 || Ed.ShotKey!=Ed.PreviewKey())
        {
            Ed.ShotAt=Now;
            Ed.ShotKey=Ed.PreviewKey();
            if (auto* Sounds=UClawEffects::For(this)) Sounds->SampleLaunch(Ed.Edited.EffectsVolume*.01f);
        }
        return true;
    }
    if (Tap.Type==EClawTap::Listen || Pressed(EKeys::V))
    {
        if (Ed.Edited.VoiceBank==TEXT("off")) Ed.Tell(CT_UI("Das Sprachpaket ist ausgeschaltet.","The voice pack is turned off."));
        else if (Ed.Edited.SpeechVolume<=0) Ed.Tell(CT_UI("Die Stimmen stehen auf stumm. Der Regler liegt unter Ton, Kamera, Grafik (F1).","Voices are muted. The slider is under Sound & Graphics (F1)."));
        else if (auto* Talker=UClawLines::For(this))
        {
            Talker->SetVolume(Ed.Edited.SpeechVolume*.01f);
            const int32 Actor=Ed.VoicePreview();
            Talker->Preview(ClawCast::Banks[Actor].Key,Ed.Edited.Teams[Ed.Team].Cats[Ed.Cat].Look[7],Ed.Row==FClawTeamEditor::Tipsy && Ed.Edited.bTipsy);
        }
        return true;
    }

    if (Pressed(EKeys::R))
    {
        const FRandomStream Dice(static_cast<int32>(FPlatformTime::Cycles()));
        Ed.Roll(Dice);
        Ed.Tell(CT_FMT("Nur %s neu gew\u00FCrfelt. Name, Sprache und Sprechrolle bleiben. Z nimmt es zur\u00FCck.","Only %s was rerolled. Name, language and voice role stay. Z undoes it.",*Ed.Edited.Teams[Ed.Team].Cats[Ed.Cat].Name));
        return true;
    }
    if (Pressed(EKeys::X))
    {
        const TCHAR* const Outcome=Ed.Restore()?CT_UI(" ist wieder wie zuletzt gespeichert."," is back to the last saved version."):CT_UI(" ist unver\u00E4ndert."," is unchanged.");
        Ed.Tell(Ed.Edited.Teams[Ed.Team].Cats[Ed.Cat].Name+Outcome);
        return true;
    }
    if (Pressed(EKeys::Tab)) {Ed.Team=(Ed.Team+1)%4;Ed.Calm();return true;}
    static const FKey Numbers[]={EKeys::One,EKeys::Two,EKeys::Three,EKeys::Four};
    for (int32 i=0;i<4;++i)
    {
        if (WasInputKeyJustPressed(Numbers[i])) {Ed.Cat=i;Ed.Calm();return true;}
    }
    auto Axis=[this](const FKey& Back,const FKey& BackAlt,const FKey& Next,const FKey& NextAlt)
    {
        return int32(Pressed(Next) || Pressed(NextAlt))
            -int32(Pressed(Back) || Pressed(BackAlt));
    };
    int32 Line=Axis(EKeys::Up,EKeys::W,EKeys::Down,EKeys::S);
    if (Line==0) Line=Axis(EKeys::MouseScrollUp,EKeys::MouseScrollUp,EKeys::MouseScrollDown,EKeys::MouseScrollDown);
    const int32 Step=Axis(EKeys::Left,EKeys::A,EKeys::Right,EKeys::D);
    if (Line!=0) Ed.Move(Line);
    else if (Step!=0) Adjust(Step);
    return true;
}

bool AClawHUD::HasTeamPreview(uint64 Key) const
{
    return Key!=0 && Key==TeamPreviewKey && IsValid(TeamPreview.Get()) && TeamPreview->GetResource()!=nullptr;
}

bool AClawHUD::TakeTeamPreview(uint64 Key,const FString& Pixels)
{
    TArray<uint8> Bytes;
    if (!FClawTeamEditor::Unpack(Pixels,Bytes)) return false;
    UTexture2D* Image=UTexture2D::CreateTransient(ClawTeamUi::PreviewSide,ClawTeamUi::PreviewSide,PF_B8G8R8A8,NAME_None,
        TConstArrayView64<uint8>(Bytes.GetData(),Bytes.Num()));
    if (!Image) return false;
    if (Image->GetResource()==nullptr) Image->UpdateResource();
    DropTeamPreview();
    TeamPreview=Image;
    TeamPreviewKey=Key;
    return HasTeamPreview(Key);
}

void AClawHUD::DropTeamPreview()
{
    TeamPreviewKey=0;
    UTexture2D* Old=TeamPreview.Get();
    TeamPreview=nullptr;
    if (!IsValid(Old)) return;
    Old->ReleaseResource();
}

void AClawHUD::DrawTeamHint(float X,float Y,float W)
{
    using namespace ClawTeamUi;
    Fill(Srgb(27,42,70),X,Y,W,76.f);
    Fill(Gold,X,Y,5.f,76.f);
    Badge(EClawIcon::Teams,X+54.f,Y+38.f,68.f);
    // Two lines, the row is shared with the card for updates.
    const float TextX=X+104.f, TextW=W-204.f;
    if (TeamEditor.IsValid() && FPlatformTime::Seconds()<TeamEditor->FlashUntil)
    {
        Paragraph(TeamEditor->Flash,TextX,Y+(TextWidth(TeamEditor->Flash,24.f)<=TextW?26.f:10.f),TextW,24.f,Teal);
    }
    else
    {
        Label(CT_UI("Team anpassen","Customize Team"),TextX,Y+7.f,36.f,Cream,0.f,TextW);
        // Names the level of this session, so nobody has to look for the reason behind a simpler picture.
        // Only the level is kept, its name follows the language.
        static const int32 Tier=FParse::Param(FCommandLine::Get(),TEXT("ClawLow"))?0:
            FParse::Param(FCommandLine::Get(),TEXT("ClawMedium"))?1:2;
        const FString Grade=Tier==0?TEXT("Low"):Tier==1?CT_UI("Mittel","Medium"):TEXT("Ultra");
        Label(FString(CT_UI("Ton, Kamera, Grafik: ","Sound & Graphics: "))+Grade,TextX,Y+46.f,22.f,Muted,0.f,TextW);
    }
    Fill(Gold,X+W-88.f,Y+18.f,68.f,40.f);
    Label(TEXT("F1"),X+W-54.f,Y+22.f,30.f,Solid,.5f);
}

bool AClawHUD::DrawTeamEditor()
{
    using namespace ClawTeamUi;
    using FEd=FClawTeamEditor;
    if (!bSetup || !TeamEditor.IsValid() || !TeamEditor->bOpen) return false;
    BlockMenu(EClawLayer::Teams);
    static const EClawIcon RowIcons[]={EClawIcon::Teams,EClawIcon::Flag,EClawIcon::Palette,EClawIcon::Cat,EClawIcon::Tag,
        EClawIcon::Breed,EClawIcon::Fur,EClawIcon::Eye,EClawIcon::Hat,EClawIcon::Body,EClawIcon::Outfit,EClawIcon::Mood,EClawIcon::Mic,
        EClawIcon::Mic,EClawIcon::Globe,EClawIcon::Language,EClawIcon::Teams,EClawIcon::Globe,EClawIcon::Mood,EClawIcon::Mouse,EClawIcon::Save};
    static_assert(int32(UE_ARRAY_COUNT(RowIcons))==int32(FEd::RowCount));
    const FEd& Ed=*TeamEditor;
    const FClawProfile::FTeam& Side=Ed.Edited.Teams[Ed.Team];
    const FClawProfile::FCat& Pet=Side.Cats[Ed.Cat];
    const FLinearColor Tint=Readable(Side.Color);
    const FLinearColor OnTint=Tint.GetLuminance()>.18f?Solid:Cream;
    const FLinearColor Plate=Srgb(16,24,47);
    const FLinearColor Rich=FMath::Lerp(Solid,Tint,.14f);
    const FLinearColor Ray=FMath::Lerp(Solid,Tint,.26f);
    const FLinearColor Glow=FMath::Lerp(Solid,Tint,.36f);
    const float W=FMath::Min(ViewW-144.f,1776.f), X=(ViewW-W)*.5f, Base=(ViewH-1080.f)*.5f;
    auto Outline=[this](float L,float T,float Wide,float High,const FLinearColor& Shade,float Thick)
    {
        Fill(Shade,L,T,Wide,Thick);
        Fill(Shade,L,T+High-Thick,Wide,Thick);
        Fill(Shade,L,T+Thick,Thick,High-Thick*2.f);
        Fill(Shade,L+Wide-Thick,T+Thick,Thick,High-Thick*2.f);
    };
    // Below about 1075 x 605 pixels, fewer and larger elements replace the fine print.
    const bool bSmall=Unit<.56f;
    const FEd::FVoice Heard=Ed.Voice(Ed.Cat);
    const bool bHeld=Heard.IsHeld();
    auto Act=[this,&Outline,&Plate](const FKey& Key,const TCHAR* Face,const TCHAR* Words,float L,float T,float Wide,float High,bool bReady)
    {
        const float Swell=High>70.f?1.3f:1.f, KeySide=34.f*Swell, CapT=T+(High-KeySide)*.5f;
        Fill(bReady?DeepTeal:Plate,L,T,Wide,High);
        Outline(L,T,Wide,High,bReady?Gold:Slot,2.f);
        Fill(bReady?Gold:Slot,L+10.f,CapT,KeySide,KeySide);
        Label(Face,L+10.f+KeySide*.5f,CapT+3.f*Swell,26.f*Swell,bReady?Solid:Muted,.5f,KeySide);
        Label(Words,L+20.f+KeySide,CapT+2.f*Swell,27.f*Swell,bReady?Cream:Muted,0.f,Wide-KeySide-30.f);
        if (bReady) Button(Key,L,T,Wide,High);
    };

    Fill(Srgb(4,6,16,.94f),0.f,0.f,ViewW,ViewH);
    Fill(Tint,0.f,0.f,ViewW,6.f);
    Crest(X+44.f,Base+64.f,38.f);
    Label(CT_UI("Team anpassen","Customize Team"),X+108.f,Base+14.f,58.f,Cream,0.f,ClawUi::English()?448.f:700.f);
    // The heading takes the network warning. Its toast would cover the first rows and the portrait.
    bShieldInSetup=bShieldWarning;
    if (bShieldWarning) Label(CT_UI("Shields Up nicht best\u00E4tigt. Wenn kein Raum mehr offen ist, bitte Tailscale pr\u00FCfen.","Shields Up not confirmed. If no room is open anymore, please check Tailscale."),X+110.f,Base+79.f,26.f,Alarm,0.f,W-110.f);
    else Label(Ed.bOptions?CT_UI("Lokale Einstellungen werden mit den Teams gespeichert. Menüsprache und Maustempo findest du im Hauptmenü unter O.","Local settings are saved with your teams. For menu language and mouse speed, press O in the main menu.")
        :CT_UI("Online spielst du mit Team 1. Änderungen gelten ab dem nächsten Match. Menüsprache und Maustempo im Hauptmenü unter O.","Team 1 plays online. Changes apply next match. For menu language and mouse speed, press O in the main menu."),X+110.f,Base+79.f,26.f,Muted,0.f,W-110.f);
    if (!Ed.bTyping)
    {
        const float BackX=X+W-212.f;
        Fill(Plate,BackX,Base+28.f,212.f,62.f);
        Outline(BackX,Base+28.f,212.f,62.f,Muted,2.f);
        Badge(EClawIcon::Back,BackX+37.f,Base+59.f,46.f);
        Label(CT_UI("Zur\u00FCck","Back"),BackX+72.f,Base+41.f,30.f,Cream);
        Button(EKeys::Escape,BackX,Base+28.f,212.f,62.f);
        if (Ed.bDirty)
        {
            Badge(EClawIcon::Save,BackX-54.f,Base+59.f,48.f);
            Label(CT_UI("Noch nicht gespeichert","Not saved yet"),BackX-88.f,Base+42.f,28.f,Gold,1.f,360.f);
        }
    }

    const float TabW=(W-48.f)/4.f, TabH=68.f, TabY=Base+122.f;
    for (int32 i=0;i<4;++i)
    {
        const FClawProfile::FTeam& Each=Ed.Edited.Teams[i];
        const FLinearColor Mark=Readable(Each.Color);
        const bool bOn=i==Ed.Team;
        const float TabX=X+(TabW+16.f)*i;
        Fill(bOn?DeepTeal:Plate,TabX,TabY,TabW,TabH);
        Fill(bOn?Mark:FMath::Lerp(Solid,Mark,.45f),TabX,TabY,64.f,TabH);
        Fill(Mark,TabX+64.f,TabY+TabH-5.f,TabW-64.f,5.f);
        Paw(TabX+32.f,TabY+36.f,19.f,Solid);
        Label(FString::Printf(TEXT("%d  %s"),i+1,*Each.Name),TabX+82.f,TabY+15.f,30.f,bOn?Cream:Muted,0.f,TabW-(i==0?148.f:98.f));
        if (i==0) Badge(EClawIcon::Globe,TabX+TabW-34.f,TabY+32.f,44.f,bOn?1.f:.8f);
        if (bOn && Ed.Row==FEd::TeamPick) Outline(TabX,TabY,TabW,TabH,Gold,5.f);
        Hot(EClawTap::Team,TabX,TabY,TabW,TabH,i);
    }

    const float Top=Base+206.f, LW=840.f, RowH=35.5f;
    const float ValueL=X+340.f, ValueR=X+LW-32.f, Mid=(ValueL+ValueR)*.5f;
    float RowY=Top+6.f, NameY=RowY, NameSize=28.f;
    for (int32 i=FEd::TeamName;i<FEd::Save;++i)
    {
        if (i==FEd::TeamName || i==FEd::CatPick || i==FEd::Language)
        {
            const int32 Next=i==FEd::TeamName?int32(FEd::CatPick):i==FEd::CatPick?int32(FEd::Language):int32(FEd::Save);
            if (i!=FEd::TeamName) RowY+=22.f;
            Fill(Plate,X,RowY-6.f,LW,RowH*(Next-i)+12.f);
            Fill(i==FEd::Language?Teal:Tint,X,RowY-6.f,5.f,RowH*(Next-i)+12.f);
        }
        const bool bPick=Ed.Row==i;
        const FLinearColor Tone=bPick?Gold:Cream;
        if (bPick)
        {
            Fill(DeepTeal,X,RowY,LW,RowH);
            Fill(Gold,X,RowY,7.f,RowH);
        }
        Badge(RowIcons[i],X+37.f,RowY+RowH*.5f,bPick?36.f:32.f);
        Label(RowNames[i].Show(),X+72.f,RowY+2.f,26.f,bPick?Cream:Muted,0.f,246.f);
        Hot(EClawTap::Detail,X,RowY,ValueL-14.f-X,RowH,i,PickOnly);
        Fill(bPick?Solid:Slot,ValueL-14.f,RowY+5.f,ValueR-ValueL+28.f,RowH-10.f);
        if (i==FEd::TeamName || i==FEd::CatName)
        {
            const bool bType=bPick && Ed.bTyping;
            const FString Words=bType?Ed.Typed:Ed.Text(i);
            const float Free=ValueR-ValueL-90.f, Full=TextWidth(Words,28.f);
            const float Size=Full>Free?28.f*Free/Full:28.f;
            Hot(EClawTap::Detail,ValueL-14.f,RowY,ValueR-ValueL+28.f,RowH,i);
            if (bType)
            {
                NameY=RowY;
                NameSize=Size;
                Outline(ValueL-14.f,RowY+5.f,ValueR-ValueL+28.f,RowH-10.f,Gold,2.f);
            }
            // The veil below hides whatever leaves the row, so every size shares the middle of the 26 in the other rows.
            if (bType && Ed.bAll) Fill(DeepTeal,ValueL-3.f,RowY+7.f,TextWidth(Words,Size)+6.f,RowH-14.f);
            Label(Words,ValueL,RowY+2.f+(26.f-Size)*.5f,Size,Tone);
            if (bType && !Ed.bAll && FMath::Fmod(FPlatformTime::Seconds(),1.)<.55)
                Fill(Gold,ValueL+TextWidth(Words.Left(Ed.Caret),Size)+1.f,RowY+7.f,3.f,RowH-14.f);
            Label(FString::Printf(TEXT("%d/%d"),Words.Len(),i==FEd::TeamName?20:16),ValueR,RowY+4.f,22.f,Muted,1.f,80.f);
        }
        else if (i==FEd::TeamColor)
        {
            const int32 Current=PaintIndex(Side.Color);
            for (int32 k=0;k<PaintCount;++k)
            {
                const float SwatchX=ValueL+28.f*k;
                if (k==Current)
                {
                    Fill(Cream,SwatchX-4.f,RowY+3.f,30.f,30.f);
                    Fill(Solid,SwatchX-1.f,RowY+6.f,24.f,24.f);
                }
                Fill(Raw(Paints[k].Color),SwatchX,RowY+7.f,22.f,22.f);
                if (k!=Current && PaintHolder(Ed.Edited,Ed.Team,k)>=0)
                {
                    Fill(Srgb(9,13,30,.62f),SwatchX,RowY+7.f,22.f,22.f);
                    Stroke(SwatchX+3.f,RowY+10.f,SwatchX+19.f,RowY+26.f,Cream,3.f);
                    Stroke(SwatchX+19.f,RowY+10.f,SwatchX+3.f,RowY+26.f,Cream,3.f);
                }
                Hot(EClawTap::Paint,SwatchX-3.f,RowY+5.f,28.f,RowH-10.f,k);
            }
            Label(Ed.Text(i),ValueR,RowY+4.f,24.f,Tone,1.f,ValueR-ValueL-346.f);
            Hot(EClawTap::Detail,ValueL+333.f,RowY+5.f,ValueR-ValueL-319.f,RowH-10.f,i);
        }
        else
        {
            if (i==FEd::Mouse)
            {
                const float Share=FMath::Clamp(float((Ed.Edited.Sensitivity-.2)/5.8),0.f,1.f);
                Fill(bPick?Gold:Teal,ValueL-14.f,RowY+RowH-9.f,(ValueR-ValueL+28.f)*Share,4.f);
            }
            for (int32 Dir=-1;Dir<=1;Dir+=2)
            {
                const float Tip=Dir<0?ValueL:ValueR, MidY=RowY+RowH*.5f;
                Fill(bPick?DeepTeal:Plate,Dir<0?ValueL-14.f:ValueR-30.f,RowY+5.f,44.f,i==FEd::Mouse?RowH-14.f:RowH-10.f);
                Stroke(Tip-10.f*Dir,MidY-10.f,Tip,MidY,Tone,4.f);
                Stroke(Tip,MidY,Tip-10.f*Dir,MidY+10.f,Tone,4.f);
                Hot(EClawTap::Detail,Dir<0?ValueL-14.f:Mid,RowY,Mid-ValueL+14.f,RowH,i,Dir);
            }
            const bool bWaits=i==FEd::Dub && bHeld;
            if (bWaits) Badge(EClawIcon::Warning,ValueR-52.f,RowY+RowH*.5f,30.f);
            Label(Ed.Text(i),Mid,RowY+2.f,26.f,bWaits && !bPick?Muted:Tone,.5f,ValueR-ValueL-(bWaits?132.f:68.f));
        }
        RowY+=RowH;
    }
    const bool bSave=Ed.Row==FEd::Save;
    const float UndoW=252.f, StoreW=LW-UndoW-12.f;
    const float SaveY=RowY+16.f, SaveMid=X+StoreW*.5f, SaveW=TextWidth(CT_UI("Speichern","Save"),34.f);
    Fill(bSave?Gold:Plate,X,SaveY,StoreW,60.f);
    Outline(X,SaveY,StoreW,60.f,bSave?Cream:Gold,bSave?4.f:2.f);
    Badge(EClawIcon::Save,SaveMid-SaveW*.5f-14.f,SaveY+30.f,48.f);
    Label(CT_UI("Speichern","Save"),SaveMid+20.f,SaveY+9.f,34.f,bSave?Solid:Gold,.5f,StoreW-140.f);
    Hot(EClawTap::Save,X,SaveY,StoreW,60.f);
    Act(EKeys::Z,TEXT("Z"),CT_UI("R\u00FCckg\u00E4ngig","Undo"),X+LW-UndoW,SaveY,UndoW,60.f,!Ed.Past.IsEmpty());

    const float RX=X+LW+28.f, RW=X+W-RX, RY=Top, HeroH=420.f;
    const float FX=RX+206.f, FY=RY+194.f;
    Fill(Plate,RX,RY,RW,HeroH);
    constexpr int32 Slices=103;
    for (int32 i=0;i<Slices;++i)
    {
        const float SliceY=RY+4.f+4.f*i, SliceX=RX+446.f-40.f*i/Slices;
        Fill(Rich,RX+4.f,SliceY,SliceX-RX-4.f,4.f);
        Fill(Tint,SliceX,SliceY,12.f,4.f);
        Fill(Gold,SliceX+17.f,SliceY,4.f,4.f);
    }
    for (int32 i=0;i<16;++i)
    {
        const float Turn=UE_PI*(i+.5f)/8.f, DirX=FMath::Cos(Turn), DirY=FMath::Sin(Turn);
        const float Reach=FMath::Min(186.f/FMath::Max(.01f,FMath::Abs(DirX)),178.f/FMath::Max(.01f,FMath::Abs(DirY)));
        Stroke(FX+DirX*120.f,FY+DirY*120.f,FX+DirX*Reach,FY+DirY*Reach,Ray,(i&1)!=0?14.f:26.f);
    }
    Disc(FX,FY,177.f,Solid);
    Disc(FX,FY,164.f,Ray);
    Disc(FX,FY,128.f,Glow);
    Ring(FX,FY,171.f,Tint,10.f);
    Ring(FX,FY,163.f,Gold,3.f);
    for (int32 i=0;i<8;++i)
    {
        const float Turn=UE_PI*(i+.5f)/4.f;
        Disc(FX+FMath::Cos(Turn)*171.f,FY+FMath::Sin(Turn)*171.f,4.f,Solid);
    }
    const bool bPreview=HasTeamPreview(Ed.PreviewKey());
    if (bPreview)
    {
        const float Wide=360.f;
        DrawTexture(TeamPreview.Get(),(FX-Wide*.5f)*Unit,(FY-Wide*.5f)*Unit,Wide*Unit,Wide*Unit,0.f,0.f,1.f,1.f,FLinearColor::White,BLEND_Translucent);
    }
    else
    {
        Kitty(Pet.Look[0],Pet.Look[1],Pet.Look[2],Pet.Look[3],FX,FY,320.f);
        Fill(Solid,RX+14.f,RY+14.f,92.f,32.f);
        Label(CT_UI("Skizze","Sketch"),RX+60.f,RY+17.f,22.f,Cream,.5f,80.f);
    }
    // The left and right halves rotate the actual rendered model. Wheel works across the disc.
    for (const int32 Dir:{-1,1})
    {
        const float KnobX=FX+Dir*170.f;
        Disc(KnobX,FY,26.f,Solid);
        Label(Dir<0?TEXT("<"):TEXT(">"),KnobX,FY-22.f,37.f,Gold,.5f);
        Hot(EClawTap::Detail,Dir<0?RX+5.f:FX,RY+8.f,201.f,354.f,1600,Dir);
    }
    Fill(Glow,FX-188.f,RY+380.f,376.f,30.f);
    Fill(Solid,FX-168.f,RY+370.f,336.f,42.f);
    Fill(Tint,FX-165.f,RY+373.f,330.f,36.f);
    Label(Side.Name,FX,RY+374.f,28.f,OnTint,.5f,306.f);
    Outline(RX,RY,RW,HeroH,Tint,4.f);
    for (int32 i=0;i<4;++i)
    {
        const bool bRight=(i&1)!=0, bLow=(i&2)!=0;
        Fill(Gold,bRight?RX+RW-44.f:RX,bLow?RY+HeroH-6.f:RY,44.f,6.f);
        Fill(Gold,bRight?RX+RW-6.f:RX,bLow?RY+HeroH-44.f:RY,6.f,44.f);
    }

    // Marked cat: side view, character and gait beside the portrait, then the two actions for this cat.
    const float TX=RX+484.f, TW=RX+RW-20.f-TX, FactX=TX+214.f, FactW=TW-224.f;
    const double Clock=FPlatformTime::Seconds();
    Label(Pet.Name,TX,RY+14.f,50.f,Cream,0.f,TW);
    Fill(Tint,TX,RY+80.f,TW-58.f,5.f);
    Fill(Gold,TX+TW-50.f,RY+80.f,50.f,5.f);
    Fill(Slot,TX,RY+92.f,TW,134.f);
    Fill(Rich,TX+4.f,RY+96.f,200.f,126.f);
    Fill(Tint,TX,RY+92.f,4.f,134.f);
    const float Age=float(Clock-Ed.ShotAt);
    const bool bShowingShot=Ed.ShotActive(Clock);
    {
        auto Box=[this](const FLinearColor& Shade,float L,float T,float Wide,float High) { Fill(Shade,L,T,Wide,High); };
        const FSketch Sketch{Box,Unit};
        // Isolated cosmetic shot on the name card. No input, random numbers or
        // ammunition from an underlying match participate in the preview.
        const bool bDemo=bShowingShot;
        const float Kick=bDemo?FMath::Max(0.f,1.f-Age/.32f):0.f;
        const float DemoT=FMath::Clamp(Age/.72f,0.f,1.f);
        if (bDemo) Fill(Rich,TX+4.f,RY+96.f,TW-8.f,126.f);
        DrawProfile(Sketch,Pet,Tint,FMath::Lerp(Tint,Cream,.4f),TX+100.f-10.f*Kick,RY+213.f-5.f*Kick,float(FMath::Fmod(Clock,3600.)));
        if (bDemo)
        {
            const float MX=TX+188.f-10.f*Kick, MY=RY+168.f-5.f*Kick;
            const float EndX=TX+TW-54.f, EndY=RY+164.f;
            const float Pop=FMath::Clamp((Age-.72f)/.58f,0.f,1.f);
            Stroke(MX-54.f,MY+12.f,MX,MY,Solid,24.f);
            Stroke(MX-54.f,MY+12.f,MX,MY,Teal,14.f);
            Stroke(MX-9.f,MY-12.f,MX-3.f,MY+14.f,Gold,8.f);
            if (DemoT<1.f)
            {
                Fill(Solid,EndX-4.f,EndY,8.f,52.f);
                Disc(EndX,EndY,31.f,Cream);
                Disc(EndX,EndY,24.f,Tint);
                Disc(EndX,EndY,16.f,Solid);
                Disc(EndX,EndY,9.f,Gold);
                // Stitch a gold trail along the arc of the ball.
                for (int32 Step=8;Step>=0;--Step)
                {
                    const float P=DemoT-float(Step)*.023f;
                    if (P<0.f) continue;
                    const float PX=FMath::Lerp(TX+188.f,EndX,P), PY=FMath::Lerp(RY+168.f,EndY,P)-172.f*P*(1.f-P);
                    if (Step==0)
                    {
                        Disc(PX,PY,14.f,Solid);
                        Disc(PX,PY,11.f,Gold);
                        for (int32 Strand=-1;Strand<=1;++Strand)
                        {
                            const float A=DemoT*12.f+Strand*.51f;
                            const float DX=FMath::Cos(A)*9.f,DY=FMath::Sin(A)*9.f;
                            Stroke(PX-DX,PY-DY,PX+DX,PY+DY,Tint,2.f);
                        }
                    }
                    else Disc(PX,PY,5.f-Step*.5f,Gold);
                }
            }
            else if (Pop<1.f)
            {
                for (int32 i=0;i<14;++i)
                {
                    const float Turn=i*UE_TWO_PI/14.f+.15f, DX=FMath::Cos(Turn),DY=FMath::Sin(Turn);
                    const float Radius=(32.f+12.f*(i&1))*FMath::Sqrt(Pop);
                    Disc(EndX+DX*Radius,EndY+DY*Radius+9.f*Pop*Pop,7.f*(1.f-Pop),(i&1)?Gold:Tint);
                }
                Disc(EndX,EndY,20.f*(1.f-Pop),Cream);
            }
        }
    }
    if (bSmall)
    {
        if (!bShowingShot) Label(LookText(0,Pet.Look[0]),FactX,RY+108.f,34.f,Cream,0.f,FactW);
        if (!bShowingShot) Label(LookText(6,Pet.Look[6]),FactX,RY+164.f,34.f,Teal,0.f,FactW);
    }
    else
    {
        if (!bShowingShot)
        {
            Label(LookText(0,Pet.Look[0]),FactX,RY+98.f,26.f,Cream,0.f,FactW);
        Label(LookText(1,Pet.Look[1]),FactX,RY+128.f,23.f,Muted,0.f,FactW);
        Label(LookText(6,Pet.Look[6]),FactX,RY+160.f,26.f,Teal,0.f,FactW);
        Label(FString(TEXT("Bot: "))+BotStyles[Ed.PreviewLook(6)].Show(),FactX,RY+190.f,23.f,Muted,0.f,FactW);
        }
        Label(CT_UI("Auftritt","Movement"),TX,RY+231.f,24.f,Cream,0.f,180.f);
        Label(CT_UI("nur Optik","visual only"),TX+TW,RY+231.f,23.f,Muted,1.f,180.f);
        constexpr int32 Pips=12;
        for (int32 i=0;i<GaitCount;++i)
        {
            const float BarY=RY+262.f+29.f*i;
            const int32 Lit=FMath::Clamp(FMath::RoundToInt(GaitShare(Pet,i)*float(Pips)),1,Pips);
            Label(GaitNames[i].Show(),TX,BarY,23.f,Muted,0.f,142.f);
            for (int32 k=0;k<Pips;++k) Fill(k<Lit?Tint:Slot,TX+152.f+21.f*k,BarY+7.f,17.f,14.f);
        }
    }
    const float ActH=bSmall?80.f:54.f, ActEnd=RY+408.f, ActY=ActEnd-(bSmall?170.f:54.f);
    if (bSmall)
    {
        Act(EKeys::R,TEXT("R"),CT_UI("Katze w\u00FCrfeln","Reroll Cat"),TX,ActY,TW,ActH,true);
        Act(EKeys::X,TEXT("X"),CT_UI("Zur\u00FCcksetzen","Reset"),TX,ActY+90.f,TW,ActH,Ed.CanRestore());
    }
    else
    {
        Act(EKeys::R,TEXT("R"),CT_UI("W\u00FCrfeln","Reroll"),TX,ActY,180.f,ActH,true);
        Act(EKeys::X,TEXT("X"),CT_UI("Zur\u00FCcksetzen","Reset"),TX+190.f,ActY,TW-190.f,ActH,Ed.CanRestore());
    }

    const float CardY=RY+HeroH+10.f, CardH=168.f, CardW=(RW-36.f)/4.f;
    for (int32 i=0;i<4;++i)
    {
        const FClawProfile::FCat& Each=Side.Cats[i];
        const FEd::FVoice Theirs=Ed.Voice(i);
        const bool bOn=i==Ed.Cat;
        const float CardX=RX+(CardW+12.f)*i, CardMid=CardX+CardW*.5f;
        Fill(bOn?DeepTeal:Plate,CardX,CardY,CardW,CardH);
        Fill(Tint,CardX,CardY,CardW,5.f);
        Disc(CardMid,CardY+59.f,48.f,bOn?Glow:Rich);
        Kitty(Each.Look[0],Each.Look[1],Each.Look[2],Each.Look[3],CardMid,CardY+58.f,106.f);
        Fill(bOn?Gold:Slot,CardX,CardY+110.f,CardW,CardH-110.f);
        if (bSmall) Label(Each.Name,CardMid,CardY+119.f,34.f,bOn?Solid:Cream,.5f,CardW-20.f);
        else
        {
            Label(Each.Name,CardMid,CardY+111.f,26.f,bOn?Solid:Cream,.5f,CardW-20.f);
            Label(Theirs.bVaries?FString(CT_UI("Wechselnde Rolle","Role Varies")):RoleName(Theirs.Actor),CardMid,CardY+139.f,23.f,
                bOn?Solid:Theirs.IsHeld()?Gold:Muted,.5f,CardW-20.f);
        }
        if (Theirs.IsHeld()) Badge(EClawIcon::Warning,CardX+CardW-24.f,CardY+26.f,34.f);
        if (bOn) Outline(CardX,CardY,CardW,CardH,Gold,4.f);
        Fill(bOn?Gold:Slot,CardX,CardY,36.f,36.f);
        Label(FString::FromInt(i+1),CardX+18.f,CardY+2.f,26.f,bOn?Solid:Gold,.5f,30.f);
        Hot(EClawTap::Cat,CardX,CardY,CardW,CardH,i);
    }

    const float HintY=CardY+CardH+10.f, HintH=190.f;
    const bool bError=!Ed.Error.IsEmpty(), bFlash=!bError && Clock<Ed.FlashUntil;
    const FString Advice=bError?Ed.Error:bFlash?Ed.Flash:Ed.Hint();
    Fill(Plate,RX,HintY,RW,HintH);
    Fill(bError?Alarm:Gold,RX,HintY,5.f,HintH);
    Badge(bError?EClawIcon::Warning:RowIcons[FMath::Clamp(Ed.Row,0,int32(FEd::Save))],RX+46.f,HintY+46.f,58.f);
    // Has to end above the voice box at HintY+96, also with the larger type of small windows.
    const float AdviceW=RW-108.f;
    const float AdviceSize=FEd::AdviceSize(Advice,AdviceW,86.f,[this](const FString& Words,float Size) { return TextWidth(Words,Size); });
    Paragraph(Advice,RX+88.f,HintY+10.f,AdviceW,AdviceSize,bError?Alarm:bFlash?Teal:Cream);

    // The voice that is really heard stays visible, also beside an error or a short message.
    const bool bMute=Heard.Actor==ClawCast::Count;
    const float VX=RX+16.f, VY=HintY+96.f, VW=RW-32.f, VH=84.f, HearW=214.f, HearX=VX+VW-HearW-10.f;
    const float VoiceL=VX+74.f, VoiceR=HearX-16.f;
    Fill(Slot,VX,VY,VW,VH);
    Fill(bHeld?Gold:Teal,VX,VY,5.f,VH);
    Badge(bHeld?EClawIcon::Warning:EClawIcon::Mic,VX+39.f,VY+VH*.5f,48.f);
    float RoleX=VoiceL;
    if (bHeld)
    {
        const FString Wish=RoleName(Heard.Wanted);
        const float WishW=FMath::Min(TextWidth(Wish,25.f),210.f), ArrowX=RoleX+WishW+14.f;
        Label(Wish,RoleX,VY+10.f,25.f,Muted,0.f,210.f);
        Fill(Alarm,RoleX-2.f,VY+25.f,WishW+4.f,3.f);
        Stroke(ArrowX,VY+18.f,ArrowX+9.f,VY+26.f,Gold,4.f);
        Stroke(ArrowX+9.f,VY+26.f,ArrowX,VY+34.f,Gold,4.f);
        RoleX=ArrowX+24.f;
    }
    const FString Actual=RoleName(Heard.Actor);
    const float RoleW=VoiceR-RoleX-72.f-(bHeld?0.f:140.f), ActualW=FMath::Min(TextWidth(Actual,28.f),RoleW);
    Label(Actual,RoleX,VY+8.f,28.f,Teal,0.f,RoleW);
    Label(Ed.VoiceNote(Heard),VoiceL,VY+46.f,24.f,bHeld?Gold:Muted,0.f,VoiceR-VoiceL);
    if (!bMute)
    {
        const bool bSafe=Banks[Heard.Actor].bSafe;
        const float PillX=RoleX+ActualW+12.f;
        Fill(bSafe?Teal:Gold,PillX,VY+11.f,56.f,30.f);
        Label(bSafe?TEXT("SFW"):TEXT("18+"),PillX+28.f,VY+13.f,23.f,Solid,.5f,52.f);
        if (!bHeld) Label(LookText(7,Pet.Look[7]),VoiceR,VY+10.f,25.f,Cream,1.f,124.f);

        const APlayerController* Viewer=GetOwningPlayerController();
        const UClawLines* Talker=Viewer?Viewer->FindComponentByClass<UClawLines>():nullptr;
        const bool bTalks=Talker && Talker->IsSpeaking(), bPack=Ed.Row==FEd::Bank || Ed.Row==FEd::Language;
        Fill(bTalks?Teal:DeepTeal,HearX,VY+12.f,HearW,60.f);
        Outline(HearX,VY+12.f,HearW,60.f,bTalks?Cream:Gold,2.f);
        if (bTalks)
        {
            for (int32 i=0;i<5;++i)
            {
                const float Beat=8.f+26.f*float(FMath::Abs(FMath::Sin(Clock*9.+1.4*i)));
                Fill(Solid,HearX+11.f+8.f*i,VY+42.f-Beat*.5f,5.f,Beat);
            }
        }
        else
        {
            Fill(Gold,HearX+12.f,VY+25.f,34.f,34.f);
            Label(TEXT("V"),HearX+29.f,VY+28.f,26.f,Solid,.5f,30.f);
        }
        Label(bPack?CT_UI("Paket h\u00F6ren","Play Pack"):CT_UI("Probespruch","Sample Line"),HearX+58.f,VY+27.f,26.f,bTalks?Solid:Cream,0.f,HearW-68.f);
        Hot(EClawTap::Listen,HearX,VY+12.f,HearW,60.f);
    }

    auto Chip=[this](const FKey& Key,const TCHAR* Face,const TCHAR* Action,float L,float T)
    {
        const float Next=KeyChip(Face,Action,L,T);
        Button(Key,L-6.f,T-8.f,Next-L-6.f,48.f);
        return Next;
    };
    float KeyX=X;
    const float KeyY=Base+1022.f;
    if (Ed.bTyping)
    {
        BlockMenu(EClawLayer::Typing);
        // Keep only the edited row bright and replace Save with name-specific actions.
        const FLinearColor Veil=Srgb(4,6,16,.56f);
        Fill(Veil,X,TabY,W,TabH);
        Fill(Veil,X,Top,LW,NameY-Top);
        Fill(Veil,X,NameY+RowH,LW,SaveY-NameY-RowH);
        Fill(Veil,TX,ActY,TW,ActEnd-ActY);
        Fill(Solid,X,SaveY,LW,60.f);
        const float AcceptW=LW*.59f, CancelX=X+AcceptW+12.f, CancelW=LW-AcceptW-12.f;
        Fill(Gold,X,SaveY,AcceptW,60.f);
        Label(CT_UI("Namen \u00FCbernehmen","Apply Name"),X+AcceptW*.5f,SaveY+10.f,32.f,Solid,.5f,AcceptW-24.f);
        Button(EKeys::Enter,X,SaveY,AcceptW,60.f);
        Fill(Plate,CancelX,SaveY,CancelW,60.f);
        Outline(CancelX,SaveY,CancelW,60.f,Muted,2.f);
        Label(CT_UI("Abbrechen","Cancel"),CancelX+CancelW*.5f,SaveY+10.f,32.f,Cream,.5f,CancelW-24.f);
        Button(EKeys::Escape,CancelX,SaveY,CancelW,60.f);
        float EdgeL=ValueL-14.f;
        for (int32 i=0;i<=Ed.Typed.Len();++i)
        {
            const float EdgeR=i<Ed.Typed.Len()
                ?ValueL+(TextWidth(Ed.Typed.Left(i),NameSize)+TextWidth(Ed.Typed.Left(i+1),NameSize))*.5f
                :ValueR+14.f;
            Hot(EClawTap::Caret,EdgeL,NameY,EdgeR-EdgeL,RowH,i);
            EdgeL=EdgeR;
        }
        const float PadH=HintY+HintH-CardY;
        Fill(Solid,RX,CardY,RW,PadH);
        Outline(RX,CardY,RW,PadH,Gold,3.f);
        Label(CT_UI("Name eingeben","Enter Name"),RX+20.f,CardY+10.f,28.f,Cream,0.f,RW-40.f);
        Label(Ed.Hint(),RX+20.f,CardY+43.f,22.f,Muted,0.f,RW-40.f);
        const float CapW=(RW-34.f)/11.f, CapY=CardY+76.f;
        auto Cap=[this,CapW,CapY,RX](EClawTap Kind,const FString& Face,int32 Line,int32 Place,int32 Span,int32 Index,int32 Step)
        {
            const float L=RX+20.f+CapW*Place, T=CapY+56.f*Line, Wide=CapW*Span-6.f;
            Fill(Slot,L,T,Wide,50.f);
            Fill(Teal,L,T+47.f,Wide,3.f);
            Label(Face,L+Wide*.5f,T+8.f,28.f,Cream,.5f,Wide-10.f);
            Hot(Kind,L,T,Wide,50.f,Index,Step);
        };
        static const TCHAR* const Keys[]={TEXT("1234567890-"),TEXT("qwertzuiop\u00FC"),TEXT("asdfghjkl\u00F6\u00E4"),TEXT("yxcvbnm\u00DF.'!")};
        const bool bBig=Ed.bAll || Ed.Caret==0 || Ed.Typed[Ed.Caret-1]==TEXT(' ') || Ed.Typed[Ed.Caret-1]==TEXT('-');
        for (int32 Line=0;Line<4;++Line)
        {
            for (int32 i=0;Keys[Line][i]!=0;++i)
            {
                const TCHAR Letter=bBig?FlipCase(Keys[Line][i]):Keys[Line][i];
                Cap(EClawTap::Letter,FString::Chr(Letter),Line,i,1,int32(Letter),0);
            }
        }
        Cap(EClawTap::Caret,TEXT("<"),4,0,1,0,-1);
        Cap(EClawTap::Caret,TEXT(">"),4,1,1,0,1);
        Cap(EClawTap::Letter,CT_UI("Leerzeichen","Space"),4,2,5,32,0);
        Cap(EClawTap::Letter,TEXT("Aa"),4,7,1,0,1);
        Cap(EClawTap::Erase,CT_UI("L\u00F6schen","Delete"),4,8,3,0,0);
        KeyX=Chip(EKeys::Enter,TEXT("Enter"),CT_UI("\u00DCbernehmen","Apply"),KeyX,KeyY);
        const float PasteX=KeyX;
        KeyX=KeyChip(CT_UI("Strg+V","Ctrl+V"),CT_UI("Einf\u00FCgen","Paste"),KeyX,KeyY);
        Hot(EClawTap::Paste,PasteX-6.f,KeyY-8.f,KeyX-PasteX-6.f,48.f);
        Chip(EKeys::Escape,TEXT("Esc"),CT_UI("Eingabe verwerfen","Discard Input"),KeyX,KeyY);
    }
    else
    {
        static const FKey Arrows[]={EKeys::Up,EKeys::Down,EKeys::Left,EKeys::Right};
        for (int32 i=0;i<4;++i)
        {
            const float CapX=KeyX+40.f*i, MidX=CapX+17.f, MidY=KeyY+16.f;
            const float DirX=i==2?-1.f:i==3?1.f:0.f, DirY=i==0?-1.f:i==1?1.f:0.f;
            Fill(Gold,CapX,KeyY,34.f,32.f);
            Stroke(MidX-DirX*4.f+DirY*8.f,MidY-DirY*4.f+DirX*8.f,MidX+DirX*5.f,MidY+DirY*5.f,Solid,4.f);
            Stroke(MidX+DirX*5.f,MidY+DirY*5.f,MidX-DirX*4.f-DirY*8.f,MidY-DirY*4.f-DirX*8.f,Solid,4.f);
            Button(Arrows[i],CapX-3.f,KeyY-8.f,40.f,48.f);
        }
        const FString Moves=CT_UI("W\u00E4hlen und \u00E4ndern","Select and Change");
        Label(Moves,KeyX+166.f,KeyY+1.f,26.f,Cream);
        KeyX+=196.f+TextWidth(Moves,26.f);
        KeyX=Chip(EKeys::Enter,TEXT("Enter"),bSave?CT_UI("Speichern","Save"):Ed.IsName()?CT_UI("Umbenennen","Rename"):CT_UI("Zum Speichern","Go to Save"),KeyX,KeyY);
        KeyX=Chip(EKeys::Tab,TEXT("Tab"),TEXT("Team"),KeyX,KeyY);
        const float NextCatX=KeyX;
        KeyX=KeyChip(TEXT("1-4"),CT_UI("Katze","Cat"),KeyX,KeyY);
        Hot(EClawTap::Cat,NextCatX-6.f,KeyY-8.f,KeyX-NextCatX-6.f,48.f,(Ed.Cat+1)%4);
        KeyX=Chip(EKeys::V,TEXT("V"),CT_UI("Stimme","Voice"),KeyX,KeyY);
        KeyX=Chip(EKeys::T,TEXT("T"),CT_UI("Probeschuss","Test Shot"),KeyX,KeyY);
        Chip(EKeys::Escape,TEXT("Esc"),CT_UI("Zur\u00FCck","Back"),KeyX,KeyY);
    }

    if (Ed.bOptions)
    {
        // Covers the team page below the heading and replaces all of its click areas.
        BlockMenu(EClawLayer::Teams);
        Button(EKeys::Escape,X+W-212.f,Base+28.f,212.f,62.f);
        const float PageY=Base+114.f, KnobH=55.f, TrackL=X+560.f, TrackR=X+W-376.f, TrackW=TrackR-TrackL;
        Fill(Solid,0.f,PageY,ViewW,ViewH-PageY);
        Label(CT_UI("Ton","Sound"),X+8.f,Base+126.f,34.f,Teal);
        Label(CT_UI("Kamera und Grafik","Camera and Graphics"),X+8.f,Base+526.f,34.f,Teal);
        for (int32 i=0;i<FEd::KnobSave;++i)
        {
            const FKnob& Dial=Knobs[i];
            const bool bPick=Ed.Knob==i;
            const FLinearColor Tone=bPick?Gold:Cream, Bar=bPick?Gold:Teal;
            const float KnobY=Base+(i<FEd::FovKnob?170.f:224.f)+59.f*i, DialMid=KnobY+KnobH*.5f;
            Fill(bPick?DeepTeal:Plate,X,KnobY,W,KnobH);
            Fill(Bar,X,KnobY,7.f,KnobH);
            Badge(Dial.Icon,X+48.f,DialMid,bPick?48.f:42.f);
            Label(Dial.Name.Show(),X+92.f,KnobY+13.f,32.f,bPick?Cream:Muted,0.f,360.f);
            Hot(EClawTap::Detail,X,KnobY,W,KnobH,FEd::KnobTap+i,PickOnly);
            if (Dial.Switch || i==FEd::GraphicsKnob)
            {
                const int32 Chosen=Dial.Switch?int32(Ed.Edited.*Dial.Switch):Ed.Edited.*Dial.Level;
                const float BoxW=Dial.Switch?200.f:250.f;
                for (int32 k=0;k<=Dial.Highest;++k)
                {
                    const bool bThis=k==Chosen;
                    const float BoxX=TrackL+(BoxW+12.f)*k;
                    Fill(bThis?Bar:Slot,BoxX,KnobY+8.f,BoxW,KnobH-16.f);
                    Label(!Dial.Switch?GraphicsNames[k].Show():k==1?CT_UI("An","On"):CT_UI("Aus","Off"),BoxX+BoxW*.5f,KnobY+14.f,30.f,bThis?Solid:Muted,.5f,BoxW-12.f);
                    Hot(EClawTap::Detail,BoxX,KnobY+8.f,BoxW,KnobH-16.f,FEd::KnobSetTap+i,k);
                }
                continue;
            }
            const int32 Span=Dial.Highest-Dial.Lowest, Stops=Span/Dial.Step, Percent=Ed.Edited.*Dial.Level;
            const float Share=FMath::Clamp(float(Percent-Dial.Lowest)/float(Span),0.f,1.f), Gap=TrackW/float(Stops);
            Fill(bPick?Solid:Slot,TrackL,DialMid-7.f,TrackW,14.f);
            Fill(Bar,TrackL,DialMid-7.f,TrackW*Share,14.f);
            // Mark the usual 100 % where it is not simply the end of the track.
            if (Dial.Highest>100) Fill(Muted,TrackL+TrackW*float(100-Dial.Lowest)/float(Span)-2.f,DialMid-17.f,4.f,34.f);
            Disc(TrackL+TrackW*Share,DialMid,15.f,Tone);
            for (int32 k=0;k<=Stops;++k)
            {
                const float StopL=k==0?TrackL-16.f:TrackL+Gap*(k-.5f), StopR=k==Stops?TrackR+16.f:TrackL+Gap*(k+.5f);
                Hot(EClawTap::Detail,StopL,KnobY,StopR-StopL,KnobH,FEd::KnobSetTap+i,Dial.Lowest+Dial.Step*k);
            }
            for (int32 Dir=-1;Dir<=1;Dir+=2)
            {
                const float ArrowX=Dir<0?TrackL-80.f:TrackR+24.f, Tip=ArrowX+28.f+6.f*Dir;
                Fill(bPick?Solid:Slot,ArrowX,KnobY+8.f,56.f,KnobH-16.f);
                Stroke(Tip-12.f*Dir,DialMid-12.f,Tip,DialMid,Tone,4.f);
                Stroke(Tip,DialMid,Tip-12.f*Dir,DialMid+12.f,Tone,4.f);
                Hot(EClawTap::Detail,ArrowX,KnobY,56.f,KnobH,FEd::KnobTap+i,Dir);
            }
            Label(Ed.KnobText(i),X+W-32.f,KnobY+12.f,34.f,Tone,1.f,220.f);
        }

        const bool bStore=Ed.Knob==FEd::KnobSave, bTrouble=!Ed.Error.IsEmpty();
        const FString ControlAdvice=bStore?CT_UI("Ein Klick oder Enter speichert Teams, Ton, Kamera und Grafik in Clawtillery.json.","One click or Enter saves teams, sound, camera and graphics in Clawtillery.json."):Knobs[Ed.Knob].Hint.Show();
        const float NoteY=Base+832.f, StoreY=Base+942.f, StoreMid=X+W*.5f;
        Fill(Plate,X,NoteY,W,100.f);
        Fill(bTrouble?Alarm:Gold,X,NoteY,5.f,100.f);
        Badge(bTrouble?EClawIcon::Warning:bStore?EClawIcon::Save:Knobs[Ed.Knob].Icon,X+48.f,NoteY+50.f,58.f);
        Label(ControlAdvice,X+92.f,NoteY+15.f,30.f,Cream,0.f,W-120.f);
        if (bTrouble) Label(Ed.Error,X+92.f,NoteY+56.f,26.f,Alarm,0.f,W-120.f);
        else if (Clock<Ed.FlashUntil) Label(Ed.Flash,X+92.f,NoteY+56.f,26.f,Teal,0.f,W-120.f);
        else Label(CT_UI("Ein Klick auf die Leiste setzt den Wert direkt. Mausrad und Pfeiltasten \u00E4ndern ihn schrittweise.","Click the bar to set the value directly. The mouse wheel and arrow keys change it in steps."),X+92.f,NoteY+56.f,26.f,Muted,0.f,W-120.f);
        Fill(bStore?Gold:Plate,X,StoreY,W,64.f);
        Outline(X,StoreY,W,64.f,bStore?Cream:Gold,bStore?4.f:2.f);
        Badge(EClawIcon::Save,StoreMid-TextWidth(CT_UI("Speichern","Save"),34.f)*.5f-14.f,StoreY+32.f,48.f);
        Label(CT_UI("Speichern","Save"),StoreMid+20.f,StoreY+11.f,34.f,bStore?Solid:Gold,.5f);
        Hot(EClawTap::Save,X,StoreY,W,64.f);

        float FootX=KeyChip(CT_UI("Pfeile","Arrows"),CT_UI("W\u00E4hlen und \u00E4ndern","Select and Change"),X,KeyY);
        FootX=Chip(EKeys::Enter,TEXT("Enter"),bStore?CT_UI("Speichern","Save"):CT_UI("Zum Speichern","Go to Save"),FootX,KeyY);
        FootX=Chip(EKeys::F1,TEXT("F1"),TEXT("Teams"),FootX,KeyY);
        Chip(EKeys::Escape,TEXT("Esc"),CT_UI("Zur\u00FCck","Back"),FootX,KeyY);
    }
    if (!Ed.bTyping)
    {
        // Both pages show the same tabs in the free part of the heading.
        const float PageL=X+572.f, PageT=Base+18.f;
        Fill(Gold,PageL,PageT,48.f,52.f);
        Label(TEXT("F1"),PageL+24.f,PageT+11.f,28.f,Solid,.5f);
        Button(EKeys::F1,PageL,PageT,48.f,52.f);
        for (int32 i=0;i<2;++i)
        {
            const bool bOn=(i==1)==Ed.bOptions;
            const float PageX=PageL+(i==0?56.f:274.f), PageW=i==0?210.f:250.f;
            Fill(bOn?DeepTeal:Plate,PageX,PageT,PageW,52.f);
            Fill(bOn?Gold:Muted,PageX,PageT+48.f,PageW,4.f);
            Label(i==0?CT_UI("Teams & Stimmen","Teams & Voices"):CT_UI("Ton, Kamera, Grafik","Sound & Graphics"),PageX+PageW*.5f,PageT+9.f,28.f,bOn?Cream:Muted,.5f,PageW-20.f);
            if (!bOn) Button(EKeys::F1,PageX,PageT,PageW,52.f);
        }
    }

    if (Ed.bAskDiscard)
    {
        BlockMenu(EClawLayer::Discard);
        const float DW=960.f, DH=250.f, DX=(ViewW-DW)*.5f, DY=(ViewH-DH)*.5f;
        Fill(Srgb(4,6,16,.78f),0.f,0.f,ViewW,ViewH);
        Fill(Solid,DX-8.f,DY-8.f,DW+16.f,DH+16.f);
        Fill(Plate,DX,DY,DW,DH);
        Fill(Tint,DX,DY,DW,12.f);
        Outline(DX,DY,DW,DH,Gold,4.f);
        Badge(EClawIcon::Save,DX+94.f,DY+82.f,72.f);
        Label(CT_UI("\u00C4nderungen speichern?","Save changes?"),DX+150.f,DY+54.f,44.f,Cream,0.f,DW-210.f);
        Fill(Slot,DX+58.f,DY+138.f,DW-116.f,2.f);
        float AskX=DX+60.f;
        AskX=Chip(EKeys::Enter,TEXT("Enter"),CT_UI("Speichern","Save"),AskX,DY+172.f);
        AskX=Chip(EKeys::Delete,CT_UI("Entf","Del"),CT_UI("Verwerfen","Discard"),AskX,DY+172.f);
        Chip(EKeys::Escape,TEXT("Esc"),CT_UI("Weiter bearbeiten","Keep Editing"),AskX,DY+172.f);
    }
    return true;
}
