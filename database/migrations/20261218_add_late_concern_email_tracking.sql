ALTER TABLE `concerns`
  ADD COLUMN `late_email_claimed_at` datetime DEFAULT NULL,
  ADD COLUMN `late_email_sent_at` datetime DEFAULT NULL,
  ADD KEY `idx_concerns_late_email_scan` (`deleted_at`, `late_email_sent_at`, `created_at`);