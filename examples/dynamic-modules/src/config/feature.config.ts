import { registerAs } from "@bunest/core/config";

export const featureConfig = registerAs("feature", () => ({
  serviceName: "dynamic-modules-demo",
  version: "1.0.0",
}));
