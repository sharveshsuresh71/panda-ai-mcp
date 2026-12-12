// ozz_cli: sample an ozz animation at a time and print each joint's model-space position.
//
//   ozz_cli --skeleton robot_skeleton.ozz --animation robot_animation.ozz --time 0.5
//
// Output is one JSON object on stdout. The animation loops: times past its end wrap around.
#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/local_to_model_job.h"
#include "ozz/animation/runtime/sampling_job.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/containers/vector.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/simd_math.h"
#include "ozz/base/maths/soa_transform.h"
#include "ozz/base/memory/allocator.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

static bool loadSkeleton(const char* path, ozz::animation::Skeleton& skeleton) {
    ozz::io::File file(path, "rb");
    if (!file.opened()) return false;
    ozz::io::IArchive archive(&file);
    if (!archive.TestTag<ozz::animation::Skeleton>()) return false;
    archive >> skeleton;
    return true;
}

static bool loadAnimation(const char* path, ozz::animation::Animation& animation) {
    ozz::io::File file(path, "rb");
    if (!file.opened()) return false;
    ozz::io::IArchive archive(&file);
    if (!archive.TestTag<ozz::animation::Animation>()) return false;
    archive >> animation;
    return true;
}

static void jsonString(const char* s) {
    std::putchar('"');
    for (const char* p = s; *p; ++p) {
        if (*p == '"' || *p == '\\') std::putchar('\\');
        std::putchar(*p);
    }
    std::putchar('"');
}

int main(int argc, char** argv) {
    const char* skeletonPath = nullptr;
    const char* animationPath = nullptr;
    float time = 0.0f;
    for (int i = 1; i + 1 < argc; i += 2) {
        if (!std::strcmp(argv[i], "--skeleton")) skeletonPath = argv[i + 1];
        else if (!std::strcmp(argv[i], "--animation")) animationPath = argv[i + 1];
        else if (!std::strcmp(argv[i], "--time")) time = static_cast<float>(std::atof(argv[i + 1]));
        else { std::fprintf(stderr, "{\"error\":\"unknown argument\"}\n"); return 2; }
    }
    if (!skeletonPath || !animationPath || !(time >= 0.0f)) {
        std::fprintf(stderr, "usage: ozz_cli --skeleton S.ozz --animation A.ozz --time SECONDS\n");
        return 2;
    }

    ozz::animation::Skeleton skeleton;
    if (!loadSkeleton(skeletonPath, skeleton)) {
        std::fprintf(stderr, "{\"error\":\"could not load skeleton file\"}\n");
        return 3;
    }
    ozz::animation::Animation animation;
    if (!loadAnimation(animationPath, animation)) {
        std::fprintf(stderr, "{\"error\":\"could not load animation file\"}\n");
        return 3;
    }
    if (skeleton.num_joints() == 0 || animation.duration() <= 0.0f) {
        std::fprintf(stderr, "{\"error\":\"skeleton or animation is empty\"}\n");
        return 4;
    }

    // Loop the animation: map any time into [0, duration).
    const float duration = animation.duration();
    const float wrapped = std::fmod(time, duration);

    ozz::animation::SamplingJob::Context context(skeleton.num_joints());
    ozz::vector<ozz::math::SoaTransform> locals(skeleton.num_soa_joints());
    ozz::vector<ozz::math::Float4x4> models(skeleton.num_joints());

    ozz::animation::SamplingJob sampling;
    sampling.animation = &animation;
    sampling.context = &context;
    sampling.ratio = wrapped / duration;
    sampling.output = ozz::make_span(locals);
    if (!sampling.Run()) {
        std::fprintf(stderr, "{\"error\":\"sampling failed\"}\n");
        return 5;
    }

    ozz::animation::LocalToModelJob toModel;
    toModel.skeleton = &skeleton;
    toModel.input = ozz::make_span(locals);
    toModel.output = ozz::make_span(models);
    if (!toModel.Run()) {
        std::fprintf(stderr, "{\"error\":\"model transform failed\"}\n");
        return 5;
    }

    const auto names = skeleton.joint_names();
    std::printf("{\"duration\":%.6g,\"time\":%.6g,\"joints\":[", static_cast<double>(duration), static_cast<double>(wrapped));
    for (int i = 0; i < skeleton.num_joints(); ++i) {
        const ozz::math::Float4x4& m = models[i];
        const float x = ozz::math::GetX(m.cols[3]);
        const float y = ozz::math::GetY(m.cols[3]);
        const float z = ozz::math::GetZ(m.cols[3]);
        if (i) std::putchar(',');
        std::printf("{\"index\":%d,\"name\":", i);
        jsonString(i < static_cast<int>(names.size()) ? names[i] : "");
        std::printf(",\"position\":[%.6g,%.6g,%.6g]}", static_cast<double>(x), static_cast<double>(y), static_cast<double>(z));
    }
    std::printf("]}\n");
    return 0;
}
