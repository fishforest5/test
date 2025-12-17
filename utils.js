import { readFile } from 'fs/promises';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const clothworth = [
  "Spiked Collar",
  "Elf Tail Armor",
  "Spiked Wrist",
  "Magenta",
  "Headdress",
  "Tiki",
  "Phantom Beanie"
];

async function askQuestion(prompt) {
  const rl = readline.createInterface({ input, output });
  const answer = await rl.question(prompt);
  rl.close();
  return answer;
}

function CheckClothWorth(name) {
  if (typeof name !== 'string') {
    return false;
  }

  for (const cloth of clothworth) {
    if (name.includes(cloth)) {
      return true;
    }
  }

  return false;
}

// ---------------------------
// FIXED JSON LOADER (IMPORTANT)
// ---------------------------
const loadJsonFile = async (path) => {
  try {
    let data = await readFile(path, 'utf8');

    // Remove BOM, whitespace, weird characters
    data = data.replace(/^\uFEFF/, "").trim();

    // Parse JSON safely
    return JSON.parse(data);
  } catch (err) {
    console.error("ERROR loading JSON file:", path, err.message);
    throw err;
  }
};

const loadJson = async (data) => {
  try {
    data = data.replace(/^\uFEFF/, "").trim();
    return JSON.parse(data);
  } catch (err) {
    console.error("ERROR parsing JSON string:", err.message);
    throw err;
  }
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export {
  askQuestion,
  loadJson,
  loadJsonFile,
  CheckClothWorth,
  sleep,
};