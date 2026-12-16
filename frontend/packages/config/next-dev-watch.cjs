/**
 * Webpack watch options for Next.js apps running in Docker.
 *
 * Docker Desktop bind mounts often skip inotify, so Fast Refresh never sees
 * host edits unless watchpack polls. Opt in with WATCHPACK_POLLING=1|true.
 *
 * @param {import('webpack').Configuration} config
 * @param {{ dev?: boolean }} options
 */
function applyDevWatchOptions(config, { dev } = {}) {
  if (!dev) return config;
  const polling = process.env.WATCHPACK_POLLING;
  if (polling !== "1" && polling !== "true") return config;
  const interval = Number(process.env.WATCHPACK_POLL_INTERVAL || 1000);
  config.watchOptions = {
    ...(config.watchOptions || {}),
    poll: Number.isFinite(interval) && interval > 0 ? interval : 1000,
    aggregateTimeout: 300,
    ignored: /node_modules/,
  };
  return config;
}

module.exports = { applyDevWatchOptions };
