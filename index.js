import { AnimalJamClient } from './animaljam.js/dist/index.js';
import { blue, green, yellow, red } from 'colorette';
import { loadJsonFile, loadJson, CheckClothWorth, sleep } from './utils.js';
import fs from 'fs/promises';

console.log(blue("Created By Doc/Dremoji"));

let clothing;
let denitems;
let enstrings;

// Settings
const RETRIES = 2; // how many times to retry failed accounts
const GLOBAL_TIMEOUT = 90000; // 90-second watchdog timeout
const RESULTS_FILE = "results.txt";
const WORKING_FILE = "working_full.txt";
const FILTER_IDS = ["3394", "3395", "3396", "3397", "3398", "3399"];

function matchesFilter(itemID) {
  return FILTER_IDS.includes(String(itemID));
}

async function appendResult(line) {
  await fs.appendFile(RESULTS_FILE, line + "\n");
}

async function appendWorking(line) {
  await fs.appendFile(WORKING_FILE, line + "\n");
}

// ----------------------------------------------------------------------
// LOGGER CREATION
// ----------------------------------------------------------------------
async function createLoggers(screen_name, password) {
  let saved = false;

  return {
    clothing: [],
    den: [],
    buddies: [],
    diamonds: 0,
    gems: 0, // still tracked but NOT saved to file
    matchedFilter: false,
    screen_name,
    password,

    logClothing(name, id) {
      this.clothing.push(name);
      if (matchesFilter(id)) this.matchedFilter = true;
    },

    logDen(name, id) {
      this.den.push(name);
      if (matchesFilter(id)) this.matchedFilter = true;
    },

    logBuddy(name) {
      this.buddies.push(name);
    },

    async saveFinal() {
      if (saved) return;
      saved = true;

      const line = `${this.screen_name}:${this.password} | diamonds: ${this.diamonds} | clothing: ${this.clothing.join(", ")} | den: ${this.den.join(", ")} | buddies: ${this.buddies.join(", ")}`;

      await appendResult(line);
      if (this.matchedFilter) await appendWorking(line);

      console.log(green(`Saved results for ${this.screen_name}`));
    }
  };
}

// ----------------------------------------------------------------------
// RUN SINGLE ACCOUNT (with retry support)
// ----------------------------------------------------------------------
async function runForAccount(screen_name, password, attempt = 1) {
  return new Promise(resolve => {
    (async () => {
      console.log(blue(`\n--- RUNNING ${screen_name} (attempt ${attempt}) ---`));

      const logs = await createLoggers(screen_name, password);
      let net = null;
      let userData = null;
      let finished = false;

      const received = { bl: false, il: false, di: false };
      const start = Date.now();

      function shouldTimeout() {
        return Date.now() - start > GLOBAL_TIMEOUT;
      }

      function allDone() {
        return received.bl && received.il && received.di;
      }

      async function finalize(reason) {
        if (finished) return;
        finished = true;

        console.log(yellow(`Finalizing ${screen_name} (${reason})`));

        try { net?.socket?.close(); } catch {}
        try { net?.removeAllListeners(); } catch {}

        if (!received.bl && !received.il && !received.di) {
          console.log(red(`SKIPPED SAVE — No SmartFox data for ${screen_name}`));
          resolve(false);
          return;
        }

        await logs.saveFinal();
        resolve(true);
      }

      try {
        const client = new AnimalJamClient();
        const flashvars = await client.flashvars.fetch();
        const auth = await client.authenticator.login({ screen_name, password });

        if (!auth?.auth_token) {
          console.log(yellow(`AUTH FAILED for ${screen_name}`));
          resolve(false);
          return;
        }

        net = await client.networking.createClient({
          host: flashvars.smartfoxServer,
          port: flashvars.smartfoxPort,
          auth_token: auth.auth_token,
          screen_name,
          deploy_version: flashvars.deploy_version
        });

        await net.connect();
        console.log(green(`Connected: ${screen_name}`));

        // MESSAGE HANDLER
        net.on("message", async (msgObj) => {
          if (finished) return;
          const msg = msgObj.toMessage();

          if (msg.includes("playerWallSettings")) {
            const json = await loadJson(msg);
            const params = json?.b?.o?.params;
            if (params) {
              logs.diamonds = params.diamondsCount;
              logs.gems = params.gemsCount;
              userData = params;
            }
          }

          if (msg.includes("%bl%")) {
            const s = msg.split("%");
            if (s[4] === "0") {
              for (let i = 7; i < s.length; i += 4) logs.logBuddy(s[i]);
            }
            received.bl = true;
            if (allDone()) await finalize("complete");
          }

          if (msg.includes("%il%")) {
            const s = msg.split("%");
            for (let i = 6; i < s.length; i += 5) {
              const raw = s[i]?.trim();
              if (!/^\d+$/.test(raw)) continue;
              const item = clothing[raw];
              if (!item) continue;

              const name = item.name;
              if (CheckClothWorth(name)) logs.logClothing("SPECIAL - " + name, raw);
              else if (item.membersOnly === "1") logs.logClothing("MEMBER - " + name, raw);
              else logs.logClothing("REGULAR - " + name, raw);
            }
            received.il = true;
            if (allDone()) await finalize("complete");
          }

          if (msg.includes("%di%")) {
            const p = msg.split("%");
            for (let i = 3; i < p.length; i++) {
              const idx = p[i]?.trim();
              if (!/^\d+$/.test(idx)) continue;
              if (idx.length > 3) continue;

              const id = p[i + 1]?.trim();
              if (!/^\d{3,}$/.test(id)) continue;

              const item = denitems[id];
              if (!item || item.typeCat === "4") continue;

              const name = enstrings[item.nameStrId] || item.abbrName;
              if (name) logs.logDen(name, id);
            }
            received.di = true;
            if (allDone()) await finalize("complete");
          }
        });

        net.on("ready", async () => {
          await sleep(500);
          await net.sendXTMessage(["bl", "-1"]);
          await net.sendXTMessage(["di", "-1"]);

          let tries = 0;
          while (!userData?.perUserAvId && tries < 200) {
            await sleep(100);
            tries++;
          }

          const avatarId = userData?.perUserAvId || 1;
          await net.sendXTMessage(["ad", "-1", screen_name, avatarId, 1]);
          await sleep(500);
          await net.sendXTMessage(["il", "-1"]);
        });

        const watch = setInterval(async () => {
          if (finished) return clearInterval(watch);
          if (allDone()) return finalize("complete");
          if (shouldTimeout()) return finalize("timeout");
        }, 500);

      } catch (err) {
        console.log(red(`ERROR for ${screen_name}:`), err);
        resolve(false);
      }
    })();
  });
}

// ----------------------------------------------------------------------
// MAIN — SEQUENTIAL ONLY
// ----------------------------------------------------------------------
(async () => {
  clothing = await loadJsonFile("./defpacks/1000-clothing.json");
  denitems = await loadJsonFile("./defpacks/1030-denitems.json");
  enstrings = await loadJsonFile("./defpacks/10230-enstrings.json");

  const fileData = await fs.readFile("accounts.txt", "utf8");
  const accounts = fileData
    .split("\n")
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => {
      const [user, pass] = x.split(":");
      return { user, pass };
    });

  for (const acc of accounts) {
    for (let i = 1; i <= RETRIES; i++) {
      if (await runForAccount(acc.user, acc.pass, i)) break;
      await sleep(500);
    }
    await sleep(1000);
  }

  console.log(green("All accounts processed."));
  process.exit(0);
})();
