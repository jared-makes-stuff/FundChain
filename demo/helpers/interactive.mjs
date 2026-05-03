import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import process from "node:process";
import readline from "node:readline/promises";

const DEMO_STATE_PATH = path.resolve("demo", ".demo-state.json");
const COLOR_ENABLED = Boolean(process.stdout.isTTY) && process.env.NO_COLOR !== "1";
const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  blue: "\x1b[34m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
  white: "\x1b[37m",
};
const ETH_ADDRESS_REGEX = /\b0x[a-fA-F0-9]{40}\b/g;

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function paint(text, ...codes) {
  if (!COLOR_ENABLED) {
    return String(text);
  }
  return `${codes.join("")}${String(text)}${ANSI.reset}`;
}

const RGB_PERMUTATIONS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

function getAddressDigest(address) {
  return createHash("sha256").update(address.toLowerCase()).digest();
}

function channelFromByte(byte) {
  // Keep channels away from very dark/washed values for readability.
  return 56 + Math.floor((byte / 255) * 184);
}

function normalizeRgb(r, g, b) {
  const rgb = [r, g, b];
  let maxChannel = Math.max(...rgb);
  let minChannel = Math.min(...rgb);

  // Push channels apart when the color is too gray.
  if (maxChannel - minChannel < 70) {
    const maxIndex = rgb.indexOf(maxChannel);
    const minIndex = rgb.indexOf(minChannel);
    rgb[maxIndex] = Math.min(255, rgb[maxIndex] + 45);
    rgb[minIndex] = Math.max(24, rgb[minIndex] - 35);
    maxChannel = Math.max(...rgb);
    minChannel = Math.min(...rgb);
  }

  // Nudge overall luminance into a visible range.
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  if (luminance < 80) {
    rgb[0] = Math.min(255, rgb[0] + 55);
    rgb[1] = Math.min(255, rgb[1] + 55);
    rgb[2] = Math.min(255, rgb[2] + 55);
  } else if (luminance > 220) {
    rgb[0] = Math.max(0, rgb[0] - 45);
    rgb[1] = Math.max(0, rgb[1] - 45);
    rgb[2] = Math.max(0, rgb[2] - 45);
  }

  return rgb;
}

function getAddressStyle(address) {
  const digest = getAddressDigest(address);
  const base = [
    channelFromByte(digest[0]),
    channelFromByte(digest[1]),
    channelFromByte(digest[2]),
  ];
  const permutation = RGB_PERMUTATIONS[digest[3] % RGB_PERMUTATIONS.length];
  const [r, g, b] = normalizeRgb(
    base[permutation[0]],
    base[permutation[1]],
    base[permutation[2]],
  );
  return `${ANSI.bold}\x1b[38;2;${r};${g};${b}m`;
}

function hasAddress(text) {
  ETH_ADDRESS_REGEX.lastIndex = 0;
  return ETH_ADDRESS_REGEX.test(text);
}

function highlightAddresses(text, basePrefix = "") {
  ETH_ADDRESS_REGEX.lastIndex = 0;
  return text.replace(
    ETH_ADDRESS_REGEX,
    (address) =>
      `${ANSI.reset}${getAddressStyle(address)}${address}${ANSI.reset}${basePrefix}`,
  );
}

function paintWithAddresses(text, ...codes) {
  const raw = String(text);
  if (!COLOR_ENABLED) {
    return raw;
  }

  const basePrefix = codes.join("");
  if (!hasAddress(raw)) {
    if (basePrefix === "") {
      return raw;
    }
    return `${basePrefix}${raw}${ANSI.reset}`;
  }

  const highlighted = highlightAddresses(raw, basePrefix);
  if (basePrefix === "") {
    return highlighted;
  }
  return `${basePrefix}${highlighted}${ANSI.reset}`;
}

export function colorizeAddresses(text) {
  return paintWithAddresses(text);
}

export function openInteractiveSession() {
  // Use interactive prompts when TTY is available
  const interactiveMode = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  if (!interactiveMode) {
    async function ask(question, defaultValue) {
      if (hasValue(defaultValue)) {
        console.log(colorizeAddresses(`${question}: ${defaultValue} (auto)`));
        return String(defaultValue).trim();
      }
      console.log(`${question}: (auto empty)`);
      return "";
    }

    async function askValidated(question, options = {}) {
      const { defaultValue, parse = (input) => input, validate = (value) => value !== "", errorMessage = "Invalid value. Try again." } = options;

      const parsedValue = parse(await ask(question, defaultValue));
      if (!validate(parsedValue)) {
        throw new Error(`Non-interactive mode failed validation for "${question}": ${errorMessage}`);
      }
      return parsedValue;
    }

    async function askYesNo(question, defaultYes = true) {
      console.log(`${question}: ${defaultYes ? "yes" : "no"} (auto)`);
      return defaultYes;
    }

    async function waitForEnter(message = "Press Enter to continue") {
      console.log(`${message}... (auto)`);
    }

    return { ask, askValidated, askYesNo, waitForEnter, close() {} };
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  async function ask(question, defaultValue) {
    const defaultSuffix = hasValue(defaultValue) ? ` [${defaultValue}]` : "";
    const response = (await rl.question(`${question}${defaultSuffix}: `)).trim();
    if (response === "" && hasValue(defaultValue)) {
      return String(defaultValue).trim();
    }
    return response;
  }

  async function askValidated(question, options = {}) {
    const { defaultValue, parse = (input) => input, validate = (value) => value !== "", errorMessage = "Invalid value. Try again." } = options;

    while (true) {
      const rawValue = await ask(question, defaultValue);

      try {
        const parsedValue = parse(rawValue);
        if (validate(parsedValue, rawValue)) {
          return parsedValue;
        }
      } catch {
        // Ignore parse errors and keep prompting
      }

      console.log(errorMessage);
    }
  }

  async function askYesNo(question, defaultYes = true) {
    const choiceHint = defaultYes ? "Y/n" : "y/N";
    while (true) {
      const answer = (await rl.question(`${question} [${choiceHint}]: `)).trim().toLowerCase();
      if (answer === "") {
        return defaultYes;
      }
      if (answer === "y" || answer === "yes") {
        return true;
      }
      if (answer === "n" || answer === "no") {
        return false;
      }
      console.log("Please answer with y or n.");
    }
  }

  async function waitForEnter(message = "Press Enter to continue") {
    await rl.question(`${message}...`);
  }

  function close() {
    rl.close();
  }

  return { ask, askValidated, askYesNo, waitForEnter, close };
}

export function printBanner(title) {
  console.log(`\n${paintWithAddresses("=== " + title + " ===", ANSI.bold, ANSI.cyan)}`);
}

export function printStep(message) {
  console.log(`\n${paintWithAddresses(">> " + message, ANSI.bold, ANSI.blue)}`);
}

export function printValue(label, value) {
  console.log(`${paintWithAddresses(label, ANSI.yellow)}: ${paintWithAddresses(value, ANSI.white)}`);
}

export function printSuccess(message) {
  console.log(paintWithAddresses(`OK   ${message}`, ANSI.green));
}

export function printWarning(message) {
  console.log(paintWithAddresses(`WARN ${message}`, ANSI.yellow));
}

export function printError(message) {
  console.log(paintWithAddresses(`ERR  ${message}`, ANSI.red));
}

export function printMuted(message) {
  console.log(paintWithAddresses(message, ANSI.dim));
}

export function resolveDefault(...values) {
  for (const value of values) {
    if (hasValue(value)) {
      return String(value).trim();
    }
  }
  return "";
}

export async function readDemoState() {
  try {
    const content = await fs.readFile(DEMO_STATE_PATH, "utf8");
    const parsed = JSON.parse(content);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch (error) {
    if (error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

export async function writeDemoState(patch) {
  // Merge patch into persisted defaults
  const currentState = await readDemoState();
  const nextState = { ...currentState, ...patch, updatedAt: new Date().toISOString() };

  await fs.writeFile(DEMO_STATE_PATH, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");
  return nextState;
}
