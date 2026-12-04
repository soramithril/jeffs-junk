/* ============================================================================
   Jeff's Junk — illustrated icon set (v606)

   The 3-D artwork is the icon set everywhere except the sidebar menu. There is
   no longer a style picker: iconTile() and lineIcon() both draw from here. The
   menu draws one iPhone-style app tile per page instead (v787, assets/menu-tiles/,
   paintNavIcons() in app.js).

   The flat Phosphor glyphs in jwg-icons.js are kept, and are still the register
   of which icon keys exist, but nothing renders from them any more. They are the
   backup if this set is ever pulled.

   ARTWORK
     assets/icons-3d/ — one 72px square PNG per icon key, transparent. 72 is the
     smallest canvas that stays sharp at 34px on a 2x screen, the size of the
     sidebar rail when it still drew this set. All 41 keys are covered, so there
     are no holes.

   THE TRADE-OFF, WRITTEN DOWN
     Measured on the live dashboard: of 244 icons on one screen, 203 are drawn at
     17px or smaller. Artwork at that size reads as a coloured shape rather than a
     recognisable object — bin drop-offs and bin pickups are the same silhouette
     once the little arrow is gone, separated only by colour. That is why every
     icon here is a distinct colour, and why the colours match what each screen
     already used. Jake chose artwork everywhere over the earlier mixed setting.

   FACING
     Eight nav icons were mirrored so they face right (v613). Held back on
     purpose: chart (the trend would run downhill), summerWinter (the seasons
     would swap sides), confirmed and junkQuote (a mirrored tick reads as wrong)
     and allJobs and documents (their lines would read right-to-left). The
     mirroring is baked into the PNGs, not applied at render time, so an icon
     faces the same way on every screen it appears on.
   ========================================================================== */
(function (global) {
  'use strict';

  var DIR = 'assets/icons-3d/';

  // Ad blockers drop any request with "analytics" in the path, so that one icon
  // ships under a different filename. Every other icon is simply key + '.png'.
  var RENAMED = { analytics: 'chart' };

  function tag(key, size) {
    var px = size || 18;
    return '<img class="jj3d" src="' + DIR + (RENAMED[key] || key) + '.png" width="' + px +
      '" height="' + px + '" alt="" style="flex:none;vertical-align:middle;object-fit:contain">';
  }

  global.JJ3D = { tag: tag };
})(window);
