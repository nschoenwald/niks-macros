// Roll NPC HP - Foundry V14 + D&D 5e 6.x
// Rolls new hit points from the HP formula (current and maximum HP, at least 1) for unlinked NPC tokens: the selected
// ones, or all on the scene you are viewing. Linked tokens are skipped. GM only; the results are whispered to the GMs.

if ( !game.user.isGM ) return ui.notifications.warn("Only a GM can roll NPC hit points.");
const scene = canvas.scene;
if ( !scene ) return ui.notifications.warn("There is no scene to roll for.");

const rollable = t => !t.actorLink && (t.actor?.type === "npc") && t.actor.system.attributes.hp.formula;
const groups = {
  selected: canvas.tokens.controlled.map(t => t.document).filter(rollable),
  scene: scene.tokens.filter(rollable)
};
if ( !groups.scene.length ) return ui.notifications.warn("No unlinked NPC tokens with an HP formula on this scene.");

const { selected } = groups;
const scope = await foundry.applications.api.DialogV2.wait({
  window: { title: "Roll NPC HP", icon: "fa-solid fa-dice-d20" },
  position: { width: 420 },
  content: `<p>Roll new hit points for which unlinked NPC tokens?</p>
    <p class="hint">Their current and maximum HP are replaced.</p>`,
  buttons: [
    { action: "selected", label: `Selected (${selected.length})`, icon: "fa-solid fa-expand",
      default: !!selected.length, disabled: !selected.length },
    { action: "scene", label: `Whole Scene (${groups.scene.length})`, icon: "fa-solid fa-map" },
    { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", default: !selected.length }
  ],
  rejectClose: false
});
const tokens = groups[scope];
if ( !tokens?.length ) return;

const esc = foundry.utils.escapeHTML;
const results = await Promise.allSettled(tokens.map(async token => {
  const { actor } = token;
  const formula = actor.system.attributes.hp.formula;
  const roll = await new Roll(formula, actor.getRollData()).evaluate();
  const hp = Math.max(1, roll.total);
  const update = { "system.attributes.hp.max": hp, "system.attributes.hp.value": hp };
  // Scale NPC HP must not go back to the HP from before this roll.
  if ( actor.getFlag("world", "hpScaleBase") ) update["flags.world.hpScaleBase"] = _del;
  await actor.update(update);
  return `<li><strong>${esc(token.name)}</strong>: ${esc(formula)} → ${hp}</li>`;
}));
const lines = results.filter(r => r.status === "fulfilled").map(r => r.value);
const errors = results.filter(r => r.status === "rejected").map(r => r.reason);
if ( errors.length ) {
  console.error("Roll NPC HP |", ...errors);
  ui.notifications.error(`Rolling failed for ${errors.length} token(s). See the console (F12).`);
}
if ( !lines.length ) return;

await ChatMessage.create({
  speaker: { alias: "Roll NPC HP" },
  whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
  content: `<h3><i class="fa-solid fa-dice-d20"></i> NPC Hit Points</h3><ul>${lines.join("")}</ul>`
});
ui.notifications.info(`Rolled hit points for ${lines.length} NPC token(s).`);
