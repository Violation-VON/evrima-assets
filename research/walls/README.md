# Gateway walls

597 perimeter spline segments sampled at eight intervals per segment. 201 additional static wall pieces use the long horizontal axis of each transformed mesh bounding box. Treat those axes as approximate, particularly for corners and end caps. Building interiors and other fence designs are outside this perimeter layer.

20 perimeter door frames have two gate leaves each. Points use the world bounds centre of each frame. 12 chain-link gate points use actor roots and have a separate layer.

Run walls.py with the unpacked FastGeo survey from f4b13b5 and SciPy installed.

Run objects.py against the unpacked survey from cb4a634 to prepare components.jsonl. Native survey commits are in the history of research/gateway-contours. Generated outputs are included here because the temporary Actions inputs expire.

Server build 27525464. Coordinates use native UE X and Y in centimetres. Preview uses positive Y down. Each entry has a layer and a geometry type with coordinates for the corresponding OpenLayers constructor. No geographic projection is applied.
