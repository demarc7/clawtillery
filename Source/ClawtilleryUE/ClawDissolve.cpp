#include "ClawDissolve.h"
#include "CommonRenderResources.h"
#include "Dom/JsonObject.h"
#include "PipelineStateCache.h"
#include "RenderGraphBuilder.h"
#include "RenderGraphUtils.h"
#include "RendererInterface.h"
#include "RHIStaticStates.h"
#include "SceneView.h"
#include "ScreenRendering.h"
#include "UnrealClient.h"

void FClawDissolve::SetShot(const FJsonObject& Frame)
{
    FString Phase, Cue;
    const TSharedPtr<FJsonObject>* Turn = nullptr;
    if (!Frame.TryGetStringField(TEXT("phase"), Phase) && Frame.TryGetObjectField(TEXT("turn"), Turn))
        (*Turn)->TryGetStringField(TEXT("phase"), Phase);
    Frame.TryGetStringField(TEXT("cameraCue"), Cue);

    // Aiming, opening the map and manual camera moves must stay immediate.
    float Span = 0.f;
    if (!Phase.IsEmpty() && Phase != TEXT("aim") && Cue != TEXT("scope") && Cue != TEXT("map") && Cue != TEXT("intro"))
        Span = Phase == TEXT("start") ? .24f : .11f;
    SetWindow(Span);
}

void FClawDissolve::SetWindow(float Span)
{
    if (Requested == Span) return;
    Requested = Span;
    ENQUEUE_RENDER_COMMAND(ClawCameraWindow)(
        [Effect = SharedThis(this), Span](FRHICommandListImmediate&)
        {
            Effect->Window = Span;
            if (Span == 0.f)
            {
                Effect->Share.Store(0.f);
                Effect->History.SafeRelease();
                Effect->Duration = 0.f;
            }
        });
}

BEGIN_SHADER_PARAMETER_STRUCT(FClawDissolvePass, )
    RDG_TEXTURE_ACCESS(Previous, ERHIAccess::SRVGraphics)
    RENDER_TARGET_BINDING_SLOTS()
END_SHADER_PARAMETER_STRUCT()

void FClawDissolve::PostRenderViewFamily_RenderThread(FRDGBuilder& Graph, FSceneViewFamily& Family)
{
    if (Window <= 0.f || !Family.RenderTarget || Family.Views.Num() != 1) return;
    const FSceneView& View = *Family.Views[0];
    if (!View.bIsGameView || View.bIsSceneCapture || View.bIsReflectionCapture) return;
    FRHITexture* Target = Family.RenderTarget->GetRenderTargetTexture();
    FRDGTextureRef Output = Target ? Graph.FindExternalTexture(Target) : nullptr;
    if (!Output || Output->Desc.Dimension != ETextureDimension::Texture2D || Output->Desc.NumSamples != 1) return;

    const double Now = FPlatformTime::Seconds();
    const FIntPoint Size = Output->Desc.Extent;
    const FVector NextDirection = View.GetViewDirection();
    const FVector NextEye = View.ViewMatrices.GetViewOrigin();
    if (History && (History->GetDesc().Extent != Size || History->GetDesc().Format != Output->Desc.Format || Now - LastTime > .35))
        History.SafeRelease();
    if (!History) Duration = 0.f;
    else if (Duration == 0.f && (FVector::DotProduct(Direction, NextDirection) < FMath::Cos(FMath::DegreesToRadians(21.))
                             || FVector::DistSquared(Eye, NextEye) > FMath::Square(700.)))
    {
        Start = Now;
        Duration = Window;
    }
    LastTime = Now;
    Direction = NextDirection;
    Eye = NextEye;

    const float Weight = Duration > 0.f ? 1.f - FMath::SmoothStep(0.f, Duration, float(Now - Start)) : 0.f;
    Share.Store(Weight);
    if (Weight <= 0.f)
    {
        Duration = 0.f;
        if (!History)
        {
            const auto Desc = FRDGTextureDesc::Create2D(Size, Output->Desc.Format, FClearValueBinding::None,
                TexCreate_ShaderResource | TexCreate_RenderTargetable | (Output->Desc.Flags & TexCreate_SRGB));
            FRDGTextureRef Copy = Graph.CreateTexture(Desc, TEXT("Claw.PreviousView"));
            AddCopyTexturePass(Graph, Output, Copy);
            Graph.QueueTextureExtraction(Copy, &History);
        }
        else AddCopyTexturePass(Graph, Output, Graph.RegisterExternalTexture(History));
        return;
    }

    auto* Pass = Graph.AllocParameters<FClawDissolvePass>();
    Pass->Previous = Graph.RegisterExternalTexture(History);
    Pass->RenderTargets[0] = FRenderTargetBinding(Output, ERenderTargetLoadAction::ELoad);
    Graph.AddPass(RDG_EVENT_NAME("Claw camera dissolve"), Pass, ERDGPassFlags::Raster,
        [Pass, Size, Weight](FRHICommandList& Cmd)
        {
            FGraphicsPipelineStateInitializer PSO;
            Cmd.ApplyCachedRenderTargets(PSO);
            PSO.BlendState = TStaticBlendState<CW_RGB, BO_Add, BF_ConstantBlendFactor, BF_InverseConstantBlendFactor>::GetRHI();
            PSO.RasterizerState = TStaticRasterizerState<>::GetRHI();
            PSO.DepthStencilState = TStaticDepthStencilState<false, CF_Always>::GetRHI();
            FGlobalShaderMap* Shaders = GetGlobalShaderMap(GMaxRHIShaderPlatform);
            TShaderMapRef<FScreenVS> VS(Shaders);
            TShaderMapRef<FScreenPS> PS(Shaders);
            PSO.BoundShaderState.VertexDeclarationRHI = GFilterVertexDeclaration.VertexDeclarationRHI;
            PSO.BoundShaderState.VertexShaderRHI = VS.GetVertexShader();
            PSO.BoundShaderState.PixelShaderRHI = PS.GetPixelShader();
            PSO.PrimitiveType = PT_TriangleList;
            SetGraphicsPipelineState(Cmd, PSO, 0);
            Cmd.SetViewport(0, 0, 0.f, Size.X, Size.Y, 1.f);
            Cmd.SetBlendFactor(FLinearColor(Weight, Weight, Weight, Weight));
            SetShaderParametersLegacyPS(Cmd, PS, TStaticSamplerState<SF_Point>::GetRHI(), Pass->Previous->GetRHI());
            FModuleManager::GetModuleChecked<IRendererModule>(TEXT("Renderer")).DrawRectangle(
                Cmd, 0, 0, Size.X, Size.Y, 0, 0, Size.X, Size.Y, Size, Size, VS, EDRF_UseTriangleOptimization);
            Cmd.SetBlendFactor(FLinearColor::White);
        });
}
