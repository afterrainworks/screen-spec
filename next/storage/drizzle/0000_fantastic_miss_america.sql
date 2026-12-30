CREATE TABLE `draft_keys` (
	`project` text NOT NULL,
	`actor` text NOT NULL,
	`secret` text NOT NULL,
	PRIMARY KEY(`project`, `actor`)
);
--> statement-breakpoint
CREATE TABLE `images` (
	`project` text NOT NULL,
	`key` text NOT NULL,
	`digest` text NOT NULL,
	`w` integer NOT NULL,
	`h` integer NOT NULL,
	PRIMARY KEY(`project`, `key`)
);
--> statement-breakpoint
CREATE TABLE `revisions` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project` text NOT NULL,
	`id` text NOT NULL,
	`rev` integer NOT NULL,
	`actor` text NOT NULL,
	`at` text NOT NULL,
	`request` text NOT NULL,
	`digest` text NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_rev` ON `revisions` (`project`,`id`,`rev`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_write` ON `revisions` (`project`,`actor`,`request`);