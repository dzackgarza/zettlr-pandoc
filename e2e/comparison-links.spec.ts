import { describeComparison } from "./support/comparison";
import { provokesRendererEvents } from "./support/electron-app";

provokesRendererEvents(/Could not generate link preview/);

describeComparison("links");
