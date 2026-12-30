CREATE TABLE `auth_login_rate_limits` (
  `bucket_key` char(64) NOT NULL,
  `failure_count` int unsigned NOT NULL DEFAULT 0,
  `window_started_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`bucket_key`),
  KEY `idx_auth_login_rate_limits_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
