import "@nomicfoundation/hardhat-ethers";
import "@openzeppelin/hardhat-upgrades";
import fs from "node:fs/promises";
import path from "node:path";
import { subtask } from "hardhat/config.js";
import { TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS } from "hardhat/builtin-tasks/task-names.js";

async function findSolidityFiles(rootDir) {
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findSolidityFiles(fullPath)));
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".sol")) {
      files.push(fullPath);
    }
  }

  return files;
}

subtask(TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS, async (_, __, runSuper) => {
  const sourcePaths = await runSuper();
  const demoUpgradePaths = await findSolidityFiles(path.join(process.cwd(), "demo", "upgrades"));
  return [...sourcePaths, ...demoUpgradePaths];
});

/** @type import('hardhat/config').HardhatUserConfig */
export default {
  solidity: "0.8.23",
};
