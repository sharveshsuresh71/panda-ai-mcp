// recast_cli: build a walkable navigation mesh from a triangle mesh using Recast.
// Reads an OBJ from stdin (v and f records; polygons are fan-triangulated),
// writes the navmesh as OBJ to stdout and a JSON stats line to stderr.
//
//   recast_cli [--cell 0.3] [--cellh 0.2] [--agent-height 2.0] [--agent-radius 0.6]
//              [--max-climb 0.9] [--max-slope 45] < in.obj > navmesh.obj
#include "Recast.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

struct Options {
    float cellSize = 0.3f;
    float cellHeight = 0.2f;
    float agentHeight = 2.0f;
    float agentRadius = 0.6f;
    float maxClimb = 0.9f;
    float maxSlope = 45.0f;
};

static bool parseArgs(int argc, char** argv, Options& o) {
    for (int i = 1; i + 1 < argc; i += 2) {
        const char* k = argv[i];
        float v = static_cast<float>(std::atof(argv[i + 1]));
        if (!std::strcmp(k, "--cell")) o.cellSize = v;
        else if (!std::strcmp(k, "--cellh")) o.cellHeight = v;
        else if (!std::strcmp(k, "--agent-height")) o.agentHeight = v;
        else if (!std::strcmp(k, "--agent-radius")) o.agentRadius = v;
        else if (!std::strcmp(k, "--max-climb")) o.maxClimb = v;
        else if (!std::strcmp(k, "--max-slope")) o.maxSlope = v;
        else return false;
    }
    return argc % 2 == 1 && o.cellSize > 0 && o.cellHeight > 0 && o.agentHeight > 0 && o.agentRadius >= 0 && o.maxSlope > 0 && o.maxSlope < 90;
}

static bool faceIndex(const std::string& token, long vertexCount, int& out) {
    long v = std::strtol(token.c_str(), nullptr, 10);
    if (v < 0) v = vertexCount + v + 1;
    if (v < 1 || v > vertexCount) return false;
    out = static_cast<int>(v - 1);
    return true;
}

int main(int argc, char** argv) {
    Options opt;
    if (!parseArgs(argc, argv, opt)) {
        std::cerr << "usage: recast_cli [--cell C] [--cellh H] [--agent-height A] [--agent-radius R] [--max-climb K] [--max-slope DEG] < in.obj\n";
        return 2;
    }

    std::vector<float> verts;
    std::vector<int> tris;
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream ss(line);
        std::string tag;
        ss >> tag;
        if (tag == "v") {
            float x = 0, y = 0, z = 0;
            if (ss >> x >> y >> z) { verts.push_back(x); verts.push_back(y); verts.push_back(z); }
        } else if (tag == "f") {
            std::vector<int> poly;
            std::string tok;
            while (ss >> tok) {
                int idx = 0;
                if (!faceIndex(tok, static_cast<long>(verts.size() / 3), idx)) {
                    std::cerr << "{\"error\":\"face index out of range\"}\n";
                    return 3;
                }
                poly.push_back(idx);
            }
            for (size_t k = 1; k + 1 < poly.size(); ++k) {
                tris.push_back(poly[0]);
                tris.push_back(poly[k]);
                tris.push_back(poly[k + 1]);
            }
        }
    }
    // Recast treats up-facing triangles as walkable. Real meshes often have mixed winding,
    // so flip any triangle whose normal points down. Geometry is unchanged.
    for (size_t t = 0; t + 2 < tris.size(); t += 3) {
        const float* a = &verts[tris[t] * 3];
        const float* b = &verts[tris[t + 1] * 3];
        const float* c = &verts[tris[t + 2] * 3];
        const float ux = b[0] - a[0], uz = b[2] - a[2];
        const float vx = c[0] - a[0], vz = c[2] - a[2];
        const float ny = uz * vx - ux * vz; // y component of (b-a) x (c-a), as in x-z plane
        if (ny < 0) std::swap(tris[t + 1], tris[t + 2]);
    }

    const int numVerts = static_cast<int>(verts.size() / 3);
    const int numTris = static_cast<int>(tris.size() / 3);
    if (numTris == 0) {
        std::cerr << "{\"error\":\"no triangles in input\"}\n";
        return 4;
    }

    rcContext ctx(false);
    float bmin[3], bmax[3];
    rcCalcBounds(verts.data(), numVerts, bmin, bmax);
    bmax[1] += opt.agentHeight; // headroom above the mesh, so flat meshes still voxelize
    int sizeX = 0, sizeZ = 0;
    rcCalcGridSize(bmin, bmax, opt.cellSize, &sizeX, &sizeZ);

    const int walkableHeight = static_cast<int>(std::ceil(opt.agentHeight / opt.cellHeight));
    const int walkableClimb = static_cast<int>(std::floor(opt.maxClimb / opt.cellHeight));
    const int walkableRadius = static_cast<int>(std::ceil(opt.agentRadius / opt.cellSize));
    const int erosion = walkableRadius;

    rcHeightfield* hf = rcAllocHeightfield();
    if (!hf || !rcCreateHeightfield(&ctx, *hf, sizeX, sizeZ, bmin, bmax, opt.cellSize, opt.cellHeight)) {
        std::cerr << "{\"error\":\"could not create heightfield\"}\n";
        return 5;
    }
    std::vector<unsigned char> areas(numTris, 0);
    rcMarkWalkableTriangles(&ctx, opt.maxSlope, verts.data(), numVerts, tris.data(), numTris, areas.data());
    rcRasterizeTriangles(&ctx, verts.data(), numVerts, tris.data(), areas.data(), numTris, *hf, walkableClimb);
    rcFilterLowHangingWalkableObstacles(&ctx, walkableClimb, *hf);
    rcFilterLedgeSpans(&ctx, walkableHeight, walkableClimb, *hf);
    rcFilterWalkableLowHeightSpans(&ctx, walkableHeight, *hf);

    rcCompactHeightfield* chf = rcAllocCompactHeightfield();
    if (!chf || !rcBuildCompactHeightfield(&ctx, walkableHeight, walkableClimb, *hf, *chf)) {
        std::cerr << "{\"error\":\"could not build compact heightfield\"}\n";
        return 5;
    }
    rcFreeHeightField(hf);
    rcErodeWalkableArea(&ctx, erosion, *chf);
    rcBuildDistanceField(&ctx, *chf);
    rcBuildRegions(&ctx, *chf, 0, 8, 20);

    rcContourSet* cset = rcAllocContourSet();
    if (!cset || !rcBuildContours(&ctx, *chf, 1.3f, 12, *cset)) {
        std::cerr << "{\"error\":\"could not build contours\"}\n";
        return 5;
    }
    rcPolyMesh* pmesh = rcAllocPolyMesh();
    if (!pmesh || !rcBuildPolyMesh(&ctx, *cset, 6, *pmesh)) {
        std::cerr << "{\"error\":\"could not build poly mesh\"}\n";
        return 5;
    }
    rcPolyMeshDetail* dmesh = rcAllocPolyMeshDetail();
    if (!dmesh || !rcBuildPolyMeshDetail(&ctx, *pmesh, *chf, 6.0f, 1.0f, *dmesh)) {
        std::cerr << "{\"error\":\"could not build detail mesh\"}\n";
        return 5;
    }

    // Each sub-mesh is one navmesh polygon. Its triangle indices are relative to its own base vertex.
    long outVerts = 0, outTris = 0;
    for (int m = 0; m < dmesh->nmeshes; ++m) {
        const unsigned int baseVert = dmesh->meshes[m * 4 + 0];
        const unsigned int nVerts = dmesh->meshes[m * 4 + 1];
        const unsigned int baseTri = dmesh->meshes[m * 4 + 2];
        const unsigned int nTris = dmesh->meshes[m * 4 + 3];
        for (unsigned int v = 0; v < nVerts; ++v) {
            const float* p = &dmesh->verts[(baseVert + v) * 3];
            std::printf("v %.6g %.6g %.6g\n", p[0], p[1], p[2]);
        }
        for (unsigned int t = 0; t < nTris; ++t) {
            const unsigned char* tri = &dmesh->tris[(baseTri + t) * 4];
            std::printf("f %ld %ld %ld\n",
                        outVerts + tri[0] + 1, outVerts + tri[1] + 1, outVerts + tri[2] + 1);
        }
        outVerts += nVerts;
        outTris += nTris;
    }

    std::fprintf(stderr, "{\"polygons\":%d,\"triangles_out\":%ld,\"vertices_out\":%ld,\"input_triangles\":%d}\n",
                 pmesh->npolys, outTris, outVerts, numTris);

    rcFreePolyMeshDetail(dmesh);
    rcFreePolyMesh(pmesh);
    rcFreeContourSet(cset);
    rcFreeCompactHeightfield(chf);
    return outTris > 0 ? 0 : 6;
}
