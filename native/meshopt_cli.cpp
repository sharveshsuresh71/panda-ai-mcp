// meshopt_cli: simplify and optimize a triangle mesh using meshoptimizer.
// Reads an OBJ from stdin (v and f records; polygons are fan-triangulated),
// writes an optimized OBJ to stdout and a JSON stats line to stderr.
//
//   meshopt_cli --ratio 0.25 [--error 0.01] < in.obj > out.obj
#include "meshoptimizer.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

struct Options {
    double ratio = 0.5;
    float error = 0.01f;
};

static bool parseArgs(int argc, char** argv, Options& opt) {
    for (int i = 1; i < argc; ++i) {
        if (!std::strcmp(argv[i], "--ratio") && i + 1 < argc) {
            opt.ratio = std::atof(argv[++i]);
        } else if (!std::strcmp(argv[i], "--error") && i + 1 < argc) {
            opt.error = static_cast<float>(std::atof(argv[++i]));
        } else {
            return false;
        }
    }
    return opt.ratio > 0.0 && opt.ratio <= 1.0 && opt.error >= 0.0f;
}

// Parses an OBJ face token such as "3", "3/4", "3//5" and returns the position index (0-based).
static bool faceIndex(const std::string& token, long vertexCount, unsigned int& out) {
    long v = std::strtol(token.c_str(), nullptr, 10);
    if (v < 0) v = vertexCount + v + 1; // negative OBJ indices count from the end
    if (v < 1 || v > vertexCount) return false;
    out = static_cast<unsigned int>(v - 1);
    return true;
}

int main(int argc, char** argv) {
    Options opt;
    if (!parseArgs(argc, argv, opt)) {
        std::cerr << "usage: meshopt_cli --ratio R (0 < R <= 1) [--error E] < in.obj > out.obj\n";
        return 2;
    }

    std::vector<float> positions; // xyz triples
    std::vector<unsigned int> indices;
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream ss(line);
        std::string tag;
        ss >> tag;
        if (tag == "v") {
            float x = 0, y = 0, z = 0;
            if (ss >> x >> y >> z) { positions.push_back(x); positions.push_back(y); positions.push_back(z); }
        } else if (tag == "f") {
            std::vector<unsigned int> poly;
            std::string tok;
            while (ss >> tok) {
                unsigned int idx = 0;
                if (!faceIndex(tok, static_cast<long>(positions.size() / 3), idx)) {
                    std::cerr << "{\"error\":\"face index out of range\"}\n";
                    return 3;
                }
                poly.push_back(idx);
            }
            for (size_t k = 1; k + 1 < poly.size(); ++k) { // fan triangulation
                indices.push_back(poly[0]);
                indices.push_back(poly[k]);
                indices.push_back(poly[k + 1]);
            }
        }
    }

    const size_t vertexCount = positions.size() / 3;
    if (indices.empty() || vertexCount == 0) {
        std::cerr << "{\"error\":\"no triangles in input\"}\n";
        return 4;
    }

    // Remove duplicate vertices first so simplification sees a clean mesh.
    std::vector<unsigned int> remap(vertexCount);
    const size_t uniqueCount = meshopt_generateVertexRemap(remap.data(), indices.data(), indices.size(), positions.data(), vertexCount, sizeof(float) * 3);
    std::vector<unsigned int> reindexed(indices.size());
    meshopt_remapIndexBuffer(reindexed.data(), indices.data(), indices.size(), remap.data());
    std::vector<float> uniquePositions(uniqueCount * 3);
    meshopt_remapVertexBuffer(uniquePositions.data(), positions.data(), vertexCount, sizeof(float) * 3, remap.data());

    const size_t inputTriangles = reindexed.size() / 3;
    const size_t targetIndexCount = static_cast<size_t>(static_cast<double>(reindexed.size()) * opt.ratio) / 3 * 3;

    std::vector<unsigned int> simplified(reindexed.size());
    float resultError = 0.0f;
    size_t simplifiedCount = meshopt_simplify(simplified.data(), reindexed.data(), reindexed.size(),
                                              uniquePositions.data(), uniqueCount, sizeof(float) * 3,
                                              targetIndexCount, opt.error, 0, &resultError);
    simplified.resize(simplifiedCount);

    std::vector<unsigned int> cached(simplified.size());
    meshopt_optimizeVertexCache(cached.data(), simplified.data(), simplified.size(), uniqueCount);

    // Drop vertices that no triangle uses any more, then write the OBJ.
    std::vector<unsigned int> compact(uniqueCount);
    size_t usedCount = meshopt_optimizeVertexFetchRemap(compact.data(), cached.data(), cached.size(), uniqueCount);
    std::vector<unsigned int> finalIndices(cached.size());
    meshopt_remapIndexBuffer(finalIndices.data(), cached.data(), cached.size(), compact.data());
    std::vector<float> finalPositions(usedCount * 3);
    meshopt_remapVertexBuffer(finalPositions.data(), uniquePositions.data(), uniqueCount, sizeof(float) * 3, compact.data());

    for (size_t i = 0; i < usedCount; ++i) {
        std::printf("v %.6g %.6g %.6g\n", finalPositions[i * 3], finalPositions[i * 3 + 1], finalPositions[i * 3 + 2]);
    }
    for (size_t i = 0; i + 2 < finalIndices.size(); i += 3) {
        std::printf("f %u %u %u\n", finalIndices[i] + 1, finalIndices[i + 1] + 1, finalIndices[i + 2] + 1);
    }

    std::fprintf(stderr, "{\"triangles_in\":%zu,\"triangles_out\":%zu,\"vertices_out\":%zu,\"result_error\":%.6g}\n",
                 inputTriangles, finalIndices.size() / 3, usedCount, static_cast<double>(resultError));
    return 0;
}
