# Gateway walls

597 native spline sections and 201 static perimeter wall modules produce 205 polylines covering 13.15 km. 22 coincident sections are deduplicated. Adjacent endpoints within 1 cm are joined, retaining actual gaps and junctions. Static wall modules use approximate centre lines based on transformed mesh bounds, particularly uncertain for corners and end caps. Gaps between approximate static axes are retained pending more detailed geometry.

20 perimeter door frames have two gate leaves each. Points use the world bounds centre of each frame. Chain-link gate actors, building interiors, and other fence designs are excluded.

Run objects.py against the unpacked survey from cb4a634 to prepare components.jsonl. Run walls.py with the unpacked FastGeo survey from f4b13b5 and NumPy and SciPy installed.

Server build 27525464. Coordinates use native UE X and Y in centimetres. Preview uses positive Y down. Each entry has a layer and a geometry type with coordinates for the corresponding OpenLayers constructor.
