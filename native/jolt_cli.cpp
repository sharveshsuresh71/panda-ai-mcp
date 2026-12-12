// jolt_cli: run a short Jolt Physics simulation and print where the bodies end up.
//
//   jolt_cli --steps 180 [--dt 0.016667]
//            --static box   x,y,z   hx,hy,hz
//            --dynamic sphere x,y,z r
//            --dynamic box    x,y,z hx,hy,hz
//
// Output is one JSON object on stdout: final positions of the dynamic bodies, in
// the order they were given. Units are metres, Y up.
#include <Jolt/Jolt.h>
#include <Jolt/RegisterTypes.h>
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Physics/PhysicsSettings.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Body/BodyActivationListener.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseLayerInterfaceTable.h>
#include <Jolt/Physics/Collision/ObjectLayerPairFilterTable.h>
#include <Jolt/Physics/Collision/BroadPhase/ObjectVsBroadPhaseLayerFilterTable.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

JPH_SUPPRESS_WARNINGS
using namespace JPH;

namespace Layers {
    static constexpr ObjectLayer NON_MOVING = 0;
    static constexpr ObjectLayer MOVING = 1;
    static constexpr uint NUM_LAYERS = 2;
}

namespace BroadPhases {
    static constexpr BroadPhaseLayer NON_MOVING(0);
    static constexpr BroadPhaseLayer MOVING(1);
    static constexpr uint NUM_LAYERS = 2;
}

static bool parseVec(const char* s, float* out, int n) {
    for (int i = 0; i < n; ++i) {
        char* end = nullptr;
        out[i] = std::strtof(s, &end);
        if (end == s) return false;
        s = end;
        if (*s == ',') ++s;
    }
    return true;
}

struct Spec {
    bool dynamic = false;
    bool sphere = false;
    float pos[3] = {0, 0, 0};
    float size[3] = {0, 0, 0};
};

int main(int argc, char** argv) {
    int steps = 180;
    float dt = 1.0f / 60.0f;
    std::vector<Spec> specs;

    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (a == "--steps" && i + 1 < argc) { steps = std::atoi(argv[++i]); }
        else if (a == "--dt" && i + 1 < argc) { dt = static_cast<float>(std::atof(argv[++i])); }
        else if ((a == "--static" || a == "--dynamic") && i + 3 < argc) {
            Spec s;
            s.dynamic = (a == "--dynamic");
            std::string kind = argv[++i];
            s.sphere = (kind == "sphere");
            if (kind != "sphere" && kind != "box") { std::fprintf(stderr, "{\"error\":\"shape must be sphere or box\"}\n"); return 2; }
            if (!parseVec(argv[++i], s.pos, 3)) { std::fprintf(stderr, "{\"error\":\"bad position\"}\n"); return 2; }
            if (s.sphere) {
                float r = static_cast<float>(std::atof(argv[++i]));
                if (!(r > 0)) { std::fprintf(stderr, "{\"error\":\"radius must be positive\"}\n"); return 2; }
                s.size[0] = r;
            } else {
                if (!parseVec(argv[++i], s.size, 3)) { std::fprintf(stderr, "{\"error\":\"bad half extents\"}\n"); return 2; }
            }
            specs.push_back(s);
        } else {
            std::fprintf(stderr, "{\"error\":\"unknown argument %s\"}\n", a.c_str());
            return 2;
        }
    }
    if (steps <= 0 || steps > 36000 || !(dt > 0 && dt <= 0.1f)) { std::fprintf(stderr, "{\"error\":\"steps or dt out of range\"}\n"); return 2; }
    if (specs.empty() || specs.size() > 512) { std::fprintf(stderr, "{\"error\":\"need 1 to 512 bodies\"}\n"); return 2; }

    RegisterDefaultAllocator();
    Factory::sInstance = new Factory();
    RegisterTypes();

    TempAllocatorImpl tempAllocator(10 * 1024 * 1024);
    JobSystemThreadPool jobSystem(cMaxPhysicsJobs, cMaxPhysicsBarriers, std::max(1u, std::thread::hardware_concurrency() - 1));

    BroadPhaseLayerInterfaceTable broadPhase(Layers::NUM_LAYERS, BroadPhases::NUM_LAYERS);
    broadPhase.MapObjectToBroadPhaseLayer(Layers::NON_MOVING, BroadPhases::NON_MOVING);
    broadPhase.MapObjectToBroadPhaseLayer(Layers::MOVING, BroadPhases::MOVING);

    ObjectLayerPairFilterTable pairFilter(Layers::NUM_LAYERS);
    pairFilter.EnableCollision(Layers::NON_MOVING, Layers::MOVING);
    pairFilter.EnableCollision(Layers::MOVING, Layers::MOVING);

    ObjectVsBroadPhaseLayerFilterTable objectFilter(broadPhase, BroadPhases::NUM_LAYERS, pairFilter, Layers::NUM_LAYERS);

    PhysicsSystem physics;
    const uint maxBodies = static_cast<uint>(specs.size()) + 16;
    physics.Init(maxBodies, 0, 1024, 1024, broadPhase, objectFilter, pairFilter);

    BodyInterface& bi = physics.GetBodyInterface();
    std::vector<BodyID> dynamicIds;
    for (const Spec& s : specs) {
        RefConst<Shape> shape;
        if (s.sphere) shape = new SphereShape(s.size[0]);
        else shape = new BoxShape(Vec3(s.size[0], s.size[1], s.size[2]));
        const EMotionType motion = s.dynamic ? EMotionType::Dynamic : EMotionType::Static;
        const ObjectLayer layer = s.dynamic ? Layers::MOVING : Layers::NON_MOVING;
        BodyCreationSettings settings(shape, RVec3(s.pos[0], s.pos[1], s.pos[2]), Quat::sIdentity(), motion, layer);
        Body* body = bi.CreateBody(settings);
        if (!body) { std::fprintf(stderr, "{\"error\":\"out of body slots\"}\n"); return 3; }
        bi.AddBody(body->GetID(), s.dynamic ? EActivation::Activate : EActivation::DontActivate);
        if (s.dynamic) dynamicIds.push_back(body->GetID());
    }

    physics.OptimizeBroadPhase();
    for (int i = 0; i < steps; ++i) {
        physics.Update(dt, 1, &tempAllocator, &jobSystem);
    }

    std::printf("{\"steps\":%d,\"bodies\":[", steps);
    for (size_t i = 0; i < dynamicIds.size(); ++i) {
        RVec3 p = bi.GetCenterOfMassPosition(dynamicIds[i]);
        std::printf("%s{\"index\":%zu,\"position\":[%.6g,%.6g,%.6g]}", i ? "," : "", i,
                    static_cast<double>(p.GetX()), static_cast<double>(p.GetY()), static_cast<double>(p.GetZ()));
    }
    std::printf("]}\n");

    for (BodyID id : dynamicIds) bi.RemoveBody(id), bi.DestroyBody(id);
    delete Factory::sInstance;
    Factory::sInstance = nullptr;
    return 0;
}
