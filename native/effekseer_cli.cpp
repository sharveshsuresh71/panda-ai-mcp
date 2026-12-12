// effekseer_cli: loads an Effekseer .efk effect from stdin and simulates it headless
// (no GPU). Usage: effekseer_cli [--frames N]
// Prints one JSON line on stdout: frames simulated, peak and final instance counts.
#include <Effekseer/Effekseer.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

static std::vector<unsigned char> readAll(FILE* f) {
  std::vector<unsigned char> data;
  unsigned char buf[65536];
  size_t n;
  while ((n = fread(buf, 1, sizeof(buf), f)) > 0) data.insert(data.end(), buf, buf + n);
  return data;
}

static void fail(const char* message) {
  printf("{\"error\":\"%s\"}\n", message);
  fprintf(stderr, "{\"error\":\"%s\"}\n", message);
  exit(1);
}

int main(int argc, char** argv) {
  int frames = 120;
  for (int i = 1; i < argc; i++) {
    if (!strcmp(argv[i], "--frames") && i + 1 < argc) frames = atoi(argv[++i]);
  }
  if (frames < 1 || frames > 100000) fail("frames must be between 1 and 100000");

  std::vector<unsigned char> data = readAll(stdin);
  if (data.empty()) fail("no effect data on stdin");

  auto setting = Effekseer::Setting::Create();
  auto manager = Effekseer::Manager::Create(8000);
  manager->SetSetting(setting);

  auto effect = Effekseer::Effect::Create(setting, data.data(), static_cast<int32_t>(data.size()));
  if (!effect) fail("could not parse the .efk effect");

  manager->BeginUpdate();
  manager->Play(effect, 0.0f, 0.0f, 0.0f);
  manager->EndUpdate();

  int peak = 0;
  for (int f = 0; f < frames; f++) {
    manager->BeginUpdate();
    manager->Update(1.0f);
    manager->EndUpdate();
    int count = manager->GetTotalInstanceCount();
    if (count > peak) peak = count;
  }
  int finalCount = manager->GetTotalInstanceCount();
  printf("{\"frames\":%d,\"peakInstances\":%d,\"finalInstances\":%d}\n", frames, peak, finalCount);
  return 0;
}
