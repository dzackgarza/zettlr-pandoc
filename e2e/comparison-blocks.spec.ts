import { describeComparison } from "./support/comparison";
import { provokesRendererEvents } from "./support/electron-app";

provokesRendererEvents(
  /Failed to load resource: .*\/workspace(?:\/images\/missing\.png)?\)/,
  // images.click types into the source of an image, after its title
  /Failed to load resource: .*\/images\/figure\.png%20%22/,
);

describeComparison("blocks");
