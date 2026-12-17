import { prepareToServe } from "../src/prepare-to-serve";

try {
  await prepareToServe(process.env);
} catch (error) {
  console.error(`Huygen did not start. ${(error as Error).message}`);
  process.exit(1);
}
