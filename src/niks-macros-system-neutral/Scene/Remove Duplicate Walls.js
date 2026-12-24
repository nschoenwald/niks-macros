// Remove Duplicate Walls - Foundry V14 (GM only)
// Finds walls with exactly the same coordinates (optionally also reversed) and removes the extras.
// Which wall stays:
// - A door wins over a plain wall at the same spot (a plain wall under a door would block the open door), but only if
//   the door is on every scene level the wall is on.
// - Exact copies (same settings) are removed. One-way walls only count as copies if they block the same side.
// - Overlapping walls with different settings (e.g. two doors, or different sight/light/sound) are NOT touched;
//   they are listed in the report so you can check them yourself.
// Dry Run is on by default, and a JSON backup of the affected walls can be downloaded.

if ( !game.user.isGM ) return ui.notifications.warn("Only a GM can clean up walls.");

const opts = await foundry.applications.api.DialogV2.prompt({
  window: { title: "Remove Duplicate Walls", icon: "fa-solid fa-block-brick" },
  position: { width: 460 },
  content: `
    <div class="form-group">
      <label>Scope</label>
      <div class="form-fields">
        <select name="scope">
          <option value="all">All scenes in the world</option>
          <option value="current">Only the scene being viewed</option>
        </select>
      </div>
    </div>
    <label class="checkbox"><input type="checkbox" name="dryRun" checked> Dry run (only report, delete nothing)</label>
    <label class="checkbox"><input type="checkbox" name="treatReversed" checked>
      Treat reversed walls (A→B and B→A) as duplicates</label>
    <label class="checkbox"><input type="checkbox" name="exportJSON" checked>
      Download a JSON backup of the walls that are (or would be) deleted</label>`,
  rejectClose: false,
  ok: {
    icon: "fa-solid fa-play",
    label: "Run",
    callback: (_event, button) => {
      const f = button.form.elements;
      return { scope: f.scope.value, dryRun: f.dryRun.checked, treatReversed: f.treatReversed.checked,
        exportJSON: f.exportJSON.checked };
    }
  }
});
if ( !opts ) return;

const scenes = opts.scope === "current" ? [canvas.scene].filter(Boolean) : game.scenes.contents;
if ( !scenes.length ) return ui.notifications.warn("There is no scene to scan.");

const { LEFT, RIGHT } = CONST.EDGE_DIRECTIONS;
// Coordinates in a fixed order, and whether they had to be reversed for it.
const orient = c => {
  const forward = c.join(",");
  const reverse = [c[2], c[3], c[0], c[1]].join(",");
  const reversed = opts.treatReversed && (reverse < forward);
  return { key: reversed ? reverse : forward, reversed };
};
// Everything except id, coordinates and stats: two walls with the same signature behave identically.
// The blocked side of a one-way wall depends on its drawing direction, so it flips along with the coordinates.
const signature = (w, reversed) => {
  const { _id, c, _stats, ...rest } = w.toObject();
  if ( reversed && (rest.dir === LEFT) ) rest.dir = RIGHT;
  else if ( reversed && (rest.dir === RIGHT) ) rest.dir = LEFT;
  rest.levels = [...(rest.levels ?? [])].sort();
  return JSON.stringify(rest);
};
// A wall without levels is on every level.
const levelsOf = w => [...(w.levels ?? [])];
const shareLevel = (a, b) => {
  const [la, lb] = [levelsOf(a), levelsOf(b)];
  return !la.length || !lb.length || la.some(l => lb.includes(l));
};
// Heights set by the Wall Height module, compared as they are.
const height = w => JSON.stringify(w.flags?.["wall-height"] ?? null);
// Is this plain wall fully replaced by the door, on every level it is on?
const coveredByDoor = (door, w) => {
  if ( !door.door || w.door || (height(door) !== height(w)) ) return false;
  const [doorLevels, wallLevels] = [levelsOf(door), levelsOf(w)];
  return !doorLevels.length || (!!wallLevels.length && wallLevels.every(l => doorLevels.includes(l)));
};

const report = [];
const backup = [];
let totalDeleted = 0;
let totalFound = 0;
let totalConflicts = 0;

for ( const scene of scenes ) {
  const groups = new Map();
  for ( const w of scene.walls ) {
    if ( w.c?.length !== 4 ) continue;
    const { key, reversed } = orient(w.c);
    if ( !groups.has(key) ) groups.set(key, []);
    groups.get(key).push({ w, sig: signature(w, reversed) });
  }

  const toDelete = [];
  let conflicts = 0;
  for ( const walls of groups.values() ) {
    if ( walls.length < 2 ) continue;
    const kept = [];
    for ( const entry of [...walls.filter(e => e.w.door), ...walls.filter(e => !e.w.door)] ) {
      if ( kept.some(k => (k.sig === entry.sig) || coveredByDoor(k.w, entry.w)) ) toDelete.push(entry.w);
      else {
        if ( kept.some(k => shareLevel(k.w, entry.w)) ) conflicts++;
        kept.push(entry);
      }
    }
  }

  totalFound += toDelete.length;
  totalConflicts += conflicts;
  if ( toDelete.length && opts.exportJSON ) {
    backup.push({ sceneId: scene.id, sceneName: scene.name, walls: toDelete.map(w => w.toObject()) });
  }

  let deleted = 0;
  if ( toDelete.length && !opts.dryRun ) {
    try {
      deleted = (await scene.deleteEmbeddedDocuments("Wall", toDelete.map(w => w.id))).length;
    } catch ( err ) {
      console.error(`Remove Duplicate Walls | ${scene.name}`, err);
      ui.notifications.error(`Deleting walls in "${scene.name}" failed. See the console (F12).`);
    }
  }
  totalDeleted += deleted;
  if ( toDelete.length || conflicts ) {
    report.push({ scene: scene.name, walls: scene.walls.size, duplicates: toDelete.length, deleted,
      "different settings (kept)": conflicts });
  }
}

if ( backup.length ) {
  foundry.utils.saveDataToFile(
    JSON.stringify({ date: new Date().toISOString(), world: game.world.id, dryRun: opts.dryRun, scenes: backup },
      null, 2),
    "application/json",
    `wall-duplicates-backup-${Date.now()}.json`
  );
}

console.groupCollapsed("Remove Duplicate Walls | Report");
console.table(report);
console.groupEnd();

const conflictNote = totalConflicts
  ? ` ${totalConflicts} overlapping wall(s) with different settings were kept (see console, F12).` : "";
if ( opts.dryRun ) {
  ui.notifications.info(`Dry run: ${totalFound} duplicate wall(s) would be deleted in ${scenes.length} scene(s).`
    + conflictNote, { permanent: !!totalConflicts });
} else {
  ui.notifications.info(`Deleted ${totalDeleted} duplicate wall(s) in ${scenes.length} scene(s).${conflictNote}`,
    { permanent: !!totalConflicts });
}
