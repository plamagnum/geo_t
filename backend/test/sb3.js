// Генератор невеликих проєктів Scratch 3 для тестів.
import { zipSync, strToU8 } from "fflate";

const blk = (opcode, next = null, parent = null, inputs = {}, fields = {}, topLevel = false) => ({ opcode, next, parent, inputs, fields, shadow: false, topLevel, ...(topLevel ? { x: 0, y: 0 } : {}) });
const costume = (name) => ({ name, dataFormat: "svg", assetId: "a".repeat(32), md5ext: `${"a".repeat(32)}.svg`, rotationCenterX: 0, rotationCenterY: 0 });

// Спрайт: прапорець → задати змінну → завжди { рухатись, якщо край — відбити, змінити змінну }.
// Плюс «розкиданий» блок «якщо», не приєднаний до жодного скрипта.
export function sampleProject({ sprites = 1, loose = true } = {}) {
  const blocks = {
    f: blk("event_whenflagclicked", "set", null, {}, {}, true),
    set: blk("data_setvariableto", "loop", "f", { VALUE: [1, [10, "0"]] }, { VARIABLE: ["кроки", "v1"] }),
    loop: blk("control_forever", null, "set", { SUBSTACK: [2, "move"] }),
    move: blk("motion_movesteps", "bounce", "loop", { STEPS: [1, [4, "10"]] }),
    bounce: blk("motion_ifonedgebounce", "chg", "move"),
    chg: blk("data_changevariableby", null, "bounce", { VALUE: [3, "add", [4, "1"]] }, { VARIABLE: ["кроки", "v1"] }),
    add: blk("operator_add", null, "chg", { NUM1: [1, [4, "1"]], NUM2: [1, [4, "0"]] }),
    ...(loose ? { stray: blk("control_if", null, null, {}, {}, true) } : {})
  };
  const sprite = (i) => ({ isStage: false, name: `Спрайт${i + 1}`, variables: i ? {} : { v1: ["кроки", 0] }, lists: {}, broadcasts: {}, blocks: i ? {} : blocks, comments: {}, currentCostume: 0, costumes: [costume("a"), costume("b")], sounds: [], volume: 100, layerOrder: i + 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: "all around" });
  return {
    targets: [
      { isStage: true, name: "Stage", variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0, costumes: [costume("фон")], sounds: [], volume: 100, layerOrder: 0, tempo: 60 },
      ...Array.from({ length: sprites }, (_, i) => sprite(i))
    ],
    monitors: [], extensions: [], meta: { semver: "3.0.0", vm: "0.2.0", agent: "test" }
  };
}

export const sb3 = (project = sampleProject()) => Buffer.from(zipSync({ "project.json": strToU8(JSON.stringify(project)) }));
