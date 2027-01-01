#pragma once

#include "CoreMinimal.h"
#include "SceneViewExtension.h"
#include "RenderTargetPool.h"

class FJsonObject;

// Keep the last unobstructed scene, without HUD. The director can cut to
// the next safe lens without sweeping the eye through buildings.
class FClawDissolve final : public FWorldSceneViewExtension
{
public:
    FClawDissolve(const FAutoRegister& Register, UWorld* WorldIn)
        : FWorldSceneViewExtension(Register, WorldIn) {}

    void SetShot(const FJsonObject& Frame);
    void ResetShot() { SetWindow(0.f); }
    float PreviousShare() const { return Share.Load(); }
    virtual void PostRenderViewFamily_RenderThread(FRDGBuilder& Graph, FSceneViewFamily& Family) override;

private:
    void SetWindow(float Span);
    float Requested = 0.f;
    TAtomic<float> Share{0.f};

    // Render thread only. Hold a single frame throughout a transition.
    TRefCountPtr<IPooledRenderTarget> History;
    FVector Direction = FVector::ZeroVector, Eye = FVector::ZeroVector;
    double LastTime = 0., Start = 0.;
    float Window = 0.f, Duration = 0.f;
};
