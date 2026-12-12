import { Burgs } from "@/model/political/burgs-generator";
import type { State } from "@/model/political/states-generator";
import { STATE_FORMS, States } from "@/model/political/states-generator";
import { redrawEmblem, removeEmblem } from "@/renderers/draw-emblems";
import { Layers } from "@/renderers/layers";
import { unfog } from "@/renderers/overlays/fogging";
import { cellAt, round } from "../geometry";
import { hiddenLayerNote } from "../layers";
import { refreshStatistics } from "../queries";
import { AgentError, type Command, type CommandResult, type Params } from "../types";

const liveState = (id: number): State => {
  const state = pack.states[id];
  if (!id || !state || state.removed) throw new AgentError(`State ${id} does not exist`);
  return state;
};

const createState: Command = {
  name: "createState",
  description:
    "Found a new state whose capital is at a map point (land). It starts with that single cell: grow it afterwards with map_select border/circle + assignState. If a city already stands there it becomes the capital, otherwise one is created. Relations with other states are set as the interface does (enemy of its old overlord).",
  params: {
    x: { type: "number", required: true, description: "Capital x in map units" },
    y: { type: "number", required: true, description: "Capital y in map units" },
    name: { type: "string", description: "State name (generated from the local culture if omitted)" },
    color: { type: "string", description: "Hex colour (random if omitted)" } // const-ok: format hint
  },
  async run(p: Params): Promise<CommandResult> {
    const [x, y] = [round(p.x as number, 2), round(p.y as number, 2)];
    const { cells, burgs } = pack;
    const center = cellAt(x, y);
    if (cells.h[center] < 20) throw new AgentError(`(${x}, ${y}) is in the water: a state needs a land cell`);
    if (p.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(p.color as string))
      throw new AgentError("createState: color must be a 6-digit hex like #aa3355"); // const-ok: format hint
    const existing = cells.burg[center];
    if (existing && burgs[existing].capital)
      throw new AgentError(
        `Cell ${center} already holds the capital of state ${burgs[existing].state}: pick another point`
      );
    const createdBurg = !existing;
    const oldState = cells.state[center];
    // The states editor's "add state" tool: capital, name, emblem, relations and figures are set natively.
    const newState = States.add(x, y);
    if (p.name !== undefined) States.rename(newState, p.name as string);
    if (p.color !== undefined) States.recolor(newState, p.color as string);
    const burgId = pack.states[newState].capital;
    const color = pack.states[newState].color;
    if (createdBurg) redrawEmblem("burg", burgId);
    redrawEmblem("state", newState);
    Layers.draw("burgIcons", "labels", "routes", "states", "borders");
    refreshStatistics();
    const created = pack.states[newState];
    return {
      ok: true,
      message: `State ${newState} "${created.fullName ?? created.name}" founded`,
      changed: 1,
      details: {
        state: newState,
        name: created.fullName ?? created.name,
        color,
        capitalBurg: burgId,
        capitalCell: center,
        createdNewCity: createdBurg,
        leftState: oldState
      }
    };
  }
};

const removeState: Command = {
  name: "removeState",
  description:
    "Dissolve a state: its land becomes unclaimed, its provinces are deleted, its cities stay as independent cities (the capital loses its status).",
  params: { state: { type: "integer", required: true, min: 1, description: "State id" } },
  run(p: Params): CommandResult {
    const id = p.state as number;
    const state = liveState(id);
    const name = state.fullName ?? state.name;
    const cellsBefore = pack.cells.i.filter(c => pack.cells.state[c] === id && pack.cells.h[c] >= 20).length;
    const burgsFreed = pack.burgs.filter(b => b?.i && !b.removed && b.state === id).length;
    // Same steps as the editor's stateRemove: emblems, fog, native States.remove (handles burgs, provinces, events, tariffs), redraw.
    unfog(`focusState${id}`);
    removeEmblem("state", id);
    for (const prov of state.provinces ?? []) removeEmblem("province", prov);
    if (state.label) delete state.label;
    States.remove(id);
    Layers.draw("burgIcons", "labels", "military", "borders", "provinces", "states");
    refreshStatistics();
    return {
      ok: true,
      message: `State ${id} "${name}" dissolved`,
      changed: cellsBefore,
      details: { landCellsNowUnclaimed: cellsBefore, burgsNowIndependent: burgsFreed }
    };
  }
};

const setCapital: Command = {
  name: "setCapital",
  description:
    "Make an existing city the capital of its state (the old capital becomes an ordinary city). The city must belong to a state.",
  params: { burg: { type: "integer", required: true, min: 1, description: "Burg id" } },
  run(p: Params): CommandResult {
    const id = p.burg as number;
    const burg = pack.burgs[id];
    if (!burg || burg.removed) throw new AgentError(`Burg ${id} does not exist`);
    if (burg.capital) throw new AgentError(`Burg ${id} is already a capital`);
    if (!burg.state) throw new AgentError("Neutral lands cannot have a capital: give the city to a state first");
    // Same steps as the burg editor's toggleCapital.
    const state = pack.states[burg.state];
    const oldCapital = state.capital ? pack.burgs[state.capital as number] : null;
    state.capital = id;
    state.center = burg.cell;
    burg.capital = 1;
    Burgs.changeGroup(burg);
    if (oldCapital && !oldCapital.removed) {
      oldCapital.capital = 0;
      Burgs.changeGroup(oldCapital);
    }
    Layers.draw("burgIcons", "labels");
    refreshStatistics();
    return {
      ok: true,
      message: `"${burg.name}" is now the capital of ${state.fullName ?? state.name}`,
      changed: 1,
      details: { state: state.i, newCapital: id, oldCapital: oldCapital ? oldCapital.i : null }
    };
  }
};

const mergeStates: Command = {
  name: "mergeStates",
  description:
    "Merge one or several states into another: their land, cities, provinces and regiments go to `into`; the merged states disappear and their capitals become ordinary cities. With as_provinces each merged state is kept as a province of `into` instead.",
  params: {
    states: { type: "integers", required: true, description: "Ids of the states to merge away" },
    into: { type: "integer", required: true, min: 1, description: "Id of the state that absorbs them" },
    as_provinces: {
      type: "boolean",
      description: "Keep each merged state as a province of `into` (replaces its own provinces)"
    }
  },
  async run(p: Params): Promise<CommandResult> {
    const into = p.into as number;
    const merged = [...new Set(p.states as number[])];
    const ruler = liveState(into);
    if (!merged.length) throw new AgentError("mergeStates: give at least one state to merge");
    if (merged.includes(into)) throw new AgentError("mergeStates: a state cannot be merged into itself");
    const absorbed = merged.map(id => liveState(id));
    const before = { cells: ruler.cells ?? 0, burgs: ruler.burgs ?? 0 };
    refreshStatistics();
    const gained = absorbed.reduce((n, s) => n + (s.cells ?? 0), 0);
    const { mergeStates: merge } = await import("@/controllers/political/states-editor");
    merge(merged, into, p.as_provinces === true);
    refreshStatistics();
    const after = pack.states[into];
    return {
      ok: true,
      message: `${absorbed.map(s => `"${s.fullName ?? s.name}"`).join(", ")} merged into "${ruler.fullName ?? ruler.name}"`,
      changed: gained,
      details: {
        into,
        merged,
        cellsBefore: before.cells,
        cellsAfter: after.cells ?? 0,
        burgsBefore: before.burgs,
        burgsAfter: after.burgs ?? 0,
        keptAsProvinces: p.as_provinces === true
      },
      warnings: hiddenLayerNote(p.as_provinces ? ["provinces"] : [], "The new provinces")
    };
  }
};

const GOVERNMENT_FORMS = Object.keys(STATE_FORMS) as readonly string[];

const setStateForm: Command = {
  name: "setStateForm",
  description:
    "Change a state's government form (e.g. Kingdom, Republic, Triarchy, Empire, Free City) and rebuild its full name and map label. Pass an empty string for form_name to clear it. `form` (Monarchy, Republic, Union, Theocracy, Anarchy) is inferred automatically for known form names, or can be given explicitly for custom titles like Triarchy. Optional `full_name` overrides the auto-rebuilt full name.",
  params: {
    state: { type: "integer", required: true, min: 1, description: "State id" },
    form_name: {
      type: "string",
      required: true,
      allowEmpty: true,
      description: "Title shown in the state's full name (e.g. 'Triarchy', 'Kingdom', or '' to clear)"
    },
    form: {
      type: "string",
      enum: GOVERNMENT_FORMS,
      description: `Government category (${GOVERNMENT_FORMS.join(", ")}); inferred from form_name when omitted`
    },
    full_name: {
      type: "string",
      description: "Optional explicit full name shown on the map (rebuilt from name + form_name if omitted)"
    }
  },
  run(p: Params): CommandResult {
    const id = p.state as number;
    const state = liveState(id);
    const fullName = p.full_name as string | undefined;
    if (fullName !== undefined && !fullName.trim()) throw new AgentError("setStateForm: full_name must not be blank");
    const before = {
      form: state.form ?? null,
      formName: state.formName ?? null,
      fullName: state.fullName ?? state.name
    };
    try {
      States.setForm(id, p.form_name as string, p.form as string | undefined);
      if (fullName !== undefined) States.setFullName(id, fullName);
    } catch (err) {
      throw new AgentError(`setStateForm: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (state.label?.text) delete state.label.text;
    Layers.draw("labels");
    refreshStatistics();
    const after = {
      form: state.form ?? null,
      formName: state.formName ?? null,
      fullName: state.fullName ?? state.name
    };
    return {
      ok: true,
      message: `State ${id} form set to "${after.formName ?? "(none)"}" (${after.fullName})`,
      changed: 1,
      details: { state: id, before, after }
    };
  }
};

export const stateCommands: Command[] = [createState, removeState, setCapital, mergeStates, setStateForm];
