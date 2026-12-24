/**
 * PM2 ecosystem configuration for Ubuntu Server 24.04 LTS.
 *
 * CRITICAL SINGLE-WRITER INVARIANT:
 * While JSON file storage is authoritative (`MONGODB_PERSISTENCE_ENABLED=false`),
 * this process MUST run with `instances: 1` and `exec_mode: 'fork'`.
 * NEVER switch to `cluster` mode or raise `instances` above 1 on JSON storage.
 */
module.exports = {
  apps: [
    {
      name: 'ksrce-mentor-backend',
      cwd: '/opt/ksrce-mentor/backend',
      script: 'dist/index.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: '15s',
      restart_delay: 5000,
      // Give in-flight atomic JSON writes and PDF exports time to drain
      kill_timeout: 60000,
      max_memory_restart: '2G',
      node_args: '--max-old-space-size=2048',
      env_file: '/etc/ksrce-mentor/backend.env',
      env: {
        NODE_ENV: 'production',
      },
      out_file: '/var/log/ksrce-mentor/backend-out.log',
      error_file: '/var/log/ksrce-mentor/backend-error.log',
      merge_logs: true,
      time: true,
    },
  ],
};
