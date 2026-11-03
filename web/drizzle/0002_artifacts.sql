CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`thread_id` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`meta` text NOT NULL,
	`storage_path` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `artifacts_user_thread_idx` ON `artifacts` (`user_id`,`thread_id`);--> statement-breakpoint
CREATE INDEX `artifacts_user_sha_idx` ON `artifacts` (`user_id`,`sha256`);