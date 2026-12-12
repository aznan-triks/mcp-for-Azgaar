import { States } from "@/model/political/states-generator";
import { Events, type MapEvent } from "@/model/story/events";
import { AgentError, type Command, type CommandResult } from "../types";

const done = (message: string): CommandResult => ({ ok: true, message, changed: 1 });

/** The chronicle as [title, ...paragraphs]: a custom event keeps its own text, any other is described by Azgaar. */
const entry = (event: MapEvent): string[] => {
  const text = event.note ? event.note.split("\n") : [];
  return [event.name, ...(event.type === "custom" ? text : [Events.describe(event), ...text])];
};
export const chronicle = (): string[][] => Events.list().map(entry);

export const diplomacyCommands: Command[] = [
  {
    name: "setDiplomacy",
    description: "Set a bilateral relation, its inverse (Vassal/Suzerain), and record the change in the chronicle.",
    params: {
      stateId: { type: "integer", required: true, min: 1, description: "Subject state" },
      targetStateId: { type: "integer", required: true, min: 1, description: "Other state" },
      status: {
        type: "string",
        required: true,
        description: "Relation from subject to target",
        enum: ["Ally", "Friendly", "Neutral", "Suspicion", "Enemy", "Unknown", "Rival", "Vassal", "Suzerain"]
      }
    },
    run(p) {
      const a = p.stateId as number;
      const b = p.targetStateId as number;
      if (!pack.states[a] || pack.states[a].removed) throw new AgentError(`State ${a} does not exist`);
      if (!pack.states[b] || pack.states[b].removed) throw new AgentError(`State ${b} does not exist`);
      if (a === b) throw new AgentError("Relations are between two different states");
      States.setRelation(a, b, p.status as string);
      return done("Diplomatic relation updated");
    }
  },
  {
    name: "resetDiplomacy",
    description: "Regenerate all diplomatic relations and their chronicle using Azgaar's generator.",
    params: {},
    run() {
      States.generateDiplomacy();
      return done("Diplomacy regenerated");
    }
  },
  {
    name: "addChronicleEvent",
    description: "Append a custom chronicle event dated today. Newlines in text separate its paragraphs.",
    params: {
      title: { type: "string", required: true, description: "Event title" },
      text: { type: "string", required: true, description: "Event paragraphs, separated by newlines" }
    },
    run(p) {
      const present = Events.present();
      Events.add({ type: "custom", name: p.title as string, start: present, end: present, note: p.text as string });
      return done("Chronicle event added");
    }
  },
  {
    name: "clearChronicle",
    description: "Clear the historical chronicle without changing bilateral relations.",
    params: {},
    run() {
      pack.events.length = 0;
      Events.reload();
      return done("Chronicle cleared");
    }
  }
];
