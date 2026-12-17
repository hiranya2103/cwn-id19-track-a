#!/usr/bin/env python3
"""Create the public CoolerCheck fixture images described in TEST-DATA.md."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("Pillow is required; install it with: python3 -m pip install Pillow", file=sys.stderr)
    raise SystemExit(2)


HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
SIZE_LIMIT = 5_242_880

# R1-R4, priority, and mock-name examples from TEST-DATA.md.
NAMED_JPEGS = (
    "a3_f3_s3.jpg", "a4_f3_s3.jpg", "a5_f3_s3.jpg", "a7_f6_s6.jpg",
    "a8_f6_s6.jpg", "a9_f6_s6.jpg", "a12_f12_s0.jpg", "a12_f12_s1.jpg",
    "a12_f12_s2.jpg", "a12_f12_s3.jpg", "a12_f12_s4.jpg", "a0_f0_s0.jpg",
    "a1_f0_s0.jpg", "a1_f1_s0.jpg", "a20_f18_s6.jpg", "a20_f19_s6.jpg",
    "a20_f20_s6.jpg", "a0_f0_s0_pri.jpg", "a30_f15_s1.jpg",
    "a3_f3_s3_pri.jpg", "cooler.jpg", "a9_f7_s5_a.jpg",
    "a8_f8_s8_fail2.jpg", "a8_f8_s8_poison.jpg", "a8_f8_s8_ok.jpg",
    "a8_f8_s8.png",
)


def expected_files() -> dict[str, int | None]:
    files: dict[str, int | None] = {name: None for name in NAMED_JPEGS}
    files.update({
        "a8_f8_s8_size_lt.jpg": SIZE_LIMIT - 1,
        "a8_f8_s8_size_eq.jpg": SIZE_LIMIT,
        "a8_f8_s8_size_gt.jpg": SIZE_LIMIT + 1,
        "notes.txt": None,
    })
    # Batch boundary: one file, 30 accepted files, and a 31-file rejection set.
    files["a8_f8_s8_01.jpg"] = None
    for i in range(1, 32):
        files[f"a8_f8_s8_{i:02d}.jpg"] = None
    # G2 rejects a whole set containing an oversized image and two normal images.
    files["a8_f8_s8_size_gt_peer1.jpg"] = None
    files["a8_f8_s8_size_gt_peer2.jpg"] = None
    # G3 urgent 4/5 accepted and 6 rejected.
    for prefix, count in (("urgent4", 4), ("urgent5", 5), ("urgent6", 6)):
        for i in range(1, count + 1):
            files[f"{prefix}_{i:02d}.jpg"] = None
    # G4 queue-ordering normal and urgent batches.
    for prefix, count in (("n", 10), ("u1", 5), ("u2", 5)):
        for i in range(1, count + 1):
            files[f"{prefix}_{i:02d}.jpg"] = None
    # G6 pending capacity scenarios include named sets up to 30 files.
    for group in range(1, 8):
        count = 20 if group == 7 else 30
        for i in range(1, count + 1):
            files[f"pending{group}_{i:02d}.jpg"] = None
    return files


def make_jpeg(path: Path, target_size: int | None = None) -> None:
    image = Image.new("RGB", (640, 360), (128, 128, 128))
    image.save(path, format="JPEG", quality=85, optimize=False)
    if target_size is not None:
        data = path.read_bytes()
        if not data.endswith(b"\xff\xd9"):
            raise RuntimeError(f"Pillow produced a JPEG without EOI marker: {path.name}")
        if len(data) > target_size:
            raise RuntimeError(f"Base JPEG exceeds requested size: {path.name}")
        path.write_bytes(data + bytes(target_size - len(data)))


def create() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, target in expected_files().items():
        path = OUT / name
        if name.endswith(".png"):
            Image.new("RGB", (640, 360), (128, 128, 128)).save(path, format="PNG")
        elif name.endswith(".txt"):
            path.write_text("CoolerCheck fixture: not an image.\n", encoding="utf-8")
        else:
            make_jpeg(path, target)
    # Remove stale entries so repeated runs represent exactly this fixture set.
    expected = set(expected_files())
    for path in OUT.iterdir():
        if path.is_file() and path.name not in expected:
            path.unlink()


def check() -> bool:
    expected = expected_files()
    actual = {p.name for p in OUT.iterdir() if p.is_file()} if OUT.exists() else set()
    ok = True
    missing, extra = sorted(set(expected) - actual), sorted(actual - set(expected))
    if missing:
        print("Missing: " + ", ".join(missing))
        ok = False
    if extra:
        print("Unexpected: " + ", ".join(extra))
        ok = False
    for name, target in expected.items():
        path = OUT / name
        if not path.is_file():
            continue
        size = path.stat().st_size
        if target is not None and size != target:
            print(f"{name}: expected {target} bytes, got {size}")
            ok = False
        if name.endswith(".jpg"):
            data = path.read_bytes()
            eoi = data.find(b"\xff\xd9")
            if not data.startswith(b"\xff\xd8") or eoi < 0:
                print(f"{name}: not a recognizable JPEG")
                ok = False
            elif target is not None and any(data[eoi + 2:]):
                print(f"{name}: bytes after JPEG EOI must be zero padding")
                ok = False
    if ok:
        print(f"OK: {len(expected)} files in {OUT}")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="check expected names and exact boundary sizes")
    args = parser.parse_args()
    if args.check:
        return 0 if check() else 1
    create()
    print(f"Created {len(expected_files())} files in {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
