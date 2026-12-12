import { Rivers } from "@/model/physical/river-generator";
import { Burgs } from "@/model/political/burgs-generator";
import { Names } from "@/model/society/names-generator";
import { redrawEmblem, removeEmblem } from "@/renderers/draw-emblems";
import { Layers } from "@/renderers/layers";
import { cellAt, round } from "../geometry";
import { refreshStatistics } from "../queries";
import { AgentError, type Command, type CommandResult, type Params } from "../types";

function liveBurg(id: number) {
  const burg = pack.burgs[id];
  if (!id || !burg || burg.removed) throw new AgentError(`Burg ${id} does not exist`);
  return burg;
}

function freeLandCell(x: number, y: number, ignoreBurg = 0): number {
  const cell = cellAt(x, y);
  if (pack.cells.h[cell] < 20) throw new AgentError(`(${x}, ${y}) is in the water (cell ${cell}). Pick a land point`);
  const there = pack.cells.burg[cell];
  if (there && there !== ignoreBurg)
    throw new AgentError(`Cell ${cell} already holds burg ${there} (${pack.burgs[there].name}). Pick a free cell`);
  return cell;
}

const addBurg: Command = {
  name: "addBurg",
  description: "Create a city at a map point (land, free cell). Owner state, culture and size follow the cell.",
  params: {
    x: { type: "number", required: true, description: "x in map units" },
    y: { type: "number", required: true, description: "y in map units" },
    name: { type: "string", description: "Name (generated from the culture if omitted)" }
  },
  run(p: Params): CommandResult {
    const [x, y] = [round(p.x as number, 2), round(p.y as number, 2)];
    freeLandCell(x, y);
    const id = Burgs.add(x, y);
    if (typeof p.name === "string") pack.burgs[id].name = p.name;
    redrawEmblem("burg", id);
    Layers.draw("burgIcons", "labels", "routes");
    refreshStatistics();
    const burg = pack.burgs[id];
    const { scale, urbanization } = options.map.units.population;
    const population = round((burg.population ?? 0) * scale * urbanization.rate, 0);
    return {
      ok: true,
      message: `Burg ${id} "${burg.name}" created`,
      changed: 1,
      details: {
        burg: id,
        name: burg.name,
        cell: burg.cell,
        state: burg.state,
        population,
        populationRaw: burg.population
      }
    };
  }
};

const moveBurg: Command = {
  name: "moveBurg",
  description: "Move a city to another land cell. A capital cannot leave its state.",
  params: {
    burg: { type: "integer", required: true, min: 1, description: "Burg id" },
    x: { type: "number", required: true, description: "x in map units" },
    y: { type: "number", required: true, description: "y in map units" }
  },
  run(p: Params): CommandResult {
    const id = p.burg as number;
    const burg = liveBurg(id);
    const [x, y] = [round(p.x as number, 2), round(p.y as number, 2)];
    const cell = freeLandCell(x, y, id);
    const newState = pack.cells.state[cell];
    if (newState !== burg.state && burg.capital)
      throw new AgentError("A capital cannot be relocated into another state");
    // Same steps as the relocate tool of the burg editor.
    const from = { cell: burg.cell, state: burg.state };
    pack.cells.burg[burg.cell] = 0;
    pack.cells.burg[cell] = id;
    burg.cell = cell;
    burg.state = newState;
    burg.x = x;
    burg.y = y;
    if (burg.capital) pack.states[newState].center = cell;
    if (burg.label) Object.assign(burg.label, { dx: 0, dy: 0, pathPoints: undefined });
    Layers.draw("burgIcons", "labels");
    refreshStatistics();
    return {
      ok: true,
      message: `Burg ${id} "${burg.name}" moved`,
      changed: 1,
      details: { from, to: { cell, state: newState } }
    };
  }
};

const removeBurg: Command = {
  name: "removeBurg",
  description: "Delete a city. Capitals and market centres cannot be deleted.",
  params: { burg: { type: "integer", required: true, min: 1, description: "Burg id" } },
  run(p: Params): CommandResult {
    const id = p.burg as number;
    const burg = liveBurg(id);
    if (burg.capital) throw new AgentError("A capital cannot be removed: change the state capital first");
    if (pack.markets?.some(m => m.centerBurgId === id))
      throw new AgentError("A market centre cannot be removed: remove the market first");
    const name = burg.name;
    Burgs.remove(id);
    removeEmblem("burg", id);
    Layers.draw("burgIcons", "labels");
    refreshStatistics();
    return { ok: true, message: `Burg ${id} "${name}" removed`, changed: 1 };
  }
};

const FEATURES = ["citadel", "walls", "plaza", "temple", "shanty", "port"] as const;

const editBurg: Command = {
  name: "editBurg",
  description:
    "Change a city's population (number of people) and/or its features: citadel, walls, plaza (market square), temple, shanty town, port. A port needs navigable water nearby. A plaza that is the centre of a market cannot be removed.",
  params: {
    burg: { type: "integer", required: true, min: 1, description: "Burg id" },
    population: { type: "number", min: 0, description: "Number of inhabitants, as the interface shows it" },
    citadel: { type: "boolean", description: "Has a citadel" },
    walls: { type: "boolean", description: "Has walls" },
    plaza: { type: "boolean", description: "Has a market square" },
    temple: { type: "boolean", description: "Has a temple" },
    shanty: { type: "boolean", description: "Has a shanty town" },
    port: { type: "boolean", description: "Is a port (needs a navigable water body)" }
  },
  run(p: Params): CommandResult {
    const id = p.burg as number;
    const burg = liveBurg(id);
    const wanted = FEATURES.filter(f => p[f] !== undefined);
    if (p.population === undefined && !wanted.length)
      throw new AgentError("editBurg: give a population and/or at least one feature to change");
    // Validate all requested changes before mutating the burg so a rejected call never leaves partial edits.
    let popFactor = 0;
    if (p.population !== undefined) {
      const { scale, urbanization } = options.map.units.population;
      popFactor = scale * urbanization.rate;
      if (!(popFactor > 0))
        throw new AgentError(
          "editBurg: population scale and urbanization rate must be positive to convert inhabitants"
        );
    }
    let resolvedPortWater: number | null = null;
    for (const feature of wanted) {
      const on = p[feature] === true;
      const was = Boolean(burg[feature]);
      if (was === on) continue;
      if (feature === "plaza" && !on && pack.markets?.some(m => m.centerBurgId === id))
        throw new AgentError("This city's plaza is the centre of a market: it cannot be removed");
      if (feature === "port" && on) {
        // Same lookup as the burg editor's port toggle.
        const { cells, features } = pack;
        const haven = cells.haven[burg.cell];
        let water: number | null | undefined;
        if (haven) {
          const featureId = cells.f[haven];
          const body = features[featureId];
          water =
            body?.type === "lake" && body.outlet ? (Rivers.resolveLakeDrainFeature(featureId) ?? featureId) : featureId;
        } else {
          water = Rivers.resolveDrainFeature(burg.cell);
        }
        if (!water) throw new AgentError("No navigable water body found downstream: this city cannot be a port");
        resolvedPortWater = water;
      }
    }
    const changed: Record<string, unknown> = {};
    if (p.population !== undefined) {
      const before = round((burg.population ?? 0) * popFactor, 0);
      burg.population = round((p.population as number) / popFactor, 4);
      changed.population = { before, after: round(burg.population * popFactor, 0) };
    }
    for (const feature of wanted) {
      const on = p[feature] === true;
      const was = Boolean(burg[feature]);
      if (was === on) continue;
      if (feature === "port") burg.port = on ? (resolvedPortWater as number) : 0;
      else burg[feature] = on ? 1 : 0;
      changed[feature] = on;
    }
    Layers.draw("burgIcons", "labels");
    refreshStatistics();
    return {
      ok: true,
      message: `Burg ${id} "${burg.name}" updated`,
      changed: Object.keys(changed).length,
      details: { burg: id, ...changed }
    };
  }
};

/**
 * The same edit under the name the assistant's operations and the task plans use (Burgs.setPopulation /
 * setBuilding / setPort compose to it). One registry entry pointing at the published implementation.
 */
const updateBurg: Command = {
  ...editBurg,
  name: "updateBurg",
  description:
    "Change a city's architecture and demography: population (number of people, as map_list kind=burgs shows it) and/or its features: citadel, walls, plaza (market square), temple, shanty town, port. A port needs navigable water nearby. A plaza that is the centre of a market cannot be removed. Same behavior as editBurg."
};

const RENAMED_SAMPLE_MAX = 50;

const regenerateBurgNames: Command = {
  name: "regenerateBurgNames",
  description:
    "Regenerate city (burg) names in bulk using Azgaar's cultural name generator (mirroring Burgs Overview). Filter by `state` and/or `from_culture` (or pass `all: true` for the whole map). Optionally pass `culture` to generate names from a specific culture's name base (e.g. switch a state's cities to another culture's language); locked burgs are skipped by default.",
  params: {
    state: { type: "integer", min: 0, description: "State id whose cities to rename (0 = independent cities)" },
    from_culture: {
      type: "integer",
      min: 0,
      description: "Only rename cities currently belonging to this culture id"
    },
    culture: {
      type: "integer",
      min: 0,
      description: "Culture id whose name base generates the new names (defaults to each city's own culture)"
    },
    all: {
      type: "boolean",
      description: "Set true to rename cities across the whole map when neither state nor from_culture is given"
    },
    include_capitals: { type: "boolean", description: "Include state capitals (default true)" },
    include_locked: {
      type: "boolean",
      description: "Also rename locked cities (default false, matching Azgaar's interface)"
    },
    update_culture: {
      type: "boolean",
      description: "When `culture` is given, also assign that culture to each renamed city (default false)"
    }
  },
  run(p: Params): CommandResult {
    const stateId = p.state as number | undefined;
    const fromCulture = p.from_culture as number | undefined;
    const targetCulture = p.culture as number | undefined;
    const all = p.all === true;
    if (stateId === undefined && fromCulture === undefined && !all)
      throw new AgentError('regenerateBurgNames: specify "state", "from_culture", or all: true');
    if (stateId !== undefined && stateId > 0) {
      const state = pack.states[stateId];
      if (!state || state.removed) throw new AgentError(`regenerateBurgNames: state ${stateId} does not exist`);
    }
    if (fromCulture !== undefined) {
      const c = pack.cultures[fromCulture];
      if (!c || c.removed) throw new AgentError(`regenerateBurgNames: culture ${fromCulture} does not exist`);
    }
    if (targetCulture !== undefined) {
      const c = pack.cultures[targetCulture];
      if (!c || c.removed) throw new AgentError(`regenerateBurgNames: culture ${targetCulture} does not exist`);
    }
    if (p.update_culture === true && targetCulture === undefined)
      throw new AgentError('regenerateBurgNames: "update_culture" requires "culture"');

    const includeCapitals = p.include_capitals !== false;
    const includeLocked = p.include_locked === true;
    let skippedLocked = 0;
    let skippedCapitals = 0;
    const renamed: { id: number; from: string; to: string }[] = [];
    for (const burg of pack.burgs) {
      if (!burg?.i || burg.removed) continue;
      if (stateId !== undefined && burg.state !== stateId) continue;
      if (fromCulture !== undefined && burg.culture !== fromCulture) continue;
      if (!includeCapitals && burg.capital) {
        skippedCapitals += 1;
        continue;
      }
      if (burg.lock && !includeLocked) {
        skippedLocked += 1;
        continue;
      }
      const cultureForName = targetCulture ?? burg.culture ?? 0;
      const from = burg.name ?? "";
      const to = Names.getCulture(cultureForName);
      burg.name = to;
      if (burg.label?.text !== undefined) burg.label = { ...burg.label, text: to };
      if (p.update_culture === true && targetCulture !== undefined) burg.culture = targetCulture;
      renamed.push({ id: burg.i, from, to });
    }
    if (renamed.length > 0) {
      Layers.draw("labels");
      refreshStatistics();
    }
    const skipped: Record<string, number> = {};
    if (skippedLocked) skipped.locked = skippedLocked;
    if (skippedCapitals) skipped.capitals = skippedCapitals;
    return {
      ok: true,
      message: `${renamed.length} burg name(s) regenerated`,
      changed: renamed.length,
      ...(Object.keys(skipped).length ? { skipped } : {}),
      details: {
        renamedCount: renamed.length,
        ...(targetCulture !== undefined
          ? { culture: targetCulture, cultureName: pack.cultures[targetCulture]?.name }
          : {}),
        renamed: renamed.slice(0, RENAMED_SAMPLE_MAX),
        truncated: renamed.length > RENAMED_SAMPLE_MAX
      }
    };
  }
};

export const burgCommands: Command[] = [addBurg, moveBurg, removeBurg, editBurg, updateBurg, regenerateBurgNames];
