"""Deduplicate already-packed PNGs in Blender libraries.

Run on an expendable copy of a project:
    blender -b --python blender_shared_images.py -- PROJECT --in-place

The project must contain a libraries/ directory. Keep textures/ beside it.
Only local, single-file packed PNGs are modified; other image types and
linked data are left untouched. No source conversion or rendering occurs.
"""

import argparse
import hashlib
import os
import sys
import tempfile
from pathlib import Path

import bpy


def share(root):
    root = root.resolve()
    libraries = sorted((root / "libraries").glob("*.blend"))
    if not libraries:
        raise RuntimeError("No Blender libraries in " + str(root / "libraries"))
    textures = root / "textures"
    textures.mkdir(exist_ok=True)
    total = 0

    for library in libraries:
        bpy.ops.wm.open_mainfile(filepath=str(library))
        bpy.context.preferences.filepaths.save_version = 0
        changed = 0

        for image in bpy.data.images:
            if image.library or image.source != "FILE":
                continue
            if len(image.packed_files) != 1:
                continue
            data = image.packed_files[0].packed_file.data
            if not data.startswith(b"\x89PNG\r\n\x1a\n"):
                continue

            digest = hashlib.sha256(data).hexdigest()
            target = textures / (digest + ".png")
            if target.is_file():
                if target.read_bytes() != data:
                    raise RuntimeError("Shared image content mismatch: " + str(target))
            else:
                with tempfile.NamedTemporaryFile(
                    dir=textures, prefix=".image-", delete=False
                ) as temporary:
                    path = Path(temporary.name)
                    try:
                        temporary.write(data)
                    except BaseException:
                        temporary.close()
                        path.unlink(missing_ok=True)
                        raise
                try:
                    os.replace(path, target)
                finally:
                    path.unlink(missing_ok=True)

            image.unpack(method="REMOVE")
            image.filepath = "//" + Path(
                os.path.relpath(target, library.parent)
            ).as_posix()
            changed += 1

        if changed:
            bpy.ops.wm.save_as_mainfile(
                filepath=str(library), compress=True, relative_remap=False
            )
        print(f"{library.name}: {changed} shared PNG references", flush=True)
        total += changed

    print(f"Shared PNG references: {total}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("--in-place", action="store_true", required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    share(args.project)
