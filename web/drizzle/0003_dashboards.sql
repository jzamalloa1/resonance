CREATE TABLE `dashboard_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dashboard_id` text NOT NULL,
	`version` integer NOT NULL,
	`author` text NOT NULL,
	`title` text NOT NULL,
	`note` text,
	`tiles` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`dashboard_id`) REFERENCES `dashboards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dashboard_versions_idx` ON `dashboard_versions` (`dashboard_id`,`version`);--> statement-breakpoint
CREATE TABLE `dashboards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`thread_id` text,
	`title` text NOT NULL,
	`description` text,
	`tiles` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`edited_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `dashboards_user_idx` ON `dashboards` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `dashboards_user_thread_idx` ON `dashboards` (`user_id`,`thread_id`);