/* Hotspot click areas edited in the editor and baked in by Claude: "<scene>:<hotspot>" -> shape, in 1280x720 art px.
   Anything not listed here uses the coded rect plus hotspotPadPx.
   Shapes: [x, y, w, h] rectangle | "deleted" (removed from the game) | {"p": [[x, y], ...]} angled shape |
   {"rings": [[[x, y], ...], ...]} multi-part shape or shape with holes (even-odd).
   Overlaps between hotspots were resolved by tools/resolve_overlaps.py: the lower-priority hotspot gives up the overlap. */
window.HOTSPOT_RECTS = {
  // day street
  "day:Fire hydrant": [225,524,109,174],
  "day:Couple on the bench": [33,401,128,209],
  "day:Corner shop": [649,236,117,241],
  "day:Arcade screens": [862,272,152,223],
  "day:Trash cans": {"p":[[1261,531],[1164,531],[1164,529],[1050,529],[1050,411],[1261,411]]},
  "day:Fuse box": [768,413,65,111],
  "day:Arcade sign": [665,0,364,230],
  "day:Hardware store": {"p":[[128,208],[302,208],[302,492],[174,480]]},
  "day:Spray paint cans": [574,387,74,81],

  // fuse box close-up
  "fusebox:Switch": [417,190,90,119],
  "fusebox:Latch": [517,311,104,124],

  // hardware store outside
  "ext:Parked car": [2,484,297,166],
  "ext:Pizzeria": [39,304,284,110],
  "ext:Pizza sign": [86,84,204,209],
  "ext:Security guard": [344,428,136,224],
  "ext:Hardware store door": [691,313,259,342],

  // hardware store inside
  "int:Shelves": {"rings":[[[940,3],[1275,3],[1275,592],[1250,592],[1250,474],[1083,474],[1083,348],[959,348],[959,341],[950,341],[950,271],[940,271]],[[940,575],[1006,575],[1006,592],[940,592]]]},
  "int:Counter": {"p":[[132,338],[298,338],[298,377],[517,377],[517,338],[608,338],[608,377],[690,377],[690,338],[726,338],[726,341],[816,342],[826,365],[871,379],[864,386],[340,399],[342,418],[103,418],[103,405],[132,405]]},
  "int:Tools": {"p":[[198,0],[742,0],[742,89],[726,89],[726,322],[690,322],[690,300],[608,300],[608,322],[517,322],[517,258],[298,258],[298,322],[198,322]]},
  "int:Office chair": {"p":[[955,345],[1051,370],[1044,463],[1011,471],[1011,572],[898,534],[881,399],[955,379]]},
  "int:Cash register": {"p":[[832,368],[816,351],[816,338],[834,294],[936,277],[952,376]]},
  "int:Grabber tool": [745,89,60,242],
  "int:Paint tins": [1011,472,197,199],

  // boombox
  "boombox:CD": {"p":[[274,341],[274,418],[183,418],[183,452],[163,452],[163,341]]},
  "boombox:Tuna": {"p":[[951,541],[965,541],[965,568],[1062,568],[1062,652],[951,652]]},
  "boombox:Tape": {"p":[[294,418],[294,498],[241,498],[241,525],[183,525],[183,418]]},

  // night street
  "night:Officer with flashlight": {"p":[[1280,591],[1090,591],[1090,572],[1252,572],[1252,408],[1071,408],[1071,303],[1280,303]]},
  "night:Trash cans": {"p":[[1241,541],[1226,547],[1218,538],[1090,538],[1084,531],[1071,517],[1061,427],[1237,425]]},
  "night:Bench": {"p":[[0,421],[114,421],[114,556],[132,556],[132,648],[0,648]]},
  "night:Pebbles": {"p":[[1028,582],[1019,538],[1055,537],[1109,542],[1174,552],[1129,580]]},
  "night:Officer at the door": [806,288,170,257],
  "night:Police car": [456,380,240,108]
};
