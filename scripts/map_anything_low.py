# Low-tier MapAnything runner for PANDA. Same flow as the demo, without Rerun, with a view cap.
# Usage: python map_anything_low.py --input DIR --output FILE.glb [--max-views 8] [--device auto|cpu|cuda]
# Prints one JSON line as the last stdout line: {"ok": true, "views": N, "output": "..."} or {"ok": false, "error": "..."}
import argparse
import json
import os
import sys


def emit(obj, code=0):
    print(json.dumps(obj))
    sys.exit(code)


def pick_images(folder, max_views):
    exts = (".jpg", ".jpeg", ".png")
    names = sorted(n for n in os.listdir(folder) if n.lower().endswith(exts))
    if not names:
        emit({"ok": False, "error": "no .jpg or .png images in the input folder"}, 2)
    if len(names) <= max_views:
        return [os.path.join(folder, n) for n in names]
    # Evenly spaced views so the cap still covers the whole scene.
    step = (len(names) - 1) / (max_views - 1) if max_views > 1 else 0
    return [os.path.join(folder, names[round(i * step)]) for i in range(max_views)]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--max-views", type=int, default=8)
    p.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    a = p.parse_args()

    if not 1 <= a.max_views <= 64:
        emit({"ok": False, "error": "max-views must be between 1 and 64"}, 2)
    if not os.path.isdir(a.input):
        emit({"ok": False, "error": "input folder not found"}, 2)

    images = pick_images(a.input, a.max_views)

    try:
        import torch
        from mapanything.models import MapAnything
        from mapanything.utils.geometry import depthmap_to_world_frame
        from mapanything.utils.image import load_images
        from mapanything.utils.viz import predictions_to_glb
        import numpy as np
    except ImportError as err:
        emit({"ok": False, "error": f"missing Python package: {err.name}. Install MapAnything first."}, 3)

    if a.device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    else:
        device = a.device
        if device == "cuda" and not torch.cuda.is_available():
            emit({"ok": False, "error": "cuda requested but no GPU is available"}, 3)

    model = MapAnything.from_pretrained("facebook/map-anything").to(device)
    views = load_images(images)
    use_amp = device == "cuda"
    outputs = model.infer(
        views,
        memory_efficient_inference=True,
        minibatch_size=1,
        use_amp=use_amp,
        amp_dtype="bf16" if use_amp else "fp32",
        apply_mask=True,
        mask_edges=True,
    )

    points, images_np, masks = [], [], []
    for pred in outputs:
        depth = pred["depth_z"][0].squeeze(-1)
        intrinsics = pred["intrinsics"][0]
        pose = pred["camera_poses"][0]
        pts3d, valid = depthmap_to_world_frame(depth, intrinsics, pose)
        mask = pred["mask"][0].squeeze(-1).cpu().numpy().astype(bool) & valid.cpu().numpy()
        points.append(pts3d.cpu().numpy())
        images_np.append(pred["img_no_norm"][0].cpu().numpy())
        masks.append(mask)

    scene = predictions_to_glb(
        {"world_points": np.stack(points), "images": np.stack(images_np), "final_masks": np.stack(masks)},
        as_mesh=True,
    )
    os.makedirs(os.path.dirname(os.path.abspath(a.output)), exist_ok=True)
    scene.export(a.output)
    emit({"ok": True, "views": len(images), "output": a.output, "device": device})


if __name__ == "__main__":
    main()
