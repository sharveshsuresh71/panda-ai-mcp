# Terrain3D (Windows build, prebuilt)

Source: https://github.com/TokisanGames/Terrain3D release v1.1.0-stable
Release file: Terrain3D_v1.1.0-stable.zip (sha256 51b78bc758f5759cbc8eaaab14e5cf4e8661717e265fdd760f5abf945f15b243)

Trimmed for Panda: only Windows x86_64 libraries (release and debug) are kept, plus the
plugin scripts, icons, brushes and LICENSE. The Linux, macOS, Android, iOS and arm64 libraries
were removed to keep the generated zip small (about 8 MB). Games built with this addon
will only run on Windows x86_64 unless the other libraries are added back.

The GDExtension config points only at the Windows libraries. Do not edit the files here by hand;
replace them from a new release instead.
