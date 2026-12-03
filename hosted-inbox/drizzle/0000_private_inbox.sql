CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`visitor_id` text NOT NULL,
	`nonce` text NOT NULL,
	`body` text NOT NULL,
	`created` integer NOT NULL,
	`reply` text,
	`replied` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_visitor_nonce` ON `messages` (`visitor_id`,`nonce`);--> statement-breakpoint
CREATE INDEX `messages_visitor_page` ON `messages` (`visitor_id`,`id`);