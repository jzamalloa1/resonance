CREATE TABLE `agent_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`run_id` text,
	`depth` text NOT NULL,
	`provider` text,
	`status` text NOT NULL,
	`message_ids` text NOT NULL,
	`tool_calls` integer DEFAULT 0 NOT NULL,
	`cost_microusd` integer,
	`started_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `agent_runs_thread_idx` ON `agent_runs` (`thread_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `agent_runs_user_idx` ON `agent_runs` (`user_id`);--> statement-breakpoint
CREATE TABLE `feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`thread_id` text,
	`run_id` text,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`target_label` text,
	`score` integer NOT NULL,
	`reason` text,
	`comment` text,
	`depth` text,
	`langsmith` text DEFAULT 'off' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feedback_target_idx` ON `feedback` (`user_id`,`target_kind`,`target_id`);--> statement-breakpoint
CREATE INDEX `feedback_user_idx` ON `feedback` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `memories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`rule` text,
	`enabled` integer DEFAULT true NOT NULL,
	`source` text NOT NULL,
	`thread_id` text,
	`tool_call_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `memories_user_idx` ON `memories` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `memories_call_idx` ON `memories` (`user_id`,`tool_call_id`);