module.exports = function (api) {
  const isWeb = api.caller((caller) => caller?.platform === "web");
  return {
    presets: ["babel-preset-expo"],
    plugins: [
      // Preserve native behavior; modern web async iterables must stay async.
      ...(isWeb ? [] : ["@babel/plugin-transform-async-to-generator"]),
      [
        "react-native-unistyles/plugin",
        {
          root: "src",
        },
      ],
    ],
  };
};
