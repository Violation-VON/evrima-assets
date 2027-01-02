"""Render a portable USD fixture after transfer to a fresh runner."""
from pathlib import Path
import sys
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render

source, output = map(Path, sys.argv[sys.argv.index('--')+1:])
render.load_scene(source)
render.SPAN = 24
render.COUNT = 2
render.EDGE = 64
render.OVERVIEW = 128
render.render(output, 'full')
