// Loaded into KWin by the Reflow 8 app. Wayland does not let a program choose
// where its windows go, so the window manager puts the mini window right above
// (or below) the tray icon the user just clicked.
(function () {
  function place(w) {
    if (!w || w.resourceClass != "reflow8" || w.caption != "Reflow 8 Main") return;
    var cur = workspace.cursorPos;
    var area = workspace.clientArea(KWin.PlacementArea, w);
    var g = w.frameGeometry;
    var x = Math.round(cur.x - g.width / 2);
    x = Math.max(area.x + 8, Math.min(area.x + area.width - g.width - 8, x));
    // Find the panel under the mouse and sit right above it (or hang below a
    // top panel). Panels that float or hide reserve no space, so the usable
    // area alone is not enough to go by.
    var y = cur.y > area.y + area.height / 2 ? area.y + area.height - g.height - 8 : area.y + 8;
    var all = workspace.windowList();
    var best = null, bestDistance = 1e9;
    for (var i = 0; i < all.length; i++) {
      var d = all[i];
      if (!d.dock) continue;
      var p = d.frameGeometry;
      if (p.width < p.height) continue; // side panel: keep the default
      if (cur.x < p.x || cur.x > p.x + p.width) continue; // other screen
      var distance = Math.abs(cur.y - (p.y + p.height / 2));
      if (distance < bestDistance) { bestDistance = distance; best = p; }
    }
    if (best) y = best.y + best.height / 2 > area.y + area.height / 2 ? best.y - g.height - 8 : best.y + best.height + 8;
    y = Math.round(Math.max(area.y, y));
    w.frameGeometry = { x: x, y: y, width: g.width, height: g.height };
    w.keepAbove = true;
    w.skipTaskbar = true;
    w.skipSwitcher = true;
    w.skipPager = true;
    workspace.activeWindow = w;
  }
  workspace.windowAdded.connect(function (w) {
    place(w);
    // The title may arrive a moment after the window does.
    w.captionChanged.connect(function () { place(w); });
  });
  workspace.windowList().forEach(place);
})();
