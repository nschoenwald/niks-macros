/**
 * Grid Scaler - Foundry V14 (GM only)
 * Changes the grid size (pixels per square) of the scene you are viewing and moves everything with it.
 * 1. Makes a backup copy named "[Scene] ([old] px)".
 * 2. Scales scene size, background offset and grid size. Foundry itself repositions everything placed on the scene
 *    (tokens, walls, lights, sounds, tiles, drawings, notes, regions) and the initial view, in the same update.
 * 3. Scales the text size of drawings, which Foundry leaves as it is.
 * Light and sound radii are distances (ft, m…), not pixels, so they stay as they are.
 */

if ( !game.user.isGM ) return ui.notifications.warn("Only a GM can scale a scene.");
const scene = canvas.scene;
if ( !scene ) return ui.notifications.warn("There is no scene to scale.");

const DEFAULT_TARGET_PIXEL_SIZE = 100;
const oldGridSize = scene.grid.size;

const targetSize = await foundry.applications.api.DialogV2.prompt({
  window: { title: "Grid Scaler", icon: "fa-solid fa-expand" },
  content: `
    <p>Scale <strong>${foundry.utils.escapeHTML(scene.name)}</strong> (currently ${oldGridSize} px per grid square)
      and everything on it?</p>
    <p class="hint">A backup copy of the scene is created first.</p>
    <div class="form-group">
      <label>Target grid size (px)</label>
      <div class="form-fields">
        <input type="number" name="gridSize" value="${DEFAULT_TARGET_PIXEL_SIZE}" min="${CONST.GRID_MIN_SIZE}" step="1" autofocus>
      </div>
    </div>`,
  ok: {
    label: "Scale Scene",
    icon: "fa-solid fa-expand",
    callback: (_event, button) => button.form.elements.gridSize.valueAsNumber
  },
  rejectClose: false
});
if ( !Number.isFinite(targetSize) ) return;
const newGridSize = Math.round(targetSize);
if ( newGridSize < CONST.GRID_MIN_SIZE ) {
  return ui.notifications.warn(`The grid size must be at least ${CONST.GRID_MIN_SIZE} px.`);
}
if ( newGridSize === oldGridSize ) return ui.notifications.info(`The grid is already ${oldGridSize} px.`);

const factor = newGridSize / oldGridSize;
const round = v => Math.round(v * factor);

try {
  ui.notifications.info(`Creating backup: ${scene.name} (${oldGridSize} px)`);
  await scene.clone({ name: `${scene.name} (${oldGridSize} px)` }, { save: true });

  const texts = scene.drawings.filter(d => d.text)
    .map(d => ({ _id: d.id, fontSize: Math.clamp(round(d.fontSize), 8, 256) }));

  const width = round(scene.width);
  await scene.update({
    width,
    height: round(scene.height),
    shiftX: round(scene.shiftX),
    shiftY: round(scene.shiftY),
    "grid.size": newGridSize
  }, { autoReposition: true });
  // If repositioning fails, Foundry only shows a notification and leaves the scene size unchanged.
  if ( scene.width !== width ) throw new Error("Foundry could not reposition the objects on the scene");
  if ( texts.length ) await scene.updateEmbeddedDocuments("Drawing", texts);

  if ( canvas.scene === scene ) await canvas.animatePan({ x: scene.width / 2, y: scene.height / 2, scale: 0.2 });
  ui.notifications.info(`Scene scaled from ${oldGridSize} px to ${newGridSize} px.`);
} catch ( err ) {
  console.error("Grid Scaler |", err);
  ui.notifications.error(`Scaling failed: ${err.message}. The backup copy is untouched. See the console (F12).`);
}
