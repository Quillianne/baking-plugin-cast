/** Writes the beginning of a `.replay` file, for the tests. */

type Property = [key: string, type: string, value: number | string | boolean | Property[][]];

export interface Sample {
  title?: string;
  score?: [number, number];
  frames?: number;
  goals?: { frame: number; player: string; team: number }[];
}

export function replayBytes({ title, score = [0, 0], frames = 9000, goals = [] }: Sample): Buffer {
  const properties: Property[] = [["TeamSize", "IntProperty", 2]];
  if (title !== undefined) {
    properties.push(["ReplayName", "StrProperty", title]);
  }
  score.forEach((value, team) => {
    if (value > 0) properties.push([`Team${team}Score`, "IntProperty", value]);
  });
  properties.push(
    [
      "Goals",
      "ArrayProperty",
      goals.map(({ frame, player, team }) => [
        ["frame", "IntProperty", frame],
        ["PlayerName", "StrProperty", player],
        ["PlayerTeam", "IntProperty", team],
      ]),
    ],
    [
      "PlayerStats",
      "ArrayProperty",
      [
        [
          ["Platform", "ByteProperty", "OnlinePlatform"],
          ["OnlineID", "QWordProperty", 76],
          ["bBot", "BoolProperty", false],
        ],
      ],
    ],
    ["RecordFPS", "FloatProperty", 30],
    ["MapName", "NameProperty", "Stadium_P"],
    ["NumFrames", "IntProperty", frames],
  );
  const header = Buffer.concat([
    int(868),
    int(32),
    int(10),
    text("TAGame.Replay_Soccar_TA"),
    list(properties),
  ]);
  // The rest of the file is of no interest here.
  return Buffer.concat([int(header.length), int(0), header, Buffer.alloc(64, 7)]);
}

function int(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);
  return bytes;
}

function text(value: string): Buffer {
  // The game uses UTF-16 when a character needs it.
  const wide = /[^\x00-\xff]/.test(value);
  const bytes = Buffer.from(`${value}\0`, wide ? "utf16le" : "latin1");
  return Buffer.concat([int(wide ? -bytes.length / 2 : bytes.length), bytes]);
}

function list(properties: Property[]): Buffer {
  const all = properties.map(([key, type, value]) =>
    Buffer.concat([text(key), text(type), Buffer.alloc(8), content(type, value)]),
  );
  return Buffer.concat([...all, text("None")]);
}

function content(type: string, value: Property[2]): Buffer {
  if (Array.isArray(value)) {
    return Buffer.concat([int(value.length), ...value.map(list)]);
  }
  switch (type) {
    case "FloatProperty": {
      const bytes = Buffer.alloc(4);
      bytes.writeFloatLE(Number(value));
      return bytes;
    }
    case "QWordProperty": {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(BigInt(Number(value)));
      return bytes;
    }
    case "BoolProperty":
      return Buffer.from([value ? 1 : 0]);
    case "ByteProperty":
      return Buffer.concat([text(String(value)), text("OnlinePlatform_Epic")]);
    case "IntProperty":
      return int(Number(value));
    default:
      return text(String(value));
  }
}
