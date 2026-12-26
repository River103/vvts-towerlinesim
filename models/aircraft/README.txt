VVTS TowerLineSim — Real Flightradar24 glTF 2.0 3D Aircraft Fleet
===============================================================
Contains 11 unique Flightradar24 glTF 2.0 (.glb) base airframes (~25.4 MB total)
shared across all 15 active VVTS aircraft types (+ A388 fallback):

  A320.glb  -> A320
  A321.glb  -> A321
  A333.glb  -> A333, A339
  A359.glb  -> A359
  AT72.glb  -> AT72
  B738.glb  -> B738
  B748.glb  -> B748, A388
  B763.glb  -> B763, B76F
  B77F.glb  -> B77F
  B77W.glb  -> B77W
  B788.glb  -> B788, B789, B78X

Loaded dynamically by js/glbLiveryEngine.js with:
- Baked static aAcPos/aAcNorm vertex attributes (zero livery sliding on moving aircraft)
- All 69 real-world researched airline liveries (js/aircraftLiveries.js)
- Native internal spinning 3D fan blades & ATR propellers
- Raycast-attached retractable landing gear, nose-wheel steering & carbon disc brakes
- Raycast-fitted Fowler flaps, ground spoilers (bays + actuators) & thrust reversers
