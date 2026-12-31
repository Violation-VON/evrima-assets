# Gateway perimeter walls

Wall centre lines are simplified after joining with a 1.25 m Douglas–Peucker tolerance. Endpoints, gates, and broken wall markers are preserved.

The perimeter splines provide the seed geometry. A reusable perimeter wall or door-frame mesh is included only when its transformed placement bounds connect to the spline wall or another connected placement. The connectivity test uses plan-view footprint overlap, vertical bounds, and a 1 cm numerical tolerance. Spline footprints use matched static mesh bounds and the recorded spline deformation parameters; two splines have no matching static bounds and use their centre lines. This is a geometric association, since the surveyed static placements have no explicit perimeter-system identifier.

597 native spline sections and 114 connected static modules form 34 wall polylines. Static centre lines are approximated by a minimum spanning forest through touching module bounds and incident spline endpoints. Isolated modules retain their bounds axis. No extra point symbols mark joints.

16 connected gate frames and 12 broken-wall centres share the same preview symbol. Broken-wall positions use the midpoint of the NDW_Broken spline or the centre of a connected broken static module. These indicate possible crossings. Collision clearance for individual species has not been measured.

The unassociated subdirectory is a diagnostic of the 87 disconnected static modules and four disconnected gate frames. It includes the reported SM_Perimeter_Wall_Base_D placement in a streamed cell shared with enclosure gates and fence modules. No exclusion depends on a specific actor identity, location, or map region. Disconnected placement groups could contain legitimate isolated wall pieces and require further evidence before inclusion.

Run objects.py against the unpacked survey from cb4a634 to prepare components.jsonl. Run walls.py with the unpacked FastGeo survey from f4b13b5 and GDAL, NumPy, and SciPy installed.

Server build 27525464. Coordinates use native UE X and Y in centimetres. Preview uses positive Y down.
