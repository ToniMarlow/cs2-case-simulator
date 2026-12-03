module.exports = ({ config }) => {
  if (process.env.CS2_QA_OTA !== '1') return config;

  // The QA APK already embeds the catalog, fonts, and icons for this runtime.
  return {
    ...config,
    extra: {
      ...config.extra,
      updates: {
        ...config.extra?.updates,
        assetPatternsToBeBundled: ['assets/ota/**/*'],
      },
    },
  };
};
