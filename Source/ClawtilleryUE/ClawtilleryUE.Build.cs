using UnrealBuildTool;

public class ClawtilleryUE : ModuleRules
{
    public ClawtilleryUE(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "InputCore", "Json", "ProceduralMeshComponent", "AudioExtensions" });
        PrivateDependencyModuleNames.AddRange(new[] { "ApplicationCore", "Slate", "SlateCore", "RHI", "RenderCore", "VorbisAudioDecoder" });
        PrivateDependencyModuleNames.Add("Renderer");
        PrivateIncludePathModuleNames.Add("TargetPlatform");
        PublicSystemLibraries.Add("dxgi.lib");
        AddEngineThirdPartyPrivateStaticDependencies(Target, "UEOgg", "Vorbis", "VorbisFile");
    }
}
