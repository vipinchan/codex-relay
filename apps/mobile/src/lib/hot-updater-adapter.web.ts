// The browser is served by Metro; native OTA bundle operations do not exist.
export const HotUpdater = {
  getAppVersion: () => undefined,
  getChannel: () => "browser-development",
  getDefaultChannel: () => "browser-development",
  getCohort: () => "browser-development",
  getBundleId: () => undefined,
  getMinBundleId: () => undefined,
  init: () => undefined,
  addListener: () => () => undefined,
  checkForUpdate: async () => null,
  reload: async () => {
    throw new Error("Browser development does not support native OTA reload");
  },
};
