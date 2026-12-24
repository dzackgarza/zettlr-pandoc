import { describeComparison } from "./support/comparison";
import { provokesRendererEvents } from "./support/electron-app";

provokesRendererEvents(/Failed to load resource: .*\/workspace(?:\/images\/missing\.png)?\)/);

describeComparison("blocks");
